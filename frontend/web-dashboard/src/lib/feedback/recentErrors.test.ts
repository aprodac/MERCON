import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, CanceledError } from 'axios';
import { recentErrors, rememberError, rememberRequestError } from './recentErrors';

const store = new Map<string, string>();
vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
vi.stubGlobal('window', { location: { pathname: '/trips' } });

const failed = (url: string, status: number) =>
  Object.assign(new AxiosError('Request failed'), {
    config: { url, method: 'get' },
    response: { status, data: { error: { message: 'No' } }, headers: { 'x-request-id': 'r1' } },
  }) as AxiosError<{ error?: { message?: string } }>;

describe('recentErrors', () => {
  beforeEach(() => { store.clear(); vi.useRealTimers(); });

  it('keeps the request without its query, with status and reference', () => {
    rememberRequestError(failed('/trips?search=secret', 500));
    expect(recentErrors()).toMatchObject([{ request: 'GET /trips', status: 500, ref: 'r1', route: '/trips', message: 'No' }]);
    expect(JSON.stringify(recentErrors())).not.toContain('secret');
  });

  it('skips cancelled calls, sign-outs and its own calls', () => {
    rememberRequestError(new CanceledError('left the page'));
    rememberRequestError(failed('/trips', 401));
    for (const url of ['/feedback', '/feedback/1/messages', '/client-errors', '/auth/me']) rememberRequestError(failed(url, 500));
    expect(recentErrors()).toEqual([]);
  });

  it('counts a repeating failure once, keeps ten, drops old ones', () => {
    rememberError({ message: 'same' });
    rememberError({ message: 'same' });
    expect(recentErrors()).toHaveLength(1);
    for (let i = 0; i < 15; i++) rememberError({ message: `e${i}` });
    expect(recentErrors()).toHaveLength(10);
    expect(recentErrors()[0].message).toBe('e14');
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000 });
    expect(recentErrors()).toEqual([]);
  });

  it('survives unreadable storage', () => {
    store.set('mercon_recent_errors', '{oops');
    expect(recentErrors()).toEqual([]);
    rememberError({ message: 'after' });
    expect(recentErrors()).toHaveLength(1);
  });
});
