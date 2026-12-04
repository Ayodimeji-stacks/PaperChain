// Technical indicators computed from candles ({time, open, high, low, close, volume}).
// Each returns arrays of {time, value} (or several named arrays) ready for the chart.

export function sma(candles, n, src = (c) => c.close) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += src(candles[i]);
    if (i >= n) sum -= src(candles[i - n]);
    if (i >= n - 1) out.push({ time: candles[i].time, value: sum / n });
  }
  return out;
}

export function ema(candles, n, src = (c) => c.close) {
  const k = 2 / (n + 1);
  const out = [];
  let prev;
  for (let i = 0; i < candles.length; i++) {
    const v = src(candles[i]);
    prev = i === 0 ? v : v * k + prev * (1 - k);
    if (i >= n - 1) out.push({ time: candles[i].time, value: prev });
  }
  return out;
}

/** Bollinger Bands: SMA(n) ± mult × standard deviation. */
export function bollinger(candles, n = 20, mult = 2) {
  const upper = [], middle = [], lower = [];
  for (let i = n - 1; i < candles.length; i++) {
    const win = candles.slice(i - n + 1, i + 1).map((c) => c.close);
    const mean = win.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
    const time = candles[i].time;
    upper.push({ time, value: mean + mult * sd });
    middle.push({ time, value: mean });
    lower.push({ time, value: mean - mult * sd });
  }
  return { upper, middle, lower };
}

/** Volume-weighted average price, reset at each UTC day. */
export function vwap(candles) {
  const out = [];
  let pv = 0, vol = 0, day = null;
  for (const c of candles) {
    const d = Math.floor(c.time / 86400);
    if (d !== day) { pv = 0; vol = 0; day = d; }
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * (c.volume || 0);
    vol += c.volume || 0;
    out.push({ time: c.time, value: vol > 0 ? pv / vol : typical });
  }
  return out;
}

/** Relative Strength Index with Wilder smoothing. */
export function rsi(candles, n = 14) {
  const out = [];
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i < candles.length; i++) {
    const ch = candles[i].close - candles[i - 1].close;
    const gain = Math.max(ch, 0), loss = Math.max(-ch, 0);
    if (i <= n) {
      avgGain += gain / n;
      avgLoss += loss / n;
      if (i < n) continue;
    } else {
      avgGain = (avgGain * (n - 1) + gain) / n;
      avgLoss = (avgLoss * (n - 1) + loss) / n;
    }
    const value = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    out.push({ time: candles[i].time, value });
  }
  return out;
}

/** MACD(fast, slow, signal): macd line, signal line, histogram. */
export function macd(candles, fast = 12, slow = 26, signalN = 9) {
  const f = new Map(ema(candles, fast).map((p) => [p.time, p.value]));
  const line = ema(candles, slow)
    .filter((p) => f.has(p.time))
    .map((p) => ({ time: p.time, value: f.get(p.time) - p.value }));
  const signal = ema(line.map((p) => ({ time: p.time, close: p.value })), signalN);
  const s = new Map(signal.map((p) => [p.time, p.value]));
  const histogram = line.filter((p) => s.has(p.time)).map((p) => ({ time: p.time, value: p.value - s.get(p.time) }));
  return { line, signal, histogram };
}

/** Indicator catalogue for the chart menu. `pane: true` draws below the price chart. */
export const INDICATORS = [
  { id: 'volume', label: 'Volume', group: 'Overlay' },
  { id: 'sma20', label: 'SMA 20', group: 'Moving averages', color: '#f0b90b' },
  { id: 'sma50', label: 'SMA 50', group: 'Moving averages', color: '#ff8a3d' },
  { id: 'ema20', label: 'EMA 20', group: 'Moving averages', color: '#7c8cff' },
  { id: 'ema50', label: 'EMA 50', group: 'Moving averages', color: '#c77dff' },
  { id: 'ema200', label: 'EMA 200', group: 'Moving averages', color: '#4cc9f0' },
  { id: 'bb', label: 'Bollinger Bands (20, 2)', group: 'Overlay', color: '#64748b' },
  { id: 'vwap', label: 'VWAP', group: 'Overlay', color: '#e879f9' },
  { id: 'rsi', label: 'RSI (14)', group: 'Oscillators', color: '#a78bfa', pane: true },
  { id: 'macd', label: 'MACD (12, 26, 9)', group: 'Oscillators', color: '#38bdf8', pane: true },
];
