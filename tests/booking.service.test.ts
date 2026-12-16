import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "../src/generated/prisma/client.js";
import { BookingStatus, EventStatus, UserRole } from "../src/generated/prisma/enums.js";
import type { BookingRecord, BookingEventRecord } from "../src/queries/booking.queries.js";
import {
  cancelBooking as cancelBookingQuery,
  countConfirmedBookingsForEvent,
  createConfirmedBooking,
  findBookingById,
  findEventForBooking,
  listBookingsByAttendee,
} from "../src/queries/booking.queries.js";
import type { AuthenticatedUser } from "../src/types/express.js";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  cancelBooking: vi.fn(),
  countConfirmedBookingsForEvent: vi.fn(),
  createConfirmedBooking: vi.fn(),
  findBookingById: vi.fn(),
  findEventForBooking: vi.fn(),
  listBookingsByAttendee: vi.fn(),
}));

vi.mock("../src/config/prisma.js", () => ({
  prisma: { $transaction: mocks.transaction },
}));

vi.mock("../src/queries/booking.queries.js", () => ({
  cancelBooking: mocks.cancelBooking,
  countConfirmedBookingsForEvent: mocks.countConfirmedBookingsForEvent,
  createConfirmedBooking: mocks.createConfirmedBooking,
  findBookingById: mocks.findBookingById,
  findEventForBooking: mocks.findEventForBooking,
  listBookingsByAttendee: mocks.listBookingsByAttendee,
}));

const {
  cancelBooking,
  getBooking,
  getMyBookings,
  registerForEvent,
} = await import("../src/services/booking.service.js");

const attendee: AuthenticatedUser = {
  id: "33333333-3333-4333-8333-333333333333",
  role: UserRole.ATTENDEE,
};
const otherAttendee: AuthenticatedUser = {
  id: "44444444-4444-4444-8444-444444444444",
  role: UserRole.ATTENDEE,
};
const organizer: AuthenticatedUser = {
  id: "11111111-1111-4111-8111-111111111111",
  role: UserRole.ORGANIZER,
};
const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const makeEvent = (overrides: Partial<BookingEventRecord> = {}): BookingEventRecord => ({
  id: eventId,
  capacity: 2,
  startsAt: new Date(Date.now() + 60 * 60 * 1000),
  status: EventStatus.PUBLISHED,
  ...overrides,
});

const makeBooking = (overrides: Partial<BookingRecord> = {}): BookingRecord => ({
  id: bookingId,
  eventId,
  attendeeId: attendee.id,
  status: BookingStatus.CONFIRMED,
  createdAt: new Date("2026-12-16T00:00:00.000Z"),
  updatedAt: new Date("2026-12-16T00:00:00.000Z"),
  ...overrides,
});

const runTransaction = (): void => {
  mocks.transaction.mockImplementation(
    async (callback: (transaction: object) => Promise<unknown>) => callback({}),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  runTransaction();
  mocks.findEventForBooking.mockResolvedValue(makeEvent());
  mocks.countConfirmedBookingsForEvent.mockResolvedValue(0);
  mocks.createConfirmedBooking.mockResolvedValue(makeBooking());
});

describe("booking registration", () => {
  it("registers an attendee in a Serializable transaction", async () => {
    await expect(registerForEvent(eventId, attendee)).resolves.toEqual(makeBooking());
    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(mocks.findEventForBooking).toHaveBeenCalledWith(eventId, expect.any(Object));
    expect(mocks.countConfirmedBookingsForEvent).toHaveBeenCalledWith(eventId, expect.any(Object));
    expect(mocks.createConfirmedBooking).toHaveBeenCalledWith(
      { eventId, attendeeId: attendee.id },
      expect.any(Object),
    );
  });

  it("rejects organizers before touching persistence", async () => {
    await expect(registerForEvent(eventId, organizer)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects missing, draft, cancelled, and completed events", async () => {
    for (const status of [EventStatus.DRAFT, EventStatus.CANCELLED, EventStatus.COMPLETED]) {
      mocks.findEventForBooking.mockResolvedValueOnce(makeEvent({ status }));
      await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
        code: "EVENT_NOT_BOOKABLE",
      });
    }

    mocks.findEventForBooking.mockResolvedValueOnce(null);
    await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
      code: "EVENT_NOT_FOUND",
    });
  });

  it("rejects registration after the event starts", async () => {
    mocks.findEventForBooking.mockResolvedValue(makeEvent({ startsAt: new Date(Date.now() - 1) }));
    await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
      code: "EVENT_ALREADY_STARTED",
    });
    expect(mocks.countConfirmedBookingsForEvent).not.toHaveBeenCalled();
  });

  it("maps duplicate, capacity, and database conflicts safely", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError("duplicate", {
      code: "P2002",
      clientVersion: "7.10.1",
    });
    mocks.createConfirmedBooking.mockRejectedValueOnce(duplicate);
    await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
      statusCode: 409,
      code: "BOOKING_ALREADY_CONFIRMED",
    });

    mocks.countConfirmedBookingsForEvent.mockResolvedValueOnce(2);
    await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
      code: "EVENT_CAPACITY_FULL",
    });

    const unexpected = new Error("database unavailable");
    mocks.createConfirmedBooking.mockRejectedValueOnce(unexpected);
    await expect(registerForEvent(eventId, attendee)).rejects.toBe(unexpected);
  });

  it("retries serialization conflicts and reports exhaustion", async () => {
    const serializationFailure = new Prisma.PrismaClientKnownRequestError("serialization", {
      code: "P2034",
      clientVersion: "7.10.1",
    });
    mocks.transaction
      .mockRejectedValueOnce(serializationFailure)
      .mockRejectedValueOnce(serializationFailure)
      .mockImplementationOnce(
        async (callback: (transaction: object) => Promise<unknown>) => callback({}),
      );

    await expect(registerForEvent(eventId, attendee)).resolves.toEqual(makeBooking());
    expect(mocks.transaction).toHaveBeenCalledTimes(3);

    mocks.transaction.mockRejectedValue(serializationFailure);
    await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
      statusCode: 409,
      code: "BOOKING_CONCURRENCY_CONFLICT",
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(6);
  });
});

describe("booking cancellation and ownership", () => {
  it("cancels only the attendee's confirmed booking", async () => {
    const cancelled = makeBooking({ status: BookingStatus.CANCELLED });
    mocks.cancelBooking.mockResolvedValue(cancelled);

    await expect(cancelBooking(bookingId, attendee)).resolves.toEqual(cancelled);
    expect(mocks.cancelBooking).toHaveBeenCalledWith(bookingId, attendee.id);

    mocks.cancelBooking.mockResolvedValue(null);
    await expect(cancelBooking(bookingId, otherAttendee)).rejects.toMatchObject({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
    });
    await expect(cancelBooking(bookingId, attendee)).rejects.toMatchObject({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
    });
  });

  it("rejects organizers and already-cancelled bookings", async () => {
    await expect(cancelBooking(bookingId, organizer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    mocks.cancelBooking.mockResolvedValue(makeBooking({ status: BookingStatus.CONFIRMED }));
    await expect(cancelBooking(bookingId, attendee)).rejects.toMatchObject({
      code: "BOOKING_NOT_FOUND",
    });
  });

  it("allows rebooking after cancellation", async () => {
    mocks.cancelBooking.mockResolvedValue(makeBooking({ status: BookingStatus.CANCELLED }));
    await cancelBooking(bookingId, attendee);
    await expect(registerForEvent(eventId, attendee)).resolves.toEqual(makeBooking());
  });

  it("lists bookings and isolates individual booking ownership", async () => {
    mocks.listBookingsByAttendee.mockResolvedValue([makeBooking()]);
    await expect(getMyBookings(attendee)).resolves.toEqual([makeBooking()]);
    expect(mocks.listBookingsByAttendee).toHaveBeenCalledWith(attendee.id);

    mocks.findBookingById.mockResolvedValue(makeBooking());
    await expect(getBooking(bookingId, attendee)).resolves.toEqual(makeBooking());
    await expect(getBooking(bookingId, otherAttendee)).rejects.toMatchObject({
      code: "BOOKING_NOT_FOUND",
    });
  });
});
