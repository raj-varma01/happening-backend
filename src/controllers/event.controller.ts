import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError.js";
import {
  cancelEvent as cancelEventService,
  createEvent as createEventService,
  deleteEvent as deleteEventService,
  getEvent as getEventService,
  listOrganizerEvents,
  listEventAttendees,
  listPublicEvents,
  publishEvent as publishEventService,
  updateEvent as updateEventService,
} from "../services/event.service.js";
import {
  createEventSchema,
  eventIdSchema,
  publicEventQuerySchema,
  updateEventSchema,
} from "../validators/event.validator.js";

const authenticatedUser = (request: Parameters<RequestHandler>[0]) => {
  if (request.user === undefined) {
    throw new AppError(401, "Authentication required", "UNAUTHORIZED");
  }
  return request.user;
};

export const createEvent: RequestHandler = async (request, response, next) => {
  try {
    const event = await createEventService(
      createEventSchema.parse(request.body),
      authenticatedUser(request),
    );
    response.status(201).json({ data: { event } });
  } catch (error: unknown) {
    next(error);
  }
};

export const listMine: RequestHandler = async (request, response, next) => {
  try {
    const events = await listOrganizerEvents(authenticatedUser(request));
    response.status(200).json({ data: { events } });
  } catch (error: unknown) {
    next(error);
  }
};

export const listPublic: RequestHandler = async (request, response, next) => {
  try {
    const query = publicEventQuerySchema.parse(request.query);
    const events = await listPublicEvents({
      ...query,
      startsAtFrom: query.startsAtFrom === undefined ? undefined : new Date(query.startsAtFrom),
      startsAtTo: query.startsAtTo === undefined ? undefined : new Date(query.startsAtTo),
    });
    response.status(200).json({ data: { events } });
  } catch (error: unknown) {
    next(error);
  }
};

export const getEvent: RequestHandler = async (request, response, next) => {
  try {
    const { id } = eventIdSchema.parse(request.params);
    const event = await getEventService(id, request.user);
    response.status(200).json({ data: { event } });
  } catch (error: unknown) {
    next(error);
  }
};

export const updateEvent: RequestHandler = async (request, response, next) => {
  try {
    const { id } = eventIdSchema.parse(request.params);
    const event = await updateEventService(
      id,
      updateEventSchema.parse(request.body),
      authenticatedUser(request),
    );
    response.status(200).json({ data: { event } });
  } catch (error: unknown) {
    next(error);
  }
};

export const publishEvent: RequestHandler = async (request, response, next) => {
  try {
    const { id } = eventIdSchema.parse(request.params);
    const event = await publishEventService(id, authenticatedUser(request));
    response.status(200).json({ data: { event } });
  } catch (error: unknown) {
    next(error);
  }
};

export const cancelEvent: RequestHandler = async (request, response, next) => {
  try {
    const { id } = eventIdSchema.parse(request.params);
    const event = await cancelEventService(id, authenticatedUser(request));
    response.status(200).json({ data: { event } });
  } catch (error: unknown) {
    next(error);
  }
};

export const deleteEvent: RequestHandler = async (request, response, next) => {
  try {
    const { id } = eventIdSchema.parse(request.params);
    await deleteEventService(id, authenticatedUser(request));
    response.status(204).send();
  } catch (error: unknown) {
    next(error);
  }
};

export const listAttendees: RequestHandler = async (request, response, next) => {
  try {
    const { id } = eventIdSchema.parse(request.params);
    const attendees = await listEventAttendees(id, authenticatedUser(request));
    response.status(200).json({ data: { attendees } });
  } catch (error: unknown) {
    next(error);
  }
};
