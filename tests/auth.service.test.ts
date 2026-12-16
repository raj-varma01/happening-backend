import { UserRole } from "../src/generated/prisma/enums.js";
import { comparePassword, hashPassword } from "../src/utils/password.js";
import {
  createUser,
  findUserByEmail,
  findUserById,
  type SafeUser,
  type UserWithPasswordHash,
} from "../src/queries/user.queries.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/queries/user.queries.js", () => ({
  createUser: vi.fn(),
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
}));

const { getCurrentUser, login, register } = await import("../src/services/auth.service.js");

const mockedCreateUser = vi.mocked(createUser);
const mockedFindUserByEmail = vi.mocked(findUserByEmail);
const mockedFindUserById = vi.mocked(findUserById);

const baseUser: SafeUser = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Existing User",
  email: "existing@example.com",
  role: UserRole.ATTENDEE,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const withPasswordHash = (passwordHash: string): UserWithPasswordHash => ({
  ...baseUser,
  passwordHash,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("register", () => {
  it.each([UserRole.ORGANIZER, UserRole.ATTENDEE])(
    "registers a %s user with normalized input",
    async (role) => {
      mockedFindUserByEmail.mockResolvedValue(null);
      mockedCreateUser.mockResolvedValue({
        ...baseUser,
        name: "New User",
        email: "new@example.com",
        role,
      });

      const result = await register({
        name: "  New User  ",
        email: "  NEW@Example.COM ",
        password: "correct-password",
        role,
      });

      expect(mockedFindUserByEmail).toHaveBeenCalledWith("new@example.com");
      expect(mockedCreateUser).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "New User",
          email: "new@example.com",
          role,
        }),
      );
      expect(result.user).not.toHaveProperty("passwordHash");
      expect(result.accessToken).toEqual(expect.any(String));
    },
  );

  it("rejects duplicate email addresses", async () => {
    mockedFindUserByEmail.mockResolvedValue(withPasswordHash("stored-hash"));

    await expect(
      register({
        name: "New User",
        email: "EXISTING@example.com",
        password: "correct-password",
        role: UserRole.ATTENDEE,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "USER_EMAIL_CONFLICT",
    });
  });

  it.each(["a".repeat(73), "🙂".repeat(19)])(
    "rejects passwords longer than 72 UTF-8 bytes",
    async (password) => {
      await expect(
        register({
          name: "New User",
          email: "new@example.com",
          password,
          role: UserRole.ATTENDEE,
        }),
      ).rejects.toMatchObject({ code: "PASSWORD_TOO_LONG" });
      await expect(login({ email: "existing@example.com", password })).rejects.toMatchObject({
        code: "PASSWORD_TOO_LONG",
      });
      expect(mockedFindUserByEmail).not.toHaveBeenCalled();
    },
  );
});

describe("login", () => {
  it("logs in with normalized email and correct password", async () => {
    const passwordHash = await hashPassword("correct-password");
    mockedFindUserByEmail.mockResolvedValue(withPasswordHash(passwordHash));

    const result = await login({
      email: " EXISTING@EXAMPLE.COM ",
      password: "correct-password",
    });

    expect(mockedFindUserByEmail).toHaveBeenCalledWith("existing@example.com");
    expect(result.user).not.toHaveProperty("passwordHash");
    await expect(comparePassword("correct-password", passwordHash)).resolves.toBe(true);
  });

  it.each([
    {
      label: "incorrect password",
      user: withPasswordHash("stored-hash"),
      password: "incorrect-password",
    },
    {
      label: "unknown email",
      user: null,
      password: "correct-password",
    },
  ])("uses the generic authentication error for $label", async ({ user, password }) => {
    mockedFindUserByEmail.mockResolvedValue(user);

    await expect(login({ email: "existing@example.com", password })).rejects.toMatchObject({
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password",
    });
  });
});

describe("getCurrentUser", () => {
  it("returns the current safe user", async () => {
    mockedFindUserById.mockResolvedValue(baseUser);

    await expect(getCurrentUser(baseUser.id)).resolves.toEqual(baseUser);
    expect(mockedFindUserById).toHaveBeenCalledWith(baseUser.id);
  });

  it("rejects when the user no longer exists", async () => {
    mockedFindUserById.mockResolvedValue(null);

    await expect(getCurrentUser(baseUser.id)).rejects.toMatchObject({
      statusCode: 404,
      code: "USER_NOT_FOUND",
    });
  });
});
