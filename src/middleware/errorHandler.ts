import type { ErrorRequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../errors/AppError.js";

type ErrorResponse = {
  error: {
    code: string;
    message: string;
  };
};

const errorHandler: ErrorRequestHandler = (error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  let statusCode = 500;
  let code = "INTERNAL_SERVER_ERROR";
  let message = "An unexpected error occurred";

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
  } else if (error instanceof z.ZodError) {
    statusCode = 400;
    code = "VALIDATION_ERROR";
    message = "Request validation failed";
  }

  if (isBodyParserError(error, "entity.too.large")) {
    statusCode = 413;
    code = "REQUEST_TOO_LARGE";
    message = "Request body is too large";
  } else if (isBodyParserError(error, "entity.parse.failed")) {
    statusCode = 400;
    code = "INVALID_JSON";
    message = "Request body must contain valid JSON";
  }

  if (statusCode >= 500) {
    console.error(
      JSON.stringify({
        event: "request_error",
        requestId: request.requestId,
        method: request.method,
        path: request.path,
        statusCode,
        errorType: error instanceof Error ? error.name : "UnknownError",
      }),
    );
  }

  const responseBody: ErrorResponse = {
    error: {
      code,
      message,
    },
  };

  response.status(statusCode).json(responseBody);
};

const isBodyParserError = (error: unknown, type: string): boolean =>
  typeof error === "object" && error !== null && "type" in error && error.type === type;

export default errorHandler;
