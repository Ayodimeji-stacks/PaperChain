import test from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, rsi, macd, bollinger, vwap } from '../src/lib/indicators.js';

const candles = (closes) => closes.map((c, i) => ({ time: i * 60, open: c, high: c, low: c, close: c, volume: 1 }));

test('sma', () => {
  assert.deepEqual(sma(candles([1, 2, 3, 4]), 2).map((p) => p.value), [1.5, 2.5, 3.5]);
});

test('ema of a constant is the constant', () => {
  assert.ok(ema(candles(Array(30).fill(5)), 10).every((p) => p.value === 5));
});

test('rsi: only gains -> 100, only losses -> 0', () => {
  const up = rsi(candles(Array.from({ length: 30 }, (_, i) => i + 1)));
  const down = rsi(candles(Array.from({ length: 30 }, (_, i) => 30 - i)));
  assert.equal(up.at(-1).value, 100);
  assert.equal(down.at(-1).value, 0);
  assert.equal(up[0].time, 14 * 60);
});

test('macd of a constant is zero', () => {
  const m = macd(candles(Array(60).fill(2)));
  assert.ok(m.line.length && m.signal.length && m.histogram.length);
  assert.ok(m.histogram.every((p) => Math.abs(p.value) < 1e-12));
});

test('bollinger and vwap of a constant', () => {
  const b = bollinger(candles(Array(25).fill(3)));
  assert.equal(b.upper.at(-1).value, 3);
  assert.equal(vwap(candles([2, 2, 2])).at(-1).value, 2);
});
