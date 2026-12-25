/** How often one visitor, and everyone together, may start a check. Server only. */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';

export type Taken = { ok: true } | { ok: false; retryAfterMs: number };
export interface Store {
  /** Secret mixed into visitor hashes, so a stored hash cannot be turned back into an address by trying them all. */
  readonly salt: string;
  /** Counts one use of `key`, or refuses when `limit` uses already happened in the last `windowMs`. Refusals are not counted. */
  take(key: string, limit: number, windowMs: number, now: number): Promise<Taken>;
}

/**
 * For development, and a weak fallback online. Each serverless instance has its own memory and loses it when it stops,
 * so online the real limits can be several times higher than stated. Connect the shared store below for true limits.
 */
export function memoryStore(): Store {
  const uses = new Map<string, { times: number[]; until: number }>();
  return { salt: randomBytes(32).toString('hex'), async take(key, limit, windowMs, now) {
    for (const [k, u] of uses) if (u.until <= now) uses.delete(k);
    const times = (uses.get(key)?.times ?? []).filter(t => t > now - windowMs);
    if (times.length >= limit) return { ok: false, retryAfterMs: times[times.length - limit]! + windowMs - now };
    uses.set(key, { times: [...times, now], until: now + windowMs });
    return { ok: true };
  } };
}

/** Upstash Redis over plain HTTPS. One sorted set of times for each key, changed in one atomic transaction. */
export function redisStore(url: string, token: string): Store {
  const run = async (commands: (string | number)[][]): Promise<unknown[]> => {
    const r = await fetch(url.replace(/\/+$/, '') + '/multi-exec', { method: 'POST', signal: AbortSignal.timeout(4000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(commands) });
    const j: unknown = r.ok ? await r.json() : null;
    if (!Array.isArray(j) || j.length !== commands.length || j.some(x => !x || typeof x !== 'object' || 'error' in x)) throw new Error('The shared counter did not work');
    return j.map(x => (x as { result: unknown }).result);
  };
  return { salt: token, async take(key, limit, windowMs, now) {
    const me = `${now}-${randomUUID()}`;
    const [, , count, oldest] = await run([['ZREMRANGEBYSCORE', key, '-inf', now - windowMs], ['ZADD', key, now, me], ['ZCARD', key], ['ZRANGE', key, 0, 0, 'WITHSCORES'], ['PEXPIRE', key, windowMs]]);
    if (typeof count !== 'number') throw new Error('The shared counter did not work');
    if (count <= limit) return { ok: true };
    await run([['ZREM', key, me]]);
    const first = Number((oldest as unknown[] | null)?.[1]);
    return { ok: false, retryAfterMs: Number.isFinite(first) ? Math.max(1000, first + windowMs - now) : windowMs };
  } };
}

/** Vercel's Upstash integration sets the KV_ names. Upstash's own console uses the UPSTASH_ names. */
export function storeFromEnv(env: Record<string, string | undefined>): Store {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL, token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? redisStore(url, token) : memoryStore();
}

/** One IPv6 home or phone owns a whole /64 network, so count the network, not the address. */
function network(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1]!;
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const all = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return all.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':');
}

/**
 * Vercel overwrites x-forwarded-for with the real address, and vite.config.ts does the same in development, so a visitor
 * cannot choose it. On another host, check this first. The last entry is used because a proxy adds to the end.
 */
export function visitorId(headers: Headers, salt: string): string {
  const ip = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
  return createHmac('sha256', salt).update(network(ip)).digest('hex').slice(0, 32);
}
