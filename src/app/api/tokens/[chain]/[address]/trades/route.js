import { route } from '@/lib/api';
import { getRecentTrades } from '@/lib/pricing';
import { chain as chainSchema, address as addressSchema } from '@/lib/schemas';

export const GET = route(async (_req, { params }) => {
  const { chain, address } = await params;
  return { trades: await getRecentTrades(chainSchema.parse(chain), addressSchema.parse(address)).catch(() => []) };
});
