import { createFileRoute, redirect } from "@tanstack/react-router";
import { oneverseUrl } from "@oneverse/app/public-env";

/** Admin is Oneverse's (issue #850): its old addresses here - in emails, notifications, bookmarks - lead to it. */
export const Route = createFileRoute("/admin/$")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: `${oneverseUrl()}${location.href}` });
  },
});
