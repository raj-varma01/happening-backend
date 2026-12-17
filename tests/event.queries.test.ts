import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "../src/generated/prisma/client.js";
import { BookingStatus, EventStatus } from "../src/generated/prisma/enums.js";

const mocks = vi.hoisted(() => ({
  eventCreate: vi.fn(),
  eventFindUnique: vi.fn(),
  eventFindMany: vi.fn(),
  eventUpdate: vi.fn(),
  eventUpdateMany: vi.fn(),
  eventDelete: vi.fn(),
  bookingCount: vi.fn(),
  bookingFindMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("../src/config/prisma.js", () => ({
  prisma: {
    event: {
      create: mocks.eventCreate,
      findUnique: mocks.eventFindUnique,
      findMany: mocks.eventFindMany,
      update: mocks.eventUpdate,
      updateMany: mocks.eventUpdateMany,
      delete: mocks.eventDelete,
    },
    booking: { count: mocks.bookingCount, findMany: mocks.bookingFindMany },
    $transaction: mocks.transaction,
  },
}));

const {
  deleteEvent,
  findEventsByOrganizer,
  findPublicEvents,
  updateEvent,
  findEventDetailsById,
  findConfirmedAttendees,
} = await import("../src/queries/event.queries.js");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("event query filters", () => {
  it("finds published events with filters and pagination", async () => {
    mocks.eventFindMany.mockResolvedValue([]);
    const from = new Date("2027-01-01T00:00:00.000Z");
    const to = new Date("2027-02-01T00:00:00.000Z");

    await findPublicEvents({
      startsAtFrom: from,
      startsAtTo: to,
      location: "Bengaluru",
      limit: 10,
      offset: 20,
    });

    expect(mocks.eventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 10,
        where: expect.objectContaining({
          status: EventStatus.PUBLISHED,
          startsAt: { gt: expect.any(Date), gte: from, lte: to },
          location: { contains: "Bengaluru", mode: "insensitive" },
        }),
      }),
    );
  });

  it("retrieves events for one organizer only", async () => {
    mocks.eventFindMany.mockResolvedValue([]);
    const organizerId = "11111111-1111-4111-8111-111111111111";

    await findEventsByOrganizer(organizerId);

    expect(mocks.eventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizerId } }),
    );
  });
});

describe("event query errors and capacity", () => {
  it("maps a missing update to EVENT_NOT_FOUND", async () => {
    mocks.eventUpdate.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Missing", {
        code: "P2025",
        clientVersion: "7.10.1",
      }),
    );
    mocks.eventUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
      callback({
        event: { updateMany: mocks.eventUpdateMany, update: mocks.eventUpdate },
        booking: { count: mocks.bookingCount },
      }),
    );

    await expect(
      updateEvent("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { title: "Updated" }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: "EVENT_NOT_FOUND",
    });
  });

  it("retries serializable capacity updates and maps exhausted conflicts", async () => {
    const serializationFailure = new Prisma.PrismaClientKnownRequestError("Conflict", {
      code: "P2034",
      clientVersion: "7.10.1",
    });
    mocks.transaction.mockRejectedValue(serializationFailure);

    await expect(
      updateEvent("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { capacity: 5 }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_CONCURRENCY_CONFLICT",
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(3);
  });

  it("counts confirmed bookings inside a serializable transaction before capacity update", async () => {
    const transaction = {
      booking: { count: mocks.bookingCount },
      event: { update: mocks.eventUpdate, updateMany: mocks.eventUpdateMany },
    };
    mocks.bookingCount.mockResolvedValue(3);
    mocks.eventUpdate.mockResolvedValue({ id: "event" });
    mocks.eventUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(
      async (callback: (tx: typeof transaction) => unknown, options: unknown) => {
        expect(options).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        return callback(transaction);
      },
    );

    await updateEvent("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { capacity: 5 });

    expect(mocks.bookingCount).toHaveBeenCalledWith({
      where: { eventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: BookingStatus.CONFIRMED },
    });
    expect(mocks.eventUpdate).toHaveBeenCalled();
  });

  it("rejects a capacity below confirmed bookings and does not update", async () => {
    const transaction = {
      booking: { count: mocks.bookingCount },
      event: { update: mocks.eventUpdate, updateMany: mocks.eventUpdateMany },
    };
    mocks.bookingCount.mockResolvedValue(6);
    mocks.eventUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async (callback: (tx: typeof transaction) => unknown) =>
      callback(transaction),
    );

    await expect(
      updateEvent("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { capacity: 5 }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_CAPACITY_CONFLICT",
    });
    expect(mocks.eventUpdate).not.toHaveBeenCalled();
  });

  it("rejects deletion when booking history exists", async () => {
    mocks.bookingCount.mockResolvedValue(1);

    await expect(deleteEvent("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).rejects.toMatchObject({
      statusCode: 409,
      code: "EVENT_DELETE_CONFLICT",
    });
    expect(mocks.eventDelete).not.toHaveBeenCalled();
  });
});

describe("public discovery and safe booking projections", () => {
  it.each([undefined, new Date("2020-01-01T00:00:00Z"), new Date("2030-01-01T00:00:00Z")])(
    "always intersects caller date filters with strictly future starts",
    async (from) => {
      const now = new Date("2027-01-01T00:00:00Z");
      mocks.eventFindMany.mockResolvedValue([]);
      await findPublicEvents({ limit: 20, offset: 0, startsAtFrom: from }, now);
      expect(mocks.eventFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: "PUBLISHED", startsAt: { gt: now, ...(from ? { gte: from } : {}) } },
        }),
      );
    },
  );
  it("counts only confirmed bookings without selecting public attendee identities", async () => {
    mocks.eventFindUnique.mockResolvedValue(null);
    await findEventDetailsById("event");
    const call = mocks.eventFindUnique.mock.calls[0]?.[0];
    expect(call.select._count).toEqual({
      select: { bookings: { where: { status: "CONFIRMED" } } },
    });
    expect(call.select).not.toHaveProperty("bookings");
    expect(call.select).not.toHaveProperty("attendee");
  });
  it("excludes cancelled registrations and orders current registrations deterministically", async () => {
    mocks.bookingFindMany.mockResolvedValue([]);
    await expect(findConfirmedAttendees("event")).resolves.toEqual([]);
    expect(mocks.bookingFindMany).toHaveBeenCalledWith({
      where: { eventId: "event", status: "CONFIRMED" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        attendeeId: true,
        createdAt: true,
        attendee: { select: { name: true, email: true } },
      },
    });
  });
});
