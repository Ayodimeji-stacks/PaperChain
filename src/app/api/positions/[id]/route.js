import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { triggers } from '@/lib/schemas';
import { updateTriggers } from '@/lib/trading/engine';

// Set or clear stop loss / take profit on an open position.
export const PATCH = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const t = await body(req, triggers);
  await updateTriggers({ userId: user.id, positionId: id, ...t });
});
