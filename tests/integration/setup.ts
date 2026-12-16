import { config } from "dotenv";

config({ path: ".env.test" });

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();

if (testDatabaseUrl === undefined || testDatabaseUrl.length === 0) {
  throw new Error(
    "Integration tests require TEST_DATABASE_URL; no database connection was attempted.",
  );
}

if (testDatabaseUrl === process.env.DATABASE_URL?.trim()) {
  throw new Error(
    "TEST_DATABASE_URL must be distinct from DATABASE_URL; no database connection was attempted.",
  );
}

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = testDatabaseUrl;
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-at-least-32-characters";
