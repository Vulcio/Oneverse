import type { SignupPassRequest } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound } from "lucide-react";
import { authClient } from "../auth-client";
import { getApiUrl } from "../public-env";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { Separator } from "@oneverse/ui/components/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@oneverse/ui/components/tabs";
import { PasswordInput } from "./password-input";
import { GoogleLogo } from "./provider-logos";
import { OrganizationSignupStep, newOrganizationSignupDraft } from "./organization-signup-step";
import type { TextKey } from "@oneverse/ui/lib/texts";

type View = "auth" | "forgot-password" | "forgot-password-sent" | "signup-check-email";

interface AuthCardProps {
  /** Where they go once signed in; "/" leads to the app's home. */
  redirectTo?: string;
  /** Whether Google sign-in is configured (Admin > Auth, or env vars) - resolved by the root route, see __root.tsx. */
  hasGoogleAuth: boolean;
  /** Only invited people can create an account (issue #198). */
  signupInviteOnly?: boolean;
  /** Besides invitations, sign-up by asking for an organisation (issue #533): its step comes first. */
  signupOrganizationRequests?: boolean;
  /** Addresses suggested as they're typed in the organisation's (issue #533). */
  addressSuggestions?: boolean;
  /** The invitation this page came with (an invitation's link, a team's invite link, a set's share link): it lets them sign up. */
  invitePass?: SignupPassRequest;
  /** Filled in, and the sign-up tab open: an invitation's page. */
  email?: string;
}

// BetterAuth builds verification/reset-password/OAuth callback links
// server-side, resolving a relative callbackURL against its own baseURL -
// the API's origin, now that auth lives there rather than in this app. So
// what we hand it here has to be an absolute URL pointing back at *this*
// app, or a signed-out browser ends up sent to the API's origin instead of
// the web app after clicking the link. Oneverse's sign-in page (issue #303)
// hands it an address already: the app the person is signing in to.
function toAbsoluteUrl(path: string) {
  return /^https?:\/\//.test(path) ? path : `${window.location.origin}${path}`;
}

// BetterAuth's errors carry a code; the known ones are translated, others
// show the server's own message.
const KNOWN_ERRORS = [
  "INVALID_EMAIL_OR_PASSWORD",
  "INVALID_EMAIL",
  "USER_ALREADY_EXISTS",
  "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
  "PASSWORD_TOO_SHORT",
  "INVALID_TOKEN",
  "SIGNUP_INVITE_ONLY",
  "ACCOUNT_AWAITING_APPROVAL",
  "ACCOUNT_EXISTS",
  "account_not_linked",
] as const;

export function useAuthErrorText() {
  const { t } = useTranslation();
  return (error: { code?: string; message?: string }, fallback: string) => {
    const known = KNOWN_ERRORS.find((code) => code === error.code);
    return known ? t(`auth.errors.${known}`) : (error.message ?? fallback);
  };
}

/** A social sign-on's button: its own logo and wording. Another provider is another entry (and the API's, Admin > Auth). */
interface SocialProvider {
  id: "google";
  label: TextKey;
  Logo: typeof GoogleLogo;
}
const SOCIAL_PROVIDERS: SocialProvider[] = [{ id: "google", label: "auth.continueWithGoogle", Logo: GoogleLogo }];

export function AuthCard({ redirectTo = "/", hasGoogleAuth, signupInviteOnly = false, signupOrganizationRequests = false, addressSuggestions = false, invitePass, email: invitedEmail }: AuthCardProps) {
  const { t } = useTranslation();
  const errorText = useAuthErrorText();
  const [view, setView] = useState<View>("auth");
  const [error, setError] = useState<string | null>(null);
  // Invited (issue #198): the API keeps the invitation in a cookie, for the account made next - by email or Google.
  const [invited, setInvited] = useState(false);
  useEffect(() => {
    if (!invitePass) return;
    void fetch(`${getApiUrl().replace(/\/$/, "")}/auth/invite-pass`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(invitePass),
    })
      .then((response) => setInvited(response.ok))
      .catch(() => setInvited(false));
  }, [invitePass?.kind, invitePass?.token]);
  const providers = SOCIAL_PROVIDERS.filter((provider) => provider.id !== "google" || hasGoogleAuth);
  // Asking for an organisation (issue #533): kept by the API for the account made next.
  const [organizationDraft, setOrganizationDraft] = useState(newOrganizationSignupDraft);
  const [organizationKept, setOrganizationKept] = useState(false);
  const canSignUp = !signupInviteOnly || invited || !!invitedEmail || organizationKept;
  const [tab, setTab] = useState<"signin" | "signup">(invitedEmail ? "signup" : "signin");
  // The organisation's form is wider than signing in.
  const organizationStep = tab === "signup" && !canSignUp && signupOrganizationRequests;
  // Back from Google without signing in: its reason when it's one we word (issue #640), else
  // by invitation only, most likely.
  useEffect(() => {
    const failed = new URLSearchParams(window.location.search).get("error");
    if (!failed) return;
    const known = KNOWN_ERRORS.find((code) => code === failed);
    setError(known ? t(`auth.errors.${known}`) : signupInviteOnly ? t("auth.errors.SIGNUP_INVITE_ONLY") : t("auth.somethingWentWrong"));
  }, []);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  // Signing up with an email that has an account (issue #640): offered to sign in with it instead.
  const [existingEmail, setExistingEmail] = useState<string | null>(null);
  const [signInEmail, setSignInEmail] = useState<string | undefined>(undefined);

  function resetMessages() {
    setError(null);
    setInfo(null);
    setUnverifiedEmail(null);
    setExistingEmail(null);
  }

  async function submit(mode: "signin" | "signup", formEl: HTMLFormElement) {
    resetMessages();
    setLoading(true);

    const form = new FormData(formEl);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    const name = String(form.get("name") ?? "");

    const result =
      mode === "signup"
        ? await authClient.signUp.email({ email, password, name, callbackURL: toAbsoluteUrl(redirectTo) })
        : await authClient.signIn.email({ email, password, callbackURL: toAbsoluteUrl(redirectTo) });

    setLoading(false);

    if (result.error) {
      if (result.error.code === "EMAIL_NOT_VERIFIED") {
        setUnverifiedEmail(email);
        setError(t("auth.verifyFirst"));
        return;
      }
      if (mode === "signup" && result.error.code === "ACCOUNT_EXISTS") setExistingEmail(email);
      setError(errorText(result.error, t("auth.somethingWentWrong")));
      return;
    }

    if (mode === "signup" && !result.data.token) {
      // requireEmailVerification is on, so sign-up never creates a session
      // directly - the account exists but needs the emailed link clicked.
      setView("signup-check-email");
      return;
    }
    window.location.href = redirectTo;
  }

  async function resendVerification() {
    if (!unverifiedEmail) return;
    resetMessages();
    setLoading(true);
    const result = await authClient.sendVerificationEmail({
      email: unverifiedEmail,
      callbackURL: toAbsoluteUrl(redirectTo),
    });
    setLoading(false);
    if (result.error) {
      setError(errorText(result.error, t("auth.somethingWentWrong")));
      return;
    }
    setInfo(t("auth.verificationSent"));
  }

  async function requestReset(formEl: HTMLFormElement) {
    resetMessages();
    setLoading(true);
    const form = new FormData(formEl);
    const email = String(form.get("email"));
    const result = await authClient.requestPasswordReset({ email, redirectTo: toAbsoluteUrl("/reset-password") });
    setLoading(false);
    if (result.error) {
      setError(errorText(result.error, t("auth.somethingWentWrong")));
      return;
    }
    setView("forgot-password-sent");
  }

  async function signInWith(provider: SocialProvider["id"]) {
    resetMessages();
    setLoading(true);
    // On its way to the provider's page; back here only if it couldn't start.
    const result = await authClient.signIn.social({ provider, callbackURL: toAbsoluteUrl(redirectTo), errorCallbackURL: toAbsoluteUrl(window.location.pathname + window.location.search) });
    if (result?.error) {
      setLoading(false);
      setError(errorText(result.error, t("auth.somethingWentWrong")));
    }
  }

  async function signInWithPasskey() {
    resetMessages();
    setLoading(true);
    const result = await authClient.signIn.passkey();
    setLoading(false);
    if (result?.error) {
      setError(errorText(result.error, t("auth.passkeyFailed")));
      return;
    }
    window.location.href = redirectTo;
  }

  if (view === "forgot-password" || view === "forgot-password-sent") {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{t("auth.resetTitle")}</CardTitle>
          <CardDescription>
            {view === "forgot-password-sent" ? t("auth.resetSentDescription") : t("auth.resetDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {view === "forgot-password-sent" ? (
            <Button variant="outline" className="w-full" onClick={() => setView("auth")}>
              {t("auth.backToSignIn")}
            </Button>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void requestReset(event.currentTarget);
              }}
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="forgot-email">{t("auth.email")}</Label>
                <Input id="forgot-email" name="email" type="email" required autoComplete="email" />
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" disabled={loading}>
                {loading ? t("auth.sending") : t("auth.sendResetLink")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setView("auth")}>
                {t("auth.backToSignIn")}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    );
  }

  if (view === "signup-check-email") {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{t("auth.checkEmailTitle")}</CardTitle>
          <CardDescription>{t("auth.checkEmailDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" className="w-full" onClick={() => setView("auth")}>
            {t("auth.backToSignIn")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={organizationStep ? "w-full max-w-lg" : "w-full max-w-sm"}>
      <CardHeader>
        <CardTitle>{t("auth.welcome")}</CardTitle>
        <CardDescription>{t("auth.welcomeDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value as "signin" | "signup");
            resetMessages();
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="signin">{t("auth.signIn")}</TabsTrigger>
            <TabsTrigger value="signup">{t("auth.signUp")}</TabsTrigger>
          </TabsList>

          <TabsContent value="signin" className="mt-4">
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submit("signin", event.currentTarget);
              }}
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="signin-email">{t("auth.email")}</Label>
                <Input key={signInEmail} id="signin-email" name="email" type="email" required autoComplete="email" defaultValue={signInEmail} />
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="signin-password">{t("auth.password")}</Label>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-primary hover:underline"
                    onClick={() => {
                      resetMessages();
                      setView("forgot-password");
                    }}
                  >
                    {t("auth.forgotPassword")}
                  </button>
                </div>
                <PasswordInput id="signin-password" name="password" required autoComplete="current-password" />
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              {info && <p role="status" className="text-sm text-muted-foreground">{info}</p>}
              {unverifiedEmail && (
                <Button type="button" variant="outline" size="sm" onClick={() => void resendVerification()} disabled={loading}>
                  {t("auth.resendVerification")}
                </Button>
              )}
              <Button type="submit" disabled={loading}>
                {loading ? t("auth.signingIn") : t("auth.signIn")}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="signup" className="mt-4">
            {!canSignUp && signupOrganizationRequests ? (
              <OrganizationSignupStep addressSuggestions={addressSuggestions} draft={organizationDraft} onDraftChange={setOrganizationDraft} onKept={() => setOrganizationKept(true)} />
            ) : !canSignUp ? (
              <p className="text-sm text-muted-foreground" data-testid="signup-invite-only">
                {t("auth.inviteOnly")}
              </p>
            ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submit("signup", event.currentTarget);
              }}
            >
              {organizationKept ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3 text-sm" data-testid="organization-signup-kept">
                  <span>{t("organizations.signup.kept", { name: organizationDraft.name })}</span>
                  <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setOrganizationKept(false)}>
                    {t("organizations.signup.change")}
                  </Button>
                </div>
              ) : null}
              <div className="flex flex-col gap-2">
                <Label htmlFor="signup-name">{t("auth.displayName")}</Label>
                <Input
                  id="signup-name"
                  name="name"
                  required
                  autoComplete="name"
                  // Most often the person responsible, who signs up for it.
                  defaultValue={organizationKept ? `${organizationDraft.responsibleFirstName} ${organizationDraft.responsibleLastName}`.trim() : undefined}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="signup-email">{t("auth.email")}</Label>
                <Input id="signup-email" name="email" type="email" required autoComplete="email" defaultValue={invitedEmail} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="signup-password">{t("auth.password")}</Label>
                <PasswordInput id="signup-password" name="password" required minLength={8} autoComplete="new-password" aria-describedby="signup-password-hint" />
                <p id="signup-password-hint" className="text-xs text-muted-foreground">
                  {t("auth.passwordHint")}
                </p>
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              {existingEmail && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSignInEmail(existingEmail);
                    resetMessages();
                    setTab("signin");
                  }}
                >
                  {t("auth.signInInstead")}
                </Button>
              )}
              <Button type="submit" disabled={loading}>
                {loading ? t("auth.creatingAccount") : t("auth.createAccount")}
              </Button>
            </form>
            )}
          </TabsContent>
        </Tabs>

        <div className="flex items-center gap-3">
          <Separator className="flex-1" />
          <span className="text-xs text-muted-foreground">{t("auth.or")}</span>
          <Separator className="flex-1" />
        </div>

        {providers.map(({ id, label, Logo }) => (
          <Button key={id} type="button" variant="outline" className="w-full" onClick={() => void signInWith(id)} disabled={loading} data-testid={`sign-in-with-${id}`}>
            <Logo />
            {t(label)}
          </Button>
        ))}

        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => void signInWithPasskey()}
          disabled={loading}
        >
          <KeyRound />
          {t("auth.signInWithPasskey")}
        </Button>
      </CardContent>
    </Card>
  );
}
