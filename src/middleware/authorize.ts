import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import type { AuthenticatedUserRole } from "../types/express.js";

const unauthorizedError = (): AppError =>
  new AppError(401, "Authentication required", "UNAUTHORIZED");

const forbiddenError = (): AppError =>
  new AppError(403, "You are not authorized to perform this action", "FORBIDDEN");

export const authorize = (
  ...allowedRoles: [AuthenticatedUserRole, ...AuthenticatedUserRole[]]
): RequestHandler => {
  return (request, _response, next) => {
    const user = request.user;

    if (user === undefined) {
      next(unauthorizedError());
      return;
    }

    if (!allowedRoles.includes(user.role)) {
      next(forbiddenError());
      return;
    }

    next();
  };
};
