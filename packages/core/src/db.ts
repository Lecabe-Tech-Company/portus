import { PrismaClient } from '@prisma/client';

const g = globalThis as unknown as { __portusPrisma?: PrismaClient };
export const prisma = g.__portusPrisma ?? (g.__portusPrisma = new PrismaClient());
export * from '@prisma/client';
