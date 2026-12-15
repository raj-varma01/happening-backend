import app from "./app.js";

const configuredPort = process.env.PORT;
const port = configuredPort === undefined ? 3000 : Number(configuredPort);

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const server = app.listen(port, () => {
  console.log(`Event Management API listening on port ${port}`);
});

server.on("error", (error: NodeJS.ErrnoException) => {
  console.error("Failed to start the HTTP server", {
    code: error.code ?? "UNKNOWN",
    message: error.message,
  });
  process.exitCode = 1;
});
