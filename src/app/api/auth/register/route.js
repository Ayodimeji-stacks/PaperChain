import { prisma } from '@/lib/db';
import { route, body } from '@/lib/api';
import { credentials } from '@/lib/schemas';
import { hashPassword, startSession } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { publicUser } from '@/lib/user';

export const POST = route(async (req) => {
  const { email, password } = await body(req, credentials);
  if (await prisma.user.findUnique({ where: { email } })) throw new AppError('An account with that email already exists', 409);
  const user = await prisma.user.create({ data: { email, passwordHash: await hashPassword(password) } });
  await startSession(user.id);
  return { user: publicUser(user) };
});
