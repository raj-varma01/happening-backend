export type AuthenticatedUserRole = "ORGANIZER" | "ATTENDEE";

export type AuthenticatedUser = {
  id: string;
  role: AuthenticatedUserRole;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      requestId: string;
    }
  }
}
