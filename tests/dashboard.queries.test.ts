import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookingStatus, EventStatus } from "../src/generated/prisma/enums.js";

const mocks = vi.hoisted(() => ({
  eventCount: vi.fn(),
  eventGroupBy: vi.fn(),
  eventFindMany: vi.fn(),
  bookingCount: vi.fn(),
  bookingGroupBy: vi.fn(),
  bookingFindMany: vi.fn(),
}));

vi.mock("../src/config/prisma.js", () => ({
  prisma: {
    event: {
      count: mocks.eventCount,
      groupBy: mocks.eventGroupBy,
      findMany: mocks.eventFindMany,
    },
    booking: {
      count: mocks.bookingCount,
      groupBy: mocks.bookingGroupBy,
      findMany: mocks.bookingFindMany,
    },
  },
}));

const { getAttendeeDashboardData, getOrganizerDashboardData } =
  await import("../src/queries/dashboard.queries.js");

const organizerId = "11111111-1111-4111-8111-111111111111";
const attendeeId = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.eventCount.mockResolvedValue(2);
  mocks.eventGroupBy.mockResolvedValue([
    { status: EventStatus.DRAFT, _count: { _all: 1 } },
    { status: EventStatus.PUBLISHED, _count: { _all: 1 } },
  ]);
  mocks.eventFindMany.mockResolvedValue([]);
  mocks.bookingCount.mockResolvedValue(3);
  mocks.bookingGroupBy.mockResolvedValue([
    { status: BookingStatus.CONFIRMED, _count: { _all: 2 } },
    { status: BookingStatus.CANCELLED, _count: { _all: 1 } },
  ]);
  mocks.bookingFindMany.mockResolvedValue([]);
});

describe("dashboard queries", () => {
  it("scopes organizer aggregation and event reads to the organizer", async () => {
    await getOrganizerDashboardData(organizerId, new Date("2026-12-16T00:00:00.000Z"));

    expect(mocks.eventCount).toHaveBeenCalledWith({ where: { organizerId } });
    expect(mocks.eventGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizerId } }),
    );
    expect(mocks.bookingCount).toHaveBeenCalledWith({
      where: { status: BookingStatus.CONFIRMED, event: { organizerId } },
    });
    expect(mocks.eventFindMany).toHaveBeenCalledTimes(2);
    for (const call of mocks.eventFindMany.mock.calls) {
      expect(call[0].where.organizerId).toBe(organizerId);
      expect(call[0].take).toBe(100);
      expect(call[0].select._count.select.bookings.where).toEqual({
        status: BookingStatus.CONFIRMED,
      });
    }
  });

  it("returns zero-filled status aggregates for empty dashboards", async () => {
    mocks.eventCount.mockResolvedValue(0);
    mocks.eventGroupBy.mockResolvedValue([]);
    mocks.bookingCount.mockResolvedValue(0);
    mocks.bookingGroupBy.mockResolvedValue([]);

    await expect(getOrganizerDashboardData(organizerId, new Date())).resolves.toMatchObject({
      totalOwnedEvents: 0,
      totalConfirmedBookings: 0,
      eventStatusCounts: {
        DRAFT: 0,
        PUBLISHED: 0,
        CANCELLED: 0,
        COMPLETED: 0,
      },
    });
    await expect(getAttendeeDashboardData(attendeeId)).resolves.toMatchObject({
      totalBookings: 0,
      bookingStatusCounts: { CONFIRMED: 0, CANCELLED: 0 },
    });
  });

  it("scopes attendee counts and booking listing to the attendee with a bound", async () => {
    await getAttendeeDashboardData(attendeeId);

    expect(mocks.bookingCount).toHaveBeenCalledWith({ where: { attendeeId } });
    expect(mocks.bookingGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { attendeeId } }),
    );
    expect(mocks.bookingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { attendeeId },
        take: 100,
        select: expect.objectContaining({ event: expect.any(Object) }),
      }),
    );
  });
});
