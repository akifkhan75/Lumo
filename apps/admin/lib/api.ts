import 'server-only';

/** The Lumo API, from the operator console's server only. The browser never calls it; the operator token lives in an httpOnly cookie and is attached here. */
const base = () => process.env.LUMO_API_URL ?? 'http://localhost:3005';

export interface Me {
  id: string;
  email: string;
  role: 'viewer' | 'reviewer' | 'operator' | 'owner';
}
export interface QueueItem {
  id: string;
  type: string;
  near: { latitude: number; longitude: number };
  reportedDaysAgo: number;
  confirmations: number;
  flagsByReason: Record<string, number>;
  flaggers: { flaggers: number; accountsCreatedWithin24h: number; flaggedWithin1h: number; looksCoordinated: boolean };
}
export interface Digest {
  waiting: number;
  oldestHours: number | null;
  overdue: number;
  maxAgeHours: number;
  coordinatedLooking: number;
  status: 'empty' | 'ok' | 'overdue';
}

export type Result<T> = { kind: 'ok'; data: T } | { kind: 'unauthorized' } | { kind: 'forbidden' } | { kind: 'unavailable' };

async function call<T>(path: string, init: RequestInit, token: string | undefined): Promise<Result<T>> {
  try {
    const res = await fetch(`${base()}${path}`, {
      ...init,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (res.status === 401) return { kind: 'unauthorized' };
    if (res.status === 403) return { kind: 'forbidden' };
    if (!res.ok) return { kind: 'unavailable' };
    return { kind: 'ok', data: (res.status === 204 ? undefined : await res.json()) as T };
  } catch {
    return { kind: 'unavailable' };
  }
}

export async function login(email: string, password: string, totp: string): Promise<{ token: string; role: Me['role']; email: string } | null> {
  const r = await call<{ token: string; role: Me['role']; email: string }>('/api/v1/admin/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, totp }) }, undefined);
  return r.kind === 'ok' ? r.data : null;
}
export const getMe = (token: string) => call<Me>('/api/v1/admin/me', { method: 'GET' }, token);
export const getQueue = (token: string) => call<QueueItem[]>('/api/v1/admin/hazard-review/queue', { method: 'GET' }, token);
export const getDigest = (token: string) => call<Digest>('/api/v1/admin/hazard-review/digest', { method: 'GET' }, token);
export const decideReport = (token: string, id: string, decision: 'restore' | 'remove', note: string) =>
  call<unknown>(`/api/v1/admin/hazard-review/${encodeURIComponent(id)}/${decision}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) }, token);
