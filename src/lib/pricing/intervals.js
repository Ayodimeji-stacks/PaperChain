// Candle timeframes: the full catalogue, where each candle starts, and how to
// build bigger candles from smaller ones. Pure functions, used by the server
// (provider fetches) and the browser (live candle, menu). No imports.

const DAY = 86400;

/**
 * Every timeframe the chart offers. `secs` is the nominal length (months and
 * years are calendar-based; see bucketStart). `short` is the toolbar label.
 */
export const INTERVAL_DEFS = [
  { id: '1s', short: '1s', label: '1 second', group: 'Seconds', secs: 1, secondsOnly: true },
  { id: '5s', short: '5s', label: '5 seconds', group: 'Seconds', secs: 5, secondsOnly: true },
  { id: '15s', short: '15s', label: '15 seconds', group: 'Seconds', secs: 15, secondsOnly: true },
  { id: '30s', short: '30s', label: '30 seconds', group: 'Seconds', secs: 30, secondsOnly: true },
  { id: '1m', short: '1m', label: '1 minute', group: 'Minutes', secs: 60 },
  { id: '3m', short: '3m', label: '3 minutes', group: 'Minutes', secs: 180 },
  { id: '5m', short: '5m', label: '5 minutes', group: 'Minutes', secs: 300 },
  { id: '15m', short: '15m', label: '15 minutes', group: 'Minutes', secs: 900 },
  { id: '30m', short: '30m', label: '30 minutes', group: 'Minutes', secs: 1800 },
  { id: '1h', short: '1h', label: '1 hour', group: 'Hours', secs: 3600 },
  { id: '2h', short: '2h', label: '2 hours', group: 'Hours', secs: 7200 },
  { id: '4h', short: '4h', label: '4 hours', group: 'Hours', secs: 14400 },
  { id: '6h', short: '6h', label: '6 hours', group: 'Hours', secs: 21600 },
  { id: '8h', short: '8h', label: '8 hours', group: 'Hours', secs: 28800 },
  { id: '12h', short: '12h', label: '12 hours', group: 'Hours', secs: 43200 },
  { id: '1d', short: '1D', label: '1 day', group: 'Days and longer', secs: DAY },
  { id: '3d', short: '3D', label: '3 days', group: 'Days and longer', secs: 3 * DAY },
  { id: '1w', short: '1W', label: '1 week', group: 'Days and longer', secs: 7 * DAY },
  { id: '1mo', short: '1M', label: '1 month', group: 'Days and longer', secs: 30 * DAY },
  { id: '1y', short: '1Y', label: '1 year', group: 'Days and longer', secs: 365 * DAY },
];

/** id -> nominal seconds */
export const INTERVALS = Object.fromEntries(INTERVAL_DEFS.map((d) => [d.id, d.secs]));

export const DEFAULT_FAVOURITE_INTERVALS = ['15m', '30m', '1h', '4h', '1d', '1w'];

// 1970-01-01 was a Thursday; weeks start on Monday (1970-01-05).
const MONDAY = 4 * DAY;

/** Unix seconds at which the candle containing `t` starts. */
export function bucketStart(id, t) {
  if (id === '1w') return Math.floor((t - MONDAY) / (7 * DAY)) * 7 * DAY + MONDAY;
  if (id === '1mo' || id === '1y') {
    const d = new Date(t * 1000);
    return Date.UTC(d.getUTCFullYear(), id === '1y' ? 0 : d.getUTCMonth(), 1) / 1000;
  }
  const step = INTERVALS[id] || 3600;
  return Math.floor(t / step) * step;
}

/** Unix seconds at which the candle after one starting at `start` begins. */
export function nextStart(id, start) {
  if (id === '1mo' || id === '1y') {
    const d = new Date(start * 1000);
    return Date.UTC(d.getUTCFullYear() + (id === '1y' ? 1 : 0), d.getUTCMonth() + (id === '1mo' ? 1 : 0), 1) / 1000;
  }
  return start + (INTERVALS[id] || 3600);
}

/** Combine smaller candles (oldest first) into `id` candles. */
export function aggregate(candles, id) {
  const out = [];
  for (const k of candles) {
    const time = bucketStart(id, k.time);
    const last = out.at(-1);
    if (last && last.time === time) {
      last.high = Math.max(last.high, k.high);
      last.low = Math.min(last.low, k.low);
      last.close = k.close;
      last.volume = (last.volume || 0) + (k.volume || 0);
    } else {
      out.push({ time, open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume || 0 });
    }
  }
  return out;
}
