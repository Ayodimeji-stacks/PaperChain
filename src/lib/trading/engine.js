// Trade execution. Used by the API routes and the worker.
// Rules:
//   - Prices are always fetched here on the server, never taken from the browser.
//   - Balance and position updates are conditional writes inside a transaction,
//     so double-clicks or the worker racing a user can't double-spend or double-sell.

import { prisma, D, N } from '../db.js';
import { AppError } from '../errors.js';
import { getToken, getNativePriceUsd, addrKey, getChain } from '../pricing/index.js';
import { toUsd } from '../currency.js';
import { quoteBuy, quoteSell } from './math.js';

const MAX_PRICE_AGE_MS = 15_000;
const MIN_TRADE_USD = 0.01;

function settingsOf(user) {
  return {
    feePct: N(user.feePct),
    slippageTolerancePct: N(user.slippageTolerancePct),
    realismMode: user.realismMode,
  };
}

async function freshToken(chain, address, prefetched) {
  const token = prefetched || (await getToken(chain, address, { maxAgeMs: 3000 }).catch(() => null));
  if (!token || !token.priceUsd) throw new AppError('Could not get a price for this token right now');
  if (Date.now() - token.fetchedAt > MAX_PRICE_AGE_MS) throw new AppError('Price data is stale, try again');
  return token;
}

function validateTriggers(priceUsd, stopLossPrice, takeProfitPrice) {
  if (stopLossPrice != null && !(stopLossPrice > 0 && stopLossPrice < priceUsd))
    throw new AppError('Stop loss must be below the current market cap / price');
  if (takeProfitPrice != null && !(takeProfitPrice > priceUsd))
    throw new AppError('Take profit must be above the current market cap / price');
}

/** Quote a buy without executing it (for the buy box preview). */
export async function previewBuy({ user, chain, address, amount, unit }) {
  getChain(chain);
  const amountUsd = await toUsd(amount, unit, chain);
  const token = await freshToken(chain, address);
  return { token, quote: quoteBuy({ ...settingsOf(user), priceUsd: token.priceUsd, liquidityUsd: token.liquidityUsd, amountUsd }) };
}

/** Quote selling a fraction of a position without executing it. */
export async function previewSell({ user, positionId, fraction }) {
  const pos = await prisma.position.findFirst({ where: { id: positionId, userId: user.id, status: 'OPEN' } });
  if (!pos) throw new AppError('Position not found', 404);
  const token = await freshToken(pos.chain, pos.tokenAddress);
  const quantity = N(pos.quantity) * fraction;
  return { token, quote: quoteSell({ ...settingsOf(user), priceUsd: token.priceUsd, liquidityUsd: token.liquidityUsd, quantity }) };
}

/**
 * Market buy.
 * @param {object} p
 * @param {string} p.userId
 * @param {string} p.chain
 * @param {string} p.address
 * @param {number} [p.amountUsd]  USD to spend (fee included). Or give amount + unit.
 * @param {number} [p.amount]
 * @param {'USD'|'GBP'|'EUR'|'NATIVE'} [p.unit]
 * @param {number|null} [p.stopLossPrice]
 * @param {number|null} [p.takeProfitPrice]
 * @param {'MANUAL'|'LIMIT'} [p.trigger]
 * @param {boolean} [p.prepaid]  balance was already reserved (limit orders)
 * @param {object} [p.token]  prefetched token data (worker)
 */
export async function executeBuy(p) {
  getChain(p.chain);
  const user = await prisma.user.findUnique({ where: { id: p.userId } });
  if (!user) throw new AppError('User not found', 404);

  const amountUsd = p.amountUsd ?? (await toUsd(p.amount, p.unit, p.chain));
  if (!(amountUsd >= MIN_TRADE_USD)) throw new AppError('Amount is too small');

  const [token, nativePriceUsd] = await Promise.all([freshToken(p.chain, p.address, p.token), getNativePriceUsd(p.chain)]);
  const quote = quoteBuy({ ...settingsOf(user), priceUsd: token.priceUsd, liquidityUsd: token.liquidityUsd, amountUsd });
  if (!quote.ok) throw new AppError(quote.reason);
  validateTriggers(token.priceUsd, p.stopLossPrice ?? null, p.takeProfitPrice ?? null);

  const tokenAddress = addrKey(p.chain, token.address || p.address);

  return prisma.$transaction(async (tx) => {
    if (!p.prepaid) {
      const debit = await tx.user.updateMany({
        where: { id: user.id, balanceUsd: { gte: D(amountUsd) } },
        data: { balanceUsd: { decrement: D(amountUsd) } },
      });
      if (debit.count === 0) throw new AppError('Insufficient balance');
    }

    const triggers = {
      ...(p.stopLossPrice !== undefined && { stopLossPrice: p.stopLossPrice == null ? null : D(p.stopLossPrice) }),
      ...(p.takeProfitPrice !== undefined && { takeProfitPrice: p.takeProfitPrice == null ? null : D(p.takeProfitPrice) }),
    };

    const existing = await tx.position.findFirst({ where: { userId: user.id, chain: p.chain, tokenAddress, status: 'OPEN' } });
    const position = existing
      ? await tx.position.update({
          where: { id: existing.id },
          data: { quantity: { increment: D(quote.quantity) }, costBasisUsd: { increment: D(amountUsd) }, ...triggers },
        })
      : await tx.position.create({
          data: {
            userId: user.id,
            chain: p.chain,
            tokenAddress,
            symbol: token.symbol || '?',
            name: token.name || token.symbol || 'Unknown',
            quantity: D(quote.quantity),
            costBasisUsd: D(amountUsd),
            ...triggers,
          },
        });

    const fill = await tx.fill.create({
      data: {
        positionId: position.id,
        side: 'BUY',
        trigger: p.trigger || 'MANUAL',
        quantity: D(quote.quantity),
        marketPriceUsd: D(quote.marketPriceUsd),
        execPriceUsd: D(quote.execPriceUsd),
        amountUsd: D(amountUsd),
        feeUsd: D(quote.feeUsd),
        priceImpactPct: D(quote.priceImpactPct),
        nativePriceUsd: D(nativePriceUsd),
      },
    });
    return { positionId: position.id, fillId: fill.id, quote };
  });
}

/**
 * Market sell of `fraction` (0 < fraction <= 1) of an open position.
 * `force` skips the slippage tolerance (stop loss / take profit must exit).
 */
export async function executeSell({ userId, positionId, fraction, trigger = 'MANUAL', force = false, token: prefetched }) {
  if (!(fraction > 0 && fraction <= 1)) throw new AppError('Sell fraction must be between 0 and 100%');
  const [user, pos] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.position.findFirst({ where: { id: positionId, userId, status: 'OPEN' } }),
  ]);
  if (!user || !pos) throw new AppError('Position not found', 404);

  const [token, nativePriceUsd] = await Promise.all([freshToken(pos.chain, pos.tokenAddress, prefetched), getNativePriceUsd(pos.chain)]);
  const heldQty = N(pos.quantity);
  const fullClose = fraction === 1;
  const quantity = fullClose ? heldQty : heldQty * fraction;

  const quote = quoteSell({
    ...settingsOf(user),
    slippageTolerancePct: force ? Infinity : N(user.slippageTolerancePct),
    priceUsd: token.priceUsd,
    liquidityUsd: token.liquidityUsd,
    quantity,
  });
  const forcedFill = force && quote.amountUsd != null; // past the hard cap but we must exit
  if (!quote.ok && !forcedFill) throw new AppError(quote.reason);

  const costPortion = fullClose ? N(pos.costBasisUsd) : N(pos.costBasisUsd) * fraction;
  const pnl = quote.amountUsd - costPortion;

  return prisma.$transaction(async (tx) => {
    // Only succeeds if nobody else sold from this position since we read it.
    const upd = await tx.position.updateMany({
      where: { id: pos.id, status: 'OPEN', quantity: pos.quantity },
      data: fullClose
        ? { quantity: D(0), costBasisUsd: D(0), realizedPnlUsd: { increment: D(pnl) }, status: 'CLOSED', closedAt: new Date() }
        : { quantity: { decrement: D(quantity) }, costBasisUsd: { decrement: D(costPortion) }, realizedPnlUsd: { increment: D(pnl) } },
    });
    if (upd.count === 0) throw new AppError('Position changed while selling, please try again', 409);

    await tx.user.update({ where: { id: userId }, data: { balanceUsd: { increment: D(quote.amountUsd) } } });
    const fill = await tx.fill.create({
      data: {
        positionId: pos.id,
        side: 'SELL',
        trigger,
        quantity: D(quantity),
        marketPriceUsd: D(quote.marketPriceUsd),
        execPriceUsd: D(quote.execPriceUsd),
        amountUsd: D(quote.amountUsd),
        feeUsd: D(quote.feeUsd),
        priceImpactPct: D(quote.priceImpactPct),
        nativePriceUsd: D(nativePriceUsd),
        realizedPnlUsd: D(pnl),
      },
    });
    return { positionId: pos.id, fillId: fill.id, realizedPnlUsd: pnl, closed: fullClose, quote };
  });
}

/** Set or clear stop loss / take profit on an open position. null clears. */
export async function updateTriggers({ userId, positionId, stopLossPrice, takeProfitPrice }) {
  const pos = await prisma.position.findFirst({ where: { id: positionId, userId, status: 'OPEN' } });
  if (!pos) throw new AppError('Position not found', 404);
  const token = await freshToken(pos.chain, pos.tokenAddress);
  validateTriggers(token.priceUsd, stopLossPrice ?? null, takeProfitPrice ?? null);
  return prisma.position.update({
    where: { id: pos.id },
    data: {
      ...(stopLossPrice !== undefined && { stopLossPrice: stopLossPrice == null ? null : D(stopLossPrice) }),
      ...(takeProfitPrice !== undefined && { takeProfitPrice: takeProfitPrice == null ? null : D(takeProfitPrice) }),
    },
  });
}

/** Place a buy-limit order: reserves the amount now, worker fills when price <= trigger. */
export async function placeLimitBuy({ userId, chain, address, amount, unit, triggerPriceUsd, stopLossPrice = null, takeProfitPrice = null }) {
  getChain(chain);
  const amountUsd = await toUsd(amount, unit, chain);
  if (!(amountUsd >= MIN_TRADE_USD)) throw new AppError('Amount is too small');
  const token = await freshToken(chain, address);
  if (!(triggerPriceUsd > 0 && triggerPriceUsd < token.priceUsd))
    throw new AppError('Limit level must be below the current market cap / price (use a market buy otherwise)');
  if (stopLossPrice != null && !(stopLossPrice < triggerPriceUsd)) throw new AppError('Stop loss must be below the limit level');
  if (takeProfitPrice != null && !(takeProfitPrice > triggerPriceUsd)) throw new AppError('Take profit must be above the limit level');

  return prisma.$transaction(async (tx) => {
    const debit = await tx.user.updateMany({
      where: { id: userId, balanceUsd: { gte: D(amountUsd) } },
      data: { balanceUsd: { decrement: D(amountUsd) } },
    });
    if (debit.count === 0) throw new AppError('Insufficient balance');
    return tx.limitOrder.create({
      data: {
        userId,
        chain,
        tokenAddress: addrKey(chain, token.address || address),
        symbol: token.symbol || '?',
        name: token.name || token.symbol || 'Unknown',
        amountUsd: D(amountUsd),
        triggerPriceUsd: D(triggerPriceUsd),
        stopLossPrice: stopLossPrice == null ? null : D(stopLossPrice),
        takeProfitPrice: takeProfitPrice == null ? null : D(takeProfitPrice),
      },
    });
  });
}

/** Cancel (or fail) a pending order and refund its reserved amount. Returns false if it wasn't pending. */
export async function releaseOrder(orderId, { userId, status = 'CANCELLED', failReason = null } = {}) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.limitOrder.findFirst({ where: { id: orderId, ...(userId && { userId }) } });
    if (!order) throw new AppError('Order not found', 404);
    const upd = await tx.limitOrder.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status, failReason } });
    if (upd.count === 0) return false;
    await tx.user.update({ where: { id: order.userId }, data: { balanceUsd: { increment: order.amountUsd } } });
    return true;
  });
}

/** Wipe positions and orders and restore the starting balance, at most once per cooldown. */
export async function resetAccount(userId) {
  const hours = Number(process.env.RESET_COOLDOWN_HOURS ?? 24);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user.lastResetAt && Date.now() - user.lastResetAt.getTime() < hours * 3_600_000) {
    const next = new Date(user.lastResetAt.getTime() + hours * 3_600_000);
    throw new AppError(`You can reset again after ${next.toUTCString()}`, 429);
  }
  await prisma.$transaction([
    prisma.position.deleteMany({ where: { userId } }),
    prisma.limitOrder.deleteMany({ where: { userId } }),
    prisma.user.update({ where: { id: userId }, data: { balanceUsd: user.startingBalanceUsd, lastResetAt: new Date() } }),
  ]);
}
