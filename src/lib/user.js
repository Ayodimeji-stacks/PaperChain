import { N } from './db.js';

/** The user fields safe to send to the browser. */
export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    balanceUsd: N(u.balanceUsd),
    startingBalanceUsd: N(u.startingBalanceUsd),
    currency: u.currency,
    showNative: u.showNative,
    slippageTolerancePct: N(u.slippageTolerancePct),
    feePct: N(u.feePct),
    realismMode: u.realismMode,
    lastResetAt: u.lastResetAt,
  };
}
