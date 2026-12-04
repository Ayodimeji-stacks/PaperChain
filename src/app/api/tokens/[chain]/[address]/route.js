import { route } from '@/lib/api';
import { getToken } from '@/lib/pricing';
import { chain as chainSchema, address as addressSchema } from '@/lib/schemas';
import { AppError } from '@/lib/errors';

export const GET = route(async (_req, { params }) => {
  const { chain, address } = await params;
  const token = await getToken(chainSchema.parse(chain), addressSchema.parse(address)).catch(() => null);
  if (!token?.priceUsd) throw new AppError('Token not found on this chain', 404);
  return { token };
});
