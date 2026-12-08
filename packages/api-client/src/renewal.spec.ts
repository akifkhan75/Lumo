import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './index';

/** Silent renewal of an expired login (KI-4, docs/specs/SESSIONS.md). */
const baseUrl = 'http://localhost:3005';
const ok = (body: unknown = { ok: true }) => ({ ok: true, status: 200, json: () => Promise.resolve(body) });
const unauthorised = () => ({ ok: false, status: 401, json: () => Promise.resolve({ message: 'Unauthorized' }) });
const authOf = (call: unknown[]) => ((call[1] as RequestInit).headers as Record<string, string>).Authorization;

describe('a 401 on the login token', () => {
  let client: ApiClient;
  beforeEach(() => { client = new ApiClient(baseUrl, 'old-token'); vi.restoreAllMocks(); });

  it('renews the login once and retries the SAME request with the new token', async () => {
    const refresher = vi.fn().mockImplementation(async () => { client.setToken('new-token'); return 'new-token'; });
    client.setRefresher(refresher);
    global.fetch = vi.fn().mockResolvedValueOnce(unauthorised()).mockResolvedValueOnce(ok({ personalInfo: {} })) as never;
    await client.getSettings();
    expect(refresher).toHaveBeenCalledTimes(1);
    const calls = (global.fetch as any).mock.calls;
    expect(calls.map(authOf)).toEqual(['Bearer old-token', 'Bearer new-token']);
    expect(calls[1][0]).toBe(calls[0][0]); // the same request
  });

  it('shares ONE renewal between requests that fail together', async () => {
    let release!: (t: string) => void;
    const refresher = vi.fn().mockImplementation(() => new Promise<string>(r => { release = t => { client.setToken(t); r(t); }; }));
    client.setRefresher(refresher);
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: RequestInit) => ((init.headers as Record<string, string>).Authorization === 'Bearer new-token' ? ok({}) : unauthorised())) as never;
    const both = Promise.all([client.getSettings(), client.getActiveJourney()]);
    await new Promise(r => setTimeout(r, 10));
    release('new-token');
    await both;
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('a request that was still in flight with the token that was just replaced is retried with the new one, without another renewal', async () => {
    const refresher = vi.fn();
    client.setRefresher(refresher);
    client.setToken('newer-token'); // another request already renewed it
    // this request was built earlier, with 'old-token'
    global.fetch = vi.fn().mockResolvedValueOnce(unauthorised()).mockResolvedValueOnce(ok({})) as never;
    (client as any).token = 'newer-token'; (client as any).superseded = ['old-token'];
    const result = (client as any).send('/api/v1/settings', { headers: { Authorization: 'Bearer old-token' } });
    await result;
    expect(refresher).not.toHaveBeenCalled();
    expect((global.fetch as any).mock.calls.map(authOf)).toEqual(['Bearer old-token', 'Bearer newer-token']);
  });

  it('when the session has really ended (the renewal says null) it is the original 401, so the app signs out', async () => {
    client.setRefresher(vi.fn().mockResolvedValue(null));
    global.fetch = vi.fn().mockResolvedValue(unauthorised()) as never;
    await expect(client.getSettings()).rejects.toMatchObject({ kind: 'http', status: 401, isUnauthorized: true });
    expect((global.fetch as any).mock.calls).toHaveLength(1); // no retry without a new token
  });

  it('when the renewal cannot reach the server, it is a NETWORK error and never a 401: being offline is not being signed out', async () => {
    client.setRefresher(vi.fn().mockRejectedValue(new ApiError('Network request failed', 'network')));
    global.fetch = vi.fn().mockResolvedValue(unauthorised()) as never;
    const err = await client.getSettings().catch(e => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ kind: 'network' });
    expect(err.isUnauthorized).toBe(false);
  });

  it('retries only once: a second 401 is returned as the 401 it is, not renewed again', async () => {
    const refresher = vi.fn().mockImplementation(async () => { client.setToken('new-token'); return 'new-token'; });
    client.setRefresher(refresher);
    global.fetch = vi.fn().mockResolvedValue(unauthorised()) as never;
    await expect(client.getSettings()).rejects.toMatchObject({ status: 401 });
    expect(refresher).toHaveBeenCalledTimes(1);
    expect((global.fetch as any).mock.calls).toHaveLength(2);
  });

  it('never renews for the emergency token or a request with no token: that 401 is the answer', async () => {
    const refresher = vi.fn();
    client.setRefresher(refresher);
    global.fetch = vi.fn().mockResolvedValue(unauthorised()) as never;
    await expect(client.cancelIncident('i1', 'emergency-token')).rejects.toMatchObject({ status: 401 });
    await expect(new ApiClient(baseUrl).getSettings()).rejects.toMatchObject({ status: 401 });
    const anon = new ApiClient(baseUrl); anon.setRefresher(refresher);
    await expect(anon.login('a@b.c', 'wrong-password')).rejects.toMatchObject({ status: 401 });
    expect(refresher).not.toHaveBeenCalled();
  });

  it('without a refresher a 401 behaves exactly as it did before', async () => {
    global.fetch = vi.fn().mockResolvedValue(unauthorised()) as never;
    await expect(client.getSettings()).rejects.toMatchObject({ isUnauthorized: true });
  });

  it('works for the 204 endpoints too', async () => {
    client.setRefresher(vi.fn().mockImplementation(async () => { client.setToken('new-token'); return 'new-token'; }));
    global.fetch = vi.fn().mockResolvedValueOnce(unauthorised()).mockResolvedValueOnce({ ok: true, status: 204, json: () => Promise.reject(new Error('no body')) }) as never;
    await client.revokeAllProfileSharing();
    expect((global.fetch as any).mock.calls.map(authOf)).toEqual(['Bearer old-token', 'Bearer new-token']);
  });
});

describe('the session calls', () => {
  it('refresh sends only the refresh token, with no login token, and ending a session does too', async () => {
    const c = new ApiClient(baseUrl, 'a-login-token');
    global.fetch = vi.fn().mockResolvedValue(ok({ token: 't', refreshToken: 'r' })) as never;
    expect(await c.refreshSession('rt-123')).toEqual({ token: 't', refreshToken: 'r' });
    await c.endSession('rt-123').catch(() => undefined);
    for (const call of (global.fetch as any).mock.calls) {
      expect((call[1] as RequestInit).headers).not.toHaveProperty('Authorization');
      expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ refreshToken: 'rt-123' });
    }
  });
});
