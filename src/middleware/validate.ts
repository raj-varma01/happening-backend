import type { RequestHandler } from "express";
import type { z } from "zod";

type RequestSchemas = {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
};

export const validate = (schemas: RequestSchemas): RequestHandler => {
  return (request, _response, next) => {
    try {
      if (schemas.body !== undefined) {
        request.body = schemas.body.parse(request.body);
      }

      if (schemas.query !== undefined) {
        Object.assign(request.query, schemas.query.parse(request.query));
      }

      if (schemas.params !== undefined) {
        Object.assign(request.params, schemas.params.parse(request.params));
      }

      next();
    } catch (error: unknown) {
      next(error);
    }
  };
};
