// DexScreener public API adapter (no key). Used for every chain except where
// Solana Tracker answers first. It has no candle endpoint.

import { fetchJson, num } from './http.js';
import { CHAINS } from './chains.js';

const BASE = 'https://api.dexscreener.com';
const MIN_INTERVAL_MS = 250; // ~240 requests/minute on the token endpoints

const ds = (path) => fetchJson(BASE + path, { minIntervalMs: MIN_INTERVAL_MS });

const chainFromDs = (dsId) => Object.values(CHAINS).find((c) => c.dexscreener === dsId)?.id || null;

/** Turn the pairs for one token into our normalized token, using the deepest pool. */
function normalizePairs(pairs, address) {
  const mine = pairs.filter((p) => p.baseToken?.address?.toLowerCase() === address.toLowerCase());
  const list = mine.length ? mine : pairs;
  if (!list.length) return null;
  const top = [...list].sort((a, b) => (num(b.liquidity?.usd) || 0) - (num(a.liquidity?.usd) || 0))[0];
  const h24 = top.txns?.h24 || {};
  return {
    chain: chainFromDs(top.chainId),
    address: top.baseToken.address,
    name: top.baseToken.name,
    symbol: top.baseToken.symbol,
    image: top.info?.imageUrl || null,
    priceUsd: num(top.priceUsd),
    liquidityUsd: num(top.liquidity?.usd),
    marketCapUsd: num(top.marketCap) ?? num(top.fdv),
    volume24hUsd: list.reduce((s, p) => s + (num(p.volume?.h24) || 0), 0),
    supply: num(top.marketCap) && num(top.priceUsd) ? num(top.marketCap) / num(top.priceUsd) : null,
    change: { m5: num(top.priceChange?.m5), h1: num(top.priceChange?.h1), h6: num(top.priceChange?.h6), h24: num(top.priceChange?.h24) },
    buys: h24.buys ?? null,
    sells: h24.sells ?? null,
    holders: null,
    poolAddress: top.pairAddress,
    dex: top.dexId,
    createdAt: top.pairCreatedAt || null,
    risk: null,
    socials: {},
    fetchedAt: Date.now(),
    source: 'dexscreener',
  };
}

export async function getToken(chain, address) {
  const pairs = await ds(`/tokens/v1/${CHAINS[chain].dexscreener}/${address}`);
  return normalizePairs(Array.isArray(pairs) ? pairs : [], address);
}

/** Many tokens on one chain, 30 per request. Returns Map(lowercased address -> token). */
export async function getTokens(chain, addresses) {
  const out = new Map();
  for (let i = 0; i < addresses.length; i += 30) {
    const chunk = addresses.slice(i, i + 30);
    const pairs = await ds(`/tokens/v1/${CHAINS[chain].dexscreener}/${chunk.join(',')}`);
    for (const addr of chunk) {
      const t = normalizePairs((pairs || []).filter((p) => p.baseToken?.address?.toLowerCase() === addr.toLowerCase()), addr);
      if (t) out.set(addr.toLowerCase(), t);
    }
  }
  return out;
}

/** Find which supported chain(s) an address trades on. */
export async function findByAddress(address) {
  const data = await ds(`/latest/dex/tokens/${address}`);
  const byChain = new Map();
  for (const p of data.pairs || []) {
    const chain = chainFromDs(p.chainId);
    if (!chain) continue;
    if (!byChain.has(chain)) byChain.set(chain, []);
    byChain.get(chain).push(p);
  }
  return [...byChain.values()].map((pairs) => normalizePairs(pairs, address)).filter(Boolean);
}

export async function search(query) {
  const data = await ds(`/latest/dex/search?q=${encodeURIComponent(query)}`);
  const seen = new Map();
  for (const p of data.pairs || []) {
    const chain = chainFromDs(p.chainId);
    if (!chain) continue;
    const key = `${chain}:${p.baseToken.address.toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push(p);
  }
  return [...seen.values()].map((pairs) => normalizePairs(pairs, pairs[0].baseToken.address)).filter(Boolean);
}
