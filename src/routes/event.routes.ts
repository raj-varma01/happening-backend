import { Router } from "express";
import {
  cancelEvent,
  createEvent,
  deleteEvent,
  getEvent,
  listMine,
  listAttendees,
  listPublic,
  publishEvent,
  updateEvent,
} from "../controllers/event.controller.js";
import { registerBooking } from "../controllers/booking.controller.js";
import { authenticate, optionalAuthenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { validate } from "../middleware/validate.js";
import {
  createEventSchema,
  eventIdSchema,
  publicEventQuerySchema,
  updateEventSchema,
} from "../validators/event.validator.js";
import { bookingEventIdSchema } from "../validators/booking.validator.js";

const eventRouter = Router();
const organizerOnly = [authenticate, authorize("ORGANIZER")] as const;

eventRouter.get("/", validate({ query: publicEventQuerySchema }), listPublic);
eventRouter.get("/mine", ...organizerOnly, listMine);
eventRouter.post("/", ...organizerOnly, validate({ body: createEventSchema }), createEvent);
eventRouter.get(
  "/:id/attendees",
  ...organizerOnly,
  validate({ params: eventIdSchema }),
  listAttendees,
);
eventRouter.get("/:id", optionalAuthenticate, validate({ params: eventIdSchema }), getEvent);
eventRouter.patch(
  "/:id",
  ...organizerOnly,
  validate({ params: eventIdSchema, body: updateEventSchema }),
  updateEvent,
);
eventRouter.post(
  "/:id/publish",
  ...organizerOnly,
  validate({ params: eventIdSchema }),
  publishEvent,
);
eventRouter.post(
  "/:id/bookings",
  authenticate,
  authorize("ATTENDEE"),
  validate({ params: bookingEventIdSchema }),
  registerBooking,
);
eventRouter.post("/:id/cancel", ...organizerOnly, validate({ params: eventIdSchema }), cancelEvent);
eventRouter.delete("/:id", ...organizerOnly, validate({ params: eventIdSchema }), deleteEvent);

export default eventRouter;
