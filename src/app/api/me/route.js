import { route } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { publicUser } from '@/lib/user';

export const GET = route(async () => ({ user: publicUser(await requireUser()) }));
