import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { resetAccount } from '@/lib/trading/engine';

export const POST = route(async () => {
  const user = await requireUser();
  await resetAccount(user.id);
});
