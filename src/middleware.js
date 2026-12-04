import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySession } from './lib/session.js';

// Pages that need a login. API routes check the session themselves.
export const config = { matcher: ['/portfolio/:path*', '/settings/:path*'] };

export async function middleware(req) {
  const userId = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (userId) return NextResponse.next();
  const url = new URL('/login', req.url);
  url.searchParams.set('next', req.nextUrl.pathname);
  return NextResponse.redirect(url);
}
