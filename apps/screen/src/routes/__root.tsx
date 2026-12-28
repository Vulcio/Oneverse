import { createRootRoute, useMatches } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AppDocument, appHead } from "@oneverse/app/components/app-document";
import { THEME_SCRIPT } from "@oneverse/app/theme";
import appCss from "#/styles/app.css?url";

export const Route = createRootRoute({
  head: () => appHead({ title: "Oneverse screen", css: appCss, meta: [{ name: "theme-color", content: "#000000" }] }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  // A meeting's page on a phone (issue #818) is light or dark, as the phone is or as its reader chose.
  // So is the operator's console (issue #1027), as the account says: the same choice as in every app.
  const themed = useMatches({ select: (matches) => matches.some((match) => match.routeId === "/m/$code" || match.routeId === "/operate") });
  return (
    // Songverse's address: where a screen is paired (its QR code). Dark otherwise: a screen is black under its words.
    // Its service worker (issue #195): a screen reloaded with no network still opens.
    <AppDocument app="screen" env={["SONGVERSE_URL", "ONEVERSE_URL"]} serviceWorker themeScript={themed ? THEME_SCRIPT : undefined} htmlClassName={themed ? undefined : "dark"} bodyClassName={themed ? undefined : "min-h-screen bg-black text-white antialiased"}>
      {children}
    </AppDocument>
  );
}
