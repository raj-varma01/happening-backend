import { Prisma } from "../generated/prisma/client.js";
import { BookingStatus, EventStatus, UserRole } from "../generated/prisma/enums.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../errors/AppError.js";
import {
  cancelBooking as cancelBookingQuery,
  countConfirmedBookingsForEvent,
  createConfirmedBooking,
  findBookingById,
  findEventForBooking,
  listBookingsByAttendee,
  lockEventForBooking,
  type BookingRecord,
} from "../queries/booking.queries.js";
import type { AuthenticatedUser } from "../types/express.js";

const SERIALIZATION_RETRIES = 3;

const forbiddenError = (): AppError =>
  new AppError(403, "You are not authorized to perform this action", "FORBIDDEN");

const requireAttendee = (user: AuthenticatedUser): void => {
  if (user.role !== UserRole.ATTENDEE) throw forbiddenError();
};

const bookingNotFound = (): AppError => new AppError(404, "Booking not found", "BOOKING_NOT_FOUND");

const mapRegistrationError = (error: unknown): never => {
  if (error instanceof AppError) throw error;

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new AppError(
      409,
      "You already have a confirmed booking for this event",
      "BOOKING_ALREADY_CONFIRMED",
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    throw new AppError(
      409,
      "The event changed while booking. Please try again",
      "BOOKING_CONCURRENCY_CONFLICT",
    );
  }

  throw error;
};

const registerOnce = async (attendeeId: string, eventId: string): Promise<BookingRecord> => {
  return prisma.$transaction(
    async (transaction) => {
      if (!(await lockEventForBooking(eventId, transaction))) {
        throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
      }
      const event = await findEventForBooking(eventId, transaction);
      if (event === null) {
        throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
      }
      if (event.status !== EventStatus.PUBLISHED) {
        throw new AppError(
          409,
          "Bookings are available only for published events",
          "EVENT_NOT_BOOKABLE",
        );
      }
      if (event.startsAt.getTime() <= Date.now()) {
        throw new AppError(
          409,
          "Bookings are closed because the event has started",
          "EVENT_ALREADY_STARTED",
        );
      }

      const confirmedBookings = await countConfirmedBookingsForEvent(eventId, transaction);
      if (confirmedBookings >= event.capacity) {
        throw new AppError(409, "Event capacity is exhausted", "EVENT_CAPACITY_FULL");
      }

      return createConfirmedBooking({ eventId, attendeeId }, transaction);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
};

export const registerForEvent = async (
  eventId: string,
  user: AuthenticatedUser,
): Promise<BookingRecord> => {
  requireAttendee(user);

  for (let attempt = 0; attempt < SERIALIZATION_RETRIES; attempt += 1) {
    try {
      return await registerOnce(user.id, eventId);
    } catch (error: unknown) {
      const isSerializationConflict =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (!isSerializationConflict || attempt === SERIALIZATION_RETRIES - 1) {
        return mapRegistrationError(error);
      }
    }
  }

  throw new AppError(
    409,
    "The event changed while booking. Please try again",
    "BOOKING_CONCURRENCY_CONFLICT",
  );
};

export const getBooking = async (id: string, user: AuthenticatedUser): Promise<BookingRecord> => {
  requireAttendee(user);
  const booking = await findBookingById(id);
  if (booking === null || booking.attendeeId !== user.id) throw bookingNotFound();
  return booking;
};

export const getMyBookings = async (user: AuthenticatedUser): Promise<BookingRecord[]> => {
  requireAttendee(user);
  return listBookingsByAttendee(user.id);
};

export const cancelBooking = async (
  id: string,
  user: AuthenticatedUser,
): Promise<BookingRecord> => {
  requireAttendee(user);
  const booking = await cancelBookingQuery(id, user.id);
  if (booking === null || booking.status !== BookingStatus.CANCELLED) {
    throw bookingNotFound();
  }
  return booking;
};
