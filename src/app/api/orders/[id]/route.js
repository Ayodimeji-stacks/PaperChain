import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { releaseOrder } from '@/lib/trading/engine';
import { AppError } from '@/lib/errors';

export const DELETE = route(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  if (!(await releaseOrder(id, { userId: user.id }))) throw new AppError('Order is no longer pending', 409);
});
