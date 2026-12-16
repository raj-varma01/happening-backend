import { z } from "zod";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;

const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH)
  .refine((password) => Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES, {
    message: "Password must be at most 72 UTF-8 bytes",
  });

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
  role: z.enum(["ORGANIZER", "ATTENDEE"]),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
});

export type RegisterRequest = z.infer<typeof registerSchema>;
export type LoginRequest = z.infer<typeof loginSchema>;
