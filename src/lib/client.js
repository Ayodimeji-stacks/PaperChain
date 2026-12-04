'use client';

import useSWR, { useSWRConfig } from 'swr';
import { formatCompact, formatPrice } from './format.js';
import { pnlAtLevel } from './trading/math.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data;
}

export const fetcher = (url) => api(url);

/** The logged-in user, or null. */
export function useMe() {
  const { data, error, isLoading, mutate } = useSWR('/api/me', fetcher, {
    shouldRetryOnError: false,
    refreshInterval: 15_000,
  });
  return { user: error?.status === 401 ? null : data?.user ?? null, isLoading, mutate };
}

/** Refresh everything that depends on the user's balance or positions. */
export function useRefreshAccount() {
  const { mutate } = useSWRConfig();
  return () =>
    mutate((key) => typeof key === 'string' && /^\/api\/(me|portfolio|positions|orders)/.test(key), undefined, { revalidate: true });
}

const FIAT_SYMBOL = { USD: '$', GBP: '£', EUR: '€' };

/**
 * Display the user's own money (balance, P&L, buy amounts, fees) in their
 * chosen currency, or in the native coin of `chain` when "show native" is on.
 * Market data (prices, market cap, liquidity) should NOT go through this.
 */
export function useMoney(chain = 'solana') {
  const { user } = useMe();
  const { data: rates } = useSWR(`/api/rates?chain=${chain}`, fetcher, { refreshInterval: 30_000 });
  const currency = user?.currency || 'USD';
  const showNative = Boolean(user?.showNative);
  const fiatRate = rates?.fiat?.[currency] ?? 1;
  const nativeSymbol = rates?.native?.symbol || 'SOL';
  const nativePriceUsd = rates?.native?.priceUsd || null;
  const useNative = showNative && nativePriceUsd;

  /** USD -> number in a unit ('USD'|'GBP'|'EUR'|'NATIVE') */
  const fromUsd = (usd, unit) => {
    if (usd == null) return null;
    if (unit === 'NATIVE') return nativePriceUsd ? usd / nativePriceUsd : null;
    return usd * (rates?.fiat?.[unit] ?? 1);
  };
  /** number in a unit -> USD */
  const toUsd = (amount, unit) => {
    if (unit === 'NATIVE') return nativePriceUsd ? amount * nativePriceUsd : null;
    return amount / (rates?.fiat?.[unit] ?? 1);
  };

  /**
   * Format a USD amount of the user's money.
   * @param {number} usd
   * @param {object} [o]
   * @param {number} [o.native]  exact native-coin value (e.g. P&L from fills); used instead of converting
   * @param {boolean} [o.compact]
   * @param {boolean} [o.sign]  show + for positive values
   */
  const fmt = (usd, { native, compact = false, sign = false } = {}) => {
    if (usd == null || !Number.isFinite(usd)) return '—';
    const plus = sign && usd > 0 ? '+' : '';
    if (useNative) {
      const v = native ?? usd / nativePriceUsd;
      const abs = Math.abs(v);
      const s = abs >= 1000 ? formatCompact(v, { symbol: '' }) : v.toFixed(abs >= 1 ? 3 : 4);
      return `${plus}${s} ${nativeSymbol}`;
    }
    const v = usd * fiatRate;
    const symbol = FIAT_SYMBOL[currency];
    if (compact || Math.abs(v) >= 100_000) return plus + formatCompact(v, { symbol });
    if (Math.abs(v) > 0 && Math.abs(v) < 0.01) return plus + formatPrice(v, { symbol });
    const neg = v < 0 ? '-' : '';
    return `${plus}${neg}${symbol}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return {
    fmt,
    fromUsd,
    toUsd,
    currency,
    showNative,
    nativeSymbol,
    nativePriceUsd,
    preferredUnit: showNative ? 'NATIVE' : currency,
    unitLabel: (unit) => (unit === 'NATIVE' ? nativeSymbol : unit),
    unitSymbol: (unit) => (unit === 'NATIVE' ? nativeSymbol : FIAT_SYMBOL[unit]),
  };
}

/**
 * Returns (levelPriceUsd) => {exitUsd, pnlUsd, pnlPct} | null: what you'd make
 * or lose if a holding of `quantity` costing `costBasisUsd` were closed at that
 * level, after the fee and (in realism mode) price impact.
 * `market` gives today's price and liquidity.
 */
export function usePnlAt(holding, market) {
  const { user } = useMe();
  return makePnlAt(user, holding, market);
}

/** Same as usePnlAt, for when the user is already at hand (no hook). */
export function makePnlAt(user, { quantity, costBasisUsd } = {}, { priceUsd, liquidityUsd } = {}) {
  return (levelPriceUsd) =>
    quantity > 0 && levelPriceUsd > 0
      ? pnlAtLevel({
          levelPriceUsd,
          currentPriceUsd: priceUsd,
          liquidityUsd,
          quantity,
          costBasisUsd,
          feePct: user?.feePct ?? 1,
          realismMode: user?.realismMode ?? true,
        })
      : null;
}
