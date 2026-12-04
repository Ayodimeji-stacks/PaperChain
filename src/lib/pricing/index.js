// The one pricing interface the rest of the app uses. It picks a provider per
// chain, falls back when one fails, and caches results so API usage scales
// with the number of tokens, not the number of users.
//
//   Solana: Solana Tracker first, DexScreener as fallback
//   EVM:    DexScreener for tokens/prices, GeckoTerminal for lists/candles

import { cached } from './http.js';
import { CHAINS, INTERVALS, getChain, isEvmAddress, isSolanaAddress } from './chains.js';
import * as st from './solanatracker.js';
import * as ds from './dexscreener.js';
import * as gt from './geckoterminal.js';

export { CHAINS, CHAIN_IDS, INTERVALS, getChain } from './chains.js';

/** Addresses are case-sensitive on Solana, not on EVM chains. */
export const addrKey = (chain, address) => (chain === 'solana' ? address : address.toLowerCase());

const viaSolanaTracker = (chain) => chain === 'solana' && st.isConfigured();

/**
 * Full token data. `maxAgeMs` controls how fresh it must be; trades pass a
 * small value so they always execute on a recent price.
 */
export async function getToken(chain, address, { maxAgeMs = 5000 } = {}) {
  getChain(chain);
  return cached(`token:${chain}:${addrKey(chain, address)}`, maxAgeMs, async () => {
    if (viaSolanaTracker(chain)) {
      try {
        return await st.getToken(address);
      } catch (err) {
        console.warn('[pricing] Solana Tracker failed, using DexScreener:', err.message);
      }
    }
    return ds.getToken(chain, address);
  });
}

/** Current prices for many tokens on one chain. Map(addrKey -> {priceUsd, liquidityUsd, ...}) */
export async function getPrices(chain, addresses) {
  if (!addresses.length) return new Map();
  if (viaSolanaTracker(chain)) {
    try {
      return await st.getPrices(addresses);
    } catch (err) {
      console.warn('[pricing] Solana Tracker price/multi failed, using DexScreener:', err.message);
    }
  }
  const tokens = await ds.getTokens(chain, addresses);
  const out = new Map();
  for (const a of addresses) {
    const t = tokens.get(a.toLowerCase());
    if (t) out.set(addrKey(chain, a), t);
  }
  return out;
}

/** Numeric Discover filters; any can be omitted. */
export const FILTER_KEYS = ['minMarketCap', 'maxMarketCap', 'minLiquidity', 'maxLiquidity', 'minVolume', 'maxVolume', 'minTxns'];

export function applyFilters(tokens, f = {}) {
  const ok = (v, min, max) => (min == null || (v ?? -1) >= min) && (max == null || (v ?? Infinity) <= max);
  return tokens.filter(
    (t) =>
      ok(t.marketCapUsd, f.minMarketCap, f.maxMarketCap) &&
      ok(t.liquidityUsd, f.minLiquidity, f.maxLiquidity) &&
      ok(t.volume24hUsd, f.minVolume, f.maxVolume) &&
      ok(t.buys != null ? t.buys + (t.sells || 0) : null, f.minTxns),
  );
}

/**
 * Discover list for a chain.
 * Solana with filters: Solana Tracker filters server-side across all tokens.
 * Solana without filters: trending for the timeframe.
 * EVM: trending + top pools by volume from GeckoTerminal, filtered here.
 */
export async function listTokens(chain, timeframe = '1h', filters = {}) {
  getChain(chain);
  const active = Object.fromEntries(Object.entries(filters).filter(([k, v]) => FILTER_KEYS.includes(k) && v != null));
  const hasFilters = Object.keys(active).length > 0;

  if (viaSolanaTracker(chain)) {
    try {
      // applyFilters again in case the API ignores a parameter.
      if (hasFilters) return applyFilters(await cached(`list:solana:f:${JSON.stringify(active)}`, 90_000, () => st.searchFiltered(active)), active);
      return await cached(`list:solana:${timeframe}`, 90_000, () => st.getTrending(timeframe));
    } catch (err) {
      console.warn('[pricing] Solana Tracker list failed, using GeckoTerminal:', err.message);
    }
  }
  const all = await cached(`list:${chain}:gt`, 90_000, async () => {
    const [trending, top] = await Promise.allSettled([gt.getTrending(chain), gt.getTopPools(chain)]);
    const merged = new Map();
    for (const t of [...(trending.value || []), ...(top.value || [])]) {
      const k = addrKey(chain, t.address);
      if (!merged.has(k)) merged.set(k, t);
    }
    if (!merged.size && trending.reason) throw trending.reason;
    return [...merged.values()];
  });
  return applyFilters(all, active);
}

/** Candles (oldest first, unix seconds). Returns [] when no provider has them. */
export async function getCandles(chain, address, interval = '1h') {
  const step = INTERVALS[interval] || 3600;
  const to = Math.floor(Date.now() / 1000);
  const from = to - step * 300;
  return cached(`candles:${chain}:${addrKey(chain, address)}:${interval}`, 30_000, async () => {
    if (viaSolanaTracker(chain)) {
      try {
        const c = await st.getCandles(address, interval, from, to);
        if (c.length) return c;
      } catch (err) {
        console.warn('[pricing] Solana Tracker chart failed:', err.message);
      }
    }
    try {
      const token = await getToken(chain, address);
      if (token?.poolAddress) return await gt.getCandles(chain, token.poolAddress, interval, to);
    } catch (err) {
      console.warn('[pricing] GeckoTerminal candles failed:', err.message);
    }
    return [];
  });
}

/** Search by name/symbol, or resolve a pasted address to its chain(s). */
export async function searchTokens(query) {
  const q = query.trim();
  if (!q) return [];
  return cached(`search:${q.toLowerCase()}`, 30_000, async () => {
    if (isEvmAddress(q)) return ds.findByAddress(q);
    if (isSolanaAddress(q)) {
      const t = await getToken('solana', q).catch(() => null);
      return t ? [t] : [];
    }
    const [a, b] = await Promise.allSettled([viaSolanaTracker('solana') ? st.search(q) : Promise.resolve([]), ds.search(q)]);
    const results = [...(a.value || []), ...(b.value || [])];
    const seen = new Set();
    return results
      .filter((t) => {
        const k = `${t.chain}:${addrKey(t.chain, t.address)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0)); // real tokens above copycats
  });
}

/** USD price of the chain's native coin (SOL, ETH, BNB). */
export async function getNativePriceUsd(chain) {
  const c = getChain(chain);
  return cached(`native:${c.native}`, 30_000, async () => {
    const t = await getToken(chain, c.wrappedNative, { maxAgeMs: 30_000 });
    if (!t?.priceUsd) throw new Error(`No price for ${c.native}`);
    return t.priceUsd;
  });
}

export async function getRecentTrades(chain, address) {
  if (!viaSolanaTracker(chain)) return [];
  return cached(`trades:${address}`, 10_000, () => st.getRecentTrades(address));
}
