import { z } from 'zod';
import { CHAIN_IDS } from './pricing/chains.js';

export const chain = z.enum(CHAIN_IDS);
export const address = z.string().trim().min(20).max(64);
export const unit = z.enum(['USD', 'GBP', 'EUR', 'NATIVE']);
const price = z.number().positive().finite();

export const credentials = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

export const buy = z.object({
  chain,
  address,
  amount: z.number().positive().finite(),
  unit,
  stopLossPrice: price.nullable().optional(),
  takeProfitPrice: price.nullable().optional(),
});

export const limitBuy = buy.extend({ triggerPriceUsd: price });

export const sell = z.object({
  positionId: z.string().min(1),
  fraction: z.number().gt(0).max(1),
});

export const quote = z.discriminatedUnion('side', [
  z.object({ side: z.literal('BUY'), chain, address, amount: z.number().positive().finite(), unit }),
  z.object({ side: z.literal('SELL'), positionId: z.string().min(1), fraction: z.number().gt(0).max(1) }),
]);

export const triggers = z.object({
  stopLossPrice: price.nullable().optional(),
  takeProfitPrice: price.nullable().optional(),
});

export const settings = z
  .object({
    currency: z.enum(['USD', 'GBP', 'EUR']),
    showNative: z.boolean(),
    slippageTolerancePct: z.number().min(0.1).max(50),
    feePct: z.number().min(0).max(10),
    realismMode: z.boolean(),
  })
  .partial();
