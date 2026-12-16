import type { Prisma } from "../generated/prisma/client.js";
import { type Booking } from "../generated/prisma/client.js";
import { BookingStatus, EventStatus } from "../generated/prisma/enums.js";
import { prisma } from "../config/prisma.js";

const bookingSelect = {
  id: true,
  eventId: true,
  attendeeId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BookingSelect;

const bookingEventSelect = {
  id: true,
  capacity: true,
  startsAt: true,
  status: true,
} satisfies Prisma.EventSelect;

export type BookingRecord = Prisma.BookingGetPayload<{
  select: typeof bookingSelect;
}>;

export type BookingEventRecord = Prisma.EventGetPayload<{
  select: typeof bookingEventSelect;
}>;

export type CreateBookingInput = Pick<Booking, "eventId" | "attendeeId">;

type BookingDatabase = Pick<Prisma.TransactionClient, "booking" | "event">;

const database = (client?: BookingDatabase): BookingDatabase => client ?? prisma;

export const lockEventForBooking = async (
  eventId: string,
  client?: BookingDatabase,
): Promise<boolean> => {
  const result = await database(client).event.updateMany({
    where: { id: eventId },
    data: { updatedAt: new Date() },
  });
  return result.count === 1;
};

export const createConfirmedBooking = async (
  input: CreateBookingInput,
  client?: BookingDatabase,
): Promise<BookingRecord> => {
  return database(client).booking.create({
    data: {
      eventId: input.eventId,
      attendeeId: input.attendeeId,
      status: BookingStatus.CONFIRMED,
    },
    select: bookingSelect,
  });
};

export const findBookingById = async (
  id: string,
  client?: BookingDatabase,
): Promise<BookingRecord | null> => {
  return database(client).booking.findUnique({
    where: { id },
    select: bookingSelect,
  });
};

export const findActiveBookingByAttendeeAndEvent = async (
  attendeeId: string,
  eventId: string,
  client?: BookingDatabase,
): Promise<BookingRecord | null> => {
  return database(client).booking.findFirst({
    where: { attendeeId, eventId, status: BookingStatus.CONFIRMED },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: bookingSelect,
  });
};

export const listBookingsByAttendee = async (
  attendeeId: string,
  client?: BookingDatabase,
): Promise<BookingRecord[]> => {
  return database(client).booking.findMany({
    where: { attendeeId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: bookingSelect,
  });
};

export const countConfirmedBookingsForEvent = async (
  eventId: string,
  client?: BookingDatabase,
): Promise<number> => {
  return database(client).booking.count({
    where: { eventId, status: BookingStatus.CONFIRMED },
  });
};

export const cancelBooking = async (
  id: string,
  attendeeId: string,
  client?: BookingDatabase,
): Promise<BookingRecord | null> => {
  const result = await database(client).booking.updateMany({
    where: {
      id,
      attendeeId,
      status: BookingStatus.CONFIRMED,
    },
    data: { status: BookingStatus.CANCELLED },
  });

  if (result.count === 0) return null;
  return findBookingById(id, client);
};

export const findEventForBooking = async (
  eventId: string,
  client?: BookingDatabase,
): Promise<BookingEventRecord | null> => {
  return database(client).event.findUnique({
    where: { id: eventId },
    select: bookingEventSelect,
  });
};

export { BookingStatus, EventStatus };
