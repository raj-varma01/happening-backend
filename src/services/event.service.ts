import { z } from "zod";
import { EventStatus, UserRole } from "../generated/prisma/enums.js";
import { AppError } from "../errors/AppError.js";
import type { AuthenticatedUser } from "../types/express.js";
import { createEventSchema, MAX_EVENT_CAPACITY } from "../validators/event.validator.js";
import {
  createEvent as createEventQuery,
  deleteEvent as deleteEventQuery,
  findEventById,
  findEventDetailsById,
  findConfirmedAttendees,
  findEventsByOrganizer,
  findPublicEvents,
  type EventRecord,
  type PublicEventFilters,
  updateEvent as updateEventQuery,
} from "../queries/event.queries.js";

export type CreateEventInput = {
  title: string;
  description: string;
  location: string;
  capacity: number;
  startsAt: Date | string;
  endsAt: Date | string;
  timeZone: string;
};

export type UpdateEventInput = Partial<CreateEventInput>;

const eventIdSchema = z.string().uuid();

const forbiddenError = (): AppError =>
  new AppError(403, "You are not authorized to perform this action", "FORBIDDEN");

const requireOrganizer = (user: AuthenticatedUser): void => {
  if (user.role !== UserRole.ORGANIZER) throw forbiddenError();
};

const normalizeDate = (value: Date | string, field: string): Date => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, `${field} must be a valid date`, "INVALID_EVENT_DATE");
  }
  return date;
};

const validateTimeZone = (timeZone: string): string => {
  const normalized = timeZone.trim();
  if (normalized.length === 0) {
    throw new AppError(400, "timeZone must be a valid IANA timezone", "INVALID_TIMEZONE");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: normalized }).format();
  } catch (_error: unknown) {
    throw new AppError(400, "timeZone must be a valid IANA timezone", "INVALID_TIMEZONE");
  }
  return normalized;
};

const validateDatesAndCapacity = (
  capacity: number,
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
): void => {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_EVENT_CAPACITY) {
    throw new AppError(
      400,
      `Capacity must be between 1 and ${MAX_EVENT_CAPACITY}`,
      "INVALID_CAPACITY",
    );
  }
  const now = Date.now();
  if (startsAt.getTime() <= now || endsAt.getTime() <= now) {
    throw new AppError(400, "Please select valid future date and time", "INVALID_EVENT_DATES");
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new AppError(400, "endsAt must be later than startsAt", "INVALID_EVENT_DATES");
  }
  validateTimeZone(timeZone);
};

const validateTitle = (title: string): string => {
  const normalized = title.trim();
  if (normalized.length === 0) {
    throw new AppError(400, "Title is required", "INVALID_TITLE");
  }
  return normalized;
};

const validEventId = (id: string): string => {
  if (!eventIdSchema.safeParse(id).success) {
    throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
  }
  return id;
};

const getOwnedEvent = async (id: string, user: AuthenticatedUser): Promise<EventRecord> => {
  requireOrganizer(user);
  const event = await findEventById(validEventId(id));
  if (event === null) throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
  if (event.organizerId !== user.id) throw forbiddenError();
  return event;
};

export const createEvent = async (
  input: CreateEventInput,
  user: AuthenticatedUser,
): Promise<EventRecord> => {
  requireOrganizer(user);
  const startsAt = normalizeDate(input.startsAt, "startsAt");
  const endsAt = normalizeDate(input.endsAt, "endsAt");
  const timeZone = validateTimeZone(input.timeZone);
  validateDatesAndCapacity(input.capacity, startsAt, endsAt, timeZone);

  return createEventQuery({
    title: validateTitle(input.title),
    description: createEventSchema.shape.description.parse(input.description),
    location: createEventSchema.shape.location.parse(input.location),
    capacity: input.capacity,
    startsAt,
    endsAt,
    timeZone,
    organizerId: user.id,
  });
};

export type EventDetails = EventRecord & {
  confirmedBookingCount: number;
  remainingCapacity: number;
};

export const getEvent = async (id: string, user?: AuthenticatedUser): Promise<EventDetails> => {
  const record = await findEventDetailsById(validEventId(id));
  if (record === null) throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
  const { _count, ...fields } = record;
  const event = {
    ...fields,
    confirmedBookingCount: _count.bookings,
    remainingCapacity: Math.max(fields.capacity - _count.bookings, 0),
  };
  if (event.status === EventStatus.PUBLISHED) return event;
  if (user?.role === UserRole.ORGANIZER && user.id === event.organizerId) return event;
  throw new AppError(404, "Event not found", "EVENT_NOT_FOUND");
};

export const listOrganizerEvents = async (user: AuthenticatedUser): Promise<EventRecord[]> => {
  requireOrganizer(user);
  return findEventsByOrganizer(user.id);
};

export const listPublicEvents = async (filters: PublicEventFilters): Promise<EventRecord[]> =>
  findPublicEvents(filters);

export const updateEvent = async (
  id: string,
  input: UpdateEventInput,
  user: AuthenticatedUser,
): Promise<EventRecord> => {
  const existing = await getOwnedEvent(id, user);
  const startsAt =
    input.startsAt === undefined ? existing.startsAt : normalizeDate(input.startsAt, "startsAt");
  const endsAt =
    input.endsAt === undefined ? existing.endsAt : normalizeDate(input.endsAt, "endsAt");
  const capacity = input.capacity ?? existing.capacity;
  const timeZone =
    input.timeZone === undefined ? existing.timeZone : validateTimeZone(input.timeZone);
  validateDatesAndCapacity(capacity, startsAt, endsAt, timeZone);

  return updateEventQuery(validEventId(id), {
    ...(input.title === undefined ? {} : { title: validateTitle(input.title) }),
    ...(input.description === undefined
      ? {}
      : { description: createEventSchema.shape.description.parse(input.description) }),
    ...(input.location === undefined
      ? {}
      : { location: createEventSchema.shape.location.parse(input.location) }),
    capacity,
    startsAt,
    endsAt,
    timeZone,
  });
};

export const publishEvent = async (id: string, user: AuthenticatedUser): Promise<EventRecord> => {
  const event = await getOwnedEvent(id, user);
  if (event.status !== EventStatus.DRAFT) {
    throw new AppError(409, "Only draft events can be published", "EVENT_STATUS_CONFLICT");
  }
  validateDatesAndCapacity(event.capacity, event.startsAt, event.endsAt, event.timeZone);
  return updateEventQuery(event.id, { status: EventStatus.PUBLISHED });
};

export const cancelEvent = async (id: string, user: AuthenticatedUser): Promise<EventRecord> => {
  const event = await getOwnedEvent(id, user);
  if (event.status === EventStatus.CANCELLED) return event;
  return updateEventQuery(event.id, { status: EventStatus.CANCELLED });
};

export const deleteEvent = async (id: string, user: AuthenticatedUser): Promise<void> => {
  await getOwnedEvent(id, user);
  await deleteEventQuery(validEventId(id));
};

export type EventAttendee = {
  attendeeId: string;
  name: string;
  email: string;
  registeredAt: Date;
};

export const listEventAttendees = async (
  id: string,
  user: AuthenticatedUser,
): Promise<EventAttendee[]> => {
  const event = await getOwnedEvent(id, user);
  const registrations = await findConfirmedAttendees(event.id);
  return registrations.map(({ attendeeId, createdAt, attendee }) => ({
    attendeeId,
    name: attendee.name,
    email: attendee.email,
    registeredAt: createdAt,
  }));
};
