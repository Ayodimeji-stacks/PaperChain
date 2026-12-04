import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { getPortfolio } from '@/lib/trading/portfolio';

export const GET = route(async () => getPortfolio(await requireUser()));
