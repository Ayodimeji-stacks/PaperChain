import { route } from '@/lib/api';
import { listTokens, FILTER_KEYS } from '@/lib/pricing';
import { chain as chainSchema } from '@/lib/schemas';
import { z } from 'zod';

const timeframe = z.enum(['5m', '1h', '6h', '24h']);
const amount = z.coerce.number().nonnegative().finite();

// /api/tokens?chain=solana&timeframe=1h&minMarketCap=1000000&maxLiquidity=5000000 ...
export const GET = route(async (req) => {
  const p = new URL(req.url).searchParams;
  const chain = chainSchema.parse(p.get('chain') || 'solana');
  const tf = timeframe.parse(p.get('timeframe') || '1h');
  const filters = {};
  for (const k of FILTER_KEYS) if (p.get(k)) filters[k] = amount.parse(p.get(k));
  return { tokens: await listTokens(chain, tf, filters), filtered: Object.keys(filters).length > 0 };
});
