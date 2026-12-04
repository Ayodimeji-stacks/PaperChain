// Small HTTP helpers: JSON fetch with timeout, an in-memory TTL cache, and a
// per-host request spacer so we stay under provider rate limits.
// The cache lives per server process; that's fine for one Next.js server plus
// one worker. Move it to Redis if you run several instances.

const cache = new Map(); // key -> { expires, value | promise }

export async function cached(key, ttlMs, loader) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && hit.expires > now) return hit.value;
  const value = loader();
  cache.set(key, { expires: now + ttlMs, value });
  try {
    return await value;
  } catch (err) {
    cache.delete(key); // don't cache failures
    throw err;
  }
}

const spacers = new Map(); // host -> promise of the last scheduled slot

/** Ensure requests to one host are at least `minIntervalMs` apart. */
function spaced(host, minIntervalMs) {
  const prev = spacers.get(host) || Promise.resolve();
  const next = prev.then(() => new Promise((r) => setTimeout(r, minIntervalMs)));
  spacers.set(host, next);
  return prev;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function fetchJson(url, { headers = {}, method = 'GET', body, timeoutMs = 10_000, minIntervalMs = 0, retries = 1 } = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    if (minIntervalMs) await spaced(host, minIntervalMs);
    const res = await fetch(url, {
      method,
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (res.status === 429 && attempt < retries) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HttpError(res.status, `${host} ${res.status}: ${text.slice(0, 200)}`);
    }
    return res.json();
  }
}

export const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
};
