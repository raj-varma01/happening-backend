import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventStatus, UserRole } from "../src/generated/prisma/enums.js";
import type { EventRecord } from "../src/queries/event.queries.js";
import {
  createEvent as createEventQuery,
  deleteEvent as deleteEventQuery,
  findEventById,
  findEventDetailsById,
  findConfirmedAttendees,
  updateEvent as updateEventQuery,
} from "../src/queries/event.queries.js";
import type { AuthenticatedUser } from "../src/types/express.js";
import { MAX_EVENT_CAPACITY } from "../src/validators/event.validator.js";

vi.mock("../src/queries/event.queries.js", () => ({
  createEvent: vi.fn(),
  deleteEvent: vi.fn(),
  findEventById: vi.fn(),
  findEventDetailsById: vi.fn(),
  findConfirmedAttendees: vi.fn(),
  updateEvent: vi.fn(),
}));

const {
  cancelEvent,
  createEvent,
  deleteEvent,
  getEvent,
  publishEvent,
  updateEvent,
  listEventAttendees,
} = await import("../src/services/event.service.js");

const mockedCreateEvent = vi.mocked(createEventQuery);
const mockedDeleteEvent = vi.mocked(deleteEventQuery);
const mockedFindEventById = vi.mocked(findEventById);
const mockedUpdateEvent = vi.mocked(updateEventQuery);

const organizer: AuthenticatedUser = {
  id: "11111111-1111-4111-8111-111111111111",
  role: UserRole.ORGANIZER,
};
const otherOrganizer: AuthenticatedUser = {
  id: "22222222-2222-4222-8222-222222222222",
  role: UserRole.ORGANIZER,
};
const attendee: AuthenticatedUser = {
  id: "33333333-3333-4333-8333-333333333333",
  role: UserRole.ATTENDEE,
};
const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const makeEvent = (overrides: Partial<EventRecord> = {}): EventRecord => ({
  id: eventId,
  title: "Community meetup",
  description: "A useful meetup",
  location: "Bengaluru",
  capacity: 50,
  startsAt: new Date("2027-01-10T10:00:00.000Z"),
  endsAt: new Date("2027-01-10T12:00:00.000Z"),
  timeZone: "Asia/Kolkata",
  status: EventStatus.DRAFT,
  organizerId: organizer.id,
  createdAt: new Date("2026-12-16T00:00:00.000Z"),
  updatedAt: new Date("2026-12-16T00:00:00.000Z"),
  ...overrides,
});

const createInput = {
  title: "  Community meetup  ",
  description: "A useful meetup",
  location: "Bengaluru",
  capacity: 50,
  startsAt: "2027-01-10T10:00:00.000Z",
  endsAt: "2027-01-10T12:00:00.000Z",
  timeZone: "Asia/Kolkata",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("event creation", () => {
  it("creates an event for an organizer with authenticated ownership and draft status", async () => {
    const created = makeEvent();
    mockedCreateEvent.mockResolvedValue(created);

    await expect(createEvent(createInput, organizer)).resolves.toEqual(created);
    expect(mockedCreateEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Community meetup",
        organizerId: organizer.id,
        capacity: 50,
      }),
    );
    expect(mockedCreateEvent.mock.calls[0]?.[0]).not.toHaveProperty("status");
    expect(created.status).toBe(EventStatus.DRAFT);
  });

  it("rejects attendee creation and never queries persistence", async () => {
    await expect(createEvent(createInput, attendee)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockedCreateEvent).not.toHaveBeenCalled();
  });

  it.each([
    { capacity: 0, code: "INVALID_CAPACITY" },
    { capacity: -1, code: "INVALID_CAPACITY" },
    { capacity: 1.5, code: "INVALID_CAPACITY" },
    { capacity: MAX_EVENT_CAPACITY + 1, code: "INVALID_CAPACITY" },
    { capacity: Number.MAX_SAFE_INTEGER, code: "INVALID_CAPACITY" },
    { capacity: Number.POSITIVE_INFINITY, code: "INVALID_CAPACITY" },
    { capacity: Number.NaN, code: "INVALID_CAPACITY" },
  ])("rejects invalid capacity $capacity", async ({ capacity, code }) => {
    await expect(createEvent({ ...createInput, capacity }, organizer)).rejects.toMatchObject({
      code,
    });
  });

  it("accepts the PostgreSQL integer capacity maximum", async () => {
    const created = makeEvent({ capacity: MAX_EVENT_CAPACITY });
    mockedCreateEvent.mockResolvedValue(created);

    await expect(
      createEvent({ ...createInput, capacity: MAX_EVENT_CAPACITY }, organizer),
    ).resolves.toEqual(created);
  });

  it("rejects invalid date ranges and timezones", async () => {
    await expect(
      createEvent({ ...createInput, endsAt: createInput.startsAt }, organizer),
    ).rejects.toMatchObject({ code: "INVALID_EVENT_DATES" });
    await expect(
      createEvent({ ...createInput, timeZone: "Not/A_Timezone" }, organizer),
    ).rejects.toMatchObject({ code: "INVALID_TIMEZONE" });
  });
});

describe("event visibility", () => {
  it("allows public users to view published events", async () => {
    const event = makeEvent({ status: EventStatus.PUBLISHED });
    vi.mocked(findEventDetailsById).mockResolvedValue({ ...event, _count: { bookings: 2 } });

    await expect(getEvent(eventId)).resolves.toEqual({
      ...event,
      confirmedBookingCount: 2,
      remainingCapacity: 48,
    });
  });

  it.each([EventStatus.DRAFT, EventStatus.CANCELLED])(
    "hides %s events from public users",
    async (status) => {
      vi.mocked(findEventDetailsById).mockResolvedValue({
        ...makeEvent({ status }),
        _count: { bookings: 0 },
      });
      await expect(getEvent(eventId)).rejects.toMatchObject({
        statusCode: 404,
        code: "EVENT_NOT_FOUND",
      });
    },
  );

  it("allows the owning organizer to view a draft", async () => {
    const event = makeEvent();
    vi.mocked(findEventDetailsById).mockResolvedValue({ ...event, _count: { bookings: 2 } });
    await expect(getEvent(eventId, organizer)).resolves.toEqual({
      ...event,
      confirmedBookingCount: 2,
      remainingCapacity: 48,
    });
  });

  it("hides another organizer's draft", async () => {
    vi.mocked(findEventDetailsById).mockResolvedValue({ ...makeEvent(), _count: { bookings: 0 } });
    await expect(getEvent(eventId, otherOrganizer)).rejects.toMatchObject({
      statusCode: 404,
      code: "EVENT_NOT_FOUND",
    });
  });
});

describe("event updates", () => {
  it("allows only the owning organizer to update", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    await expect(
      updateEvent(eventId, { title: "New title" }, otherOrganizer),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockedUpdateEvent).not.toHaveBeenCalled();
  });

  it("does not accept organizer ownership as an update field", async () => {
    const event = makeEvent();
    mockedFindEventById.mockResolvedValue(event);
    mockedUpdateEvent.mockResolvedValue(event);
    const unsafeInput: Parameters<typeof updateEvent>[1] = { title: "New title" };
    Object.defineProperty(unsafeInput, "organizerId", {
      value: otherOrganizer.id,
      enumerable: true,
    });

    await updateEvent(eventId, unsafeInput, organizer);
    expect(mockedUpdateEvent.mock.calls[0]?.[1]).not.toHaveProperty("organizerId");
  });

  it("propagates a capacity conflict from the transactional query", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent({ capacity: 10 }));
    mockedUpdateEvent.mockRejectedValue(
      new Error("Capacity cannot be lower than confirmed bookings"),
    );

    await expect(updateEvent(eventId, { capacity: 5 }, organizer)).rejects.toThrow(
      "Capacity cannot be lower than confirmed bookings",
    );
  });

  it("rejects invalid update dates and capacities", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    await expect(
      updateEvent(eventId, { endsAt: "2027-01-10T09:00:00.000Z" }, organizer),
    ).rejects.toMatchObject({ code: "INVALID_EVENT_DATES" });
    await expect(updateEvent(eventId, { capacity: 0 }, organizer)).rejects.toMatchObject({
      code: "INVALID_CAPACITY",
    });
    expect(mockedUpdateEvent).not.toHaveBeenCalled();
  });

  it("rejects update capacity above the PostgreSQL integer maximum", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());

    await expect(
      updateEvent(eventId, { capacity: MAX_EVENT_CAPACITY + 1 }, organizer),
    ).rejects.toMatchObject({ code: "INVALID_CAPACITY" });
    expect(mockedUpdateEvent).not.toHaveBeenCalled();
  });

  it("accepts the PostgreSQL integer capacity maximum on update", async () => {
    const updated = makeEvent({ capacity: MAX_EVENT_CAPACITY });
    mockedFindEventById.mockResolvedValue(makeEvent());
    mockedUpdateEvent.mockResolvedValue(updated);

    await expect(
      updateEvent(eventId, { capacity: MAX_EVENT_CAPACITY }, organizer),
    ).resolves.toEqual(updated);
  });

  it("does not swallow a serialization failure from a concurrent update", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    const serializationFailure = new Error("Transaction serialization failure");
    mockedUpdateEvent.mockRejectedValue(serializationFailure);

    await expect(updateEvent(eventId, { capacity: 25 }, organizer)).rejects.toBe(
      serializationFailure,
    );
  });
});

describe("publishing and cancellation", () => {
  it("allows only the owner to publish or cancel", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    await expect(publishEvent(eventId, otherOrganizer)).rejects.toMatchObject({ statusCode: 403 });
    await expect(cancelEvent(eventId, otherOrganizer)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("publishes only draft events after validating their details", async () => {
    const event = makeEvent();
    mockedFindEventById.mockResolvedValue(event);
    mockedUpdateEvent.mockResolvedValue(makeEvent({ status: EventStatus.PUBLISHED }));

    await expect(publishEvent(eventId, organizer)).resolves.toMatchObject({
      status: EventStatus.PUBLISHED,
    });
    expect(mockedUpdateEvent).toHaveBeenCalledWith(eventId, { status: EventStatus.PUBLISHED });

    mockedFindEventById.mockResolvedValue(makeEvent({ status: EventStatus.PUBLISHED }));
    await expect(publishEvent(eventId, organizer)).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_STATUS_CONFLICT",
    });
  });

  it("cancels without deleting booking history", async () => {
    const event = makeEvent();
    mockedFindEventById.mockResolvedValue(event);
    mockedUpdateEvent.mockResolvedValue(makeEvent({ status: EventStatus.CANCELLED }));

    await expect(cancelEvent(eventId, organizer)).resolves.toMatchObject({
      status: EventStatus.CANCELLED,
    });
    expect(mockedDeleteEvent).not.toHaveBeenCalled();
    expect(mockedUpdateEvent).toHaveBeenCalledWith(eventId, { status: EventStatus.CANCELLED });
  });
});

describe("deletion", () => {
  it("allows only the owning organizer to delete", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    await expect(deleteEvent(eventId, otherOrganizer)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockedDeleteEvent).not.toHaveBeenCalled();
  });

  it("delegates booking conflict enforcement and deletes an event without bookings", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    mockedDeleteEvent.mockResolvedValue(undefined);

    await expect(deleteEvent(eventId, organizer)).resolves.toBeUndefined();
    expect(mockedDeleteEvent).toHaveBeenCalledWith(eventId);

    mockedDeleteEvent.mockRejectedValue(new Error("Event cannot be deleted while bookings exist"));
    await expect(deleteEvent(eventId, organizer)).rejects.toThrow(
      "Event cannot be deleted while bookings exist",
    );
  });
});

describe("event attendee roster", () => {
  it("returns only the safe identity and registration timestamp fields", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    const registeredAt = new Date("2027-01-01T12:00:00Z");
    vi.mocked(findConfirmedAttendees).mockResolvedValue([
      {
        attendeeId: attendee.id,
        createdAt: registeredAt,
        attendee: { name: "Attendee", email: "attendee@example.test" },
      },
    ]);
    await expect(listEventAttendees(eventId, organizer)).resolves.toEqual([
      {
        attendeeId: attendee.id,
        name: "Attendee",
        email: "attendee@example.test",
        registeredAt,
      },
    ]);
    expect(findConfirmedAttendees).toHaveBeenCalledWith(eventId);
  });

  it("returns an empty roster when there are no confirmed registrations", async () => {
    mockedFindEventById.mockResolvedValue(makeEvent());
    vi.mocked(findConfirmedAttendees).mockResolvedValue([]);
    await expect(listEventAttendees(eventId, organizer)).resolves.toEqual([]);
  });

  it.each([otherOrganizer, attendee])(
    "denies a foreign organizer or attendee before reading identities",
    async (user) => {
      mockedFindEventById.mockResolvedValue(makeEvent());
      await expect(listEventAttendees(eventId, user)).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
      expect(findConfirmedAttendees).not.toHaveBeenCalled();
    },
  );

  it("rejects missing events without querying registrations", async () => {
    mockedFindEventById.mockResolvedValue(null);
    await expect(listEventAttendees(eventId, organizer)).rejects.toMatchObject({
      code: "EVENT_NOT_FOUND",
    });
    expect(findConfirmedAttendees).not.toHaveBeenCalled();
  });
});
