import { PrismaClient } from '@prisma/client';

const g = globalThis as unknown as { __plugwayPrisma?: PrismaClient };
export const prisma = g.__plugwayPrisma ?? (g.__plugwayPrisma = new PrismaClient());
export * from '@prisma/client';
