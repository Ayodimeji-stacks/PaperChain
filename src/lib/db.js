import { PrismaClient, Prisma } from '@prisma/client';

// Reuse one client across hot reloads in development.
const globalForPrisma = globalThis;
export const prisma = globalForPrisma.__prisma || new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.__prisma = prisma;

export { Prisma };

/** Number -> Prisma Decimal (handles tiny values like 1e-12). */
export const D = (n) => new Prisma.Decimal(Number.isFinite(n) ? n.toString() : '0');
/** Prisma Decimal (or null) -> number (or null). */
export const N = (d) => (d == null ? null : Number(d));
