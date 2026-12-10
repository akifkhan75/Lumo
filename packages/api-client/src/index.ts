import { UserSettings, HazardReport, HazardFlagReason, NearbyHazardPage, CreateHazardReportInput, FakeCallScript, PersonalInfo, ContactInvite, Incident, RaiseSosInput, EmergencyToken, Journey, CreateJourneyInput, JourneyFix, JourneyLinkInfo, CreateJourneyLinkInput, CreatedJourneyLink, IncidentHistoryPage, IncidentTimeline, ContactReview, FeatureConfig, ProfileFieldName, ProfileSharing, ProfileAccessLog, SharedProfile } from '@lumo/types';

export interface AuthResponse {
  user: PersonalInfo;
  token: string;
  /** Renews the session when `token` expires (docs/specs/SESSIONS.md). Keep it as carefully as the password. */
  refreshToken?: string;
}

/** What a refresh returns: a new pair. The old refresh token is used up. */
export interface RefreshedSession { token: string; refreshToken: string }

/**
 * Called when a request that carried the login token gets a 401: obtain a new login token (or null if the session really has ended) and return it. It must THROW,
 * not return null, when it could not find out (no connection), so that being offline never reads as being signed out.
 */
export type SessionRefresher = () => Promise<string | null>;

/**
 * Why a request failed, so a caller can react to the cause and not just the
 * message.
 *
 * - `http`    the server answered with a non-2xx status; `status` is set.
 * - `timeout` no answer within `timeoutMs`; `status` is `null`.
 * - `network` the request never completed (offline, DNS, refused); `status` is `null`.
 *
 * Only an `http` failure with status 401 means the credential itself was
 * rejected. A timeout or a network error says nothing about the token, and a
 * caller that treats them as a rejected token will sign someone out because
 * their signal dropped.
 */
export type ApiErrorKind = 'http' | 'timeout' | 'network';

export class ApiError extends Error {
  readonly status: number | null;
  readonly kind: ApiErrorKind;
  /** The server refused an SOS because the press was too long ago to alert anyone (docs/specs/OFFLINE_SOS.md). Nothing was sent. */
  readonly tooLate: boolean;
  /** The server's JSON body for a refusal, when there was one (for example the existing report a duplicate points to). Untrusted: read it defensively. */
  readonly body: unknown;

  constructor(message: string, kind: ApiErrorKind, status: number | null = null, tooLate = false, body: unknown = null) {
    super(message);
    // Restores the prototype chain. This package compiles to ES5 (the shared
    // tsconfig sets no target), and ES5 output of a class extending Error loses
    // it: `instanceof ApiError` is false and `isUnauthorized` does not exist.
    // The unit tests run against the TypeScript source and never saw this; the
    // compiled build that the app actually loads did.
    Object.setPrototypeOf(this, ApiError.prototype);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.tooLate = tooLate;
    this.body = body;
  }

  /** True only when the server explicitly rejected the credential. */
  get isUnauthorized(): boolean {
    return this.kind === 'http' && this.status === 401;
  }
}

export interface ApiClientOptions {
  /** Per-request ceiling in milliseconds. Defaults to 10 000. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 10_000;

export class ApiClient {
  private baseUrl: string;
  private token: string | null = null;
  private timeoutMs: number;
  private refresher: SessionRefresher | null = null;
  private refreshing: Promise<string | null> | null = null;
  /** Login tokens this client has replaced. A request still in flight with one of them was not wrong, only late: it is retried with the current one. */
  private superseded: string[] = [];

  constructor(baseUrl: string, token: string | null = null, options: ApiClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  setToken(token: string | null) {
    if (this.token && this.token !== token) this.superseded = [...this.superseded.slice(-4), this.token];
    this.token = token;
  }

  /** Let the client renew an expired login on its own (docs/specs/SESSIONS.md). Without one a 401 simply ends the session as before. */
  setRefresher(refresher: SessionRefresher | null) {
    this.refresher = refresher;
  }

  /**
   * A 401 on a request that carried the LOGIN token: one renewal, shared by every request that failed at the same moment, then the request is retried once with the
   * new token. An emergency token, a request with no token, or a retry that fails again is returned as the 401 it is. A renewal that cannot reach the server throws:
   * a dropped connection is not a signed-out person.
   */
  private async renewed(init: RequestInit): Promise<RequestInit | null> {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const used = headers['Authorization']?.startsWith('Bearer ') ? headers['Authorization'].slice(7) : null;
    if (!used || !this.refresher) return null;
    let fresh: string | null;
    if (used === this.token) {
      this.refreshing ??= this.refresher().finally(() => { this.refreshing = null; });
      fresh = await this.refreshing;
    } else if (this.superseded.includes(used) && this.token) {
      fresh = this.token; // someone else already renewed it while this request was in flight
    } else {
      return null; // not the login token: the emergency token, or a stranger's
    }
    return fresh ? { ...init, headers: { ...headers, Authorization: `Bearer ${fresh}` } } : null;
  }

  /** One fetch, and at most one renewal-and-retry on a 401. */
  private async fetchRenewing(path: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    const response = await fetch(`${this.baseUrl}${path}`, { ...init, signal });
    if (response.status !== 401) return response;
    const retry = await this.renewed(init);
    return retry ? fetch(`${this.baseUrl}${path}`, { ...retry, signal }) : response;
  }

  getToken(): string | null {
    return this.token;
  }

  private getHeaders(extraHeaders: Record<string, string> = {}, bearer: string | null | undefined = undefined): Record<string, string> {
    const headers: Record<string, string> = { ...extraHeaders };
    // An explicit bearer (the emergency token) wins over the stored login.
    const token = bearer === undefined ? this.token : bearer;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  private async handleResponse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'An unknown error occurred' }));
      throw new ApiError(
        error.message || `HTTP error! status: ${response.status}`,
        'http',
        response.status,
        error.tooLate === true,
        error,
      );
    }
    return response.json();
  }

  /**
   * One request, bounded in time. The timer covers reading the body as well as
   * receiving the headers: a server that sends headers and then stalls would
   * otherwise hang the caller exactly as a silent one does.
   *
   * There was no timeout at all before, so a hung request left the dashboard
   * on a spinner indefinitely (KI-27).
   */
  private async send<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchRenewing(path, init, controller.signal);
      return await this.handleResponse<T>(response);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (controller.signal.aborted) {
        throw new ApiError(`The request timed out after ${this.timeoutMs} ms`, 'timeout');
      }
      throw new ApiError(err instanceof Error ? err.message : 'Network request failed', 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  /** For endpoints that answer 204: the same bounded request, no body to read. */
  private async sendNoBody(path: string, init: RequestInit = {}): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchRenewing(path, init, controller.signal);
      if (!response.ok) {
        const error = await response.json().catch(() => ({ message: 'An unknown error occurred' }));
        throw new ApiError(error.message || `HTTP error! status: ${response.status}`, 'http', response.status);
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (controller.signal.aborted) throw new ApiError(`The request timed out after ${this.timeoutMs} ms`, 'timeout');
      throw new ApiError(err instanceof Error ? err.message : 'Network request failed', 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  // Authentication
  async login(email: string, password: string): Promise<AuthResponse> {
    const data = await this.send<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (data.token) {
      this.setToken(data.token);
    }
    return data;
  }

  /** Trade a refresh token for a new pair. No login token is sent: the refresh token is the credential. A 401 means the session has really ended. */
  async refreshSession(refreshToken: string): Promise<RefreshedSession> {
    return this.send('/api/v1/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
  }

  /** End this login on the server. Always succeeds there, whether or not the token existed. */
  async endSession(refreshToken: string): Promise<void> {
    await this.sendNoBody('/api/v1/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
  }

  async signup(name: string, email: string, password: string): Promise<AuthResponse> {
    const data = await this.send<AuthResponse>('/api/v1/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: name, name, email, password }),
    });
    if (data.token) {
      this.setToken(data.token);
    }
    return data;
  }

  // Incidents (docs/specs/INCIDENTS.md). `bearer` lets the caller use the emergency token, which is
  // what keeps an SOS from depending on the login being valid.
  async raiseSos(key: string, input: RaiseSosInput, bearer?: string | null): Promise<{ incident: Incident }> {
    const body = await this.send<Incident & { __status?: number }>('/api/v1/sos', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json', 'Idempotency-Key': key }, bearer),
      body: JSON.stringify(input),
    });
    return { incident: body };
  }

  async getIncident(id: string, bearer?: string | null): Promise<Incident> {
    return this.send(`/api/v1/incidents/${encodeURIComponent(id)}`, { headers: this.getHeaders({}, bearer) });
  }

  /**
   * Cancel a press by the key it was made with, for a device that cancelled while offline and cannot know whether its request arrived. If it
   * did, that incident is cancelled; if not, an already-cancelled incident is made under the key, so a late arrival sends nothing.
   */
  async cancelSosByKey(key: string, bearer?: string | null, duress = false): Promise<Incident> {
    return this.send('/api/v1/sos/cancel', {
      method: 'POST',
      headers: this.getHeaders({ 'Idempotency-Key': key, ...(duress ? { 'Content-Type': 'application/json' } : {}) }, bearer),
      ...(duress ? { body: JSON.stringify({ duress: true }) } : {}),
    });
  }

  /** The person's own history (login only). Real incidents unless `mode` is `practice`, which returns rehearsals only. */
  async listIncidents(q: { limit?: number; cursor?: string | null; mode?: 'real' | 'practice' } = {}): Promise<IncidentHistoryPage> {
    const params = new URLSearchParams();
    if (q.limit) params.set('limit', String(q.limit));
    if (q.cursor) params.set('cursor', q.cursor);
    if (q.mode) params.set('mode', q.mode);
    const qs = params.toString();
    return this.send(`/api/v1/incidents${qs ? `?${qs}` : ''}`, { headers: this.getHeaders() });
  }

  /** One incident's timeline, to look at. Viewing is not an export and is not audited. */
  async getIncidentTimeline(id: string): Promise<IncidentTimeline> {
    return this.send(`/api/v1/incidents/${encodeURIComponent(id)}/timeline`, { headers: this.getHeaders() });
  }

  /**
   * The download form of a timeline (JSON). It needs the account password again, checked by the server, and WRITES TO THE AUDIT LOG. A wrong
   * password is a 403, which is not a 401: it never ends the session.
   */
  async exportIncidentTimeline(id: string, password: string): Promise<IncidentTimeline> {
    return this.send(`/api/v1/incidents/${encodeURIComponent(id)}/export`, { method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ format: 'json', password }) });
  }

  /** `duress` is sent only when the person entered their duress code; the request and the answer look like any cancel (docs/specs/DURESS.md). */
  async cancelIncident(id: string, bearer?: string | null, duress = false): Promise<Incident> {
    return this.send(`/api/v1/incidents/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: this.getHeaders(duress ? { 'Content-Type': 'application/json' } : {}, bearer),
      ...(duress ? { body: JSON.stringify({ duress: true }) } : {}),
    });
  }

  /** Tell the server a cancel PIN is set or not (so its SOS countdown is long enough to type it). The PIN never goes. Needs the password again; a 403 changes nothing. */
  async setCancelPinFlag(enabled: boolean, password: string): Promise<void> {
    await this.sendNoBody('/api/v1/settings/cancel-pin', { method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ enabled, password }) });
  }

  async resolveIncident(id: string, bearer?: string | null): Promise<Incident> {
    return this.send(`/api/v1/incidents/${encodeURIComponent(id)}/resolve`, { method: 'POST', headers: this.getHeaders({}, bearer) });
  }

  // Journeys (docs/specs/JOURNEYS.md). Login only: the emergency token cannot touch them.
  async createJourney(input: CreateJourneyInput): Promise<Journey> {
    return this.send('/api/v1/safety-sessions', { method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(input) });
  }

  async getActiveJourney(): Promise<Journey | null> {
    const r = await this.send<{ session: Journey | null }>('/api/v1/safety-sessions/active', { headers: this.getHeaders() });
    return r.session;
  }

  async checkInJourney(id: string, expectedArrivalAt: string): Promise<Journey> {
    return this.send(`/api/v1/safety-sessions/${encodeURIComponent(id)}/check-in`, {
      method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ expectedArrivalAt }),
    });
  }

  async arriveJourney(id: string): Promise<Journey> {
    return this.send(`/api/v1/safety-sessions/${encodeURIComponent(id)}/arrive`, { method: 'POST', headers: this.getHeaders() });
  }

  async cancelJourney(id: string): Promise<Journey> {
    return this.send(`/api/v1/safety-sessions/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: this.getHeaders() });
  }

  async postJourneyLocation(id: string, snapshots: JourneyFix[]): Promise<{ stored: number; duplicates: number; atDestination: boolean; arrived: boolean }> {
    return this.send(`/api/v1/safety-sessions/${encodeURIComponent(id)}/location`, {
      method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ snapshots }),
    });
  }

  // Journey links: who could be looking. The token comes back once, at creation (docs/engineering/WEB.md). Login only.
  async createJourneyLink(journeyId: string, input: CreateJourneyLinkInput = {}): Promise<CreatedJourneyLink> {
    return this.send(`/api/v1/safety-sessions/${encodeURIComponent(journeyId)}/links`, {
      method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(input),
    });
  }

  async listJourneyLinks(journeyId: string): Promise<JourneyLinkInfo[]> {
    return this.send(`/api/v1/safety-sessions/${encodeURIComponent(journeyId)}/links`, { headers: this.getHeaders() });
  }

  async revokeJourneyLink(journeyId: string, linkId: string): Promise<void> {
    await this.sendNoBody(`/api/v1/safety-sessions/${encodeURIComponent(journeyId)}/links/${encodeURIComponent(linkId)}`, { method: 'DELETE', headers: this.getHeaders() });
  }

  // The contact side: a push address, joining as someone's contact, and the device's own report back.
  async registerDevice(input: { platform: 'ios' | 'android'; osVersion: string; pushToken: string }): Promise<{ id: string }> {
    return this.send('/api/v1/devices', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
  }

  async revokeDevice(id: string): Promise<void> {
    await this.sendNoBody(`/api/v1/devices/${encodeURIComponent(id)}`, { method: 'DELETE', headers: this.getHeaders() });
  }

  /** Claim a contact link while signed in; this is what gives a contact a push address. */
  async claimContactInvite(token: string): Promise<{ claimed: boolean }> {
    return this.send(`/api/v1/contacts/invites/${encodeURIComponent(token)}/claim`, { method: 'POST', headers: this.getHeaders() });
  }

  /** The device reports an alert it actually received, or the contact's "I'm responding". */
  async postNotificationReceipt(attemptId: string, kind: 'delivered' | 'acknowledged'): Promise<{ recorded: boolean; incidentId?: string; duress?: boolean }> {
    return this.send(`/api/v1/notifications/${encodeURIComponent(attemptId)}/receipt`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ kind }),
    });
  }

  // Emergency profile sharing (PRO-6). Login only. Each of these is a 404 until the market is switched on: callers treat `status === 404` as "this
  // feature is not available", not as an error to show.
  async getProfileSharing(): Promise<ProfileSharing> {
    return this.send('/api/v1/profile/sharing', { headers: this.getHeaders() });
  }

  /** Replaces the set of fields one contact may read; an empty list means none. */
  async setProfileSharing(contactId: string, fields: ProfileFieldName[]): Promise<ProfileSharing> {
    return this.send(`/api/v1/profile/sharing/${encodeURIComponent(contactId)}`, { method: 'PUT', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ fields }) });
  }

  /** Stop sharing with everyone at once. Nobody is told. */
  async revokeAllProfileSharing(): Promise<void> {
    await this.sendNoBody('/api/v1/profile/sharing', { method: 'DELETE', headers: this.getHeaders() });
  }

  async getProfileAccessLog(): Promise<ProfileAccessLog> {
    return this.send('/api/v1/profile/access', { headers: this.getHeaders() });
  }

  /** A linked contact's read of the owner's shared fields. 404 for every reason it may not answer, including "nothing shared". */
  async getSharedProfile(incidentId: string): Promise<SharedProfile> {
    return this.send(`/api/v1/incidents/${encodeURIComponent(incidentId)}/profile`, { headers: this.getHeaders() });
  }

  async mintEmergencyToken(deviceKey: string): Promise<EmergencyToken> {
    return this.send('/api/v1/emergency-token', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ deviceKey }),
    });
  }

  // Re-confirming who can reach you (PRO-8). Login only.
  async getContactReview(): Promise<ContactReview> {
    return this.send('/api/v1/trusted-contacts/review', { headers: this.getHeaders() });
  }

  /** "This contact is still right." */
  async reconfirmContact(contactId: string): Promise<void> {
    await this.sendNoBody(`/api/v1/trusted-contacts/${encodeURIComponent(contactId)}/reconfirm`, { method: 'POST', headers: this.getHeaders() });
  }

  /** "Everyone is still right." Returns how many were confirmed. */
  async reconfirmAllContacts(): Promise<{ confirmed: number }> {
    return this.send('/api/v1/trusted-contacts/reconfirm', { method: 'POST', headers: this.getHeaders() });
  }

  /** Which features the server has switched on for this install. Public: it works signed out. A failure is for the caller to keep its last answer. */
  async getFeatureConfig(installId: string): Promise<FeatureConfig> {
    return this.send(`/api/v1/config?installId=${encodeURIComponent(installId)}`);
  }

  // Settings
  async getSettings(): Promise<UserSettings> {
    return this.send('/api/v1/settings', { headers: this.getHeaders() });
  }

  async createContactInvite(contactId: string): Promise<ContactInvite> {
    return this.send(`/api/v1/trusted-contacts/${encodeURIComponent(contactId)}/invite`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
  }

  /** "My saved blood type and allergies are still right." Moves their dates; changes no value. */
  async confirmMedical(): Promise<UserSettings> {
    return this.send('/api/v1/settings/medical/confirm', { method: 'POST', headers: this.getHeaders() });
  }

  async updateSettings(settings: UserSettings): Promise<UserSettings> {
    return this.send('/api/v1/settings', {
      method: 'PUT',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      // consentStatus and medicalEnteredAt are read-only and set by the server; never send them back.
      body: JSON.stringify({
        ...settings,
        medicalEnteredAt: undefined,
        trustedContacts: settings.trustedContacts?.map(({ consentStatus: _status, ...contact }) => contact),
      }),
    });
  }

  // Hazard reports
  async getHazardReports(take?: number): Promise<HazardReport[]> {
    const query = take === undefined ? '' : `?take=${take}`;
    return this.send(`/api/v1/hazard-reports${query}`, { headers: this.getHeaders() });
  }

  /** Evidence (PRO-2). The server answers 503 when storage is not set up and 403 when capture is not enabled; both surface as errors here. */
  async createEvidence(input: { startedAt: string; incidentId?: string; country?: string }): Promise<{ id: string; status: string; kind: string }> {
    return this.send('/api/v1/evidence', { method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(input) });
  }
  /** `verified: true` only after the server has read the stored chunk back and checked its hash. */
  async uploadEvidenceChunk(id: string, seq: number, body: { dataBase64: string; sha256: string }): Promise<{ seq: number; sizeBytes: number; sha256: string; verified: boolean }> {
    return this.send(`/api/v1/evidence/${id}/chunks/${seq}`, { method: 'PUT', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  }
  async sealEvidence(id: string, chunkCount: number): Promise<{ id: string; status: 'sealed'; chunkCount: number; verifiedCount: number; missing: number[]; complete: boolean }> {
    return this.send(`/api/v1/evidence/${id}/seal`, { method: 'POST', headers: this.getHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ chunkCount }) });
  }

  /** Reports within a radius of a point, newest first (PREV-2). */
  async getNearbyHazardReports(q: { latitude: number; longitude: number; radiusM?: number; limit?: number; cursor?: string }): Promise<NearbyHazardPage> {
    const params = new URLSearchParams({ lat: String(q.latitude), lng: String(q.longitude) });
    if (q.radiusM !== undefined) params.set('radiusM', String(q.radiusM));
    if (q.limit !== undefined) params.set('limit', String(q.limit));
    if (q.cursor !== undefined) params.set('cursor', q.cursor);
    return this.send(`/api/v1/hazard-reports/nearby?${params.toString()}`, { headers: this.getHeaders() });
  }

  async reportHazard(details: CreateHazardReportInput): Promise<HazardReport> {
    return this.send('/api/v1/hazard-reports', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(details),
    });
  }

  /** Confirm a condition you are standing in front of: the server checks the position is near the place and does not keep it. */
  async confirmHazardReport(id: string, at: { latitude: number; longitude: number }): Promise<HazardReport> {
    return this.send(`/api/v1/hazard-reports/${id}/confirm`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(at),
    });
  }

  /** Flag a report with a reason from a fixed list. Three different people hide it pending review. */
  async flagHazardReport(id: string, reason: HazardFlagReason): Promise<{ flagged: true }> {
    return this.send(`/api/v1/hazard-reports/${id}/flag`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ reason }),
    });
  }

  // AI Services
  async getFakeCallScript(): Promise<FakeCallScript> {
    return this.send('/api/v1/ai/fake-call-script', { headers: this.getHeaders() });
  }

  async getSelfDefenseTips(): Promise<string[]> {
    return this.send('/api/v1/ai/self-defense-tips', { headers: this.getHeaders() });
  }

  async safetyChat(message: string, history: Array<{ role: string; parts: Array<{ text: string }> }> = []): Promise<{ response: string }> {
    return this.send('/api/v1/ai/safety-chat', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message, history }),
    });
  }
}
