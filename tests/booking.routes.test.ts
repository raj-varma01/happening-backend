import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/errors/AppError.js";
import { BookingStatus, UserRole } from "../src/generated/prisma/enums.js";
import type { SafeUser } from "../src/queries/user.queries.js";
import type { BookingRecord } from "../src/queries/booking.queries.js";
import { signAccessToken } from "../src/utils/jwt.js";

const mocks = vi.hoisted(() => ({
  findUserById: vi.fn(),
  registerForEvent: vi.fn(),
  getMyBookings: vi.fn(),
  cancelBooking: vi.fn(),
}));

vi.mock("../src/queries/user.queries.js", () => ({
  findUserById: mocks.findUserById,
}));

vi.mock("../src/services/booking.service.js", () => ({
  registerForEvent: mocks.registerForEvent,
  getMyBookings: mocks.getMyBookings,
  cancelBooking: mocks.cancelBooking,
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
const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const booking: BookingRecord = {
  id: bookingId,
  eventId,
  attendeeId: attendee.id,
  status: BookingStatus.CONFIRMED,
  createdAt: new Date("2026-12-16T00:00:00.000Z"),
  updatedAt: new Date("2026-12-16T00:00:00.000Z"),
};
const cancelledBooking = { ...booking, status: BookingStatus.CANCELLED };
const bookingResponse = {
  ...booking,
  createdAt: booking.createdAt.toISOString(),
  updatedAt: booking.updatedAt.toISOString(),
};
const cancelledBookingResponse = {
  ...cancelledBooking,
  createdAt: cancelledBooking.createdAt.toISOString(),
  updatedAt: cancelledBooking.updatedAt.toISOString(),
};

const tokenFor = (user: SafeUser): string => `Bearer ${signAccessToken(user.id)}`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserById.mockResolvedValue(attendee);
  mocks.registerForEvent.mockResolvedValue(booking);
  mocks.getMyBookings.mockResolvedValue([booking]);
  mocks.cancelBooking.mockResolvedValue(cancelledBooking);
});

describe("booking API", () => {
  it("registers, lists, and cancels bookings with the expected responses", async () => {
    const registration = await request(app)
      .post(`/api/v1/events/${eventId}/bookings`)
      .set("Authorization", tokenFor(attendee));
    const listing = await request(app)
      .get("/api/v1/bookings/mine")
      .set("Authorization", tokenFor(attendee));
    const cancellation = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set("Authorization", tokenFor(attendee));

    expect(registration.status).toBe(201);
    expect(registration.body).toEqual({ data: { booking: bookingResponse } });
    expect(listing.status).toBe(200);
    expect(listing.body).toEqual({ data: { bookings: [bookingResponse] } });
    expect(cancellation.status).toBe(200);
    expect(cancellation.body).toEqual({ data: { booking: cancelledBookingResponse } });
    expect(mocks.registerForEvent).toHaveBeenCalledWith(
      eventId,
      expect.objectContaining({ id: attendee.id }),
    );
    expect(mocks.getMyBookings).toHaveBeenCalledWith(expect.objectContaining({ id: attendee.id }));
    expect(mocks.cancelBooking).toHaveBeenCalledWith(
      bookingId,
      expect.objectContaining({ id: attendee.id }),
    );
  });

  it("requires valid authentication before protected operations", async () => {
    const responses = await Promise.all([
      request(app).post(`/api/v1/events/${eventId}/bookings`),
      request(app).get("/api/v1/bookings/mine"),
      request(app).post(`/api/v1/bookings/${bookingId}/cancel`),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHORIZED");
    }
    expect(mocks.registerForEvent).not.toHaveBeenCalled();
    expect(mocks.getMyBookings).not.toHaveBeenCalled();
    expect(mocks.cancelBooking).not.toHaveBeenCalled();
  });

  it("rejects organizers on every booking endpoint", async () => {
    mocks.findUserById.mockResolvedValue(organizer);
    const responses = await Promise.all([
      request(app)
        .post(`/api/v1/events/${eventId}/bookings`)
        .set("Authorization", tokenFor(organizer)),
      request(app).get("/api/v1/bookings/mine").set("Authorization", tokenFor(organizer)),
      request(app)
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .set("Authorization", tokenFor(organizer)),
    ]);

    for (const response of responses) expect(response.status).toBe(403);
    expect(mocks.registerForEvent).not.toHaveBeenCalled();
    expect(mocks.getMyBookings).not.toHaveBeenCalled();
    expect(mocks.cancelBooking).not.toHaveBeenCalled();
  });

  it("validates UUID parameters before calling the service", async () => {
    const registration = await request(app)
      .post("/api/v1/events/not-a-uuid/bookings")
      .set("Authorization", tokenFor(attendee));
    const cancellation = await request(app)
      .post("/api/v1/bookings/not-a-uuid/cancel")
      .set("Authorization", tokenFor(attendee));

    expect(registration.status).toBe(400);
    expect(cancellation.status).toBe(400);
    expect(registration.body.error.code).toBe("VALIDATION_ERROR");
    expect(cancellation.body.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.registerForEvent).not.toHaveBeenCalled();
    expect(mocks.cancelBooking).not.toHaveBeenCalled();
  });

  it.each([
    ["BOOKING_ALREADY_CONFIRMED", "You already have a confirmed booking for this event"],
    ["EVENT_CAPACITY_FULL", "Event capacity is exhausted"],
    ["EVENT_NOT_BOOKABLE", "Bookings are available only for published events"],
  ])("returns safe registration conflict errors for %s", async (code, message) => {
    mocks.registerForEvent.mockRejectedValue(new AppError(409, message, code));
    const response = await request(app)
      .post(`/api/v1/events/${eventId}/bookings`)
      .set("Authorization", tokenFor(attendee));

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code, message } });
    expect(response.text).not.toContain("Prisma");
  });

  it("returns a safe error when cancellation is unauthorized", async () => {
    mocks.cancelBooking.mockRejectedValue(
      new AppError(404, "Booking not found", "BOOKING_NOT_FOUND"),
    );
    const response = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set("Authorization", tokenFor(attendee));

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "BOOKING_NOT_FOUND", message: "Booking not found" },
    });
  });
});
