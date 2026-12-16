import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import {
  comparePassword,
  hashPassword,
} from "../src/utils/password.js";
import {
  signAccessToken,
  verifyAccessToken,
} from "../src/utils/jwt.js";

const userId = "11111111-1111-4111-8111-111111111111";
const testSecret = "test-only-jwt-secret-with-at-least-32-characters";
const tokenOptions = {
  algorithm: "HS256" as const,
  issuer: "event-management-api",
  audience: "event-management-app",
};

describe("password utilities", () => {
  it("hashes passwords without returning the original value", async () => {
    const password = "correct horse battery staple";
    const passwordHash = await hashPassword(password);

    expect(passwordHash).not.toBe(password);
    expect(passwordHash).toMatch(/^\$2[aby]\$/);
  });

  it("accepts the correct password", async () => {
    const passwordHash = await hashPassword("correct-password");

    await expect(
      comparePassword("correct-password", passwordHash),
    ).resolves.toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const passwordHash = await hashPassword("correct-password");

    await expect(
      comparePassword("incorrect-password", passwordHash),
    ).resolves.toBe(false);
  });
});

describe("JWT utilities", () => {
  it("signs and verifies access tokens", () => {
    const token = signAccessToken(userId);
    const payload = verifyAccessToken(token);

    expect(payload.sub).toBe(userId);
  });

  it("rejects expired tokens", () => {
    const token = jwt.sign({}, testSecret, {
      ...tokenOptions,
      subject: userId,
      expiresIn: -1,
    });

    expect(() => verifyAccessToken(token)).toThrow();
  });

  it("rejects malformed tokens", () => {
    expect(() => verifyAccessToken("not-a-jwt")).toThrow();
  });

  it("rejects tokens signed with another secret", () => {
    const token = jwt.sign({}, "different-test-secret-with-at-least-32-chars", {
      ...tokenOptions,
      subject: userId,
      expiresIn: 3600,
    });

    expect(() => verifyAccessToken(token)).toThrow();
  });
});
