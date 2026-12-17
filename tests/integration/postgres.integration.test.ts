import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client.js";
import { BookingStatus, EventStatus, UserRole } from "../../src/generated/prisma/enums.js";
import { prisma } from "../../src/config/prisma.js";
import { registerForEvent, cancelBooking } from "../../src/services/booking.service.js";
import {
  cancelEvent,
  createEvent,
  updateEvent,
  getEvent,
  listEventAttendees,
} from "../../src/services/event.service.js";
import { deleteEvent as deleteEventQuery } from "../../src/queries/event.queries.js";
import type { AuthenticatedUser } from "../../src/types/express.js";

const marker = `stage17-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const createdEmails = new Set<string>();
const createdEventIds = new Set<string>();

const organizer: AuthenticatedUser = {
  id: randomUUID(),
  role: UserRole.ORGANIZER,
};
let organizerCreated = false;

const makeUser = async (role: UserRole, suffix: string): Promise<AuthenticatedUser> => {
  const email = `${marker}-${suffix}@example.test`;
  const user = await prisma.user.create({
    data: {
      name: `${marker}-${suffix}`,
      email,
      passwordHash: "integration-test-only",
      role,
    },
    select: { id: true, role: true },
  });
  createdEmails.add(email);
  return user;
};

const makeEvent = async (capacity = 2): Promise<string> => {
  const event = await prisma.event.create({
    data: {
      title: `${marker}-event`,
      capacity,
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      timeZone: "UTC",
      status: EventStatus.PUBLISHED,
      organizerId: organizer.id,
    },
    select: { id: true },
  });
  createdEventIds.add(event.id);
  return event.id;
};

const attendeeUser = async (suffix: string): Promise<AuthenticatedUser> =>
  makeUser(UserRole.ATTENDEE, suffix);

beforeAll(async () => {
  const existingOrganizer = await prisma.user.findUnique({ where: { id: organizer.id } });
  if (existingOrganizer === null) {
    await prisma.user.create({
      data: {
        id: organizer.id,
        name: `${marker}-organizer`,
        email: `${marker}-organizer@example.test`,
        passwordHash: "integration-test-only",
        role: UserRole.ORGANIZER,
      },
    });
    organizerCreated = true;
  }
});

afterEach(async () => {
  if (createdEventIds.size > 0) {
    await prisma.booking.deleteMany({ where: { eventId: { in: [...createdEventIds] } } });
    await prisma.event.deleteMany({ where: { id: { in: [...createdEventIds] } } });
    createdEventIds.clear();
  }
  if (createdEmails.size > 0) {
    await prisma.user.deleteMany({ where: { email: { in: [...createdEmails] } } });
    createdEmails.clear();
  }
});

afterAll(async () => {
  if (organizerCreated) {
    await prisma.user.delete({ where: { id: organizer.id } });
  }
  await prisma.$disconnect();
});

describe("PostgreSQL booking invariants", () => {
  it("supports registration, cancellation, rebooking, and preserves history", async () => {
    const eventId = await makeEvent();
    const attendee = await attendeeUser("history");

    const first = await registerForEvent(eventId, attendee);
    const cancelled = await cancelBooking(first.id, attendee);
    const second = await registerForEvent(eventId, attendee);
    const history = await prisma.booking.findMany({ where: { attendeeId: attendee.id } });

    expect(cancelled.status).toBe(BookingStatus.CANCELLED);
    expect(second.id).not.toBe(first.id);
    expect(history).toHaveLength(2);
    expect(history.map((booking) => booking.status).sort()).toEqual([
      BookingStatus.CANCELLED,
      BookingStatus.CONFIRMED,
    ]);
  });

  it("rejects duplicate confirmed bookings through the partial unique index", async () => {
    const eventId = await makeEvent();
    const attendee = await attendeeUser("duplicate");
    await registerForEvent(eventId, attendee);

    await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
      code: "BOOKING_ALREADY_CONFIRMED",
    });
    await expect(
      prisma.booking.create({ data: { eventId, attendeeId: attendee.id } }),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it("enforces positive capacity and a valid event time range in PostgreSQL", async () => {
    await expect(
      prisma.event.create({
        data: {
          title: `${marker}-invalid-capacity`,
          capacity: 0,
          startsAt: new Date("2030-01-01T00:00:00Z"),
          endsAt: new Date("2030-01-01T01:00:00Z"),
          timeZone: "UTC",
          organizerId: organizer.id,
        },
      }),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);

    await expect(
      prisma.event.create({
        data: {
          title: `${marker}-invalid-range`,
          capacity: 1,
          startsAt: new Date("2030-01-01T01:00:00Z"),
          endsAt: new Date("2030-01-01T00:00:00Z"),
          timeZone: "UTC",
          organizerId: organizer.id,
        },
      }),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it("prevents deletion while bookings exist and allows deletion afterward", async () => {
    const eventId = await makeEvent();
    const attendee = await attendeeUser("delete");
    await registerForEvent(eventId, attendee);

    await expect(deleteEventQuery(eventId)).rejects.toMatchObject({
      code: "EVENT_DELETE_CONFLICT",
    });
    await prisma.booking.deleteMany({ where: { eventId } });
    await expect(deleteEventQuery(eventId)).resolves.toBeUndefined();
    createdEventIds.delete(eventId);
  });
});

describe("PostgreSQL concurrency invariants", () => {
  it("allows only one attendee to claim the final seat", async () => {
    const eventId = await makeEvent(1);
    const attendees = await Promise.all([attendeeUser("seat-a"), attendeeUser("seat-b")]);
    const results = await Promise.allSettled(
      attendees.map((attendee) => registerForEvent(eventId, attendee)),
    );

    const confirmed = await prisma.booking.count({
      where: { eventId, status: BookingStatus.CONFIRMED },
    });
    expect(confirmed).toBe(1);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  });

  it("keeps one confirmed booking under simultaneous duplicate registrations", async () => {
    const eventId = await makeEvent();
    const attendee = await attendeeUser("duplicate-concurrent");
    await expect(
      Promise.allSettled([
        registerForEvent(eventId, attendee),
        registerForEvent(eventId, attendee),
      ]),
    ).resolves.toHaveLength(2);

    const bookings = await prisma.booking.findMany({ where: { eventId, attendeeId: attendee.id } });
    expect(bookings.filter((booking) => booking.status === BookingStatus.CONFIRMED)).toHaveLength(
      1,
    );
  });

  it("preserves capacity invariants during concurrent registration and capacity reduction", async () => {
    const eventId = await makeEvent(2);
    const attendee = await attendeeUser("capacity-race");
    await expect(
      Promise.allSettled([
        registerForEvent(eventId, attendee),
        updateEvent(eventId, { capacity: 1 }, organizer),
      ]),
    ).resolves.toHaveLength(2);

    const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    const confirmed = await prisma.booking.count({
      where: { eventId, status: BookingStatus.CONFIRMED },
    });
    expect(event.capacity).toBeGreaterThanOrEqual(confirmed);
  });

  it("preserves committed history while rejecting bookings after concurrent event cancellation", async () => {
    const eventId = await makeEvent();
    const attendee = await attendeeUser("cancel-race");
    const [bookingResult, cancelResult] = await Promise.allSettled([
      registerForEvent(eventId, attendee),
      cancelEvent(eventId, organizer),
    ]);
    expect(cancelResult.status).toBe("fulfilled");
    const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    expect(event.status).toBe(EventStatus.CANCELLED);
    const confirmed = await prisma.booking.findMany({
      where: { eventId, status: BookingStatus.CONFIRMED },
    });
    if (bookingResult.status === "fulfilled") {
      expect(confirmed.map((booking) => booking.id)).toEqual([bookingResult.value.id]);
    } else {
      expect(bookingResult.reason).toMatchObject({ code: "EVENT_NOT_BOOKABLE" });
      expect(confirmed).toHaveLength(0);
    }
    const lateAttendee = await attendeeUser("after-cancel");
    await expect(registerForEvent(eventId, lateAttendee)).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_NOT_BOOKABLE",
    });
    expect(
      await prisma.booking.count({ where: { eventId, status: BookingStatus.CONFIRMED } }),
    ).toBe(confirmed.length);
  });

  it.each([true, false])(
    "enforces cancellation invariants when bookingFirst=%s",
    async (bookingFirst) => {
      const eventId = await makeEvent();
      const attendee = await attendeeUser("ordered-cancel");
      if (bookingFirst) await registerForEvent(eventId, attendee);
      await cancelEvent(eventId, organizer);
      await expect(registerForEvent(eventId, attendee)).rejects.toMatchObject({
        code: "EVENT_NOT_BOOKABLE",
      });
      expect(
        await prisma.booking.count({ where: { eventId, status: BookingStatus.CONFIRMED } }),
      ).toBe(bookingFirst ? 1 : 0);
    },
  );

  it("keeps booking history and uniqueness stable during cancellation and registration", async () => {
    const eventId = await makeEvent();
    const attendee = await attendeeUser("rebooking-race");
    const first = await registerForEvent(eventId, attendee);

    const [cancellation, registration] = await Promise.allSettled([
      cancelBooking(first.id, attendee),
      registerForEvent(eventId, attendee),
    ]);
    expect(cancellation.status).toBe("fulfilled");
    if (registration.status === "rejected") {
      expect(registration.reason).toMatchObject({ code: "BOOKING_ALREADY_CONFIRMED" });
    }
    const bookings = await prisma.booking.findMany({ where: { eventId, attendeeId: attendee.id } });
    expect(bookings.filter((booking) => booking.status === BookingStatus.CONFIRMED)).toHaveLength(
      registration.status === "fulfilled" ? 1 : 0,
    );
    expect(bookings.filter((booking) => booking.status === BookingStatus.CANCELLED)).toHaveLength(
      1,
    );
  });
});

describe("service-level PostgreSQL integration", () => {
  it("uses the service validation path for event creation", async () => {
    const event = await createEvent(
      {
        title: `${marker}-service-event`,
        description: "Integration event",
        location: "Test hall",
        capacity: 1,
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 90_000_000),
        timeZone: "UTC",
      },
      organizer,
    );
    createdEventIds.add(event.id);
    expect(event.status).toBe(EventStatus.DRAFT);
  });
});

describe("public capacity and organizer roster in PostgreSQL", () => {
  it("reflects cancellation and the new registration timestamp after rebooking", async () => {
    const eventId = await makeEvent(2);
    const attendee = await attendeeUser("roster");
    await expect(listEventAttendees(eventId, organizer)).resolves.toEqual([]);
    await expect(getEvent(eventId)).resolves.toMatchObject({
      confirmedBookingCount: 0,
      remainingCapacity: 2,
    });
    const first = await registerForEvent(eventId, attendee);
    await expect(getEvent(eventId)).resolves.toMatchObject({
      confirmedBookingCount: 1,
      remainingCapacity: 1,
    });
    await expect(listEventAttendees(eventId, organizer)).resolves.toEqual([
      {
        attendeeId: attendee.id,
        name: `${marker}-roster`,
        email: `${marker}-roster@example.test`,
        registeredAt: first.createdAt,
      },
    ]);
    await cancelBooking(first.id, attendee);
    await expect(listEventAttendees(eventId, organizer)).resolves.toEqual([]);
    await expect(getEvent(eventId)).resolves.toMatchObject({
      confirmedBookingCount: 0,
      remainingCapacity: 2,
    });
    const second = await registerForEvent(eventId, attendee);
    expect(second.id).not.toBe(first.id);
    expect(second.createdAt.getTime()).toBeGreaterThan(first.createdAt.getTime());
    const roster = await listEventAttendees(eventId, organizer);
    expect(roster).toHaveLength(1);
    expect(roster[0]?.registeredAt).toEqual(second.createdAt);
    const foreignOrganizer = await makeUser(UserRole.ORGANIZER, "foreign-roster");
    await expect(listEventAttendees(eventId, foreignOrganizer)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(listEventAttendees(eventId, attendee)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
