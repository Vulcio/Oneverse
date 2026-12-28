import type { BrandAssetKind } from "../../brands/index.js";
import type { CreateBrandRequest, UpdateBrandRequest } from "../../requests/brands.js";
import type { z } from "zod";
import type { YouVersionSearchQuerySchema } from "../../requests/scriptures.js";
import type { AskScreenRequest, BorrowScreenRequest, DeclineScreenRequestRequest, ConfirmScreenPairingRequest, CreateScreenPartRequest, CreateScreenThemeRequest, SaveScreenWidgetDefaultRequest, UpdatePhoneLinkRequest, UpdateScreenPartRequest, UpdateScreenRequest, UpdateScreenThemeRequest, SetScreenTemplateRequest } from "../../requests/screens.js";
import type { ScreenWidgetKind } from "../../screens/theme.js";
import type { ScreenPartKind } from "../../screens/parts.js";
import type { BiblePassage, BibleVersionBook, ImportedBible, YouVersionBible, YouVersionPassage, YouVersionSearchResult } from "../types/bibles.js";
import type { Brand, BrandAsset, DateScreen, ScreenPartSummary, ScreenRequestToAnswer, ScreenSummary, ScreenThemeAsset, ScreenThemeSummary, ScreenWidgetDefault, SetScreenLooks, ScreenTemplateChoices } from "../types/screens.js";
import type { PhoneLink, PhoneLinkOpened } from "../../phones/index.js";
import type { EndpointContext } from "./context.js";

export function screensEndpoints({ request }: EndpointContext) {
  return {
    /** A set's public link (issue #818): null when it has none. */
    getPhoneLink: (setlistId: string) => request<{ link: PhoneLink | null }>(`/setlists/${encodeURIComponent(setlistId)}/phones`),
    /** Turns a set's public link on, or gives the one it has. */
    startPhoneLink: (setlistId: string) => request<{ link: PhoneLink }>(`/setlists/${encodeURIComponent(setlistId)}/phones`, { method: "PUT" }),
    updatePhoneLink: (setlistId: string, data: UpdatePhoneLinkRequest) => request<{ link: PhoneLink }>(`/setlists/${encodeURIComponent(setlistId)}/phones`, { method: "PATCH", body: JSON.stringify(data) }),
    /** Stopped at once, for good: shared again, it has another code. */
    stopPhoneLink: (setlistId: string) => request<void>(`/setlists/${encodeURIComponent(setlistId)}/phones`, { method: "DELETE" }),
    /** What a phone's code opens, without an account. */
    openPhoneLink: (code: string) => request<PhoneLinkOpened>(`/phones/${encodeURIComponent(code)}`),
    /** Which outside Bible providers are set up (issue #304). */
    getScriptureProviders: () => request<{ youversion: boolean }>("/scriptures/providers"),
    getYouVersionBibles: (language: string) => request<YouVersionBible[]>(`/scriptures/youversion/bibles?${new URLSearchParams({ language })}`),
    getYouVersionPassage: (bibleId: number, reference: string) =>
      request<YouVersionPassage>(`/scriptures/youversion/bibles/${bibleId}/passage?${new URLSearchParams({ reference })}`),
    /** Bibles imported from files (issue #301): those anyone can read, and a passage of one. */
    /** A YouVersion version's books as it names them, with each chapter's verses (issue #507). */
    getYouVersionBooks: (bibleId: number) => request<BibleVersionBook[]>(`/scriptures/youversion/bibles/${bibleId}/books`),
    /** A search in a YouVersion version (issue #507): verses and topics; with `page`, the next page of verses. */
    searchYouVersion: (bibleId: number, search: z.input<typeof YouVersionSearchQuerySchema>) =>
      request<YouVersionSearchResult>(`/scriptures/youversion/bibles/${bibleId}/search?${new URLSearchParams(Object.entries(search).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""))}`),
    listBibles: () => request<ImportedBible[]>("/scriptures/bibles"),
    /** An imported Bible's books as its file names them, with each chapter's verses (issue #507). */
    getBibleBooks: (bibleId: string) => request<BibleVersionBook[]>(`/scriptures/bibles/${encodeURIComponent(bibleId)}/books`),
    getBiblePassage: (bibleId: string, reference: string) =>
      request<BiblePassage>(`/scriptures/bibles/${encodeURIComponent(bibleId)}/passage?${new URLSearchParams({ reference })}`),
    /** Screens (issue #186): a code a screen shows, before confirming it. */
    checkScreenCode: (code: string) => request<{ code: string; expiresAt: string; kind?: "SCREEN" | "PULSE" }>(`/screens/pairings/${encodeURIComponent(code)}`),
    confirmScreenPairing: (code: string, data: ConfirmScreenPairingRequest) =>
      request<ScreenSummary>(`/screens/pairings/${encodeURIComponent(code)}/confirm`, { method: "POST", body: JSON.stringify(data) }),
    /** The screens showing a set (for who leads it), or the user's own. */
    /** Whose a screen paired now can be (issues #222, #322): the teams and organisations one runs, or whose screens one manages by a role. */
    listScreenPairingOwners: () => request<{ teams: { id: string; name: string }[]; organizations: { id: string; name: string }[] }>("/screens/owners"),
    listScreens: (setlistId?: string) => request<ScreenSummary[]>(`/screens${setlistId ? `?setlistId=${encodeURIComponent(setlistId)}` : ""}`),
    getSetScreenLooks: (setlistId: string) => request<SetScreenLooks>(`/screens/looks?setlistId=${encodeURIComponent(setlistId)}`),
    /** The templates a set's screen offers, and one of them picked (issue #1025): for that set alone, or kept. */
    listScreenTemplates: (screenId: string, setlistId: string) => request<ScreenTemplateChoices>(`/screens/${screenId}/templates?setlistId=${encodeURIComponent(setlistId)}`),
    setScreenTemplate: (screenId: string, data: SetScreenTemplateRequest) => request<void>(`/screens/${screenId}/template`, { method: "PUT", body: JSON.stringify(data) }),
    /** The screens one may borrow for a set (issue #480); with `all`, also those showing it already (issue #786). */
    listBorrowableScreens: (setlistId: string, all = false) => request<ScreenSummary[]>(`/screens/borrowable?setlistId=${encodeURIComponent(setlistId)}${all ? "&all=true" : ""}`),
    /** Refused with SCREEN_BUSY (409) while someone else presents on it, unless `takeOver` (issue #786). */
    borrowScreen: (screenId: string, data: BorrowScreenRequest) => request<ScreenSummary>(`/screens/${screenId}/borrow`, { method: "POST", body: JSON.stringify(data) }),
    giveBackScreen: (screenId: string) => request<void>(`/screens/${screenId}/give-back`, { method: "POST" }),
    updateScreen: (screenId: string, data: UpdateScreenRequest) => request<ScreenSummary>(`/screens/${screenId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteScreen: (screenId: string) => request<void>(`/screens/${screenId}`, { method: "DELETE" }),
    pairScreenAgain: (screenId: string) => request<void>(`/screens/${screenId}/pair-again`, { method: "POST" }),
    /** An organisation's screens (issue #623): a team asks for one for a date; its approvers answer. */
    askForScreen: (screenId: string, data: AskScreenRequest) => request<{ id: string; status: "REQUESTED" | "APPROVED"; note: string | null }>(`/screens/${screenId}/requests`, { method: "POST", body: JSON.stringify(data) }),
    listDateScreens: (eventId: string, date: string) => request<DateScreen[]>(`/screens/for-date?${new URLSearchParams({ eventId, date })}`),
    listScreenRequests: (only?: { teamId: string } | { organizationId: string }) => request<ScreenRequestToAnswer[]>(`/screens/requests${only ? `?${new URLSearchParams(only)}` : ""}`),
    approveScreenRequest: (requestId: string) => request<void>(`/screens/requests/${requestId}/approve`, { method: "POST" }),
    declineScreenRequest: (requestId: string, data: DeclineScreenRequestRequest = {}) => request<void>(`/screens/requests/${requestId}/decline`, { method: "POST", body: JSON.stringify(data) }),
    /** Screen themes (issue #194): the user's own and their teams'. */
    listScreenThemes: () => request<ScreenThemeSummary[]>("/screen-themes"),
    createScreenTheme: (data: CreateScreenThemeRequest) => request<ScreenThemeSummary>("/screen-themes", { method: "POST", body: JSON.stringify(data) }),
    updateScreenTheme: (themeId: string, data: UpdateScreenThemeRequest) => request<ScreenThemeSummary>(`/screen-themes/${themeId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteScreenTheme: (themeId: string) => request<void>(`/screen-themes/${themeId}`, { method: "DELETE" }),
    /** Widgets' default looks (issue #273): the user's own and their teams'. */
    listScreenWidgetDefaults: () => request<ScreenWidgetDefault[]>("/screen-widget-defaults"),
    saveScreenWidgetDefault: (kind: ScreenWidgetKind, data: SaveScreenWidgetDefaultRequest) => request<ScreenWidgetDefault>(`/screen-widget-defaults/${kind}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteScreenWidgetDefault: (kind: ScreenWidgetKind, teamId?: string) => request<void>(`/screen-widget-defaults/${kind}${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ""}`, { method: "DELETE" }),
    /** Templates' parts (issue #281): content themes, background themes, effects - the user's own and their teams'. */
    listScreenParts: (kind?: ScreenPartKind) => request<ScreenPartSummary[]>(`/screen-parts${kind ? `?kind=${kind}` : ""}`),
    createScreenPart: (data: CreateScreenPartRequest) => request<ScreenPartSummary>("/screen-parts", { method: "POST", body: JSON.stringify(data) }),
    updateScreenPart: (partId: string, data: UpdateScreenPartRequest) => request<ScreenPartSummary>(`/screen-parts/${partId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteScreenPart: (partId: string) => request<void>(`/screen-parts/${partId}`, { method: "DELETE" }),
    /** A background theme's picture or video ("media"), or a content theme's font. */
    uploadScreenPartAsset: (partId: string, kind: "media" | "font" | "shader", file: Blob, filename: string) => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<ScreenThemeAsset>(`/screen-parts/${partId}/assets?kind=${kind}`, { method: "POST", body: form });
    },
    deleteScreenPartAsset: (partId: string, assetId: string) => request<void>(`/screen-parts/${partId}/assets/${assetId}`, { method: "DELETE" }),
    listBrands: (owner: { teamId?: string; organizationId?: string } = {}) => {
      const query = new URLSearchParams(Object.entries(owner).filter((entry): entry is [string, string] => !!entry[1]));
      return request<Brand[]>(`/brands${query.size ? `?${query}` : ""}`);
    },
    getBrand: (brandId: string) => request<Brand>(`/brands/${brandId}`),
    createBrand: (data: CreateBrandRequest) => request<Brand>("/brands", { method: "POST", body: JSON.stringify(data) }),
    updateBrand: (brandId: string, data: UpdateBrandRequest) => request<Brand>(`/brands/${brandId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteBrand: (brandId: string) => request<void>(`/brands/${brandId}`, { method: "DELETE" }),
    uploadBrandAsset: (brandId: string, kind: BrandAssetKind, file: Blob, filename: string, name?: string) => {
      const form = new FormData();
      form.append("file", file, filename);
      const query = new URLSearchParams({ kind, ...(name && { name }) });
      return request<BrandAsset>(`/brands/${brandId}/assets?${query}`, { method: "POST", body: form });
    },
    deleteBrandAsset: (brandId: string, assetId: string) => request<void>(`/brands/${brandId}/assets/${assetId}`, { method: "DELETE" }),
  };
}
