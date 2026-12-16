import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import {
  getCurrentUser,
  login as loginUser,
  register as registerUser,
} from "../services/auth.service.js";
import {
  loginSchema,
  registerSchema,
} from "../validators/auth.validator.js";

export const register: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const result = await registerUser(registerSchema.parse(request.body));
    response.status(201).json({ data: result });
  } catch (error: unknown) {
    next(error);
  }
};

export const login: RequestHandler = async (request, response, next) => {
  try {
    const result = await loginUser(loginSchema.parse(request.body));
    response.status(200).json({ data: result });
  } catch (error: unknown) {
    next(error);
  }
};

export const getMe: RequestHandler = async (request, response, next) => {
  try {
    if (request.user === undefined) {
      next(new AppError(401, "Authentication required", "UNAUTHORIZED"));
      return;
    }

    const user = await getCurrentUser(request.user.id);
    response.status(200).json({ data: { user } });
  } catch (error: unknown) {
    next(error);
  }
};
