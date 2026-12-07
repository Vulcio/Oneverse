import { createRootRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AppDocument, appHead } from "@oneverse/app/components/app-document";
import { THEME_SCRIPT } from "@oneverse/app/theme";
import appCss from "#/styles/app.css?url";

export const Route = createRootRoute({
  head: () => appHead({ title: "Oneverse Slides", css: appCss, links: [{ rel: "manifest", href: "/manifest.webmanifest" }] }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    // Oneverse's address: the account's page is there.
    <AppDocument app="slides" env={["ONEVERSE_URL", "SONGVERSE_URL"]} themeScript={THEME_SCRIPT}>
      {children}
    </AppDocument>
  );
}
