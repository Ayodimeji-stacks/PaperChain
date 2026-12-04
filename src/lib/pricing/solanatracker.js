// Solana Tracker Data API adapter (https://docs.solanatracker.io).
// Field names here were checked against live responses on 2026-12-04.

import { fetchJson, num } from './http.js';
import { aggregate } from './intervals.js';

const BASE = () => (process.env.SOLANA_TRACKER_API_URL || 'https://data.solanatracker.io').replace(/\/$/, '');
// The free plan rejects bursts, so space requests out. Lower this on a paid plan.
const MIN_INTERVAL_MS = Number(process.env.SOLANA_TRACKER_MIN_INTERVAL_MS || 1100);

export const isConfigured = () => Boolean(process.env.SOLANA_TRACKER_API_KEY);

function st(path, opts = {}) {
  return fetchJson(BASE() + path, {
    ...opts,
    headers: { 'x-api-key': process.env.SOLANA_TRACKER_API_KEY },
    minIntervalMs: MIN_INTERVAL_MS,
  });
}

const change = (events, key) => num(events?.[key]?.priceChangePercentage);

function normalizeTokenResponse(data) {
  const pools = [...(data.pools || [])].sort((a, b) => (num(b.liquidity?.usd) || 0) - (num(a.liquidity?.usd) || 0));
  const top = pools[0];
  const t = data.token || {};
  return {
    chain: 'solana',
    address: t.mint,
    name: t.name,
    symbol: t.symbol,
    image: t.image || null,
    priceUsd: num(top?.price?.usd),
    liquidityUsd: num(top?.liquidity?.usd),
    marketCapUsd: num(top?.marketCap?.usd),
    volume24hUsd: pools.reduce((s, p) => s + (num(p.txns?.volume24h) || 0), 0),
    supply: num(top?.tokenSupply),
    change: { m5: change(data.events, '5m'), h1: change(data.events, '1h'), h6: change(data.events, '6h'), h24: change(data.events, '24h') },
    buys: data.buys ?? null,
    sells: data.sells ?? null,
    holders: data.holders ?? null,
    poolAddress: top?.poolId || null,
    dex: top?.market || null,
    createdAt: top?.createdAt || t.creation?.created_time * 1000 || null,
    risk: data.risk ? { score: data.risk.score, rugged: data.risk.rugged, top10Pct: data.risk.top10, risks: data.risk.risks || [] } : null,
    socials: t.strictSocials || {},
    fetchedAt: Date.now(),
    source: 'solanatracker',
  };
}

export async function getToken(address) {
  return normalizeTokenResponse(await st(`/tokens/${address}`));
}

/** Prices for up to 100 tokens per call. Returns Map(address -> {priceUsd, liquidityUsd, marketCapUsd, change}) */
export async function getPrices(addresses) {
  const out = new Map();
  for (let i = 0; i < addresses.length; i += 100) {
    const chunk = addresses.slice(i, i + 100);
    const data = await st(`/price/multi?tokens=${chunk.join(',')}&priceChanges=true`);
    for (const [addr, p] of Object.entries(data || {})) {
      if (!p) continue;
      out.set(addr, {
        priceUsd: num(p.price),
        liquidityUsd: num(p.liquidity),
        marketCapUsd: num(p.marketCap),
        change: { m5: change(p.priceChanges, '5m'), h1: change(p.priceChanges, '1h'), h6: change(p.priceChanges, '6h'), h24: change(p.priceChanges, '24h') },
        fetchedAt: Date.now(),
      });
    }
  }
  return out;
}

// Chart types Solana Tracker serves. It has no yearly type: years are built from months.
const ST_TYPE = {
  '1s': '1s', '5s': '5s', '15s': '15s', '30s': '30s',
  '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m',
  '1h': '1h', '2h': '2h', '4h': '4h', '6h': '6h', '8h': '8h', '12h': '12h',
  '1d': '1d', '3d': '3d', '1w': '1w', '1mo': '1mn', '1y': '1mn',
};

/** OHLCV candles; `time` is unix seconds. */
export async function getCandles(address, interval, fromSec, toSec) {
  const data = await st(`/chart/${address}?type=${ST_TYPE[interval] || '1h'}&time_from=${fromSec}&time_to=${toSec}`);
  const candles = (data.oclhv || []).map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
  return interval === '1y' ? aggregate(candles, '1y') : candles;
}

/** Trending tokens. timeframe: 5m, 15m, 30m, 1h, 6h, 12h, 24h */
export async function getTrending(timeframe = '1h') {
  const data = await st(`/tokens/trending/${timeframe}`);
  return (Array.isArray(data) ? data : []).map(normalizeTokenResponse);
}

export async function search(query, { limit = 20 } = {}) {
  const data = await st(`/search?query=${encodeURIComponent(query)}&limit=${limit}&sortBy=volume_24h&sortOrder=desc`);
  return (data.data || []).map(normalizeSearchResult);
}

const FILTER_PARAMS = {
  minMarketCap: 'minMarketCap', maxMarketCap: 'maxMarketCap',
  minLiquidity: 'minLiquidity', maxLiquidity: 'maxLiquidity',
  minVolume: 'minVolume_24h', maxVolume: 'maxVolume_24h', minTxns: 'minTotalTransactions',
};

/** Tokens matching numeric filters (server-side), with 5m/1h/6h/24h changes added from /price/multi. */
export async function searchFiltered(filters, { limit = 100 } = {}) {
  const qs = new URLSearchParams({ sortBy: 'volume_24h', sortOrder: 'desc', limit: String(limit) });
  for (const [k, p] of Object.entries(FILTER_PARAMS)) if (filters[k] != null) qs.set(p, String(filters[k]));
  const data = await st(`/search?${qs}`);
  const tokens = (data.data || []).map(normalizeSearchResult);
  if (tokens.length) {
    const prices = await getPrices(tokens.map((t) => t.address)).catch(() => new Map());
    for (const t of tokens) {
      const p = prices.get(t.address);
      if (p) t.change = p.change;
    }
  }
  return tokens;
}

function normalizeSearchResult(t) {
  return {
    chain: 'solana',
    address: t.mint,
    name: t.name,
    symbol: t.symbol,
    image: t.image || null,
    priceUsd: num(t.priceUsd),
    liquidityUsd: num(t.liquidityUsd),
    marketCapUsd: num(t.marketCapUsd),
    volume24hUsd: num(t.volume_24h),
    buys: t.buys ?? null,
    sells: t.sells ?? null,
    createdAt: t.createdAt || null,
    change: {},
    source: 'solanatracker',
  };
}

/** Latest on-chain trades for the token page's Trades tab. */
export async function getRecentTrades(address) {
  const data = await st(`/v2/trades/${address}`);
  return (data.trades || []).slice(0, 50).map((t) => ({
    tx: t.tx,
    time: t.time,
    type: t.type,
    wallet: t.wallet,
    amount: num(t.amount),
    priceUsd: num(t.priceUsd),
    volumeUsd: num(t.volumeUsd),
  }));
}
