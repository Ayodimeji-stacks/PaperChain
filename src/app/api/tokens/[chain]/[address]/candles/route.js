import { route } from '@/lib/api';
import { getCandles, addrKey, INTERVALS } from '@/lib/pricing';
import { hasSecondCandles } from '@/lib/pricing/chains';
import { bucketStart } from '@/lib/pricing/intervals';
import { chain as chainSchema, address as addressSchema } from '@/lib/schemas';
import { prisma, N } from '@/lib/db';
import { z } from 'zod';

const interval = z.enum(Object.keys(INTERVALS));

/** Build candles from prices the worker stored, for tokens no provider covers. */
async function candlesFromTicks(chain, address, iv) {
  const since = new Date(Date.now() - INTERVALS[iv] * 300 * 1000);
  const ticks = await prisma.priceTick.findMany({
    where: { chain, tokenAddress: addrKey(chain, address), createdAt: { gte: since } },
    orderBy: { createdAt: 'asc' },
  });
  const out = [];
  for (const t of ticks) {
    const time = bucketStart(iv, Math.floor(t.createdAt.getTime() / 1000));
    const p = N(t.priceUsd);
    const last = out.at(-1);
    if (last && last.time === time) {
      last.high = Math.max(last.high, p);
      last.low = Math.min(last.low, p);
      last.close = p;
    } else out.push({ time, open: p, high: p, low: p, close: p, volume: 0 });
  }
  return out;
}

export const GET = route(async (req, { params }) => {
  const { chain: c, address: a } = await params;
  const chain = chainSchema.parse(c);
  const address = addressSchema.parse(a);
  const iv = interval.parse(new URL(req.url).searchParams.get('interval') || '1h');
  if (INTERVALS[iv] < 60 && !hasSecondCandles(chain)) return { candles: [], source: 'unsupported' };
  let candles = await getCandles(chain, address, iv);
  let source = 'provider';
  if (!candles.length) {
    candles = await candlesFromTicks(chain, address, iv);
    source = 'ticks';
  }
  return { candles, source };
});
