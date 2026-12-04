import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, bucketStart, INTERVALS } from '../src/lib/pricing/intervals.js';

const ts = (iso) => Date.parse(iso) / 1000;

test('weeks start on Monday 00:00 UTC', () => {
  // 2026-12-04 is a Friday -> week of Monday 2026-11-30.
  assert.equal(bucketStart('1w', ts('2026-12-04T15:30:00Z')), ts('2026-11-30T00:00:00Z'));
  assert.equal(bucketStart('1w', ts('2026-11-30T00:00:00Z')), ts('2026-11-30T00:00:00Z'));
  assert.equal(bucketStart('1w', ts('2026-11-29T23:59:59Z')), ts('2026-11-23T00:00:00Z'));
});

test('months and years follow the calendar', () => {
  assert.equal(bucketStart('1mo', ts('2026-02-28T12:00:00Z')), ts('2026-02-01T00:00:00Z'));
  assert.equal(bucketStart('1y', ts('2026-07-15T00:00:00Z')), ts('2026-01-01T00:00:00Z'));
});

test('fixed sizes floor to their step', () => {
  assert.equal(bucketStart('30m', ts('2026-12-04T10:47:00Z')), ts('2026-12-04T10:30:00Z'));
  assert.equal(bucketStart('5s', 1003), 1000);
  assert.equal(INTERVALS['4h'], 14400);
});

test('aggregate builds bigger candles from smaller ones', () => {
  const k = (time, o, h, l, c, v) => ({ time, open: o, high: h, low: l, close: c, volume: v });
  const fifteen = [k(0, 1, 2, 0.5, 1.5, 10), k(900, 1.5, 3, 1.4, 2, 5), k(1800, 2, 2.2, 1, 1.2, 1)];
  assert.deepEqual(aggregate(fifteen, '30m'), [k(0, 1, 3, 0.5, 2, 15), k(1800, 2, 2.2, 1, 1.2, 1)]);
});

test('nextStart steps by calendar for months and years', async () => {
  const { nextStart } = await import('../src/lib/pricing/intervals.js');
  assert.equal(nextStart('1mo', ts('2026-12-01T00:00:00Z')), ts('2027-01-01T00:00:00Z'));
  assert.equal(nextStart('1y', ts('2026-01-01T00:00:00Z')), ts('2027-01-01T00:00:00Z'));
  assert.equal(nextStart('1w', ts('2026-11-29T00:00:00Z')), ts('2026-12-06T00:00:00Z'));
});
