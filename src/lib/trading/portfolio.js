// Builds the portfolio view: balance, open positions marked to live prices,
// closed-trade history and stats. Everything returned is plain numbers in USD,
// plus native-coin P&L per position (using the native price stored on each fill).

import { prisma, N } from '../db.js';
import { getPrices, getNativePriceUsd, getChain, addrKey } from '../pricing/index.js';
import { markToMarket, computeStats } from './math.js';

/** Circulating supply implied by live data (market cap / price), used to show levels as market cap. */
const supplyOf = (v) => (v?.marketCapUsd && v?.priceUsd ? v.marketCapUsd / v.priceUsd : null);

function fillsSummary(fills) {
  let boughtQty = 0, boughtNative = 0, soldQty = 0, soldNative = 0, soldUsd = 0, boughtUsd = 0, feesUsd = 0;
  for (const f of fills) {
    const usd = N(f.amountUsd);
    const native = N(f.nativePriceUsd) > 0 ? usd / N(f.nativePriceUsd) : 0;
    feesUsd += N(f.feeUsd);
    if (f.side === 'BUY') { boughtQty += N(f.quantity); boughtNative += native; boughtUsd += usd; }
    else { soldQty += N(f.quantity); soldNative += native; soldUsd += usd; }
  }
  return { boughtQty, boughtNative, soldQty, soldNative, soldUsd, boughtUsd, feesUsd };
}

function serializeFill(f) {
  return {
    id: f.id,
    side: f.side,
    trigger: f.trigger,
    quantity: N(f.quantity),
    marketPriceUsd: N(f.marketPriceUsd),
    execPriceUsd: N(f.execPriceUsd),
    amountUsd: N(f.amountUsd),
    feeUsd: N(f.feeUsd),
    priceImpactPct: N(f.priceImpactPct),
    nativePriceUsd: N(f.nativePriceUsd),
    realizedPnlUsd: N(f.realizedPnlUsd),
    createdAt: f.createdAt,
  };
}

function basePosition(p) {
  return {
    id: p.id,
    chain: p.chain,
    native: getChain(p.chain).native,
    tokenAddress: p.tokenAddress,
    symbol: p.symbol,
    name: p.name,
    status: p.status,
    quantity: N(p.quantity),
    costBasisUsd: N(p.costBasisUsd),
    realizedPnlUsd: N(p.realizedPnlUsd),
    stopLossPrice: N(p.stopLossPrice),
    takeProfitPrice: N(p.takeProfitPrice),
    openedAt: p.openedAt,
    closedAt: p.closedAt,
  };
}

/** Open positions with live prices. Optionally filter to one token. */
export async function getOpenPositions(user, { chain, tokenAddress } = {}) {
  const open = await prisma.position.findMany({
    where: { userId: user.id, status: 'OPEN', ...(chain && { chain }), ...(tokenAddress && { tokenAddress: addrKey(chain, tokenAddress) }) },
    include: { fills: { orderBy: { createdAt: 'asc' } } },
    orderBy: { openedAt: 'desc' },
  });

  // One price request per chain, covering every open token.
  const byChain = new Map();
  for (const p of open) {
    if (!byChain.has(p.chain)) byChain.set(p.chain, new Set());
    byChain.get(p.chain).add(p.tokenAddress);
  }
  const prices = new Map();
  const natives = new Map();
  await Promise.all(
    [...byChain].map(async ([c, addrs]) => {
      const [m, nat] = await Promise.all([getPrices(c, [...addrs]).catch(() => new Map()), getNativePriceUsd(c).catch(() => null)]);
      for (const [a, v] of m) prices.set(`${c}:${a}`, v);
      natives.set(c, nat);
    }),
  );

  const settings = { feePct: N(user.feePct), realismMode: user.realismMode };
  return open.map((p) => {
    const base = basePosition(p);
    const live = prices.get(`${p.chain}:${p.tokenAddress}`);
    const s = fillsSummary(p.fills);
    const nativeNow = natives.get(p.chain);
    let mtm = null;
    if (live?.priceUsd) {
      mtm = markToMarket({ ...settings, priceUsd: live.priceUsd, liquidityUsd: live.liquidityUsd, quantity: base.quantity, costBasisUsd: base.costBasisUsd });
    }
    const remainingShare = s.boughtQty > 0 ? base.quantity / s.boughtQty : 0;
    return {
      ...base,
      priceUsd: live?.priceUsd ?? null,
      liquidityUsd: live?.liquidityUsd ?? null,
      marketCapUsd: live?.marketCapUsd ?? null,
      supply: supplyOf(live),
      avgEntryPriceUsd: s.boughtQty > 0 ? s.boughtUsd / s.boughtQty : null,
      valueUsd: mtm?.spotValueUsd ?? null,
      exitValueUsd: mtm?.exitValueUsd ?? null,
      unrealizedPnlUsd: mtm?.unrealizedPnlUsd ?? null,
      unrealizedPnlPct: mtm?.unrealizedPnlPct ?? null,
      realizedPnlNative: s.soldNative - s.boughtNative * (s.boughtQty > 0 ? s.soldQty / s.boughtQty : 0),
      unrealizedPnlNative: mtm && nativeNow ? mtm.spotValueUsd / nativeNow - s.boughtNative * remainingShare : null,
      feesUsd: s.feesUsd,
      fills: p.fills.map(serializeFill),
    };
  });
}

export async function getPortfolio(user) {
  const [openPositions, closed, pendingOrders] = await Promise.all([
    getOpenPositions(user),
    prisma.position.findMany({
      where: { userId: user.id, status: 'CLOSED' },
      include: { fills: { orderBy: { createdAt: 'asc' } } },
      orderBy: { closedAt: 'desc' },
      take: 500,
    }),
    prisma.limitOrder.findMany({ where: { userId: user.id, status: 'PENDING' }, orderBy: { createdAt: 'desc' } }),
  ]);

  // Supply for tokens with pending orders, so their levels can show as market cap.
  const orderSupply = new Map();
  const orderChains = new Map();
  for (const o of pendingOrders) {
    if (!orderChains.has(o.chain)) orderChains.set(o.chain, new Set());
    orderChains.get(o.chain).add(o.tokenAddress);
  }
  await Promise.all(
    [...orderChains].map(async ([c, addrs]) => {
      const m = await getPrices(c, [...addrs]).catch(() => new Map());
      for (const [a, v] of m) orderSupply.set(`${c}:${a}`, supplyOf(v));
    }),
  );

  const history = closed.map((p) => {
    const s = fillsSummary(p.fills);
    const realized = N(p.realizedPnlUsd);
    return {
      ...basePosition(p),
      boughtUsd: s.boughtUsd,
      soldUsd: s.soldUsd,
      realizedPnlPct: s.boughtUsd > 0 ? (realized / s.boughtUsd) * 100 : 0,
      realizedPnlNative: s.soldNative - s.boughtNative,
      exitTrigger: p.fills.at(-1)?.trigger ?? 'MANUAL',
      feesUsd: s.feesUsd,
      fills: p.fills.map(serializeFill),
    };
  });

  const stats = computeStats(history.map((h) => ({ realizedPnlUsd: h.realizedPnlUsd,openedAt: h.openedAt, closedAt: h.closedAt })));
  const balanceUsd = N(user.balanceUsd);
  const reservedUsd = pendingOrders.reduce((s, o) => s + N(o.amountUsd), 0);
  const openValueUsd = openPositions.reduce((s, p) => s + (p.valueUsd ?? p.costBasisUsd), 0);
  const unrealizedPnlUsd = openPositions.reduce((s, p) => s + (p.unrealizedPnlUsd ?? 0), 0);
  // Partial sells on still-open positions count as realized too.
  const openRealizedUsd = openPositions.reduce((s, p) => s + p.realizedPnlUsd, 0);

  return {
    balanceUsd,
    reservedUsd,
    startingBalanceUsd: N(user.startingBalanceUsd),
    equityUsd: balanceUsd + reservedUsd + openValueUsd,
    unrealizedPnlUsd,
    realizedPnlUsd: stats.totalRealizedPnlUsd + openRealizedUsd,
    stats,
    openPositions,
    history,
    orders: pendingOrders.map((o) => ({
      id: o.id,
      chain: o.chain,
      tokenAddress: o.tokenAddress,
      symbol: o.symbol,
      amountUsd: N(o.amountUsd),
      triggerPriceUsd: N(o.triggerPriceUsd),
      stopLossPrice: N(o.stopLossPrice),
      takeProfitPrice: N(o.takeProfitPrice),
      supply: orderSupply.get(`${o.chain}:${o.tokenAddress}`) ?? null,
      createdAt: o.createdAt,
    })),
  };
}
