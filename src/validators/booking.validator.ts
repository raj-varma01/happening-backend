import { z } from "zod";

const bookingId = z.string().uuid();

export const bookingEventIdSchema = z
  .object({
    id: bookingId,
  })
  .strict();

export const bookingIdSchema = z
  .object({
    id: bookingId,
  })
  .strict();

export type BookingEventIdRequest = z.infer<typeof bookingEventIdSchema>;
export type BookingIdRequest = z.infer<typeof bookingIdSchema>;
