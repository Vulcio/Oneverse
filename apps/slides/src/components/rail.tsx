import type { TFunction } from "i18next";
import type { AppSession } from "@oneverse/app/session";
import { oneverseUrl } from "@oneverse/app/public-env";
import { AppRail, type RailItem } from "@oneverse/app/components/app-rail";
import { Link } from "@tanstack/react-router";
import { Archive, Clock, ListChecks, Presentation, UsersRound } from "lucide-react";
import { apiClient } from "#/lib/api-client";

/** Where the browsing rail leads (issue #690): the decks, the last changed, the shared ones, and the quizzes (issue #649) when they're open to them. */
export type BrowseRailItem = "all" | "recent" | "shared" | "archived" | "quizzes";

export function browseRailItems(t: TFunction, active: BrowseRailItem | null, session: AppSession): RailItem[] {
  const decks = (["all", "recent", "shared", "archived"] as const).map((one) => ({
    id: one,
    label: t(`slidesApp.browse.rail.${one}`),
    icon: one === "all" ? <Presentation /> : one === "recent" ? <Clock /> : one === "shared" ? <UsersRound /> : <Archive />,
    active: active === one,
    element: <Link to="/decks" search={one === "all" ? {} : { view: one }} data-testid={`rail-${one}`} />,
  }));
  // Not for everyone yet: Admin > Features opens them.
  if (!session.features?.includes("quizzes")) return decks;
  return [...decks, { id: "quizzes", label: t("slidesApp.quizzes.rail"), icon: <ListChecks />, active: active === "quizzes", element: <Link to="/quizzes" data-testid="rail-quizzes" /> }];
}

/**
 * Oneverse Slides' rail (issue #690): every app's (issue #855), its items
 * changing with what's open (the decks, or a deck being edited). On a phone it
 * stays, narrow, with its icons alone: a deck's tools are on it.
 */
export function Rail({ session, items }: { session: AppSession; items: RailItem[] }) {
  return (
    <AppRail
      app="slides"
      api={apiClient}
      session={session}
      items={items}
      home="/decks"
      account={{
        settings: <a href={`${oneverseUrl()}/settings/account`} />,
        docs: "slides",
        theme: true,
        // This app's session, then Oneverse's (issue #303).
        onSignOut: () => (window.location.href = "/auth/sign-out"),
      }}
      className="max-sm:w-14"
      testId="slides-rail"
    />
  );
}
