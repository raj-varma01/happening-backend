import type { Prisma } from "../generated/prisma/client.js";
import { BookingStatus, EventStatus } from "../generated/prisma/enums.js";
import { prisma } from "../config/prisma.js";

export const DASHBOARD_EVENT_LIMIT = 100;
export const DASHBOARD_BOOKING_LIMIT = 100;

const organizerEventSelect = {
  id: true,
  title: true,
  description: true,
  location: true,
  capacity: true,
  startsAt: true,
  endsAt: true,
  timeZone: true,
  status: true,
  _count: {
    select: { bookings: { where: { status: BookingStatus.CONFIRMED } } },
  },
} satisfies Prisma.EventSelect;

const attendeeBookingSelect = {
  id: true,
  eventId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  event: {
    select: {
      id: true,
      title: true,
      description: true,
      location: true,
      capacity: true,
      startsAt: true,
      endsAt: true,
      timeZone: true,
      status: true,
    },
  },
} satisfies Prisma.BookingSelect;

export type OrganizerDashboardEvent = Prisma.EventGetPayload<{
  select: typeof organizerEventSelect;
}>;

export type AttendeeDashboardBooking = Prisma.BookingGetPayload<{
  select: typeof attendeeBookingSelect;
}>;

export type EventStatusCounts = Record<EventStatus, number>;
export type BookingStatusCounts = Record<BookingStatus, number>;

const emptyEventStatusCounts = (): EventStatusCounts => ({
  [EventStatus.DRAFT]: 0,
  [EventStatus.PUBLISHED]: 0,
  [EventStatus.CANCELLED]: 0,
  [EventStatus.COMPLETED]: 0,
});

const emptyBookingStatusCounts = (): BookingStatusCounts => ({
  [BookingStatus.CONFIRMED]: 0,
  [BookingStatus.CANCELLED]: 0,
});

export const getOrganizerDashboardData = async (
  organizerId: string,
  now: Date,
): Promise<{
  totalOwnedEvents: number;
  eventStatusCounts: EventStatusCounts;
  totalConfirmedBookings: number;
  events: OrganizerDashboardEvent[];
  upcomingPublishedEvents: OrganizerDashboardEvent[];
}> => {
  const [totalOwnedEvents, statusGroups, totalConfirmedBookings, events, upcomingPublishedEvents] =
    await Promise.all([
      prisma.event.count({ where: { organizerId } }),
      prisma.event.groupBy({
        by: ["status"],
        where: { organizerId },
        _count: { _all: true },
      }),
      prisma.booking.count({
        where: {
          status: BookingStatus.CONFIRMED,
          event: { organizerId },
        },
      }),
      prisma.event.findMany({
        where: { organizerId },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        take: DASHBOARD_EVENT_LIMIT,
        select: organizerEventSelect,
      }),
      prisma.event.findMany({
        where: {
          organizerId,
          status: EventStatus.PUBLISHED,
          startsAt: { gte: now },
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        take: DASHBOARD_EVENT_LIMIT,
        select: organizerEventSelect,
      }),
    ]);

  const eventStatusCounts = emptyEventStatusCounts();
  for (const group of statusGroups) eventStatusCounts[group.status] = group._count._all;

  return {
    totalOwnedEvents,
    eventStatusCounts,
    totalConfirmedBookings,
    events,
    upcomingPublishedEvents,
  };
};

export const getAttendeeDashboardData = async (
  attendeeId: string,
): Promise<{
  totalBookings: number;
  bookingStatusCounts: BookingStatusCounts;
  bookings: AttendeeDashboardBooking[];
}> => {
  const [totalBookings, statusGroups, bookings] = await Promise.all([
    prisma.booking.count({ where: { attendeeId } }),
    prisma.booking.groupBy({
      by: ["status"],
      where: { attendeeId },
      _count: { _all: true },
    }),
    prisma.booking.findMany({
      where: { attendeeId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: DASHBOARD_BOOKING_LIMIT,
      select: attendeeBookingSelect,
    }),
  ]);

  const bookingStatusCounts = emptyBookingStatusCounts();
  for (const group of statusGroups) bookingStatusCounts[group.status] = group._count._all;

  return { totalBookings, bookingStatusCounts, bookings };
};
