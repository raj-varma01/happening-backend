import { z } from "zod";
import { UserRole } from "../generated/prisma/enums.js";
import { AppError } from "../errors/AppError.js";
import {
  createUser,
  findUserByEmail,
  findUserById,
  type SafeUser,
} from "../queries/user.queries.js";
import { comparePassword, hashPassword } from "../utils/password.js";
import { signAccessToken } from "../utils/jwt.js";
import { MAX_PASSWORD_BYTES } from "../validators/auth.validator.js";

export type RegisterInput = {
  name: string;
  email: string;
  password: string;
  role: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type AuthResult = {
  user: SafeUser;
  accessToken: string;
};

const invalidCredentialsError = (): AppError =>
  new AppError(401, "Invalid email or password", "INVALID_CREDENTIALS");

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const normalizeName = (name: string): string => name.trim();

const validatePasswordBytes = (password: string): void => {
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new AppError(400, "Password must be at most 72 UTF-8 bytes", "PASSWORD_TOO_LONG");
  }
};

const validateRole = (role: string): UserRole => {
  if (role === UserRole.ORGANIZER || role === UserRole.ATTENDEE) {
    return role;
  }

  throw new AppError(400, "Role must be ORGANIZER or ATTENDEE", "INVALID_ROLE");
};

const notFoundError = (): AppError => new AppError(404, "User not found", "USER_NOT_FOUND");

export const register = async (input: RegisterInput): Promise<AuthResult> => {
  validatePasswordBytes(input.password);
  const email = normalizeEmail(input.email);
  const name = normalizeName(input.name);
  const role = validateRole(input.role);

  const existingUser = await findUserByEmail(email);
  if (existingUser !== null) {
    throw new AppError(409, "A user with that email already exists", "USER_EMAIL_CONFLICT");
  }

  const passwordHash = await hashPassword(input.password);
  const user = await createUser({
    name,
    email,
    passwordHash,
    role,
  });

  return {
    user,
    accessToken: signAccessToken(user.id),
  };
};

export const login = async (input: LoginInput): Promise<AuthResult> => {
  validatePasswordBytes(input.password);
  const email = normalizeEmail(input.email);
  const user = await findUserByEmail(email);

  if (user === null) {
    throw invalidCredentialsError();
  }

  const passwordMatches = await comparePassword(input.password, user.passwordHash);

  if (!passwordMatches) {
    throw invalidCredentialsError();
  }

  const { passwordHash: _passwordHash, ...safeUser } = user;

  return {
    user: safeUser,
    accessToken: signAccessToken(user.id),
  };
};

export const getCurrentUser = async (userId: string): Promise<SafeUser> => {
  if (!z.string().uuid().safeParse(userId).success) {
    throw notFoundError();
  }

  const user = await findUserById(userId);
  if (user === null) {
    throw notFoundError();
  }

  return user;
};
