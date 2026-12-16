import jwt, { type JwtPayload } from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env.js";

const JWT_ALGORITHM = "HS256" as const;
const JWT_ISSUER = "event-management-api";
const JWT_AUDIENCE = "event-management-app";
const ACCESS_TOKEN_EXPIRATION_SECONDS = 60 * 60;

export type AccessTokenPayload = JwtPayload & {
  sub: string;
};

const userIdSchema = z.string().uuid();

const isAccessTokenPayload = (
  payload: string | JwtPayload,
): payload is AccessTokenPayload => {
  if (typeof payload === "string") {
    return false;
  }

  return userIdSchema.safeParse(payload.sub).success;
};

export const signAccessToken = (userId: string): string => {
  const subject = userIdSchema.parse(userId);

  return jwt.sign({}, env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    subject,
    expiresIn: ACCESS_TOKEN_EXPIRATION_SECONDS,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
};

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  const payload = jwt.verify(token, env.JWT_SECRET, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  if (!isAccessTokenPayload(payload)) {
    throw new Error("Invalid access token payload");
  }

  return payload;
};
