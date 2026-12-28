import type { RailAccount } from "@oneverse/app/components/app-rail";
import { oneverseUrl } from "@oneverse/app/public-env";

/** One's account in the console's sidebar: its settings are Oneverse's, and signing out ends the console's session, then Oneverse's (issue #303). */
export const screenAccount = (): RailAccount => ({
  settings: <a href={`${oneverseUrl()}/settings/account`} />,
  docs: "screens",
  theme: true,
  onSignOut: () => (window.location.href = "/auth/sign-out"),
});
