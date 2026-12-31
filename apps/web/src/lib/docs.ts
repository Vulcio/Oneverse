import { DOCS_URL } from "@oneverse/app/docs";

// The docs page for each part of the app, by the path it starts with.
const PAGES: [RegExp, string][] = [
  [/^\/library\/[^/]+\/arrangements\//, "versions"],
  // A song pulled up on its own in Live: Live is on the Sets page.
  [/^\/library\/[^/]+\/live/, "sets"],
  // Going over a converted sheet (issue #1054), a songbook's one after the other.
  [/^\/library\/[^/]+\/sheet-review\//, "songbooks"],
  [/^\/library\/new/, "library"],
  [/^\/library\/artists/, "library"],
  [/^\/library\/tags/, "library"],
  [/^\/library\/progressions/, "library"],
  // How often songs are sung (issue #1077).
  [/^\/library\/statistics/, "library"],
  [/^\/library\/songs/, "library"],
  // The bin (issue #340).
  [/^\/library\/bin/, "library"],
  // Songs asked for (issue #644).
  [/^\/library\/requests/, "library"],
  [/^\/library\/[^/]+/, "song-editor"],
  [/^\/library/, "library"],
  [/^\/sets\/[^/]+\/operate/, "screens"],
  [/^\/sets/, "sets"],
  // The Quick selection (issue #334), with the sets.
  [/^\/quick-selection/, "sets"],
  [/^\/screens/, "screens"],
  [/^\/brands/, "brands"],
  [/^\/songbook/, "songbooks"],
  [/^\/teams/, "teams"],
  [/^\/organizations/, "organizations"],
  [/^\/join-organization/, "organizations"],
  [/^\/calendar/, "teams"],
  // A date's page (issue #575).
  [/^\/events\//, "teams"],
  [/^\/series\//, "teams"],
  // Admin is Oneverse's (issue #850), with a Help link of its own.
  [/^\/review/, "admin"],
  [/^\/dashboard/, "account"],
  [/^\/notifications/, "account"],
  [/^\/settings/, "account"],
  [/^\/offline/, "offline"],
  [/^\/people/, "people"],
  [/^\/metronome/, "metronome"],
  [/^\/tuner/, "tuner"],
  [/^\/transitions/, "chord-transitions"],
  [/^\/bible/, "bible"],
];

/**
 * What the docs show them (issue #160): the parts about what they can use -
 * "admin", "reviewer", "stems" - or "member" for none. The docs keep it on
 * the device; without it, they show a member's view.
 */
export function docsView(session: { isGlobalAdmin: boolean; isReviewer: boolean; canSeparateStems: boolean }): string {
  if (session.isGlobalAdmin) return "admin,reviewer,stems";
  const view = [session.isReviewer && "reviewer", session.canSeparateStems && "stems"].filter(Boolean);
  return view.length ? view.join(",") : "member";
}

/** The docs page about where the user is (the docs' home otherwise), in their language, showing what `view` can use. */
export function docsUrl(pathname: string, language: string, view?: string): string {
  const page = PAGES.find(([pattern]) => pattern.test(pathname))?.[1];
  const locale = language.startsWith("fr") ? "/fr" : "";
  return `${DOCS_URL}${locale}/${page ? `${page}/` : ""}${view ? `?view=${view}` : ""}`;
}
