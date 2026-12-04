import { prisma } from '@/lib/db';
import { route, body } from '@/lib/api';
import { credentials } from '@/lib/schemas';
import { verifyPassword, startSession } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { publicUser } from '@/lib/user';

export const POST = route(async (req) => {
  const { email, password } = await body(req, credentials);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new AppError('Wrong email or password', 401);
  await startSession(user.id);
  return { user: publicUser(user) };
});
