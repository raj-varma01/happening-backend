import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "../src/generated/prisma/enums.js";
import {
  createUser,
  findUserByEmail,
  findUserById,
  type SafeUser,
  type UserWithPasswordHash,
} from "../src/queries/user.queries.js";
import { hashPassword } from "../src/utils/password.js";
import { signAccessToken } from "../src/utils/jwt.js";

vi.mock("../src/queries/user.queries.js", () => ({
  createUser: vi.fn(),
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
}));

const { default: app } = await import("../src/app.js");

const mockedCreateUser = vi.mocked(createUser);
const mockedFindUserByEmail = vi.mocked(findUserByEmail);
const mockedFindUserById = vi.mocked(findUserById);

const user: SafeUser = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "API User",
  email: "api@example.com",
  role: UserRole.ATTENDEE,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const userWithPasswordHash = (passwordHash: string): UserWithPasswordHash => ({
  ...user,
  passwordHash,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("authentication API", () => {
  it("registers a user and returns a safe user with an access token", async () => {
    mockedFindUserByEmail.mockResolvedValue(null);
    mockedCreateUser.mockResolvedValue(user);

    const response = await request(app).post("/api/v1/auth/register").send({
      name: " API User ",
      email: " API@EXAMPLE.COM ",
      password: "correct-password",
      role: UserRole.ATTENDEE,
    });

    expect(response.status).toBe(201);
    expect(response.body.data.user).toMatchObject({
      id: user.id,
      email: user.email,
      role: user.role,
    });
    expect(response.body.data.user.passwordHash).toBeUndefined();
    expect(response.body.data.accessToken).toEqual(expect.any(String));
    expect(mockedFindUserByEmail).toHaveBeenCalledWith("api@example.com");
  });

  it("logs in a user with valid credentials", async () => {
    const passwordHash = await hashPassword("correct-password");
    mockedFindUserByEmail.mockResolvedValue(
      userWithPasswordHash(passwordHash),
    );

    const response = await request(app).post("/api/v1/auth/login").send({
      email: " API@EXAMPLE.COM ",
      password: "correct-password",
    });

    expect(response.status).toBe(200);
    expect(response.body.data.user).toMatchObject({
      id: user.id,
      email: user.email,
      role: user.role,
    });
    expect(response.body.data.user.passwordHash).toBeUndefined();
    expect(response.body.data.accessToken).toEqual(expect.any(String));
  });

  it("returns the current user for a valid token", async () => {
    mockedFindUserById.mockResolvedValue(user);

    const response = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${signAccessToken(user.id)}`);

    expect(response.status).toBe(200);
    expect(response.body.data.user).toMatchObject({
      id: user.id,
      email: user.email,
      role: user.role,
    });
    expect(response.body.data.user.passwordHash).toBeUndefined();
    expect(mockedFindUserById).toHaveBeenCalledWith(user.id);
  });

  it("rejects current-user requests without a token", async () => {
    const response = await request(app).get("/api/v1/auth/me");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
    expect(mockedFindUserById).not.toHaveBeenCalled();
  });

  it("rejects invalid registration payloads", async () => {
    const response = await request(app).post("/api/v1/auth/register").send({
      name: "",
      email: "not-an-email",
      password: "short",
      role: "UNKNOWN",
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(mockedFindUserByEmail).not.toHaveBeenCalled();
  });

  it("rejects invalid login payloads", async () => {
    const response = await request(app).post("/api/v1/auth/login").send({
      email: "not-an-email",
      password: "",
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(mockedFindUserByEmail).not.toHaveBeenCalled();
  });
});
