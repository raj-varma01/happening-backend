import { env } from "./config/env.js";
import app from "./app.js";

const server = app.listen(env.PORT, () => {
  console.log(`Event Management API listening on port ${env.PORT}`);
});

server.on("error", (error: NodeJS.ErrnoException) => {
  console.error("Failed to start the HTTP server", {
    code: error.code ?? "UNKNOWN",
    message: error.message,
  });
  process.exitCode = 1;
});
