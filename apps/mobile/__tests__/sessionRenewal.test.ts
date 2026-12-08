import * as SecureStore from 'expo-secure-store';
import * as apiService from '../services/apiService';

/** Staying signed in past the access token's hour (KI-4, docs/specs/SESSIONS.md). */
const mockStore = (SecureStore as any).__store as Map<string, string>;
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
const authOf = (call: unknown[]) => ((call[1] as RequestInit | undefined)?.headers as Record<string, string> | undefined)?.Authorization;

beforeEach(() => { mockStore.clear(); apiService.setAuthToken(null); jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe('signing in keeps both tokens', () => {
  it('login and signup save the refresh token as well as the access token', async () => {
    global.fetch = jest.fn().mockResolvedValue(json(200, { user: {}, token: 'jwt-1', refreshToken: 'rt-1' })) as any;
    await apiService.login('a@b.co', 'pw');
    expect(mockStore.get('lumo.auth.token')).toBe('jwt-1');
    expect(mockStore.get('lumo.auth.refresh')).toBe('rt-1');
    mockStore.clear();
    await apiService.signup('A', 'a@b.co', 'pw');
    expect(mockStore.get('lumo.auth.refresh')).toBe('rt-1');
  });

  it('an old server that returns no refresh token still signs the person in', async () => {
    global.fetch = jest.fn().mockResolvedValue(json(200, { user: {}, token: 'jwt-old' })) as any;
    await apiService.login('a@b.co', 'pw');
    expect(mockStore.has('lumo.auth.refresh')).toBe(false);
    expect(apiService.getAuthToken()).toBe('jwt-old');
  });
});

describe('an expired access token', () => {
  beforeEach(() => { mockStore.set('lumo.auth.token', 'jwt-expired'); mockStore.set('lumo.auth.refresh', 'rt-1'); apiService.setAuthToken('jwt-expired'); });

  it('is renewed silently: the request is retried with the new token, and both tokens are saved', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(json(401, { message: 'Unauthorized' }))                              // GET /settings with the expired token
      .mockResolvedValueOnce(json(200, { token: 'jwt-new', refreshToken: 'rt-2' }))              // POST /auth/refresh
      .mockResolvedValueOnce(json(200, { personalInfo: { fullName: 'S' }, trustedContacts: [], security: {} })); // the retry
    global.fetch = fetchMock as any;
    const s = await apiService.getSettings();
    expect(s.personalInfo.fullName).toBe('S');
    expect(fetchMock.mock.calls.map(c => String(c[0]).replace(/^https?:\/\/[^/]+/, ''))).toEqual(['/api/v1/settings', '/api/v1/auth/refresh', '/api/v1/settings']);
    expect(authOf(fetchMock.mock.calls[0])).toBe('Bearer jwt-expired');
    expect(authOf(fetchMock.mock.calls[1])).toBeUndefined(); // the refresh carries no login token
    expect(JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string)).toEqual({ refreshToken: 'rt-1' });
    expect(authOf(fetchMock.mock.calls[2])).toBe('Bearer jwt-new');
    expect(mockStore.get('lumo.auth.token')).toBe('jwt-new');
    expect(mockStore.get('lumo.auth.refresh')).toBe('rt-2'); // the used one is gone, the new one is kept
    expect(apiService.getAuthToken()).toBe('jwt-new');
  });

  it('when the server says the session is over, the refresh token is forgotten and the 401 stands (so the app signs out)', async () => {
    global.fetch = jest.fn().mockResolvedValue(json(401, { message: 'Your session has ended. Sign in again.' })) as any;
    await expect(apiService.getSettings()).rejects.toMatchObject({ status: 401, isUnauthorized: true });
    expect(mockStore.has('lumo.auth.refresh')).toBe(false);
  });

  it('with NO connection the person stays signed in: a network error, the refresh token kept, never a 401', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(json(401, { message: 'Unauthorized' }))
      .mockRejectedValue(new Error('Network request failed')) as any;
    const err = await apiService.getSettings().catch(e => e);
    expect(err).toMatchObject({ kind: 'network' });
    expect(err.isUnauthorized).toBe(false);
    expect(mockStore.get('lumo.auth.refresh')).toBe('rt-1');
    expect(apiService.getAuthToken()).toBe('jwt-expired'); // still the session; the next request tries again
  });

  it('with no refresh token it behaves exactly as before: the 401 ends the session', async () => {
    mockStore.delete('lumo.auth.refresh');
    global.fetch = jest.fn().mockResolvedValue(json(401, {})) as any;
    await expect(apiService.getSettings()).rejects.toMatchObject({ isUnauthorized: true });
    expect((global.fetch as any).mock.calls).toHaveLength(1);
  });

  it('two requests that fail together cause ONE refresh', async () => {
    const fetchMock = jest.fn().mockImplementation(async (url: string, init: RequestInit) => {
      if (String(url).endsWith('/auth/refresh')) return json(200, { token: 'jwt-new', refreshToken: 'rt-2' });
      return (init.headers as Record<string, string>).Authorization === 'Bearer jwt-new' ? json(200, { personalInfo: {}, trustedContacts: [], security: {} }) : json(401, {});
    });
    global.fetch = fetchMock as any;
    await Promise.all([apiService.getSettings(), apiService.getSettings()]);
    expect(fetchMock.mock.calls.filter(c => String(c[0]).endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('the emergency screen never waits on a renewal: an SOS uses the emergency token, and a rejected one does not trigger one', async () => {
    mockStore.set('lumo.emergency.token', JSON.stringify({ id: 'e1', token: 'em-tok', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }));
    const fetchMock = jest.fn().mockResolvedValue(json(401, { message: 'Unauthorized' }));
    global.fetch = fetchMock as any;
    await apiService.cancelIncident('inc-1').catch(() => undefined);
    expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/auth/refresh') && authOf(c) === 'Bearer em-tok')).toBe(false);
  });
});

describe('restoring the session on launch', () => {
  it('a refresh token alone is still a signed-in person: it is renewed at once', async () => {
    mockStore.set('lumo.auth.refresh', 'rt-1');
    global.fetch = jest.fn().mockResolvedValue(json(200, { token: 'jwt-new', refreshToken: 'rt-2' })) as any;
    await expect(apiService.restoreSession()).resolves.toBe(true);
    expect(apiService.getAuthToken()).toBe('jwt-new');
  });
  it('...and if the server says it is over, or cannot be reached, the person is treated as signed out', async () => {
    mockStore.set('lumo.auth.refresh', 'rt-1');
    global.fetch = jest.fn().mockResolvedValue(json(401, {})) as any;
    await expect(apiService.restoreSession()).resolves.toBe(false);
    mockStore.set('lumo.auth.refresh', 'rt-1');
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as any;
    await expect(apiService.restoreSession()).resolves.toBe(false);
  });
});

describe('signing out', () => {
  it('ends the login on the server with the refresh token, clears both tokens, and cannot be held up by the server', async () => {
    mockStore.set('lumo.auth.token', 'jwt-1'); mockStore.set('lumo.auth.refresh', 'rt-1'); apiService.setAuthToken('jwt-1');
    const fetchMock = jest.fn().mockImplementation(() => new Promise(() => undefined)); // never answers
    global.fetch = fetchMock as any;
    jest.useFakeTimers();
    const done = apiService.signOut();
    await jest.advanceTimersByTimeAsync(2500);
    await done;
    jest.useRealTimers();
    expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/auth/logout') && JSON.parse((c[1] as RequestInit).body as string).refreshToken === 'rt-1')).toBe(true);
    expect(mockStore.has('lumo.auth.token')).toBe(false);
    expect(mockStore.has('lumo.auth.refresh')).toBe(false);
    expect(apiService.getAuthToken()).toBeNull();
  });
});
