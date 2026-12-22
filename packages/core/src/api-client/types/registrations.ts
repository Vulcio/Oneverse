import type { PlaceKind, Places, RegistrationAnswers, RegistrationQuestion, RegistrationState, RegistrationStatus } from "../../calendar/registration.js";

/** An event's registration (issue #593): its settings, for its managers. */
export interface RegistrationForm {
  id: string;
  teamEventId: string | null;
  organizationEventId: string | null;
  publicId: string;
  /** The public page's address, in the Oneverse app. */
  publicUrl: string;
  open: boolean;
  opensDaysBefore: number | null;
  closesHoursBefore: number;
  limit: number | null;
  placeKinds: PlaceKind[];
  currency: string | null;
  questions: RegistrationQuestion[];
  waitingList: boolean;
  intro: string | null;
}

/** GET /registration-forms: an event's registration (null when off), and whether the viewer manages it. */
export interface EventRegistration {
  form: RegistrationForm | null;
  canManage: boolean;
}

/** One date's registration: open or not, places taken and left, in all and by kind. */
export interface RegistrationDate {
  date: string;
  startsAt: string;
  endsAt: string;
  state: RegistrationState;
  /** When it opens, when it isn't open yet. */
  opensAt: string | null;
  taken: { total: number; byKind: Places };
  left: { total: number | null; byKind: Record<string, number | null> };
  waiting: number;
}

/** Someone's registration, as its managers see it. */
export interface RegistrationEntry {
  id: string;
  date: string;
  name: string;
  email: string;
  /** Registered while signed in. */
  member: boolean;
  places: Places;
  count: number;
  answers: RegistrationAnswers;
  status: RegistrationStatus;
  paid: boolean;
  /** In cents; null when nothing has a price. */
  price: number | null;
  createdAt: string;
}

/** GET /registration-forms/:id/dates/:date: a date's registrations, for its managers. */
export interface RegistrationList {
  form: RegistrationForm;
  date: RegistrationDate;
  registrations: RegistrationEntry[];
}

/** What the public registration page shows: the event, its form, its coming dates. */
export interface PublicRegistrationPage {
  publicId: string;
  title: string;
  /** The team's or organisation's name. */
  organizer: string;
  place: string | null;
  timeZone: string;
  intro: string | null;
  placeKinds: PlaceKind[];
  currency: string | null;
  questions: RegistrationQuestion[];
  waitingList: boolean;
  dates: Omit<RegistrationDate, "taken" | "waiting">[];
}

/** Someone's own registration, from the link in its email (or right after registering). */
export interface MyRegistration {
  /** The secret that opens it: kept by the page, never shown to others. */
  token?: string;
  date: string;
  name: string;
  email: string;
  places: Places;
  answers: RegistrationAnswers;
  status: RegistrationStatus;
  paid: boolean;
  price: number | null;
  /** Whether places and answers can still change (its date's registration is open). */
  canChange: boolean;
  page: Omit<PublicRegistrationPage, "dates"> & { date: PublicRegistrationPage["dates"][number] | null };
}
