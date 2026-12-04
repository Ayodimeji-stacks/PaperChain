import { route, body } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { limitBuy } from '@/lib/schemas';
import { placeLimitBuy } from '@/lib/trading/engine';
import { prisma, N } from '@/lib/db';

export const GET = route(async () => {
  const user = await requireUser();
  const orders = await prisma.limitOrder.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  return {
    orders: orders.map((o) => ({
      ...o,
      amountUsd: N(o.amountUsd),
      triggerPriceUsd: N(o.triggerPriceUsd),
      stopLossPrice: N(o.stopLossPrice),
      takeProfitPrice: N(o.takeProfitPrice),
    })),
  };
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const o = await body(req, limitBuy);
  const order = await placeLimitBuy({ userId: user.id, ...o });
  return { orderId: order.id };
});
