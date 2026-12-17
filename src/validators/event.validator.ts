import { z } from "zod";

const eventDate = z.string().datetime({ offset: true });

export const MAX_EVENT_CAPACITY = 2_147_483_647;

export const eventIdSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

const eventFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1),
  location: z.string().trim().min(1).max(255),
  capacity: z.number().int().min(1).max(MAX_EVENT_CAPACITY),
  startsAt: eventDate,
  endsAt: eventDate,
  timeZone: z.string().trim().min(1).max(64),
};

export const createEventSchema = z.object(eventFields).strict();

export const updateEventSchema = z
  .object(eventFields)
  .partial()
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one event field is required",
  });

export const publicEventQuerySchema = z
  .object({
    startsAtFrom: eventDate.optional(),
    startsAtTo: eventDate.optional(),
    search: z.string().trim().min(1).max(255).optional(),
    location: z.string().trim().min(1).max(255).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
  .refine(
    (query) =>
      query.startsAtFrom === undefined ||
      query.startsAtTo === undefined ||
      new Date(query.startsAtTo).getTime() >= new Date(query.startsAtFrom).getTime(),
    { message: "startsAtTo must be later than or equal to startsAtFrom" },
  );

export type CreateEventRequest = z.infer<typeof createEventSchema>;
export type UpdateEventRequest = z.infer<typeof updateEventSchema>;
export type PublicEventQuery = z.infer<typeof publicEventQuerySchema>;
