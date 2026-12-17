import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import { findUserById } from "../queries/user.queries.js";
import { verifyAccessToken, type AccessTokenPayload } from "../utils/jwt.js";

const unauthorizedError = (): AppError =>
  new AppError(401, "Authentication required", "UNAUTHORIZED");

export const authenticate: RequestHandler = async (request, _response, next) => {
  try {
    const authorization = request.get("authorization");
    if (authorization === undefined) {
      next(unauthorizedError());
      return;
    }

    const [scheme, token, ...extraParts] = authorization.trim().split(/\s+/);
    if (
      scheme?.toLowerCase() !== "bearer" ||
      token === undefined ||
      token.length === 0 ||
      extraParts.length > 0
    ) {
      next(unauthorizedError());
      return;
    }

    let payload: AccessTokenPayload;
    try {
      payload = verifyAccessToken(token);
    } catch (_error: unknown) {
      next(unauthorizedError());
      return;
    }

    const user = await findUserById(payload.sub);
    if (user === null) {
      next(unauthorizedError());
      return;
    }

    request.user = {
      id: user.id,
      role: user.role,
    };

    next();
  } catch (error: unknown) {
    next(error);
  }
};

export const optionalAuthenticate: RequestHandler = (request, response, next) => {
  if (request.get("authorization") === undefined) {
    next();
    return;
  }

  void authenticate(request, response, next);
};
