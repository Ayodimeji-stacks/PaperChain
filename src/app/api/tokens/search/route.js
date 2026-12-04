import { route } from '@/lib/api';
import { searchTokens } from '@/lib/pricing';

export const GET = route(async (req) => {
  const q = (new URL(req.url).searchParams.get('q') || '').slice(0, 100);
  return { tokens: await searchTokens(q) };
});
