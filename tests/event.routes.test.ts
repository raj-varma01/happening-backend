import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventStatus, UserRole } from "../src/generated/prisma/enums.js";
import type { SafeUser } from "../src/queries/user.queries.js";
import type { EventRecord } from "../src/queries/event.queries.js";
import { signAccessToken } from "../src/utils/jwt.js";

const mocks = vi.hoisted(() => ({
  findUserById: vi.fn(),
  createEvent: vi.fn(),
  listOrganizerEvents: vi.fn(),
  listPublicEvents: vi.fn(),
  getEvent: vi.fn(),
  updateEvent: vi.fn(),
  publishEvent: vi.fn(),
  cancelEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));

vi.mock("../src/queries/user.queries.js", () => ({
  findUserById: mocks.findUserById,
}));

vi.mock("../src/services/event.service.js", () => ({
  createEvent: mocks.createEvent,
  listOrganizerEvents: mocks.listOrganizerEvents,
  listPublicEvents: mocks.listPublicEvents,
  getEvent: mocks.getEvent,
  updateEvent: mocks.updateEvent,
  publishEvent: mocks.publishEvent,
  cancelEvent: mocks.cancelEvent,
  deleteEvent: mocks.deleteEvent,
}));

const { default: app } = await import("../src/app.js");

const organizer: SafeUser = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Organizer",
  email: "organizer@example.com",
  role: UserRole.ORGANIZER,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};
const attendee: SafeUser = {
  ...organizer,
  id: "22222222-2222-4222-8222-222222222222",
  role: UserRole.ATTENDEE,
};
const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const event = {
  id: eventId,
  title: "Public event",
  description: null,
  location: "Bengaluru",
  capacity: 10,
  startsAt: new Date("2027-01-10T10:00:00.000Z"),
  endsAt: new Date("2027-01-10T12:00:00.000Z"),
  timeZone: "Asia/Kolkata",
  status: EventStatus.PUBLISHED,
  organizerId: organizer.id,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
} satisfies EventRecord;

const organizerToken = () => `Bearer ${signAccessToken(organizer.id)}`;
const attendeeToken = () => `Bearer ${signAccessToken(attendee.id)}`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserById.mockResolvedValue(organizer);
  mocks.createEvent.mockResolvedValue(event);
  mocks.listOrganizerEvents.mockResolvedValue([event]);
  mocks.listPublicEvents.mockResolvedValue([event]);
  mocks.getEvent.mockResolvedValue(event);
  mocks.updateEvent.mockResolvedValue(event);
  mocks.publishEvent.mockResolvedValue(event);
  mocks.cancelEvent.mockResolvedValue({ ...event, status: EventStatus.CANCELLED });
  mocks.deleteEvent.mockResolvedValue(undefined);
});

describe("event API", () => {
  it("creates a draft through the authenticated organizer identity", async () => {
    const response = await request(app)
      .post("/api/v1/events")
      .set("Authorization", organizerToken())
      .send({
        title: "Public event",
        capacity: 10,
        startsAt: "2027-01-10T10:00:00.000Z",
        endsAt: "2027-01-10T12:00:00.000Z",
        timeZone: "Asia/Kolkata",
      });

    expect(response.status).toBe(201);
    expect(response.body.data.event).toMatchObject({ id: eventId });
    expect(mocks.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Public event" }),
      expect.objectContaining({ id: organizer.id, role: UserRole.ORGANIZER }),
    );
  });

  it("rejects attendee access to organizer endpoints", async () => {
    mocks.findUserById.mockResolvedValue(attendee);

    const response = await request(app)
      .get("/api/v1/events/mine")
      .set("Authorization", attendeeToken());

    expect(response.status).toBe(403);
    expect(mocks.listOrganizerEvents).not.toHaveBeenCalled();
  });

  it("lists published events publicly with validated pagination", async () => {
    const response = await request(app)
      .get("/api/v1/events")
      .query({ location: "Bengaluru", limit: "5", offset: "10" });

    expect(response.status).toBe(200);
    expect(response.body.data.events).toHaveLength(1);
    expect(mocks.listPublicEvents).toHaveBeenCalledWith({
      location: "Bengaluru",
      limit: 5,
      offset: 10,
      startsAtFrom: undefined,
      startsAtTo: undefined,
    });
  });

  it("validates event bodies before calling the service", async () => {
    const response = await request(app)
      .post("/api/v1/events")
      .set("Authorization", organizerToken())
      .send({
        title: "Invalid event",
        capacity: 0,
        startsAt: "2027-01-10T10:00:00.000Z",
        endsAt: "2027-01-10T12:00:00.000Z",
        timeZone: "Asia/Kolkata",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.createEvent).not.toHaveBeenCalled();
  });

  it("routes update, publish, cancel, and delete operations", async () => {
    const patchResponse = await request(app)
      .patch(`/api/v1/events/${eventId}`)
      .set("Authorization", organizerToken())
      .send({ title: "Updated event" });
    const publishResponse = await request(app)
      .post(`/api/v1/events/${eventId}/publish`)
      .set("Authorization", organizerToken());
    const cancelResponse = await request(app)
      .post(`/api/v1/events/${eventId}/cancel`)
      .set("Authorization", organizerToken());
    const deleteResponse = await request(app)
      .delete(`/api/v1/events/${eventId}`)
      .set("Authorization", organizerToken());

    expect(patchResponse.status).toBe(200);
    expect(publishResponse.status).toBe(200);
    expect(cancelResponse.status).toBe(200);
    expect(deleteResponse.status).toBe(204);
    expect(mocks.updateEvent).toHaveBeenCalledWith(
      eventId,
      { title: "Updated event" },
      expect.objectContaining({ id: organizer.id }),
    );
    expect(mocks.publishEvent).toHaveBeenCalledWith(
      eventId,
      expect.objectContaining({ id: organizer.id }),
    );
    expect(mocks.cancelEvent).toHaveBeenCalledWith(
      eventId,
      expect.objectContaining({ id: organizer.id }),
    );
    expect(mocks.deleteEvent).toHaveBeenCalledWith(
      eventId,
      expect.objectContaining({ id: organizer.id }),
    );
  });
});
