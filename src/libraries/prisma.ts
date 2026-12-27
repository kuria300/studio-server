import "dotenv/config"
import { PrismaClient } from "#prisma"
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

const logQueries = process.env.PRISMA_LOG_QUERIES === "true"
const log: ("query" | "warn" | "error")[] = process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
if (logQueries) log.unshift("query")

export const prisma = globalPrisma.prisma ?? new PrismaClient({ adapter, log })


if (process.env.NODE_ENV === "development") {
  globalPrisma.prisma = prisma;
  globalPrisma.pool = pool;
}
