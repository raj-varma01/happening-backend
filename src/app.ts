import express from "express";
import cors from "cors";
import helmet from "helmet";
import { corsOrigins } from "./config/env.js";
import errorHandler from "./middleware/errorHandler.js";
import { requestId } from "./middleware/requestId.js";
import authRouter from "./routes/auth.routes.js";
import eventRouter from "./routes/event.routes.js";
import bookingRouter from "./routes/booking.routes.js";
import dashboardRouter from "./routes/dashboard.routes.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", false);
app.use(requestId);
app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, origin === undefined || corsOrigins.includes(origin));
    },
  }),
);
app.use(express.json({ limit: "100kb" }));

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/events", eventRouter);
app.use("/api/v1/bookings", bookingRouter);
app.use("/api/v1/dashboard", dashboardRouter);

app.get("/api/v1/health", (_request, response) => {
  response.status(200).json({ status: "ok" });
});

app.use((_request, response) => {
  response.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found",
    },
  });
});

app.use(errorHandler);

export default app;
