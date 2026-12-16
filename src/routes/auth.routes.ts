import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { AppError } from "../errors/AppError.js";
import { env } from "../config/env.js";
import { login, register, getMe } from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../validators/auth.validator.js";

const authRouter = Router();

const rateLimitHandler = (_request: Request, _response: Response, next: NextFunction): void => {
  next(new AppError(429, "Too many authentication requests", "RATE_LIMIT_EXCEEDED"));
};

const loginRateLimit = rateLimit({
  windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MS,
  limit: env.LOGIN_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler,
});

const registerRateLimit = rateLimit({
  windowMs: env.REGISTER_RATE_LIMIT_WINDOW_MS,
  limit: env.REGISTER_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: rateLimitHandler,
});

authRouter.post("/register", registerRateLimit, validate({ body: registerSchema }), register);
authRouter.post("/login", loginRateLimit, validate({ body: loginSchema }), login);
authRouter.get("/me", authenticate, getMe);

export default authRouter;
