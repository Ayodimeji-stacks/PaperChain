// PaperChain price worker. Run alongside the web app:  npm run worker
//
// Every WORKER_INTERVAL_MS it:
//   1. fetches live prices for every token with an open position or pending
//      limit order (one request per chain per 100 tokens),
//   2. stores a price tick (used to draw charts for tokens no provider covers),
//   3. closes positions whose stop loss / take profit was crossed,
//   4. fills buy-limit orders whose trigger price was reached.
// Fills happen at the price the worker observed, not the exact trigger price,
// the same way a real fast dump gaps through a stop.

import { prisma, D, N } from '../src/lib/db.js';
import { getPrices, addrKey } from '../src/lib/pricing/index.js';
import { checkTriggers } from '../src/lib/trading/math.js';
import { executeSell, executeBuy } from '../src/lib/trading/engine.js';

const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS || 15_000);
const TICK_RETENTION_DAYS = 7;
let running = true;

const log = (...a) => console.log(new Date().toISOString(), ...a);

async function loadWatchlist() {
  const [positions, orders] = await Promise.all([
    prisma.position.findMany({
      where: { status: 'OPEN' },
      select: { id: true, userId: true, chain: true, tokenAddress: true, stopLossPrice: true, takeProfitPrice: true },
    }),
    prisma.limitOrder.findMany({ where: { status: 'PENDING' } }),
  ]);
  const tokens = new Map(); // chain -> Set(address)
  for (const x of [...positions, ...orders]) {
    if (!tokens.has(x.chain)) tokens.set(x.chain, new Set());
    tokens.get(x.chain).add(x.tokenAddress);
  }
  return { positions, orders, tokens };
}

async function fetchAllPrices(tokens) {
  const prices = new Map(); // `${chain}:${addr}` -> price info
  for (const [chain, set] of tokens) {
    try {
      const m = await getPrices(chain, [...set]);
      for (const [addr, p] of m) if (p?.priceUsd) prices.set(`${chain}:${addrKey(chain, addr)}`, { ...p, fetchedAt: Date.now() });
    } catch (err) {
      log(`[prices] ${chain} failed:`, err.message);
    }
  }
  return prices;
}

async function storeTicks(prices) {
  const data = [...prices].map(([key, p]) => {
    const i = key.indexOf(':');
    return { chain: key.slice(0, i), tokenAddress: key.slice(i + 1), priceUsd: D(p.priceUsd) };
  });
  if (data.length) await prisma.priceTick.createMany({ data });
}

async function runTriggers(positions, prices) {
  for (const pos of positions) {
    const p = prices.get(`${pos.chain}:${pos.tokenAddress}`);
    if (!p) continue;
    const trigger = checkTriggers({ priceUsd: p.priceUsd, stopLossPrice: N(pos.stopLossPrice), takeProfitPrice: N(pos.takeProfitPrice) });
    if (!trigger) continue;
    try {
      const r = await executeSell({ userId: pos.userId, positionId: pos.id, fraction: 1, trigger, force: true, token: p });
      log(`[${trigger}] closed ${pos.id} at ${p.priceUsd}, pnl $${r.realizedPnlUsd.toFixed(2)}`);
    } catch (err) {
      log(`[${trigger}] could not close ${pos.id}:`, err.message);
    }
  }
}

async function runLimitOrders(orders, prices) {
  for (const o of orders) {
    const p = prices.get(`${o.chain}:${o.tokenAddress}`);
    if (!p || p.priceUsd > N(o.triggerPriceUsd)) continue;

    // Claim the order first so a cancel or a second worker can't race us.
    const claim = await prisma.limitOrder.updateMany({ where: { id: o.id, status: 'PENDING' }, data: { status: 'FILLED' } });
    if (claim.count === 0) continue;
    try {
      await executeBuy({
        userId: o.userId,
        chain: o.chain,
        address: o.tokenAddress,
        amountUsd: N(o.amountUsd),
        stopLossPrice: N(o.stopLossPrice),
        takeProfitPrice: N(o.takeProfitPrice),
        trigger: 'LIMIT',
        prepaid: true,
        token: { ...p, address: o.tokenAddress, symbol: o.symbol, name: o.name },
      });
      log(`[LIMIT] filled ${o.id} at ${p.priceUsd}`);
    } catch (err) {
      // Refund the reserved amount and record why.
      await prisma.$transaction([
        prisma.limitOrder.update({ where: { id: o.id }, data: { status: 'FAILED', failReason: err.message.slice(0, 200) } }),
        prisma.user.update({ where: { id: o.userId }, data: { balanceUsd: { increment: o.amountUsd } } }),
      ]);
      log(`[LIMIT] order ${o.id} failed and was refunded:`, err.message);
    }
  }
}

async function pruneTicks() {
  const cutoff = new Date(Date.now() - TICK_RETENTION_DAYS * 86_400_000);
  const { count } = await prisma.priceTick.deleteMany({ where: { createdAt: { lt: cutoff } } });
  if (count) log(`[ticks] pruned ${count}`);
}

async function loop() {
  log(`worker started, interval ${INTERVAL_MS}ms`);
  let n = 0;
  while (running) {
    const started = Date.now();
    try {
      const { positions, orders, tokens } = await loadWatchlist();
      if (tokens.size) {
        const prices = await fetchAllPrices(tokens);
        await storeTicks(prices);
        await runTriggers(positions.filter((p) => p.stopLossPrice || p.takeProfitPrice), prices);
        await runLimitOrders(orders, prices);
      }
      if (n++ % 240 === 0) await pruneTicks();
    } catch (err) {
      log('[loop] error:', err);
    }
    await new Promise((r) => setTimeout(r, Math.max(0, INTERVAL_MS - (Date.now() - started))));
  }
  await prisma.$disconnect();
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { running = false; log('stopping…'); });
loop();
