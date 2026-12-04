// Pure trade math: fees, liquidity-based price impact, P&L, trigger checks.
// All amounts are USD numbers. Nothing here touches the network or database.
//
// Price impact model: most DEX pools are constant-product (x * y = k). We
// approximate the pool's USD side as half the reported liquidity, then
// simulate the swap against that pool. A user's trade is simulated only at
// execution time; it never moves the price for anyone else.

export const MAX_IMPACT_HARD_CAP_PCT = 50; // never fill beyond this, whatever the tolerance

function poolReserves(priceUsd, liquidityUsd) {
  const rUsd = liquidityUsd / 2;
  const rTok = rUsd / priceUsd;
  return { rUsd, rTok };
}

/**
 * Quote a buy of `amountUsd` (total spend, fee included).
 * @returns {{ok:boolean, reason?:string, amountUsd:number, feeUsd:number,
 *   netUsd:number, quantity:number, marketPriceUsd:number, execPriceUsd:number,
 *   priceImpactPct:number}}
 */
export function quoteBuy({ priceUsd, liquidityUsd, amountUsd, feePct, slippageTolerancePct, realismMode = true }) {
  if (!(priceUsd > 0)) return fail('Token has no price');
  if (!(amountUsd > 0)) return fail('Amount must be greater than zero');

  const feeUsd = amountUsd * (feePct / 100);
  const netUsd = amountUsd - feeUsd;

  let quantity;
  if (realismMode) {
    if (!(liquidityUsd > 0)) return fail('Token has no liquidity');
    const { rUsd, rTok } = poolReserves(priceUsd, liquidityUsd);
    quantity = (rTok * netUsd) / (rUsd + netUsd);
  } else {
    quantity = netUsd / priceUsd;
  }
  const execPriceUsd = netUsd / quantity;
  const priceImpactPct = (execPriceUsd / priceUsd - 1) * 100;

  const quote = { amountUsd, feeUsd, netUsd, quantity, marketPriceUsd: priceUsd, execPriceUsd, priceImpactPct };
  return withToleranceCheck(quote, slippageTolerancePct);
}

/**
 * Quote selling `quantity` tokens.
 * amountUsd in the result is the net USD received after the fee.
 */
export function quoteSell({ priceUsd, liquidityUsd, quantity, feePct, slippageTolerancePct, realismMode = true }) {
  if (!(priceUsd > 0)) return fail('Token has no price');
  if (!(quantity > 0)) return fail('Quantity must be greater than zero');

  let grossUsd;
  if (realismMode) {
    if (!(liquidityUsd > 0)) return fail('Token has no liquidity');
    const { rUsd, rTok } = poolReserves(priceUsd, liquidityUsd);
    grossUsd = (rUsd * quantity) / (rTok + quantity);
  } else {
    grossUsd = quantity * priceUsd;
  }
  const feeUsd = grossUsd * (feePct / 100);
  const amountUsd = grossUsd - feeUsd;
  const execPriceUsd = grossUsd / quantity;
  const priceImpactPct = (1 - execPriceUsd / priceUsd) * 100;

  const quote = { amountUsd, grossUsd, feeUsd, quantity, marketPriceUsd: priceUsd, execPriceUsd, priceImpactPct };
  return withToleranceCheck(quote, slippageTolerancePct);
}

/** USD value of holding `quantity` if sold now (with impact and fee), and unrealized P&L. */
export function markToMarket({ priceUsd, liquidityUsd, quantity, costBasisUsd, feePct, realismMode = true }) {
  const spotValueUsd = quantity * priceUsd;
  const q = quoteSell({ priceUsd, liquidityUsd, quantity, feePct, slippageTolerancePct: Infinity, realismMode });
  const exitValueUsd = q.ok ? q.amountUsd : 0;
  return {
    spotValueUsd,
    exitValueUsd,
    unrealizedPnlUsd: spotValueUsd - costBasisUsd,
    unrealizedPnlPct: costBasisUsd > 0 ? ((spotValueUsd - costBasisUsd) / costBasisUsd) * 100 : 0,
  };
}

/**
 * What closing `quantity` would pay out, and the P&L against `costBasisUsd`,
 * if the price reached `levelPriceUsd` (a stop loss or take profit). Fee and
 * price impact are included. The pool's USD side of a constant-product pool
 * scales with sqrt(price), so liquidity is adjusted from today's to the level's.
 * @returns {{exitUsd:number, pnlUsd:number, pnlPct:number} | null}
 */
export function pnlAtLevel({ levelPriceUsd, currentPriceUsd, liquidityUsd, quantity, costBasisUsd, feePct, realismMode = true }) {
  if (!(levelPriceUsd > 0) || !(quantity > 0)) return null;
  const liq = liquidityUsd > 0 && currentPriceUsd > 0 ? liquidityUsd * Math.sqrt(levelPriceUsd / currentPriceUsd) : liquidityUsd;
  const q = quoteSell({ priceUsd: levelPriceUsd, liquidityUsd: liq, quantity, feePct, slippageTolerancePct: Infinity, realismMode });
  if (!q.ok) return null;
  const pnlUsd = q.amountUsd - costBasisUsd;
  return { exitUsd: q.amountUsd, pnlUsd, pnlPct: costBasisUsd > 0 ? (pnlUsd / costBasisUsd) * 100 : 0 };
}

/** Which trigger (if any) fires at this price. Stop loss wins if both somehow apply. */
export function checkTriggers({ priceUsd, stopLossPrice, takeProfitPrice }) {
  if (stopLossPrice != null && priceUsd <= stopLossPrice) return 'STOP_LOSS';
  if (takeProfitPrice != null && priceUsd >= takeProfitPrice) return 'TAKE_PROFIT';
  return null;
}

/**
 * Portfolio statistics from closed positions.
 * @param {{realizedPnlUsd:number, costUsd:number, openedAt:Date|string, closedAt:Date|string}[]} closed
 */
export function computeStats(closed) {
  const pnls = closed.map((p) => p.realizedPnlUsd);
  const wins = pnls.filter((x) => x > 0);
  const losses = pnls.filter((x) => x < 0);
  const grossWin = sum(wins);
  const grossLoss = -sum(losses);

  // Max drawdown on the cumulative realized P&L curve, in chronological order.
  const ordered = [...closed].sort((a, b) => new Date(a.closedAt) - new Date(b.closedAt));
  let equity = 0, peak = 0, maxDrawdownUsd = 0;
  const curve = [];
  for (const p of ordered) {
    equity += p.realizedPnlUsd;
    peak = Math.max(peak, equity);
    maxDrawdownUsd = Math.max(maxDrawdownUsd, peak - equity);
    curve.push({ time: new Date(p.closedAt).toISOString(), pnlUsd: equity });
  }

  const holdBuckets = { '<1m': 0, '1-10m': 0, '10m-1h': 0, '1-6h': 0, '6h+': 0 };
  for (const p of closed) {
    const mins = (new Date(p.closedAt) - new Date(p.openedAt)) / 60000;
    const key = mins < 1 ? '<1m' : mins < 10 ? '1-10m' : mins < 60 ? '10m-1h' : mins < 360 ? '1-6h' : '6h+';
    holdBuckets[key]++;
  }

  return {
    trades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: closed.length ? (wins.length / closed.length) * 100 : 0,
    totalRealizedPnlUsd: sum(pnls),
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : wins.length ? Infinity : 0,
    avgWinUsd: wins.length ? grossWin / wins.length : 0,
    avgLossUsd: losses.length ? -grossLoss / losses.length : 0,
    payoffRatio: median(losses) !== 0 ? Math.abs(median(wins) / median(losses)) : 0,
    bestTradeUsd: pnls.length ? Math.max(...pnls) : 0,
    worstTradeUsd: pnls.length ? Math.min(...pnls) : 0,
    maxDrawdownUsd,
    holdBuckets,
    pnlCurve: curve,
  };
}

function withToleranceCheck(quote, tolerancePct) {
  if (quote.priceImpactPct > MAX_IMPACT_HARD_CAP_PCT) {
    return { ok: false, reason: `Price impact ${quote.priceImpactPct.toFixed(2)}% is too high for this pool`, ...quote };
  }
  if (quote.priceImpactPct > tolerancePct) {
    return {
      ok: false,
      reason: `Price impact ${quote.priceImpactPct.toFixed(2)}% exceeds your ${tolerancePct}% slippage tolerance`,
      ...quote,
    };
  }
  return { ok: true, ...quote };
}

function fail(reason) {
  return { ok: false, reason };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
