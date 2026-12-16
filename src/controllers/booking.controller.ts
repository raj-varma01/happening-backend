import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import {
  cancelBooking as cancelBookingService,
  getMyBookings,
  registerForEvent,
} from "../services/booking.service.js";
import {
  bookingEventIdSchema,
  bookingIdSchema,
} from "../validators/booking.validator.js";

const authenticatedUser = (request: Parameters<RequestHandler>[0]) => {
  if (request.user === undefined) {
    throw new AppError(401, "Authentication required", "UNAUTHORIZED");
  }
  return request.user;
};

export const registerBooking: RequestHandler = async (request, response, next) => {
  try {
    const { id } = bookingEventIdSchema.parse(request.params);
    const booking = await registerForEvent(id, authenticatedUser(request));
    response.status(201).json({ data: { booking } });
  } catch (error: unknown) {
    next(error);
  }
};

export const listMyBookings: RequestHandler = async (request, response, next) => {
  try {
    const bookings = await getMyBookings(authenticatedUser(request));
    response.status(200).json({ data: { bookings } });
  } catch (error: unknown) {
    next(error);
  }
};

export const cancelBooking: RequestHandler = async (request, response, next) => {
  try {
    const { id } = bookingIdSchema.parse(request.params);
    const booking = await cancelBookingService(id, authenticatedUser(request));
    response.status(200).json({ data: { booking } });
  } catch (error: unknown) {
    next(error);
  }
};
