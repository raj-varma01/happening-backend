import { BookingStatus, EventStatus, UserRole } from "../generated/prisma/enums.js";
import { AppError } from "../errors/AppError.js";
import type { AuthenticatedUser } from "../types/express.js";
import {
  getAttendeeDashboardData,
  getOrganizerDashboardData,
  type AttendeeDashboardBooking,
  type OrganizerDashboardEvent,
} from "../queries/dashboard.queries.js";

const forbiddenError = (): AppError =>
  new AppError(403, "You are not authorized to perform this action", "FORBIDDEN");

const requireRole = (user: AuthenticatedUser, role: UserRole): void => {
  if (user.role !== role) throw forbiddenError();
};

export type OrganizerDashboard = {
  totalOwnedEvents: number;
  draftEventCount: number;
  publishedEventCount: number;
  cancelledEventCount: number;
  completedEventCount: number;
  totalConfirmedBookings: number;
  upcomingPublishedEvents: OrganizerDashboardEventSummary[];
  events: OrganizerDashboardEventSummary[];
};

type OrganizerDashboardEventSummary = Omit<OrganizerDashboardEvent, "_count"> & {
  confirmedBookingCount: number;
  remainingCapacity: number;
};

export type AttendeeDashboard = {
  totalBookings: number;
  confirmedBookingCount: number;
  cancelledBookingCount: number;
  upcomingConfirmedBookings: AttendeeDashboardBooking[];
  pastConfirmedBookings: AttendeeDashboardBooking[];
  cancelledBookingHistory: AttendeeDashboardBooking[];
};

const withCapacity = ({ _count, ...event }: OrganizerDashboardEvent) => ({
  ...event,
  confirmedBookingCount: _count.bookings,
  remainingCapacity: Math.max(event.capacity - _count.bookings, 0),
});

export const getOrganizerDashboard = async (
  user: AuthenticatedUser,
  now = new Date(),
): Promise<OrganizerDashboard> => {
  requireRole(user, UserRole.ORGANIZER);
  const dashboard = await getOrganizerDashboardData(user.id, now);
  return {
    totalOwnedEvents: dashboard.totalOwnedEvents,
    draftEventCount: dashboard.eventStatusCounts[EventStatus.DRAFT],
    publishedEventCount: dashboard.eventStatusCounts[EventStatus.PUBLISHED],
    cancelledEventCount: dashboard.eventStatusCounts[EventStatus.CANCELLED],
    completedEventCount: dashboard.eventStatusCounts[EventStatus.COMPLETED],
    totalConfirmedBookings: dashboard.totalConfirmedBookings,
    upcomingPublishedEvents: dashboard.upcomingPublishedEvents.map(withCapacity),
    events: dashboard.events.map(withCapacity),
  };
};

export const getAttendeeDashboard = async (
  user: AuthenticatedUser,
  now = new Date(),
): Promise<AttendeeDashboard> => {
  requireRole(user, UserRole.ATTENDEE);
  const dashboard = await getAttendeeDashboardData(user.id);
  const confirmed = dashboard.bookings.filter(({ status }) => status === BookingStatus.CONFIRMED);
  return {
    totalBookings: dashboard.totalBookings,
    confirmedBookingCount: dashboard.bookingStatusCounts[BookingStatus.CONFIRMED],
    cancelledBookingCount: dashboard.bookingStatusCounts[BookingStatus.CANCELLED],
    upcomingConfirmedBookings: confirmed.filter(
      ({ event }) => event.startsAt.getTime() >= now.getTime(),
    ),
    pastConfirmedBookings: confirmed.filter(
      ({ event }) => event.startsAt.getTime() < now.getTime(),
    ),
    cancelledBookingHistory: dashboard.bookings.filter(
      ({ status }) => status === BookingStatus.CANCELLED,
    ),
  };
};
