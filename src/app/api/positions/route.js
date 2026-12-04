import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { getOpenPositions } from '@/lib/trading/portfolio';

// Open positions, optionally for one token: /api/positions?chain=solana&address=...
export const GET = route(async (req) => {
  const user = await requireUser();
  const p = new URL(req.url).searchParams;
  const chain = p.get('chain') || undefined;
  const tokenAddress = (chain && p.get('address')) || undefined;
  return { positions: await getOpenPositions(user, { chain, tokenAddress }) };
});
