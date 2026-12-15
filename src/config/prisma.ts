import "dotenv/config";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl === undefined) {
  throw new Error("DATABASE_URL is required to initialize Prisma");
}

const adapter = new PrismaNeon({ connectionString: databaseUrl });

export const prisma = new PrismaClient({ adapter });
