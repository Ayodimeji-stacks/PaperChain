import { requireLogin } from '@/lib/requireLogin';

// Logged-out visitors go to the login page, then come back here.
export default async function Layout({ children }) {
  await requireLogin('/portfolio');
  return children;
}
