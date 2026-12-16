import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "../src/generated/prisma/enums.js";
import errorHandler from "../src/middleware/errorHandler.js";
import { authenticate } from "../src/middleware/authenticate.js";
import { authorize } from "../src/middleware/authorize.js";
import { findUserById, type SafeUser } from "../src/queries/user.queries.js";
import { signAccessToken } from "../src/utils/jwt.js";

vi.mock("../src/queries/user.queries.js", () => ({
  findUserById: vi.fn(),
}));

const mockedFindUserById = vi.mocked(findUserById);
const testSecret = "test-only-jwt-secret-with-at-least-32-characters";
const userId = "33333333-3333-4333-8333-333333333333";

const databaseUser: SafeUser = {
  id: userId,
  name: "Database User",
  email: "database@example.com",
  role: UserRole.ATTENDEE,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const authApp = () => {
  const app = express();
  app.get("/protected", authenticate, (request, response) => {
    response.json({ user: request.user });
  });
  app.use(errorHandler);
  return app;
};

const authorizationApp = (role?: "ORGANIZER" | "ATTENDEE") => {
  const app = express();
  if (role !== undefined) {
    app.use((request, _response, next) => {
      request.user = { id: userId, role };
      next();
    });
  }
  app.get("/protected", authorize("ORGANIZER"), (_request, response) => {
    response.status(200).json({ status: "allowed" });
  });
  app.use(errorHandler);
  return app;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("authenticate middleware", () => {
  it("returns 401 when the Authorization header is missing", async () => {
    const response = await request(authApp()).get("/protected");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it.each(["Basic credentials", "Bearer", "Bearer token extra"])(
    "returns 401 for malformed Bearer header: %s",
    async (authorization) => {
      const response = await request(authApp())
        .get("/protected")
        .set("Authorization", authorization);

      expect(response.status).toBe(401);
    },
  );

  it("returns 401 for invalid and expired JWTs", async () => {
    const expiredToken = jwt.sign({}, testSecret, {
      algorithm: "HS256",
      subject: userId,
      issuer: "event-management-api",
      audience: "event-management-app",
      expiresIn: -1,
    });

    const invalidResponse = await request(authApp())
      .get("/protected")
      .set("Authorization", "Bearer malformed-token");
    const expiredResponse = await request(authApp())
      .get("/protected")
      .set("Authorization", `Bearer ${expiredToken}`);

    expect(invalidResponse.status).toBe(401);
    expect(expiredResponse.status).toBe(401);
  });

  it("returns 401 when the authenticated user no longer exists", async () => {
    mockedFindUserById.mockResolvedValue(null);

    const response = await request(authApp())
      .get("/protected")
      .set("Authorization", `Bearer ${signAccessToken(userId)}`);

    expect(response.status).toBe(401);
  });

  it("attaches the current database-backed user to req.user", async () => {
    mockedFindUserById.mockResolvedValue(databaseUser);

    const response = await request(authApp())
      .get("/protected")
      .set("Authorization", `Bearer ${signAccessToken(userId)}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: userId,
      role: UserRole.ATTENDEE,
    });
  });

  it("uses the database role instead of a JWT role claim", async () => {
    mockedFindUserById.mockResolvedValue(databaseUser);
    const token = jwt.sign({ role: UserRole.ORGANIZER }, testSecret, {
      algorithm: "HS256",
      subject: userId,
      issuer: "event-management-api",
      audience: "event-management-app",
      expiresIn: 3600,
    });

    const response = await request(authApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe(UserRole.ATTENDEE);
  });
});

describe("authorize middleware", () => {
  it("returns 401 when no authenticated user exists", async () => {
    const response = await request(authorizationApp()).get("/protected");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 403 for a disallowed role", async () => {
    const response = await request(authorizationApp(UserRole.ATTENDEE)).get(
      "/protected",
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("allows an authenticated user with an allowed role", async () => {
    const response = await request(authorizationApp(UserRole.ORGANIZER)).get(
      "/protected",
    );

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("allowed");
  });
});
