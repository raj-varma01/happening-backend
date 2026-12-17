import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "../src/generated/prisma/enums.js";
import type { SafeUser } from "../src/queries/user.queries.js";

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(),
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
}));

vi.mock("../src/queries/user.queries.js", () => ({
  createUser: mocks.createUser,
  findUserByEmail: mocks.findUserByEmail,
  findUserById: mocks.findUserById,
}));

const { default: app } = await import("../src/app.js");

const user: SafeUser = {
  id: "55555555-5555-4555-8555-555555555555",
  name: "Security User",
  email: "security@example.com",
  role: UserRole.ATTENDEE,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserByEmail.mockResolvedValue(null);
  mocks.createUser.mockResolvedValue(user);
});

describe("security middleware", () => {
  it("adds security headers and a request ID", async () => {
    const response = await request(app).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.headers["x-request-id"]).toEqual(expect.any(String));
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("SAMEORIGIN");
  });

  it("allows configured CORS origins and rejects other origins", async () => {
    const allowed = await request(app)
      .get("/api/v1/health")
      .set("Origin", "http://allowed.example.test");
    const rejected = await request(app)
      .get("/api/v1/health")
      .set("Origin", "http://untrusted.example.test");

    expect(allowed.headers["access-control-allow-origin"]).toBe("http://allowed.example.test");
    expect(rejected.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns safe errors for malformed and oversized JSON", async () => {
    const malformed = await request(app)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email":');
    const oversized = await request(app)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ email: "a@example.com", password: "x".repeat(100 * 1024) }));

    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      error: { code: "INVALID_JSON", message: "Request body must contain valid JSON" },
    });
    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      error: { code: "REQUEST_TOO_LARGE", message: "Request body is too large" },
    });
  });

  it("returns a consistent 429 response for registration and login limits", async () => {
    const registrationResponses = [];
    for (let index = 0; index < 6; index += 1) {
      registrationResponses.push(
        await request(app)
          .post("/api/v1/auth/register")
          .send({
            name: `User ${index}`,
            email: `user-${index}@example.test`,
            password: "correct-password",
            role: UserRole.ATTENDEE,
          }),
      );
    }
    const loginResponses = [];
    for (let index = 0; index < 11; index += 1) {
      loginResponses.push(
        await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "security@example.com", password: "correct-password" }),
      );
    }
    expect(registrationResponses.slice(0, 5).map((response) => response.status)).toEqual([
      201, 201, 201, 201, 201,
    ]);
    expect(loginResponses.slice(0, 10).map((response) => response.status)).toEqual(
      Array<number>(10).fill(401),
    );
    expect(registrationResponses.at(-1)?.status).toBe(429);
    expect(registrationResponses.at(-1)?.body).toEqual({
      error: { code: "RATE_LIMIT_EXCEEDED", message: "Too many authentication requests" },
    });
    expect(loginResponses.at(-1)?.status).toBe(429);
  });
});
