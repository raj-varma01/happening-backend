import type { ErrorRequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../errors/AppError.js";

type ErrorResponse = {
  error: {
    code: string;
    message: string;
  };
};

const errorHandler: ErrorRequestHandler = (
  error,
  _request,
  response,
  next,
) => {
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

  if (statusCode >= 500) {
    console.error("Unhandled request error");
  }

  const responseBody: ErrorResponse = {
    error: {
      code,
      message,
    },
  };

  response.status(statusCode).json(responseBody);
};

export default errorHandler;
