// Server-side login gate for pages. Replaces Edge middleware, which Vercel
// services can't run: this runs in the page's normal Node.js runtime.

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, verifySession } from './session.js';

/** Redirects to /login?next=<path> unless the request has a valid session. */
export async function requireLogin(path) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!(await verifySession(token))) redirect(`/login?next=${encodeURIComponent(path)}`);
}
