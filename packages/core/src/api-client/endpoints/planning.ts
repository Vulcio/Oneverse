import type { ManageRegistrationRequest, RegisterRequest, RegistrationFormRequest, UpdateRegistrationRequest } from "../../requests/registrations.js";
import type { AskBookingRequest, CreateLocationRequest, CreateResourceRequest, CreateRoomRequest, UpdateLocationRequest, UpdateResourceRequest, UpdateRoomRequest } from "../../requests/locations.js";
import type { AnswerEventDateRequest, AssignPartRequest, EventFilesQuery, CreateAnswerRequestRequest, RequestSwapRequest, OfferSwitchRequest, RespondAssignmentRequest, CreateTeamEventRequest, UpdateTeamEventDateRequest, MoveEventDateRequest, SetTeamEventDateAsksRequest, SetTeamEventDateTeamRequest, UpdateTeamEventRequest, CreateTeamEventTypeRequest, UpdateTeamEventTypeRequest, CreateOrganizationEventRequest, UpdateOrganizationEventRequest, PlanRehearsalRequest, UpdateRehearsalRequest, UpdateTeamCalendarRequest } from "../../requests/events.js";
import type { AssignmentStatus, EventPart } from "../../calendar/index.js";
import type { AddSeriesDatesRequest, CreateSeriesRequest, DecideSeriesRequestRequest, RequestSeriesRequest, SetDateSeriesRequest, UpdateSeriesRequest } from "../../requests/series.js";
import type { SwitchOption, DateRehearsals, EventFiles, SpeakerLink, SpeakerSlides, SpeakerUploadPage, LineupPlace, MemberEventAnswer, MyEventAnswer, OrganizationEvent, OrganizationEventDate, OrganizationEventTransfer, TeamAnswerRequest, TeamCalendarSettings, TeamEvent, TeamEventDateSummary, TeamEventType } from "../types/events.js";
import type { Booking, BookingRequest, EventLocation, Resource } from "../types/places.js";
import type { EventRegistration, MyRegistration, PublicRegistrationPage, RegistrationEntry, RegistrationForm, RegistrationList } from "../types/registrations.js";
import type { EventPicture } from "../../slides/calendar.js";
import type { EventDatePicture, EventDateSeries, EventSeriesCandidate, EventSeriesList, EventSeriesPage, EventSeriesSummary } from "../types/series.js";
import type { TeamPosition } from "../types/teams.js";
import type { EndpointContext } from "./context.js";

/** An image sent, one of Media's named, or none (issue #947). */
function pictureRequest(path: string, picture: Blob | string | null, query = ""): [string, RequestInit] {
  if (picture === null) return [`${path}${query}`, { method: "DELETE" }];
  if (typeof picture === "string") return [`${path}/from-media${query}`, { method: "PUT", body: JSON.stringify({ mediaId: picture }) }];
  const form = new FormData();
  form.append("file", picture, "picture");
  return [`${path}${query}`, { method: "PUT", body: form }];
}

export function planningEndpoints({ request, baseUrl, getToken, failed }: EndpointContext) {
  return {
    // Series (issue #612): themes some events share.
    listOrganizationSeries: (organizationId: string) => request<EventSeriesList>(`/organizations/${organizationId}/series`),
    createOrganizationSeries: (organizationId: string, data: CreateSeriesRequest) => request<EventSeriesSummary>(`/organizations/${organizationId}/series`, { method: "POST", body: JSON.stringify(data) }),
    listTeamSeries: (teamId: string) => request<EventSeriesList>(`/teams/${teamId}/series`),
    createTeamSeries: (teamId: string, data: CreateSeriesRequest) => request<EventSeriesSummary>(`/teams/${teamId}/series`, { method: "POST", body: JSON.stringify(data) }),
    getSeries: (seriesId: string) => request<EventSeriesPage>(`/series/${seriesId}`),
    updateSeries: (seriesId: string, data: UpdateSeriesRequest) => request<EventSeriesSummary>(`/series/${seriesId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteSeries: (seriesId: string) => request<void>(`/series/${seriesId}`, { method: "DELETE" }),
    listSeriesCandidates: (seriesId: string) => request<EventSeriesCandidate[]>(`/series/${seriesId}/candidates`),
    addSeriesDates: (seriesId: string, data: AddSeriesDatesRequest) => request<EventSeriesPage>(`/series/${seriesId}/dates`, { method: "POST", body: JSON.stringify(data) }),
    /** The picture a date of an event shows (issue #947), and what one may change of it. */
    getDatePicture: (eventId: string, date: string) => request<EventDatePicture>(`/event-dates/${eventId}/${date}/picture`),
    /** The date's own, or `whole`: its event's, every date of it. An image, one of Media's by its id, or null for none. */
    setDatePicture: (eventId: string, date: string, picture: Blob | string | null, whole: boolean) => request<EventDatePicture>(...pictureRequest(`/event-dates/${eventId}/${date}/picture`, picture, `?whole=${whole}`)),
    /** An event type's: its events' without one. */
    setEventTypePicture: (typeId: string, picture: Blob | string | null) => request<{ picture: EventPicture | null }>(...pictureRequest(`/event-types/${typeId}/picture`, picture)),
    getDateSeries: (eventId: string, date: string) => request<EventDateSeries>(`/event-dates/${eventId}/${date}/series`),
    setDateSeries: (eventId: string, date: string, data: SetDateSeriesRequest) => request<EventDateSeries>(`/event-dates/${eventId}/${date}/series`, { method: "PUT", body: JSON.stringify(data) }),
    requestSeries: (eventId: string, date: string, data: RequestSeriesRequest) => request<{ id: string; name: string }>(`/event-dates/${eventId}/${date}/series-requests`, { method: "POST", body: JSON.stringify(data) }),
    withdrawSeriesRequest: (requestId: string) => request<void>(`/series-requests/${requestId}`, { method: "DELETE" }),
    decideSeriesRequest: (requestId: string, data: DecideSeriesRequestRequest) => request<EventSeriesSummary | null>(`/series-requests/${requestId}/decide`, { method: "POST", body: JSON.stringify(data) }),
    listTeamPositions: (teamId: string) => request<TeamPosition[]>(`/teams/${teamId}/positions`),
    createTeamPosition: (teamId: string, name: string) => request<TeamPosition>(`/teams/${teamId}/positions`, { method: "POST", body: JSON.stringify({ name }) }),
    deleteTeamPosition: (teamId: string, positionId: string) => request<void>(`/teams/${teamId}/positions/${positionId}`, { method: "DELETE" }),
    /** The positions someone covers in a group: themselves, or its admins. */
    setTeamMemberPositions: (teamId: string, userId: string, positionIds: string[]) =>
      request<{ positionIds: string[] }>(`/teams/${teamId}/members/${userId}/positions`, { method: "PUT", body: JSON.stringify({ positionIds }) }),
    // An organisation's events (issue #241).
    listOrganizationEvents: (organizationId: string) => request<OrganizationEvent[]>(`/organizations/${organizationId}/events`),
    /** Its groups' events asking to become the organisation's (issue #549), for its admins. */
    listOrganizationEventTransfers: (organizationId: string) => request<OrganizationEventTransfer[]>(`/organizations/${organizationId}/event-transfers`),
    acceptOrganizationEventTransfer: (organizationId: string, teamEventId: string) => request<OrganizationEvent>(`/organizations/${organizationId}/event-transfers/${teamEventId}/accept`, { method: "POST" }),
    declineOrganizationEventTransfer: (organizationId: string, teamEventId: string) => request<void>(`/organizations/${organizationId}/event-transfers/${teamEventId}/decline`, { method: "POST" }),
    listOrganizationEventDates: (organizationId: string, from: string, to: string) =>
      request<OrganizationEventDate[]>(`/organizations/${organizationId}/event-dates?${new URLSearchParams({ from, to })}`),
    createOrganizationEvent: (organizationId: string, data: CreateOrganizationEventRequest) =>
      request<OrganizationEvent>(`/organizations/${organizationId}/events`, { method: "POST", body: JSON.stringify(data) }),
    updateOrganizationEvent: (organizationId: string, eventId: string, data: UpdateOrganizationEventRequest) =>
      request<OrganizationEvent>(`/organizations/${organizationId}/events/${eventId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteOrganizationEvent: (organizationId: string, eventId: string) => request<void>(`/organizations/${organizationId}/events/${eventId}`, { method: "DELETE" }),
    setOrganizationEventDateCancelled: (organizationId: string, eventId: string, date: string, cancelled: boolean) =>
      request<void>(`/organizations/${organizationId}/events/${eventId}/dates/${date}`, { method: "PATCH", body: JSON.stringify({ cancelled }) }),
    /** One date moved to another day for every team (issue #576). */
    moveOrganizationEventDate: (organizationId: string, eventId: string, date: string, data: MoveEventDateRequest) =>
      request<void>(`/organizations/${organizationId}/events/${eventId}/dates/${date}/move`, { method: "POST", body: JSON.stringify(data) }),
    // A team's calendar (issue #235).
    listTeamEvents: (teamId: string) => request<TeamEvent[]>(`/teams/${teamId}/events`),
    listTeamEventDates: (teamId: string, from: string, to: string) =>
      request<TeamEventDateSummary[]>(`/teams/${teamId}/event-dates?${new URLSearchParams({ from, to })}`),
    createTeamEvent: (teamId: string, data: CreateTeamEventRequest) =>
      request<TeamEvent>(`/teams/${teamId}/events`, { method: "POST", body: JSON.stringify(data) }),
    updateTeamEvent: (teamId: string, eventId: string, data: UpdateTeamEventRequest) =>
      request<TeamEvent>(`/teams/${teamId}/events/${eventId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteTeamEvent: (teamId: string, eventId: string) => request<void>(`/teams/${teamId}/events/${eventId}`, { method: "DELETE" }),
    /** Ask for the event to become the team's organisation's (issue #549); `false` takes the request back. */
    requestTeamEventTransfer: (teamId: string, eventId: string, ask = true) => request<TeamEvent>(`/teams/${teamId}/events/${eventId}/transfer`, { method: ask ? "POST" : "DELETE" }),
    // A team's event types (issue #523).
    listTeamEventTypes: (teamId: string) => request<TeamEventType[]>(`/teams/${teamId}/event-types`),
    createTeamEventType: (teamId: string, data: CreateTeamEventTypeRequest) =>
      request<TeamEventType>(`/teams/${teamId}/event-types`, { method: "POST", body: JSON.stringify(data) }),
    updateTeamEventType: (teamId: string, typeId: string, data: UpdateTeamEventTypeRequest) =>
      request<TeamEventType>(`/teams/${teamId}/event-types/${typeId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteTeamEventType: (teamId: string, typeId: string) => request<void>(`/teams/${teamId}/event-types/${typeId}`, { method: "DELETE" }),
    listOrganizationEventTypes: (organizationId: string) => request<TeamEventType[]>(`/organizations/${organizationId}/event-types`),
    createOrganizationEventType: (organizationId: string, data: CreateTeamEventTypeRequest) =>
      request<TeamEventType>(`/organizations/${organizationId}/event-types`, { method: "POST", body: JSON.stringify(data) }),
    updateOrganizationEventType: (organizationId: string, typeId: string, data: UpdateTeamEventTypeRequest) =>
      request<TeamEventType>(`/organizations/${organizationId}/event-types/${typeId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteOrganizationEventType: (organizationId: string, typeId: string) => request<void>(`/organizations/${organizationId}/event-types/${typeId}`, { method: "DELETE" }),
    updateTeamEventDate: (teamId: string, eventId: string, date: string, data: UpdateTeamEventDateRequest) =>
      request<TeamEventDateSummary>(`/teams/${teamId}/events/${eventId}/dates/${date}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** One date moved to another day (issue #576), with its answers, line-up and set. */
    moveTeamEventDate: (teamId: string, eventId: string, date: string, data: MoveEventDateRequest) =>
      request<TeamEventDateSummary>(`/teams/${teamId}/events/${eventId}/dates/${date}/move`, { method: "POST", body: JSON.stringify(data) }),
    ensureTeamEventDateSet: (teamId: string, eventId: string, date: string) =>
      request<{ setlistId: string }>(`/teams/${teamId}/events/${eventId}/dates/${date}/set`, { method: "POST" }),
    answerTeamEventDate: (teamId: string, eventId: string, date: string, data: AnswerEventDateRequest) =>
      request<MyEventAnswer>(`/teams/${teamId}/events/${eventId}/dates/${date}/answer`, { method: "PUT", body: JSON.stringify(data) }),
    clearTeamEventDateAnswer: (teamId: string, eventId: string, date: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/answer`, { method: "DELETE" }),
    listTeamEventDateAnswers: (teamId: string, eventId: string, date: string) =>
      request<MemberEventAnswer[]>(`/teams/${teamId}/events/${eventId}/dates/${date}/answers`),
    answerTeamEventDateFor: (teamId: string, eventId: string, date: string, userId: string, data: AnswerEventDateRequest) =>
      request<MyEventAnswer>(`/teams/${teamId}/events/${eventId}/dates/${date}/answers/${userId}`, { method: "PUT", body: JSON.stringify(data) }),
    clearTeamEventDateAnswerFor: (teamId: string, eventId: string, date: string, userId: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/answers/${userId}`, { method: "DELETE" }),
    // Registration for event dates (issue #593).
    getEventRegistration: (event: { teamEventId: string } | { organizationEventId: string }) => request<EventRegistration>(`/registration-forms?${new URLSearchParams(event)}`),
    saveEventRegistration: (data: RegistrationFormRequest) => request<RegistrationForm>("/registration-forms", { method: "PUT", body: JSON.stringify(data) }),
    removeEventRegistration: (formId: string) => request<void>(`/registration-forms/${formId}`, { method: "DELETE" }),
    listRegistrations: (formId: string, date: string) => request<RegistrationList>(`/registration-forms/${formId}/dates/${date}`),
    exportRegistrations: async (formId: string, date: string): Promise<Blob> => {
      const token = await getToken();
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetch(`${baseUrl}/registration-forms/${formId}/dates/${date}/export`, { headers });
      if (!response.ok) throw await failed(response);
      return response.blob();
    },
    manageRegistration: (registrationId: string, data: ManageRegistrationRequest) => request<RegistrationEntry>(`/registrations/${registrationId}`, { method: "PATCH", body: JSON.stringify(data) }),
    getRegistrationPage: (publicId: string) => request<PublicRegistrationPage>(`/public/registrations/${publicId}`),
    /** Signed in, it's tied to their account; signed out, to the email. */
    register: (publicId: string, date: string, data: RegisterRequest, signedIn = false) =>
      request<MyRegistration>(`${signedIn ? "/registrations" : "/public/registrations"}/${publicId}/${date}`, { method: "POST", body: JSON.stringify(data) }),
    getMyRegistration: (token: string) => request<MyRegistration>(`/public/registration/${encodeURIComponent(token)}`),
    updateMyRegistration: (token: string, data: UpdateRegistrationRequest) => request<MyRegistration>(`/public/registration/${encodeURIComponent(token)}`, { method: "PATCH", body: JSON.stringify(data) }),
    cancelMyRegistration: (token: string) => request<MyRegistration>(`/public/registration/${encodeURIComponent(token)}/cancel`, { method: "POST" }),
    getTeamCalendarFeed: (teamId: string) => request<{ url: string | null }>(`/teams/${teamId}/calendar-feed`),
    resetTeamCalendarFeed: (teamId: string) => request<{ url: string }>(`/teams/${teamId}/calendar-feed`, { method: "POST" }),
    turnOffTeamCalendarFeed: (teamId: string) => request<void>(`/teams/${teamId}/calendar-feed`, { method: "DELETE" }),
    /** An organisation's calendar link (issue #551): its members see it, its admins make, reset or turn it off. */
    getOrganizationCalendarFeed: (organizationId: string) => request<{ url: string | null }>(`/organizations/${organizationId}/calendar-feed`),
    resetOrganizationCalendarFeed: (organizationId: string) => request<{ url: string }>(`/organizations/${organizationId}/calendar-feed`, { method: "POST" }),
    turnOffOrganizationCalendarFeed: (organizationId: string) => request<void>(`/organizations/${organizationId}/calendar-feed`, { method: "DELETE" }),
    assignTeamEventPart: (teamId: string, eventId: string, date: string, data: AssignPartRequest) =>
      request<LineupPlace>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup`, { method: "POST", body: JSON.stringify(data) }),
    unassignTeamEventPart: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}`, { method: "DELETE" }),
    /** Emails someone without an account the link to send files for the date (issue #526); a new one each time. */
    sendSpeakerLink: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<SpeakerLink>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/speaker-link`, { method: "POST" }),
    listEventFiles: (query: EventFilesQuery) => request<EventFiles>(`/event-files?${new URLSearchParams(query as Record<string, string>)}`),
    /** The deck of the team's made from a speaker's PDF, PowerPoint or HTML presentation (issue #829): a new one, else the one made before. */
    makeEventFileDeck: (fileId: string) => request<{ deckId: string }>(`/event-files/${encodeURIComponent(fileId)}/deck`, { method: "POST" }),
    removeEventFile: (fileId: string) => request<void>(`/event-files/${encodeURIComponent(fileId)}`, { method: "DELETE" }),
    /** What a speaker's link opens; the link is all they need. */
    getSpeakerPage: (token: string) => request<SpeakerUploadPage>(`/public/speaker/${encodeURIComponent(token)}`),
    /** `replaces`: the file sent before that this one is the corrected version of; it goes, and its slides. */
    sendSpeakerFile: (token: string, file: Blob, filename: string, replaces?: string) => {
      const form = new FormData();
      form.set("file", file, filename);
      return request<SpeakerUploadPage>(`/public/speaker/${encodeURIComponent(token)}/files${replaces ? `?replaces=${encodeURIComponent(replaces)}` : ""}`, { method: "POST", body: form });
    },
    takeBackSpeakerFile: (token: string, fileId: string) => request<SpeakerUploadPage>(`/public/speaker/${encodeURIComponent(token)}/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }),
    /** The slides made from one of their files (issue #835), to look at. */
    getSpeakerSlides: (token: string, fileId: string) => request<SpeakerSlides>(`/public/speaker/${encodeURIComponent(token)}/files/${encodeURIComponent(fileId)}/slides`),
    /** They look right. */
    checkSpeakerSlides: (token: string, fileId: string) => request<SpeakerUploadPage>(`/public/speaker/${encodeURIComponent(token)}/files/${encodeURIComponent(fileId)}/checked`, { method: "POST" }),
    /** An offer that waits for an admin (issue #559), confirmed by the team's or its organisation's admins. */
    confirmTeamEventOffer: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<{ id: string; status: AssignmentStatus; note: string | null }>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/confirm`, { method: "POST" }),
    /** Someone who asked to join a date (issue #788), confirmed or turned down by the team's admins or the date's leaders. */
    confirmTeamEventJoin: (teamId: string, eventId: string, date: string, userId: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/joins/${userId}/confirm`, { method: "POST" }),
    declineTeamEventJoin: (teamId: string, eventId: string, date: string, userId: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/joins/${userId}`, { method: "DELETE" }),
    respondTeamEventPart: (teamId: string, eventId: string, date: string, assignmentId: string, data: RespondAssignmentRequest) =>
      request<{ id: string; status: AssignmentStatus; note: string | null }>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/response`, { method: "PUT", body: JSON.stringify(data) }),
    requestTeamEventSwap: (teamId: string, eventId: string, date: string, assignmentId: string, data: RequestSwapRequest = {}) =>
      request<{ id: string; swapRequestedAt: string; notified: number }>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/swap`, { method: "POST", body: JSON.stringify(data) }),
    cancelTeamEventSwap: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/swap`, { method: "DELETE" }),
    takeTeamEventSwap: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<{ id: string; userId: string; partKey: string; status: AssignmentStatus }>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/take`, { method: "POST" }),
    /** Who could take one's place (issue #950), and what they could give in return. */
    listTeamEventSwitchOptions: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<SwitchOption[]>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/switch-options`),
    offerTeamEventSwitch: (teamId: string, eventId: string, date: string, assignmentId: string, data: OfferSwitchRequest) =>
      request<{ id: string }>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/switch`, { method: "POST", body: JSON.stringify(data) }),
    cancelTeamEventSwitch: (teamId: string, eventId: string, date: string, assignmentId: string) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/switch`, { method: "DELETE" }),
    answerTeamEventSwitch: (teamId: string, eventId: string, date: string, assignmentId: string, accept: boolean) =>
      request<void>(`/teams/${teamId}/events/${eventId}/dates/${date}/lineup/${assignmentId}/switch`, { method: "PUT", body: JSON.stringify({ accept }) }),
    listTeamAnswerRequests: (teamId: string) => request<TeamAnswerRequest[]>(`/teams/${teamId}/answer-requests`),
    askTeamForAnswers: (teamId: string, data: CreateAnswerRequestRequest) =>
      request<TeamAnswerRequest & { notified: number }>(`/teams/${teamId}/answer-requests`, { method: "POST", body: JSON.stringify(data) }),
    removeTeamAnswerRequest: (teamId: string, requestId: string) => request<void>(`/teams/${teamId}/answer-requests/${requestId}`, { method: "DELETE" }),
    setTeamEventDateReady: (teamId: string, eventId: string, date: string) =>
      request<{ setReadyAt: string; notified: number }>(`/teams/${teamId}/events/${eventId}/dates/${date}/set-ready`, { method: "POST" }),
    // Rehearsals (issue #635): an event date's, planned by its leaders and the team's admins.
    getDateRehearsals: (eventId: string, date: string) => request<DateRehearsals>(`/users/me/event-dates/${eventId}/${date}/rehearsals`),
    getSetRehearsals: (setlistId: string) => request<DateRehearsals[]>(`/setlists/${setlistId}/rehearsals`),
    planRehearsal: (teamId: string, eventId: string, date: string, data: PlanRehearsalRequest) =>
      request<DateRehearsals>(`/teams/${teamId}/events/${eventId}/dates/${date}/rehearsals`, { method: "POST", body: JSON.stringify(data) }),
    updateRehearsal: (teamId: string, eventId: string, date: string, rehearsalId: string, data: UpdateRehearsalRequest) =>
      request<DateRehearsals>(`/teams/${teamId}/events/${eventId}/dates/${date}/rehearsals/${rehearsalId}`, { method: "PATCH", body: JSON.stringify(data) }),
    cancelRehearsal: (teamId: string, eventId: string, date: string, rehearsalId: string) =>
      request<DateRehearsals>(`/teams/${teamId}/events/${eventId}/dates/${date}/rehearsals/${rehearsalId}`, { method: "DELETE" }),
    replyToRehearsal: (teamId: string, eventId: string, date: string, rehearsalId: string, coming: boolean) =>
      request<DateRehearsals>(`/teams/${teamId}/events/${eventId}/dates/${date}/rehearsals/${rehearsalId}/reply`, { method: "PUT", body: JSON.stringify({ coming }) }),
    getTeamCalendarSettings: (teamId: string) => request<TeamCalendarSettings>(`/teams/${teamId}/calendar-settings`),
    updateTeamCalendarSettings: (teamId: string, data: UpdateTeamCalendarRequest) =>
      request<TeamCalendarSettings>(`/teams/${teamId}/calendar-settings`, { method: "PUT", body: JSON.stringify(data) }),
    /** What a date asks for besides its event's parts (issues #549, #605): the positions its leaders want. */
    setTeamEventDateAsks: (teamId: string, eventId: string, date: string, data: SetTeamEventDateAsksRequest) =>
      request<{ parts: EventPart[] }>(`/teams/${teamId}/events/${eventId}/dates/${date}/asks`, { method: "PUT", body: JSON.stringify(data) }),
    /** One date's own leaders and people for its team (issue #605): null goes back to the event's. */
    setTeamEventDateTeam: (teamId: string, eventId: string, date: string, data: SetTeamEventDateTeamRequest) =>
      request<{ leaders: number | null; peopleMin: number | null; peopleMax: number | null }>(`/teams/${teamId}/events/${eventId}/dates/${date}/team`, { method: "PUT", body: JSON.stringify(data) }),
    /** A team's events' locations (its own and its organisation's), an organisation's, or every one the user can use (issue #320). */
    listLocations: (owner: { teamId?: string; organizationId?: string } = {}) => {
      const query = new URLSearchParams(Object.entries(owner).filter((entry): entry is [string, string] => !!entry[1]));
      return request<EventLocation[]>(`/locations${query.size ? `?${query}` : ""}`);
    },
    createLocation: (data: CreateLocationRequest) => request<EventLocation>("/locations", { method: "POST", body: JSON.stringify(data) }),
    updateLocation: (locationId: string, data: UpdateLocationRequest) => request<EventLocation>(`/locations/${locationId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteLocation: (locationId: string) => request<void>(`/locations/${locationId}`, { method: "DELETE" }),
    addRoom: (locationId: string, data: CreateRoomRequest) => request<EventLocation>(`/locations/${locationId}/rooms`, { method: "POST", body: JSON.stringify(data) }),
    updateRoom: (locationId: string, roomId: string, data: UpdateRoomRequest) => request<EventLocation>(`/locations/${locationId}/rooms/${roomId}`, { method: "PATCH", body: JSON.stringify(data) }),
    removeRoom: (locationId: string, roomId: string) => request<EventLocation>(`/locations/${locationId}/rooms/${roomId}`, { method: "DELETE" }),
    /** Resources (issue #564): a team's (its own and its organisation's), or an organisation's. */
    listResources: (owner: { teamId: string } | { organizationId: string }) => request<Resource[]>(`/resources?${"teamId" in owner ? `teamId=${owner.teamId}` : `organizationId=${owner.organizationId}`}`),
    createResource: (data: CreateResourceRequest) => request<Resource>("/resources", { method: "POST", body: JSON.stringify(data) }),
    updateResource: (resourceId: string, data: UpdateResourceRequest) => request<Resource>(`/resources/${resourceId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteResource: (resourceId: string) => request<void>(`/resources/${resourceId}`, { method: "DELETE" }),
    /** Bookings (issue #565): a venue's rooms' and a resource's calendars, asking an event to free one, and approvals. */
    locationBookings: (locationId: string, from: string, to: string) => request<Booking[]>(`/locations/${locationId}/bookings?from=${from}&to=${to}`),
    resourceBookings: (resourceId: string, from: string, to: string) => request<Booking[]>(`/resources/${resourceId}/bookings?from=${from}&to=${to}`),
    askBooking: (data: AskBookingRequest) => request<{ told: number }>("/bookings/ask", { method: "POST", body: JSON.stringify(data) }),
    listBookingRequests: (owner?: { teamId: string } | { organizationId: string }) => request<BookingRequest[]>(`/bookings/requests${owner ? `?${"teamId" in owner ? `teamId=${owner.teamId}` : `organizationId=${owner.organizationId}`}` : ""}`),
    approveBooking: (approvalId: string) => request<void>(`/bookings/requests/${approvalId}/approve`, { method: "POST" }),
    declineBooking: (approvalId: string) => request<void>(`/bookings/requests/${approvalId}/decline`, { method: "POST" }),
  };
}
