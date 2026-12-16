import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "../src/generated/prisma/enums.js";
import type { SafeUser } from "../src/queries/user.queries.js";
import { signAccessToken } from "../src/utils/jwt.js";

const mocks = vi.hoisted(() => ({
  findUserById: vi.fn(),
  getOrganizerDashboard: vi.fn(),
  getAttendeeDashboard: vi.fn(),
}));

vi.mock("../src/queries/user.queries.js", () => ({ findUserById: mocks.findUserById }));
vi.mock("../src/services/dashboard.service.js", () => ({
  getOrganizerDashboard: mocks.getOrganizerDashboard,
  getAttendeeDashboard: mocks.getAttendeeDashboard,
}));

const { default: app } = await import("../src/app.js");

const attendee: SafeUser = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Attendee",
  email: "attendee@example.com",
  role: UserRole.ATTENDEE,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};
const organizer: SafeUser = {
  ...attendee,
  id: "11111111-1111-4111-8111-111111111111",
  role: UserRole.ORGANIZER,
};
const tokenFor = (user: SafeUser): string => `Bearer ${signAccessToken(user.id)}`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserById.mockImplementation(async (id: string) =>
    id === organizer.id ? organizer : attendee,
  );
  mocks.getOrganizerDashboard.mockResolvedValue({ totalOwnedEvents: 0 });
  mocks.getAttendeeDashboard.mockResolvedValue({ totalBookings: 0 });
});

describe("dashboard API", () => {
  it("returns the organizer and attendee dashboard envelopes", async () => {
    const organizerResponse = await request(app)
      .get("/api/v1/dashboard/organizer")
      .set("Authorization", tokenFor(organizer));
    const attendeeResponse = await request(app)
      .get("/api/v1/dashboard/attendee")
      .set("Authorization", tokenFor(attendee));

    expect(organizerResponse.status).toBe(200);
    expect(organizerResponse.body).toEqual({ data: { totalOwnedEvents: 0 } });
    expect(attendeeResponse.status).toBe(200);
    expect(attendeeResponse.body).toEqual({ data: { totalBookings: 0 } });
    expect(mocks.getOrganizerDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ id: organizer.id, role: UserRole.ORGANIZER }),
    );
    expect(mocks.getAttendeeDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ id: attendee.id, role: UserRole.ATTENDEE }),
    );
  });

  it("authenticates before role authorization and service access", async () => {
    const missingOrganizer = await request(app).get("/api/v1/dashboard/organizer");
    const wrongRole = await request(app)
      .get("/api/v1/dashboard/organizer")
      .set("Authorization", tokenFor(attendee));
    const wrongAttendeeRole = await request(app)
      .get("/api/v1/dashboard/attendee")
      .set("Authorization", tokenFor(organizer));

    expect(missingOrganizer.status).toBe(401);
    expect(wrongRole.status).toBe(403);
    expect(wrongAttendeeRole.status).toBe(403);
    expect(mocks.getOrganizerDashboard).not.toHaveBeenCalled();
    expect(mocks.getAttendeeDashboard).not.toHaveBeenCalled();
  });

  it("returns the established safe error shape for database failures", async () => {
    mocks.getOrganizerDashboard.mockRejectedValue(new Error("database details"));
    const response = await request(app)
      .get("/api/v1/dashboard/organizer")
      .set("Authorization", tokenFor(organizer));

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred" },
    });
    expect(response.text).not.toContain("database details");
  });
});
