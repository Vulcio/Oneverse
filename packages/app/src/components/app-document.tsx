import type { AppKey } from "@oneverse/core";
import { HeadContent, Scripts, useMatches } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { renderPublicEnvScript } from "../public-env";
import { loadedMessage } from "../i18n";
import { READY_SCRIPT } from "../ready";
import { errorReportScript, type ReportingApp } from "../error-reports";

/** What every app's root route puts in its head: the page's name, its stylesheet and its icon. */
export function appHead({ title, css, meta = [], links = [] }: {
  title: string;
  /** The app's stylesheet (`app.css?url`). */
  css: string;
  meta?: Array<Record<string, string>>;
  links?: Array<Record<string, string>>;
}) {
  return {
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      ...meta,
      { title },
    ],
    links: [
      { rel: "stylesheet", href: css },
      ...links,
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
    ],
  };
}

/**
 * The language the page is in: the locale the matched routes rendered with (a public page's `locale`,
 * or the signed-in person's). Also how the client entry knows which messages to load before hydrating.
 */
export function usePageLocale(): string {
  return useMatches({
    select: (matches) => {
      for (const match of [...matches].reverse()) {
        const context = match.context as { locale?: string; session?: { locale?: string } } | undefined;
        const locale = context?.locale ?? context?.session?.locale;
        if (locale) return locale;
      }
      return "en";
    },
  });
}

// For notifications on this device (push), and Songverse's offline pages.
/** Registered, then asked for a new version on coming back to the app and each hour it stays open: its code is fetched before the next opening needs it (issue #982). */
const REGISTER_SW_SCRIPT = `if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').then(function(r){var at=Date.now();function look(){if(document.visibilityState==='visible'&&Date.now()-at>600000){at=Date.now();r.update().catch(function(){})}}document.addEventListener('visibilitychange',look);setInterval(look,3600000)}).catch(function(){})})}`;

/** Each app as the switcher knows it: its colours are the theme's (`data-app`, issue #855). */
const APP_KEYS: Record<ReportingApp, AppKey> = { web: "songverse", planiverse: "plan", oneverse: "oneverse", screen: "screen", slides: "slides" };

const APP_NAMES: Record<ReportingApp, string> = { web: "Songverse", planiverse: "Oneverse Plan", oneverse: "Oneverse", screen: "Oneverse Screen", slides: "Oneverse Slides" };

/** "Updating Songverse…" over the page until it answers (READY_SCRIPT, issue #981); the page stays readable behind it. The offline shell, drawn without a language, turns the mark alone. */
function LoadingNotice({ lang, name }: { lang: string; name: string }) {
  return (
    <div className="app-loading" role="status" data-testid="app-loading">
      <span className="app-loading-mark" aria-hidden />
      <span data-when="update" suppressHydrationWarning>
        {loadedMessage(lang, "common.updatingApp")?.replace("{{app}}", name)}
      </span>
      <span data-when="load" suppressHydrationWarning>
        {loadedMessage(lang, "common.loading")}
      </span>
    </div>
  );
}

/**
 * An app's whole page, the same in each (issue #427): the page's language, the public addresses the
 * browser needs, the script that sets light or dark before the page paints, the app, its scripts.
 */
export function AppDocument({ app, env, themeScript, serviceWorker = false, htmlClassName, bodyClassName, head, children }: {
  /** Which app it is, for its error reports (issue #469). */
  app: ReportingApp;
  /** The other apps' addresses this one links to (public-env). */
  env: string[];
  /** Sets `<html>`'s theme before hydration: `THEME_SCRIPT`, or Songverse's modes. */
  themeScript?: string;
  /** Registers `/sw.js`. */
  serviceWorker?: boolean;
  htmlClassName?: string;
  bodyClassName?: string;
  /** More for the head, given the page's language (Songverse's manifest). */
  head?: (lang: string) => ReactNode;
  children: ReactNode;
}) {
  const lang = usePageLocale();
  // Its code runs: the page answers from now on. Not on the big screens, which nobody taps.
  const says = app !== "screen";
  useEffect(() => window.__appReady?.(), []);
  return (
    // The theme script changes <html> before hydration, hence the warning suppressed.
    <html lang={lang} data-app={APP_KEYS[app]} className={htmlClassName} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: renderPublicEnvScript(env) }} />
        <script dangerouslySetInnerHTML={{ __html: errorReportScript(app) }} />
        {says ? <script dangerouslySetInnerHTML={{ __html: READY_SCRIPT }} /> : null}
        {themeScript ? <script dangerouslySetInnerHTML={{ __html: themeScript }} /> : null}
        <HeadContent />
        {head?.(lang)}
      </head>
      <body className={bodyClassName ?? "min-h-screen bg-background text-foreground antialiased"}>
        {children}
        {says ? <LoadingNotice lang={lang} name={APP_NAMES[app]} /> : null}
        {serviceWorker ? <script dangerouslySetInnerHTML={{ __html: REGISTER_SW_SCRIPT }} /> : null}
        <Scripts />
      </body>
    </html>
  );
}
