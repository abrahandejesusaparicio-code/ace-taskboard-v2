// How a sync run talks to Moodle: a few calls at a time, each one once, with patience for
// a flaky network and none for an expired session.

import type { Caller, Params } from "../sorter/moodleSource.ts";

/** The session is gone: retrying can't help, connecting again can. */
export class MoodleAuthError extends Error {}

const AUTH = /caducó|no está conectado|No hay sesión|invalidtoken/i;
/** Moodle answered and said no: asking again gives the same answer. */
const FINAL = /^[a-z0-9_]+: /;

/** Moodle answered no. Anything else that fails is the connection, and then nobody knows what Moodle did. */
export const isRefusal = (e: unknown) => FINAL.test(e instanceof Error ? e.message : String(e));

export const isAuthError = (e: unknown) => e instanceof MoodleAuthError || AUTH.test(e instanceof Error ? e.message : String(e));

export function limiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((go) => waiting.push(go));
    active++;
    try {
      return await job();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface RunOptions {
  parallel?: number;
  retries?: number;
  /** First wait before retrying; doubles each time. */
  backoff?: number;
  /** For tests. */
  wait?: (ms: number) => Promise<unknown>;
}

/**
 * Wraps a transport for one sync run. Identical calls share one request, which is what
 * lets the board and the gradebook be one sync instead of two asking for the same things.
 */
export function runner(send: Caller, { parallel = 6, retries = 2, backoff = 600, wait = sleep }: RunOptions = {}): Caller & { calls: () => number } {
  const slot = limiter(parallel);
  const seen = new Map<string, Promise<unknown>>();
  let expired: MoodleAuthError | null = null;
  let calls = 0;

  const attempt = async (fn: string, params: Params): Promise<unknown> => {
    for (let k = 0; ; k++) {
      if (expired) throw expired;
      try {
        calls++;
        return await send(fn, params);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (isAuthError(e)) throw (expired = new MoodleAuthError(message));
        if (FINAL.test(message) || k >= retries) throw e;
        await wait(backoff * 2 ** k);
      }
    }
  };

  const call = ((fn: string, params: Params = {}) => {
    const key = `${fn} ${JSON.stringify(params)}`;
    const hit = seen.get(key);
    if (hit) return hit;
    const p = slot(() => attempt(fn, params));
    seen.set(key, p);
    p.catch(() => seen.delete(key));
    return p;
  }) as Caller;
  return Object.assign(call, { calls: () => calls });
}
