import { NativeModules } from 'react-native';
import { UserSettings, HazardReport, HazardFlagReason, NearbyHazardPage, CreateHazardReportInput, FakeCallScript, PersonalInfo, Incident, RaiseSosInput, CreateJourneyInput, JourneyFix, CreateJourneyLinkInput, ProfileFieldName } from '@lumo/types';
import { ApiClient, ApiError, type SessionRefresher } from '@lumo/api-client';
import * as tokenStorage from './tokenStorage';
import { agreedForCache } from './offlineText';

const DEFAULT_API_PORT = '3005';

// KI-1: the base URL used to be a hardcoded LAN address, so the app only
// worked on one developer's network and a release build pointed at a private
// IP. It is configuration now.
const resolveApiBaseUrl = (): string => {
    const explicit = process.env.EXPO_PUBLIC_API_URL;
    if (explicit) return explicit.replace(/\/+$/, '');

    const port = process.env.EXPO_PUBLIC_API_PORT || DEFAULT_API_PORT;

    // Development fallback: talk to whichever machine is serving the JS bundle.
    // A physical device cannot reach "localhost", and asking every developer to
    // edit a constant is how the hardcoded IP got committed in the first place.
    const sourceCode: any = NativeModules.SourceCode;
    const scriptURL: string | undefined =
        sourceCode?.getConstants?.().scriptURL ?? sourceCode?.scriptURL;
    const bundlerHost = scriptURL?.match(/^https?:\/\/([^/:]+)/)?.[1];
    if (bundlerHost) return `http://${bundlerHost}:${port}`;

    if (typeof __DEV__ !== 'undefined' && !__DEV__) {
        // A release build with no API URL configured cannot reach the backend
        // at all. Say so loudly rather than failing one request at a time.
        console.error(
            '[Lumo] EXPO_PUBLIC_API_URL is not set. This build cannot reach the Lumo API.'
        );
    }
    return `http://localhost:${port}`;
};

export const API_BASE_URL = resolveApiBaseUrl();

const apiClient = new ApiClient(API_BASE_URL);

let currentToken: string | null = null;

export const setAuthToken = (token: string | null) => {
    currentToken = token;
    apiClient.setToken(token);
};

export const getAuthToken = () => currentToken;

/**
 * Renew an expired login (KI-4, docs/specs/SESSIONS.md). The new refresh token is SAVED before the new access token is used, so a phone killed halfway still holds a
 * token the server will accept. Returns null only when the server has said the session is over (the refresh token is unknown, used, revoked or expired): then it is
 * forgotten and the 401 stands, which signs the person out. If the server could not be reached it THROWS, so being offline is never mistaken for being signed out.
 */
export const renewLogin: SessionRefresher = async () => {
    const refreshToken = await tokenStorage.loadRefreshToken();
    if (!refreshToken) return null;
    try {
        const next = await apiClient.refreshSession(refreshToken);
        await tokenStorage.saveRefreshToken(next.refreshToken);
        await tokenStorage.saveToken(next.token);
        setAuthToken(next.token);
        return next.token;
    } catch (e) {
        if (e instanceof ApiError && e.kind === 'http' && (e.status === 401 || e.status === 403)) {
            await tokenStorage.clearRefreshToken();
            return null;
        }
        throw e;
    }
};
apiClient.setRefresher(renewLogin);

/**
 * Bring back the session from the previous launch, if there was one. Resolves
 * false on no session, on a storage fault and on a stalled read alike: all of
 * them mean "signed out", and none of them may throw.
 *
 * Restoring does not prove the token is still valid. The first authenticated
 * request does that, and only a 401 from it ends the session (see App.tsx).
 */
export const restoreSession = async (): Promise<boolean> => {
    const stored = await tokenStorage.loadToken();
    if (stored) {
        setAuthToken(stored);
        return true;
    }
    // No access token (it was lost or never saved) but a refresh token remains: that is still a signed-in person. Renew now; offline, they are treated as signed out.
    try { return (await renewLogin()) !== null; } catch { return false; }
};

/**
 * End the session: the in-memory token first (so no further request carries
 * it), then the stored copy. Logout used to do neither.
 */
export const signOut = async (): Promise<void> => {
    // Stop this phone receiving the account's contacts' alerts: revoke its push registration. The in-memory login is
    // cleared FIRST and synchronously (no further request may carry it), so the revoke uses a copy of it, is bounded to
    // two seconds, and can never hold up or fail a logout.
    const jwt = currentToken;
    setAuthToken(null); // synchronously, before anything is awaited: no further request may carry it
    const refreshToken = await tokenStorage.loadRefreshToken();
    // End the login on the server too (so a copied refresh token is dead), bounded like the push revoke, and never able to hold up or fail a logout.
    if (refreshToken) {
        try { await Promise.race([new ApiClient(API_BASE_URL).endSession(refreshToken), new Promise(resolve => setTimeout(resolve, 2000))]); } catch { /* best effort: it also expires */ }
    }
    try {
        const id = await tokenStorage.loadPushDeviceId();
        if (id && jwt) {
            await Promise.race([
                new ApiClient(API_BASE_URL, jwt).revokeDevice(id).then(() => tokenStorage.clearPushDeviceId()),
                new Promise(resolve => setTimeout(resolve, 2000)),
            ]);
        }
    } catch { /* best effort: the server also drops a token the push service reports dead */ }
    // The emergency token is revoked on the server by logging out elsewhere; here it simply stops being kept.
    await tokenStorage.clearEmergencyToken();
    await tokenStorage.clearActiveSos();
    await tokenStorage.clearOfflineContacts(); // someone else's contacts must not stay on a phone after they sign out
    await tokenStorage.clearRefreshToken();
    await tokenStorage.clearToken();
};

// Journeys (docs/specs/JOURNEYS.md).
export const createJourney = (input: CreateJourneyInput) => apiClient.createJourney(input);
export const getActiveJourney = () => apiClient.getActiveJourney();
export const checkInJourney = (id: string, expectedArrivalAt: string) => apiClient.checkInJourney(id, expectedArrivalAt);
export const arriveJourney = (id: string) => apiClient.arriveJourney(id);
export const cancelJourney = (id: string) => apiClient.cancelJourney(id);
export const createJourneyLink = (journeyId: string, input?: CreateJourneyLinkInput) => apiClient.createJourneyLink(journeyId, input);
export const listJourneyLinks = (journeyId: string) => apiClient.listJourneyLinks(journeyId);
export const revokeJourneyLink = (journeyId: string, linkId: string) => apiClient.revokeJourneyLink(journeyId, linkId);
export const postJourneyLocation = (id: string, snapshots: JourneyFix[]) => apiClient.postJourneyLocation(id, snapshots);
// The contact side (docs/specs/NOTIFICATIONS.md): a push address, joining as someone's contact, and the phone's own report back.
export const registerPushDevice = async (input: { platform: 'ios' | 'android'; osVersion: string; pushToken: string }): Promise<string> => {
    const { id } = await apiClient.registerDevice(input);
    await tokenStorage.savePushDeviceId(id);
    return id;
};
export const loadPushDeviceId = tokenStorage.loadPushDeviceId;
export const forgetPushDevice = tokenStorage.clearPushDeviceId;
export const revokePushDevice = async (): Promise<void> => {
    const id = await tokenStorage.loadPushDeviceId();
    if (!id) return;
    await apiClient.revokeDevice(id);
    await tokenStorage.clearPushDeviceId();
};
export const claimContactInvite = (token: string) => apiClient.claimContactInvite(token);
export const postNotificationReceipt = (attemptId: string, kind: 'delivered' | 'acknowledged') => apiClient.postNotificationReceipt(attemptId, kind);

// Emergency profile sharing (PRO-6). Each rejects with a 404 ApiError while the market is off.
export const getProfileSharing = () => apiClient.getProfileSharing();
export const setProfileSharing = (contactId: string, fields: ProfileFieldName[]) => apiClient.setProfileSharing(contactId, fields);
export const revokeAllProfileSharing = () => apiClient.revokeAllProfileSharing();
export const getProfileAccessLog = () => apiClient.getProfileAccessLog();
export const getSharedProfile = (incidentId: string) => apiClient.getSharedProfile(incidentId);

// Incidents (docs/specs/INCIDENTS.md). The emergency token is tried FIRST for raising an SOS, so it never
// depends on the login being valid; reading falls back the other way to get contact names when a login exists.
export interface SosCredential { bearer: string | null; }

export const mintEmergencyToken = async (): Promise<boolean> => {
    try {
        const deviceKey = await tokenStorage.loadOrCreateDeviceKey();
        const minted = await apiClient.mintEmergencyToken(deviceKey);
        await tokenStorage.saveEmergencyToken(minted);
        return true;
    } catch {
        // Not fatal and not loud: the existing token (if any) keeps working until it expires.
        return false;
    }
};

export const clearEmergencyCredentials = async (): Promise<void> => { await tokenStorage.clearEmergencyToken(); };

const withCredentials = async <T>(call: (bearer: string | null | undefined) => Promise<T>): Promise<T> => {
    const stored = await tokenStorage.loadEmergencyToken();
    const emergency = stored && new Date(stored.expiresAt).getTime() > Date.now() ? stored.token : null;
    if (emergency) {
        try {
            return await call(emergency);
        } catch (e) {
            // A rejected emergency token falls back to the login; any other failure is the caller's to see.
            if (!(e instanceof Error && (e as { status?: number }).status === 401)) throw e;
        }
    }
    return call(undefined); // the stored login, if any
};

export const raiseSos = (key: string, input: RaiseSosInput): Promise<Incident> =>
    withCredentials(b => apiClient.raiseSos(key, input, b)).then(r => r.incident);
export const getIncident = (id: string): Promise<Incident> => withCredentials(b => apiClient.getIncident(id, b === undefined ? undefined : b));
export const listIncidents = (q?: { limit?: number; cursor?: string | null; mode?: 'real' | 'practice' }) => apiClient.listIncidents(q);
export const getIncidentTimeline = (id: string) => apiClient.getIncidentTimeline(id);
export const exportIncidentTimeline = (id: string, password: string) => apiClient.exportIncidentTimeline(id, password);
export const cancelSosByKey = (key: string, duress = false): Promise<Incident> => withCredentials(b => apiClient.cancelSosByKey(key, b, duress));
export const cancelIncident = (id: string, duress = false): Promise<Incident> => withCredentials(b => apiClient.cancelIncident(id, b, duress));
export const setCancelPinFlag = (enabled: boolean, password: string): Promise<void> => apiClient.setCancelPinFlag(enabled, password);
export const resolveIncident = (id: string): Promise<Incident> => withCredentials(b => apiClient.resolveIncident(id, b));
export const loadActiveSos = tokenStorage.loadActiveSos;
export const loadOfflineContacts = tokenStorage.loadOfflineContacts;
export const saveActiveSos = tokenStorage.saveActiveSos;
export const clearActiveSos = tokenStorage.clearActiveSos;

// Auth
export const login = async (email: string, password: string): Promise<{user: PersonalInfo; token: string}> => {
    const response = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
    });
    if (!response.ok) throw new Error('HTTP error');
    const data = await response.json();
    if (data.token) {
        // The refresh token first: the access token alone would be signed out within the hour.
        if (data.refreshToken) await tokenStorage.saveRefreshToken(data.refreshToken);
        setAuthToken(data.token);
        await tokenStorage.saveToken(data.token);
    }
    return data;
};

export const signup = async (name: string, email: string, password: string): Promise<{user: PersonalInfo; token: string}> => {
    const response = await fetch(`${API_BASE_URL}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: name, name, email, password }),
    });
    if (!response.ok) throw new Error('HTTP error');
    const data = await response.json();
    if (data.token) {
        // The refresh token first: the access token alone would be signed out within the hour.
        if (data.refreshToken) await tokenStorage.saveRefreshToken(data.refreshToken);
        setAuthToken(data.token);
        await tokenStorage.saveToken(data.token);
    }
    return data;
};

// Settings
/** Keep the offline copy of the agreed contacts in step with what the server says. Best effort: it can never fail or slow settings. */
const rememberContacts = (s: UserSettings) => { tokenStorage.saveOfflineContacts(agreedForCache(s.trustedContacts)).catch(() => undefined); };

export const getSettings = async (): Promise<UserSettings> => {
    const settings = await apiClient.getSettings();
    rememberContacts(settings);
    return settings;
};

/** A link for the contact to open. Lumo sends nothing; the caller passes it on. */
export const createContactInvite = async (contactId: string): Promise<{ url: string; expiresAt: string }> => {
    const { path, expiresAt } = await apiClient.createContactInvite(contactId);
    return { url: `${API_BASE_URL}${path}`, expiresAt };
};

export const getContactReview = () => apiClient.getContactReview();
export const reconfirmContact = (id: string) => apiClient.reconfirmContact(id);
export const reconfirmAllContacts = () => apiClient.reconfirmAllContacts();

export const getFeatureConfig = async () => apiClient.getFeatureConfig(await tokenStorage.loadOrCreateDeviceKey());

export const confirmMedical = (): Promise<UserSettings> => apiClient.confirmMedical();

export const updateSettings = async (settings: UserSettings): Promise<UserSettings> => {
    const saved = await apiClient.updateSettings(settings);
    rememberContacts(saved);
    return saved;
};

// Hazard reports
export const getHazardReports = async (take?: number): Promise<HazardReport[]> => {
    return apiClient.getHazardReports(take);
};

export const getNearbyHazardReports = async (q: { latitude: number; longitude: number; radiusM?: number; limit?: number; cursor?: string }): Promise<NearbyHazardPage> => {
    return apiClient.getNearbyHazardReports(q);
};

export const flagHazardReport = async (id: string, reason: HazardFlagReason): Promise<{ flagged: true }> => {
    return apiClient.flagHazardReport(id, reason);
};

export const reportHazard = async (details: CreateHazardReportInput): Promise<HazardReport> => {
    return apiClient.reportHazard(details);
};

export const confirmHazardReport = async (id: string, at: { latitude: number; longitude: number }): Promise<HazardReport> => {
    return apiClient.confirmHazardReport(id, at);
};

// AI Services
export const getFakeCallScript = async (): Promise<FakeCallScript> => {
    return apiClient.getFakeCallScript();
};

export const getSelfDefenseTips = async (): Promise<string[]> => {
    return apiClient.getSelfDefenseTips();
};

export const safetyChat = async (message: string, history?: any[]): Promise<{ response: string }> => {
    return apiClient.safetyChat(message, history);
};



export const createEvidence = (input: { startedAt: string; incidentId?: string; country?: string }) => apiClient.createEvidence(input);
export const uploadEvidenceChunk = (id: string, seq: number, body: { dataBase64: string; sha256: string }) => apiClient.uploadEvidenceChunk(id, seq, body);
export const sealEvidence = (id: string, chunkCount: number) => apiClient.sealEvidence(id, chunkCount);
