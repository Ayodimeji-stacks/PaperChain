import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { buy } from '@/lib/schemas';
import { executeBuy } from '@/lib/trading/engine';

export const POST = route(async (req) => {
  const user = await requireUser();
  const b = await body(req, buy);
  return executeBuy({ userId: user.id, ...b });
});
