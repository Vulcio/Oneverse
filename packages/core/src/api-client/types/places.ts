import { ApiError } from "../error.js";

/** A location (issue #320): where an organisation's or a team's events take place. */
export interface EventLocation {
  id: string;
  name: string;
  address: string | null;
  timeZone: string;
  owner: { kind: "team" | "organization"; id: string; name: string };
  /** At someone's home (issue #563): its address only for those who see its events. */
  home?: boolean;
  /** Its rooms (issue #563), if it has any. */
  rooms?: LocationRoom[];
  /** Its owner's admins change it. */
  canEdit: boolean;
}

/** A space inside a venue that events book (issue #563). */
export interface LocationRoom {
  id: string;
  name: string;
  capacity: number | null;
  /** Held this long before and after an event, by default (bookings, issue #565). */
  setupMinutes: number;
  teardownMinutes: number;
  /** Its bookings wait for approval (issue #565): by its manager team's admins, else its owner's. */
  needsApproval?: boolean;
  managerTeamId?: string | null;
  managerTeam?: { id: string; name: string } | null;
}

/** A room an event takes. */
export interface EventRoom {
  id: string;
  name: string;
}

/** Something a team or an organisation owns that events book besides rooms (issue #564). */
export interface Resource {
  id: string;
  name: string;
  /** How many there are. */
  quantity: number;
  /** The venue it's kept at. */
  location: { id: string; name: string } | null;
  owner: { kind: "team" | "organization"; id: string; name: string };
  /** Its bookings wait for approval (issue #565): by its manager team's admins, else its owner's. */
  needsApproval?: boolean;
  managerTeam?: { id: string; name: string } | null;
  /** Its owner's admins change it. */
  canEdit: boolean;
}

/** One booking on a room's or a resource's calendar (issue #565). */
export interface Booking {
  kind: "room" | "resource";
  id: string;
  what: string;
  quantity: number;
  date: string;
  startsAt: string;
  endsAt: string;
  /** From the room's setup to its teardown. */
  heldFrom: string;
  heldUntil: string;
  eventId: string;
  eventKind: "team" | "organization";
  event: string;
  owner: string;
}

/** A booking waiting for the user's approval (issue #565). */
export interface BookingRequest {
  id: string;
  kind: "room" | "resource";
  what: string;
  venue: string | null;
  eventId: string;
  eventKind: "team" | "organization";
  event: string;
  owner: string;
  /** Its first date, and whether it repeats. */
  date: string;
  repeats: boolean;
  requestedBy: string | null;
  requestedAt: string;
}

/** How many of a resource an event takes. */
export interface EventResourceUse {
  resourceId: string;
  name: string;
  quantity: number;
}

/**
 * A booking clash (issue #565): on the event's `date`, a room or resource it
 * takes is already booked by another event (a 409 with code BOOKING_CLASH
 * lists them in `clashes`).
 */
export interface BookingClash {
  date: string;
  kind: "room" | "resource";
  id: string;
  what: string;
  eventId: string;
  eventKind: "team" | "organization";
  event: string;
  owner: string;
  heldOn: string;
  startsAt: string;
  endsAt: string;
}

/** Why a save was refused for its bookings (issue #565): the clashes, and how many of its coming dates are free (null: not said). */
export interface BookingRefusal {
  clashes: BookingClash[];
  freeDates: number | null;
}

/** The clashes a refused save names (issue #565); null for any other error. */
export function bookingClashes(error: unknown): BookingRefusal | null {
  if (!(error instanceof ApiError) || error.code !== "BOOKING_CLASH") return null;
  const { clashes, freeDates } = error.details ?? {};
  return { clashes: Array.isArray(clashes) ? (clashes as BookingClash[]) : [], freeDates: typeof freeDates === "number" ? freeDates : null };
}
