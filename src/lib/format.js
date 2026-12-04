// Formatting helpers shared by server and browser. No imports.

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const sub = (n) => String(n).split('').map((d) => SUB[d]).join('');

/** Token prices: $1,234.56, $0.0123, and $0.0₅1986 for tiny meme-coin prices. */
export function formatPrice(p, { symbol = '$' } = {}) {
  if (p == null || !Number.isFinite(p)) return '—';
  if (p === 0) return `${symbol}0`;
  const neg = p < 0 ? '-' : '';
  const a = Math.abs(p);
  if (a >= 1) return `${neg}${symbol}${a.toLocaleString('en-US', { maximumFractionDigits: a >= 1000 ? 2 : 4, minimumFractionDigits: 2 })}`;
  const zeros = -Math.floor(Math.log10(a)) - 1; // leading zeros after "0."
  if (zeros < 4) return `${neg}${symbol}${a.toFixed(zeros + 4).replace(/0+$/, '')}`;
  const digits = Math.round(a * 10 ** (zeros + 4)).toString().slice(0, 4).replace(/0+$/, '');
  return `${neg}${symbol}0.0${sub(zeros)}${digits}`;
}

/** Large USD amounts: $1.2K, $34.5M, $1.02B */
export function formatCompact(n, { symbol = '$' } = {}) {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const neg = n < 0 ? '-' : '';
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, u] of units) if (a >= v) return `${neg}${symbol}${(a / v).toFixed(a / v >= 100 ? 0 : a / v >= 10 ? 1 : 2)}${u}`;
  return `${neg}${symbol}${a.toFixed(a >= 1 ? 2 : 4)}`;
}

/** Plain token quantity: 1.23M, 4,567.8 */
export function formatQty(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1e4) return formatCompact(n, { symbol: '' });
  return n.toLocaleString('en-US', { maximumFractionDigits: n >= 1 ? 2 : 6 });
}

export function formatPct(n, { sign = true, digits = 2 } = {}) {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = sign && n > 0 ? '+' : '';
  return `${s}${n.toFixed(Math.abs(n) >= 1000 ? 0 : digits)}%`;
}

export function timeAgo(t) {
  if (!t) return '—';
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 365) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / 86400 / 365)}y`;
}

export function duration(from, to) {
  const s = (new Date(to) - new Date(from)) / 1000;
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${(s / 3600).toFixed(1)}h`;
  return `${(s / 86400).toFixed(1)}d`;
}

export const shortAddr = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');

export const pnlClass = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');

/** Parse "5M", "750k", "1.2b", "$3,000" -> number (or NaN). */
export function parseCompact(s) {
  const m = String(s ?? '').trim().replace(/[$,\s]/g, '').match(/^(\d*\.?\d+)([kmbt]?)$/i);
  if (!m) return NaN;
  return parseFloat(m[1]) * ({ '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2].toLowerCase()]);
}

/**
 * Show a trigger level (stored as a USD price) as market cap when supply is
 * known, else as price.
 */
export function formatLevel(priceUsd, supply) {
  if (priceUsd == null || !Number.isFinite(priceUsd)) return '—';
  return supply ? formatCompact(priceUsd * supply) : formatPrice(priceUsd);
}
