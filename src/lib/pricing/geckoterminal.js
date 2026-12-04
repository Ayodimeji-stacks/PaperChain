// GeckoTerminal public API adapter (no key, ~30 calls/minute).
// Used for trending lists and candles on EVM chains.

import { fetchJson, num } from './http.js';
import { CHAINS } from './chains.js';
import { aggregate } from './intervals.js';

const BASE = 'https://api.geckoterminal.com/api/v2';
const gt = (path) => fetchJson(BASE + path, { minIntervalMs: 2100 });

export async function getTrending(chain) {
  return poolsToTokens(chain, await gt(`/networks/${CHAINS[chain].gecko}/trending_pools?include=base_token`));
}

/** Highest 24h-volume pools on a chain (20 per page). */
export async function getTopPools(chain, pages = 2) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    out.push(...poolsToTokens(chain, await gt(`/networks/${CHAINS[chain].gecko}/pools?include=base_token&sort=h24_volume_usd_desc&page=${page}`)));
  }
  return out;
}

function poolsToTokens(chain, data) {
  const tokens = new Map((data.included || []).map((t) => [t.id, t.attributes]));
  const out = new Map();
  for (const pool of data.data || []) {
    const a = pool.attributes;
    const tokenId = pool.relationships?.base_token?.data?.id;
    const t = tokens.get(tokenId);
    if (!t) continue;
    const key = t.address.toLowerCase();
    if (out.has(key)) continue; // keep the first (most trending) pool per token
    out.set(key, {
      chain,
      address: t.address,
      name: t.name,
      symbol: t.symbol,
      image: t.image_url && t.image_url !== 'missing.png' ? t.image_url : null,
      priceUsd: num(a.base_token_price_usd),
      liquidityUsd: num(a.reserve_in_usd),
      marketCapUsd: num(a.market_cap_usd) ?? num(a.fdv_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      change: {
        m5: num(a.price_change_percentage?.m5),
        h1: num(a.price_change_percentage?.h1),
        h6: num(a.price_change_percentage?.h6),
        h24: num(a.price_change_percentage?.h24),
      },
      buys: a.transactions?.h24?.buys ?? null,
      sells: a.transactions?.h24?.sells ?? null,
      poolAddress: a.address,
      createdAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
      fetchedAt: Date.now(),
      source: 'geckoterminal',
    });
  }
  return [...out.values()];
}

// [timeframe, aggregate, build-as]: GeckoTerminal serves minute 1/5/15, hour 1/4/12
// and day 1. Other sizes are built from a smaller one. No second-level candles.
const GT_PLAN = {
  '1m': ['minute', 1], '3m': ['minute', 1, '3m'], '5m': ['minute', 5], '15m': ['minute', 15], '30m': ['minute', 15, '30m'],
  '1h': ['hour', 1], '2h': ['hour', 1, '2h'], '4h': ['hour', 4], '6h': ['hour', 1, '6h'], '8h': ['hour', 4, '8h'], '12h': ['hour', 12],
  '1d': ['day', 1], '3d': ['day', 1, '3d'], '1w': ['day', 1, '1w'], '1mo': ['day', 1, '1mo'], '1y': ['day', 1, '1y'],
};

/** Candles for one pool, oldest first; `time` is unix seconds. [] for unsupported sizes. */
export async function getCandles(chain, poolAddress, interval, toSec, limit = 300) {
  const plan = GT_PLAN[interval];
  if (!plan) return [];
  const [tf, agg, buildAs] = plan;
  const data = await gt(
    `/networks/${CHAINS[chain].gecko}/pools/${poolAddress}/ohlcv/${tf}?aggregate=${agg}&limit=${buildAs ? 1000 : limit}&before_timestamp=${toSec}&currency=usd&token=base`,
  );
  const candles = (data.data?.attributes?.ohlcv_list || [])
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .sort((a, b) => a.time - b.time);
  return buildAs ? aggregate(candles, buildAs) : candles;
}
