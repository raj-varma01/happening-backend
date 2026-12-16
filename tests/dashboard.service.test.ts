import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookingStatus, EventStatus, UserRole } from "../src/generated/prisma/enums.js";
import type { AuthenticatedUser } from "../src/types/express.js";

const mocks = vi.hoisted(() => ({
  getOrganizerDashboardData: vi.fn(),
  getAttendeeDashboardData: vi.fn(),
}));

vi.mock("../src/queries/dashboard.queries.js", () => mocks);

const { getAttendeeDashboard, getOrganizerDashboard } =
  await import("../src/services/dashboard.service.js");

const organizer: AuthenticatedUser = {
  id: "11111111-1111-4111-8111-111111111111",
  role: UserRole.ORGANIZER,
};
const attendee: AuthenticatedUser = {
  id: "22222222-2222-4222-8222-222222222222",
  role: UserRole.ATTENDEE,
};
const event = (status: EventStatus = EventStatus.PUBLISHED) => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  title: "Conference",
  description: null,
  location: "Hall",
  capacity: 10,
  startsAt: new Date("2026-12-17T00:00:00.000Z"),
  endsAt: new Date("2026-12-17T02:00:00.000Z"),
  timeZone: "Asia/Kolkata",
  status,
  _count: { bookings: 4 },
});
const booking = (
  status: BookingStatus,
  eventStatus = EventStatus.PUBLISHED,
  startsAt = new Date("2026-12-17T00:00:00.000Z"),
) => ({
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  eventId: event().id,
  status,
  createdAt: new Date("2026-12-15T00:00:00.000Z"),
  updatedAt: new Date("2026-12-15T00:00:00.000Z"),
  event: { ...event(eventStatus), startsAt, _count: undefined },
});

beforeEach(() => vi.clearAllMocks());

describe("dashboard services", () => {
  it("maps organizer counts and capacity without exposing cross-owner data", async () => {
    mocks.getOrganizerDashboardData.mockResolvedValue({
      totalOwnedEvents: 4,
      eventStatusCounts: { DRAFT: 1, PUBLISHED: 1, CANCELLED: 1, COMPLETED: 1 },
      totalConfirmedBookings: 4,
      events: [event()],
      upcomingPublishedEvents: [event()],
    });

    await expect(
      getOrganizerDashboard(organizer, new Date("2026-12-16T00:00:00.000Z")),
    ).resolves.toMatchObject({
      totalOwnedEvents: 4,
      draftEventCount: 1,
      publishedEventCount: 1,
      cancelledEventCount: 1,
      completedEventCount: 1,
      totalConfirmedBookings: 4,
      events: [{ confirmedBookingCount: 4, remainingCapacity: 6 }],
    });
    expect(mocks.getOrganizerDashboardData).toHaveBeenCalledWith(organizer.id, expect.any(Date));
  });

  it("classifies bookings by UTC instant and preserves cancelled event status", async () => {
    mocks.getAttendeeDashboardData.mockResolvedValue({
      totalBookings: 4,
      bookingStatusCounts: { CONFIRMED: 3, CANCELLED: 1 },
      bookings: [
        booking(
          BookingStatus.CONFIRMED,
          EventStatus.PUBLISHED,
          new Date("2026-12-17T00:00:00.000Z"),
        ),
        booking(BookingStatus.CONFIRMED, EventStatus.CANCELLED),
        booking(
          BookingStatus.CONFIRMED,
          EventStatus.COMPLETED,
          new Date("2026-12-15T00:00:00.000Z"),
        ),
        booking(
          BookingStatus.CANCELLED,
          EventStatus.PUBLISHED,
          new Date("2026-12-15T00:00:00.000Z"),
        ),
      ],
    });

    const result = await getAttendeeDashboard(attendee, new Date("2026-12-16T00:00:00.000Z"));
    expect(result.upcomingConfirmedBookings).toHaveLength(2);
    expect(result.upcomingConfirmedBookings[1]?.event.status).toBe(EventStatus.CANCELLED);
    expect(result.pastConfirmedBookings).toHaveLength(1);
    expect(result.cancelledBookingHistory).toHaveLength(1);
  });

  it.each([
    [getOrganizerDashboard, attendee, "getOrganizerDashboardData"],
    [getAttendeeDashboard, organizer, "getAttendeeDashboardData"],
  ])("rejects the wrong role before database access", async (service, user, queryName) => {
    await expect(service(user)).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mocks[queryName as keyof typeof mocks]).not.toHaveBeenCalled();
  });
});
