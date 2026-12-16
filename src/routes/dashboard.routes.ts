import { Router } from "express";
import { attendeeDashboard, organizerDashboard } from "../controllers/dashboard.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";

const dashboardRouter = Router();

dashboardRouter.get(
  "/organizer",
  authenticate,
  authorize("ORGANIZER"),
  organizerDashboard,
);
dashboardRouter.get(
  "/attendee",
  authenticate,
  authorize("ATTENDEE"),
  attendeeDashboard,
);

export default dashboardRouter;
