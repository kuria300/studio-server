import "dotenv/config"
import { PrismaClient } from "../../generated/prisma"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"

const globalPrisma = globalThis as unknown as { prisma?: PrismaClient , pool?: Pool};

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max:10,
    idleTimeoutMillis:20000,
    connectionTimeoutMillis:10000,
})

const adapter = new PrismaPg(pool)

export const prisma = globalPrisma.prisma ?? new PrismaClient({ adapter, log: process.env.NODE_ENV === "development" ? ["query", "warn", "error"] : ["error"]})


if (process.env.NODE_ENV === "development") {
  globalPrisma.prisma = prisma;
  globalPrisma.pool = pool;
}
