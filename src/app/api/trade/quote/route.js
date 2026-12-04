import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { quote } from '@/lib/schemas';
import { previewBuy, previewSell } from '@/lib/trading/engine';

// Preview a trade (fee, price impact, tokens received) without executing it.
export const POST = route(async (req) => {
  const user = await requireUser();
  const q = await body(req, quote);
  const r = q.side === 'BUY' ? await previewBuy({ user, ...q }) : await previewSell({ user, ...q });
  return { quote: r.quote, priceUsd: r.token.priceUsd };
});
