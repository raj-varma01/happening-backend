import { Router } from "express";
import {
  cancelBooking,
  listMyBookings,
} from "../controllers/booking.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { validate } from "../middleware/validate.js";
import { bookingIdSchema } from "../validators/booking.validator.js";

const bookingRouter = Router();
const attendeeOnly = [authenticate, authorize("ATTENDEE")] as const;

bookingRouter.get("/mine", ...attendeeOnly, listMyBookings);
bookingRouter.post(
  "/:id/cancel",
  ...attendeeOnly,
  validate({ params: bookingIdSchema }),
  cancelBooking,
);

export default bookingRouter;
