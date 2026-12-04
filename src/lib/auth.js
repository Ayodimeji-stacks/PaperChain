import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import { prisma } from './db.js';
import { AuthError } from './errors.js';
import { SESSION_COOKIE, SESSION_DAYS, signSession, verifySession } from './session.js';

export const hashPassword = (pw) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

export async function startSession(userId) {
  const token = await signSession(userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSessionUserId() {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** The logged-in user, or throws AuthError (401). */
export async function requireUser() {
  const id = await getSessionUserId();
  const user = id && (await prisma.user.findUnique({ where: { id } }));
  if (!user) throw new AuthError();
  return user;
}
