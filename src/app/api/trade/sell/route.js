import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { sell } from '@/lib/schemas';
import { executeSell } from '@/lib/trading/engine';

export const POST = route(async (req) => {
  const user = await requireUser();
  const s = await body(req, sell);
  return executeSell({ userId: user.id, ...s });
});
