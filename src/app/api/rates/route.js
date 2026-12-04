import { route } from '@/lib/api';
import { getDisplayRates } from '@/lib/currency';
import { chain as chainSchema } from '@/lib/schemas';

// Fiat rates + the native coin price for a chain, so the browser can show the
// user's money in their chosen currency.
export const GET = route(async (req) => {
  const chain = chainSchema.parse(new URL(req.url).searchParams.get('chain') || 'solana');
  return getDisplayRates(chain);
});
