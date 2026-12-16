import { Prisma, type User } from "../generated/prisma/client.js";
import { UserRole } from "../generated/prisma/enums.js";
import { AppError } from "../errors/AppError.js";
import { prisma } from "../config/prisma.js";

const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const userWithPasswordHashSelect = {
  ...safeUserSelect,
  passwordHash: true,
} satisfies Prisma.UserSelect;

export type SafeUser = Prisma.UserGetPayload<{
  select: typeof safeUserSelect;
}>;

export type UserWithPasswordHash = Prisma.UserGetPayload<{
  select: typeof userWithPasswordHashSelect;
}>;

export type CreateUserInput = Pick<
  User,
  "name" | "email" | "passwordHash" | "role"
>;

export const findUserByEmail = async (
  email: string,
): Promise<UserWithPasswordHash | null> => {
  return prisma.user.findUnique({
    where: { email },
    select: userWithPasswordHashSelect,
  });
};

export const findUserById = async (id: string): Promise<SafeUser | null> => {
  return prisma.user.findUnique({
    where: { id },
    select: safeUserSelect,
  });
};

export const createUser = async (
  input: CreateUserInput,
): Promise<SafeUser> => {
  try {
    return await prisma.user.create({
      data: input,
      select: safeUserSelect,
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AppError(
        409,
        "A user with that email already exists",
        "USER_EMAIL_CONFLICT",
      );
    }

    throw error;
  }
};
