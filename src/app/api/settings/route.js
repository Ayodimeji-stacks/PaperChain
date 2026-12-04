import { prisma, D } from '@/lib/db';
import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { settings } from '@/lib/schemas';
import { publicUser } from '@/lib/user';

export const PATCH = route(async (req) => {
  const user = await requireUser();
  const s = await body(req, settings);
  const data = { ...s };
  if (s.slippageTolerancePct != null) data.slippageTolerancePct = D(s.slippageTolerancePct);
  if (s.feePct != null) data.feePct = D(s.feePct);
  return { user: publicUser(await prisma.user.update({ where: { id: user.id }, data })) };
});
