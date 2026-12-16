import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import {
  getAttendeeDashboard,
  getOrganizerDashboard,
} from "../services/dashboard.service.js";

const authenticatedUser = (request: Parameters<RequestHandler>[0]) => {
  if (request.user === undefined) {
    throw new AppError(401, "Authentication required", "UNAUTHORIZED");
  }
  return request.user;
};

export const organizerDashboard: RequestHandler = async (request, response, next) => {
  try {
    response.status(200).json({ data: await getOrganizerDashboard(authenticatedUser(request)) });
  } catch (error: unknown) {
    next(error);
  }
};

export const attendeeDashboard: RequestHandler = async (request, response, next) => {
  try {
    response.status(200).json({ data: await getAttendeeDashboard(authenticatedUser(request)) });
  } catch (error: unknown) {
    next(error);
  }
};
