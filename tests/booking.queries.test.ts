import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookingStatus, EventStatus } from "../src/generated/prisma/enums.js";

const mocks = vi.hoisted(() => ({
  bookingCreate: vi.fn(),
  bookingFindUnique: vi.fn(),
  bookingFindFirst: vi.fn(),
  bookingFindMany: vi.fn(),
  bookingCount: vi.fn(),
  bookingUpdateMany: vi.fn(),
  eventFindUnique: vi.fn(),
}));

vi.mock("../src/config/prisma.js", () => ({
  prisma: {
    booking: {
      create: mocks.bookingCreate,
      findUnique: mocks.bookingFindUnique,
      findFirst: mocks.bookingFindFirst,
      findMany: mocks.bookingFindMany,
      count: mocks.bookingCount,
      updateMany: mocks.bookingUpdateMany,
    },
    event: { findUnique: mocks.eventFindUnique },
  },
}));

const {
  cancelBooking,
  countConfirmedBookingsForEvent,
  createConfirmedBooking,
  findActiveBookingByAttendeeAndEvent,
  findBookingById,
  findEventForBooking,
  listBookingsByAttendee,
} = await import("../src/queries/booking.queries.js");

const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const attendeeId = "33333333-3333-4333-8333-333333333333";
const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const record = {
  id: bookingId,
  eventId,
  attendeeId,
  status: BookingStatus.CONFIRMED,
  createdAt: new Date("2026-12-16T00:00:00.000Z"),
  updatedAt: new Date("2026-12-16T00:00:00.000Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.bookingCreate.mockResolvedValue(record);
  mocks.bookingFindUnique.mockResolvedValue(record);
  mocks.bookingFindFirst.mockResolvedValue(record);
  mocks.bookingFindMany.mockResolvedValue([record]);
  mocks.bookingCount.mockResolvedValue(1);
  mocks.bookingUpdateMany.mockResolvedValue({ count: 1 });
  mocks.eventFindUnique.mockResolvedValue({
    id: eventId,
    capacity: 1,
    startsAt: new Date("2027-01-01T00:00:00.000Z"),
    status: EventStatus.PUBLISHED,
  });
});

describe("booking query selections and filters", () => {
  it("uses explicit selections for booking and event reads", async () => {
    await createConfirmedBooking({ eventId, attendeeId });
    await findBookingById(bookingId);
    await findActiveBookingByAttendeeAndEvent(attendeeId, eventId);
    await listBookingsByAttendee(attendeeId);
    await findEventForBooking(eventId);

    expect(mocks.bookingCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { eventId, attendeeId, status: BookingStatus.CONFIRMED },
        select: expect.objectContaining({ id: true, status: true, attendeeId: true }),
      }),
    );
    expect(mocks.bookingFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: bookingId },
        select: expect.objectContaining({ id: true, eventId: true, status: true }),
      }),
    );
    expect(mocks.bookingFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { attendeeId, eventId, status: BookingStatus.CONFIRMED },
        select: expect.any(Object),
      }),
    );
    expect(mocks.bookingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { attendeeId },
        select: expect.any(Object),
      }),
    );
    expect(mocks.eventFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: eventId },
        select: { id: true, capacity: true, startsAt: true, status: true },
      }),
    );
  });

  it("filters confirmed bookings when finding active records and counting", async () => {
    await findActiveBookingByAttendeeAndEvent(attendeeId, eventId);
    await expect(countConfirmedBookingsForEvent(eventId)).resolves.toBe(1);
    expect(mocks.bookingCount).toHaveBeenCalledWith({
      where: { eventId, status: BookingStatus.CONFIRMED },
    });
  });
});

describe("atomic cancellation", () => {
  it("updates only confirmed ownership matches and preserves the row", async () => {
    await expect(cancelBooking(bookingId, attendeeId)).resolves.toEqual(record);
    expect(mocks.bookingUpdateMany).toHaveBeenCalledWith({
      where: { id: bookingId, attendeeId, status: BookingStatus.CONFIRMED },
      data: { status: BookingStatus.CANCELLED },
    });
    expect(mocks.bookingFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: bookingId },
      }),
    );
  });

  it("returns null when an already-cancelled or foreign booking cannot be updated", async () => {
    mocks.bookingUpdateMany.mockResolvedValue({ count: 0 });
    await expect(cancelBooking(bookingId, attendeeId)).resolves.toBeNull();
    expect(mocks.bookingFindUnique).not.toHaveBeenCalled();
  });
});
