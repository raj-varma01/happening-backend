import { Prisma, type Event } from "../generated/prisma/client.js";
import { BookingStatus, EventStatus } from "../generated/prisma/enums.js";
import { AppError } from "../errors/AppError.js";
import { prisma } from "../config/prisma.js";

const SERIALIZATION_RETRIES = 3;

const eventSelect = {
  id: true,
  title: true,
  description: true,
  location: true,
  capacity: true,
  startsAt: true,
  endsAt: true,
  timeZone: true,
  status: true,
  organizerId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EventSelect;

export type EventRecord = Prisma.EventGetPayload<{
  select: typeof eventSelect;
}>;

export type CreateEventInput = Pick<
  Event,
  | "title"
  | "description"
  | "location"
  | "capacity"
  | "startsAt"
  | "endsAt"
  | "timeZone"
  | "organizerId"
>;

export type UpdateEventInput = Partial<
  Pick<
    Event,
    | "title"
    | "description"
    | "location"
    | "capacity"
    | "startsAt"
    | "endsAt"
    | "timeZone"
    | "status"
  >
>;

export type PublicEventFilters = {
  startsAtFrom?: Date;
  startsAtTo?: Date;
  search?: string;
  location?: string;
  limit: number;
  offset: number;
};

const mapPrismaError = (error: unknown, operation: string): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
  }

  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034" &&
    operation === "update"
  ) {
    throw new AppError(
      409,
      "The event changed while updating. Please try again",
      "EVENT_CONCURRENCY_CONFLICT",
    );
  }

  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003" &&
    operation === "delete"
  ) {
    throw new AppError(
      409,
      "Event cannot be deleted while related records exist",
      "EVENT_DELETE_CONFLICT",
    );
  }

  throw error;
};

export const createEvent = async (input: CreateEventInput): Promise<EventRecord> => {
  try {
    return await prisma.event.create({ data: input, select: eventSelect });
  } catch (error: unknown) {
    return mapPrismaError(error, "create");
  }
};

export const findEventById = async (id: string): Promise<EventRecord | null> => {
  return prisma.event.findUnique({ where: { id }, select: eventSelect });
};

export const findEventsByOrganizer = async (organizerId: string): Promise<EventRecord[]> => {
  return prisma.event.findMany({
    where: { organizerId },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    select: eventSelect,
  });
};

export const findPublicEvents = async (
  filters: PublicEventFilters,
  now = new Date(),
): Promise<EventRecord[]> => {
  const startsAt: Prisma.DateTimeFilter = { gt: now };
  if (filters.startsAtFrom !== undefined) startsAt.gte = filters.startsAtFrom;
  if (filters.startsAtTo !== undefined) startsAt.lte = filters.startsAtTo;

  return prisma.event.findMany({
    where: {
      status: EventStatus.PUBLISHED,
      startsAt,
      ...(filters.search !== undefined
        ? {
            OR: [
              { title: { contains: filters.search, mode: "insensitive" } },
              { description: { contains: filters.search, mode: "insensitive" } },
              { location: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(filters.location !== undefined
        ? { location: { contains: filters.location, mode: "insensitive" } }
        : {}),
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    skip: filters.offset,
    take: filters.limit,
    select: eventSelect,
  });
};

export const updateEvent = async (id: string, input: UpdateEventInput): Promise<EventRecord> => {
  for (let attempt = 0; attempt < SERIALIZATION_RETRIES; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (transaction) => {
          await transaction.event.updateMany({
            where: { id },
            data: { updatedAt: new Date() },
          });

          if (input.capacity !== undefined) {
            const confirmedBookings = await transaction.booking.count({
              where: { eventId: id, status: BookingStatus.CONFIRMED },
            });
            if (confirmedBookings > input.capacity) {
              throw new AppError(
                409,
                "Capacity cannot be lower than confirmed bookings",
                "EVENT_CAPACITY_CONFLICT",
              );
            }
          }

          return transaction.event.update({ where: { id }, data: input, select: eventSelect });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error: unknown) {
      const isSerializationConflict =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (isSerializationConflict && attempt < SERIALIZATION_RETRIES - 1) continue;
      return mapPrismaError(error, "update");
    }
  }

  throw new AppError(
    409,
    "The event changed while updating. Please try again",
    "EVENT_CONCURRENCY_CONFLICT",
  );
};

export const deleteEvent = async (id: string): Promise<void> => {
  try {
    const bookingCount = await prisma.booking.count({ where: { eventId: id } });
    if (bookingCount > 0) {
      throw new AppError(
        409,
        "Event cannot be deleted while bookings exist",
        "EVENT_DELETE_CONFLICT",
      );
    }

    await prisma.event.delete({ where: { id } });
  } catch (error: unknown) {
    return mapPrismaError(error, "delete");
  }
};

const eventDetailsSelect = {
  ...eventSelect,
  _count: { select: { bookings: { where: { status: BookingStatus.CONFIRMED } } } },
} satisfies Prisma.EventSelect;

export type EventDetailsRecord = Prisma.EventGetPayload<{ select: typeof eventDetailsSelect }>;

export const findEventDetailsById = async (id: string): Promise<EventDetailsRecord | null> =>
  prisma.event.findUnique({ where: { id }, select: eventDetailsSelect });

const attendeeRegistrationSelect = {
  attendeeId: true,
  createdAt: true,
  attendee: { select: { name: true, email: true } },
} satisfies Prisma.BookingSelect;

export type AttendeeRegistrationRecord = Prisma.BookingGetPayload<{
  select: typeof attendeeRegistrationSelect;
}>;

export const findConfirmedAttendees = async (
  eventId: string,
): Promise<AttendeeRegistrationRecord[]> =>
  prisma.booking.findMany({
    where: { eventId, status: BookingStatus.CONFIRMED },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: attendeeRegistrationSelect,
  });
