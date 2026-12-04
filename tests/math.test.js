import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteBuy, quoteSell, checkTriggers, computeStats, pnlAtLevel } from '../src/lib/trading/math.js';

const base = { priceUsd: 0.001, feePct: 1, slippageTolerancePct: 100 };

test('buy in a deep pool has negligible impact', () => {
  const q = quoteBuy({ ...base, liquidityUsd: 10_000_000, amountUsd: 100 });
  assert.ok(q.ok);
  assert.equal(q.feeUsd, 1);
  assert.ok(q.priceImpactPct < 0.01);
  assert.ok(Math.abs(q.quantity - 99 / 0.001) / (99 / 0.001) < 0.0001);
});

test('buy impact equals net / USD reserve', () => {
  // $20k liquidity -> $10k USD side. $1,010 spend with 1% fee -> ~$1,000 net -> ~10% impact.
  const q = quoteBuy({ ...base, liquidityUsd: 20_000, amountUsd: 1010.10101 });
  assert.ok(Math.abs(q.priceImpactPct - 10) < 0.01, q.priceImpactPct);
});

test('buy is rejected when impact exceeds tolerance', () => {
  const q = quoteBuy({ ...base, slippageTolerancePct: 5, liquidityUsd: 20_000, amountUsd: 1000 });
  assert.equal(q.ok, false);
  assert.match(q.reason, /exceeds your 5% slippage tolerance/);
});

test('realism off fills at market price', () => {
  const q = quoteBuy({ ...base, liquidityUsd: 100, amountUsd: 1000, realismMode: false });
  assert.ok(q.ok);
  assert.equal(q.priceImpactPct, 0);
});

test('round trip in same pool loses fees and impact', () => {
  const pool = { ...base, liquidityUsd: 50_000 };
  const b = quoteBuy({ ...pool, amountUsd: 500 });
  const s = quoteSell({ ...pool, quantity: b.quantity });
  assert.ok(s.ok);
  assert.ok(s.amountUsd < 500);
  assert.ok(s.amountUsd > 470);
});

test('triggers', () => {
  assert.equal(checkTriggers({ priceUsd: 0.9, stopLossPrice: 1, takeProfitPrice: 2 }), 'STOP_LOSS');
  assert.equal(checkTriggers({ priceUsd: 2.1, stopLossPrice: 1, takeProfitPrice: 2 }), 'TAKE_PROFIT');
  assert.equal(checkTriggers({ priceUsd: 1.5, stopLossPrice: 1, takeProfitPrice: 2 }), null);
  assert.equal(checkTriggers({ priceUsd: 1.5, stopLossPrice: null, takeProfitPrice: null }), null);
});

test('stats', () => {
  const t = (pnl, mins, day) => ({
    realizedPnlUsd: pnl,
    openedAt: new Date(Date.UTC(2026, 0, day)),
    closedAt: new Date(Date.UTC(2026, 0, day) + mins * 60000),
  });
  const s = computeStats([t(100, 5, 1), t(-50, 30, 2), t(-30, 120, 3), t(80, 0.5, 4)]);
  assert.equal(s.trades, 4);
  assert.equal(s.winRatePct, 50);
  assert.equal(s.totalRealizedPnlUsd, 100);
  assert.equal(s.profitFactor, 180 / 80);
  assert.equal(s.maxDrawdownUsd, 80);
  assert.deepEqual(s.holdBuckets, { '<1m': 1, '1-10m': 1, '10m-1h': 1, '1-6h': 1, '6h+': 0 });
});

test('P&L at a stop loss / take profit level', () => {
  // $100 cost, 1M tokens bought at $0.0001. No realism: just the 1% sell fee.
  const p = { currentPriceUsd: 0.0001, liquidityUsd: 1e6, quantity: 1e6, costBasisUsd: 100, feePct: 1, realismMode: false };
  const sl = pnlAtLevel({ ...p, levelPriceUsd: 0.00005 }); // half the price
  assert.ok(Math.abs(sl.pnlUsd - (49.5 - 100)) < 1e-9);
  const tp = pnlAtLevel({ ...p, levelPriceUsd: 0.0002 }); // double
  assert.ok(Math.abs(tp.pnlUsd - (198 - 100)) < 1e-9);
  // With realism, impact makes the result a little worse than spot.
  const real = pnlAtLevel({ ...p, realismMode: true, levelPriceUsd: 0.0002 });
  assert.ok(real.pnlUsd < tp.pnlUsd && real.pnlUsd > 90);
});
