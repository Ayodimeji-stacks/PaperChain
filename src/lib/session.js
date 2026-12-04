// Session tokens: a signed JWT in an httpOnly cookie. This file has no Next.js
// imports so middleware (edge runtime) can use it too.

import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'pc_session';
export const SESSION_DAYS = 7;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error('AUTH_SECRET must be set to a random string of at least 32 characters');
  return new TextEncoder().encode(s);
}

export async function signSession(userId) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
}

/** Returns the user id, or null if the token is missing, invalid or expired. */
export async function verifySession(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    return payload.sub || null;
  } catch {
    return null;
  }
}
