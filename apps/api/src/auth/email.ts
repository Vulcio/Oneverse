import { createTransport } from "nodemailer";
import { Resend } from "resend";
import { PROVIDER_TIMEOUT_MS } from "../metadata/provider-timeout.js";
import { getEffectiveAuthSettings, type SmtpSettings } from "./auth-settings.js";

/**
 * Sends transactional email through whichever provider is effective
 * (issue #38): Resend with its API key, or any SMTP server (a mail host, or
 * a provider's relay: SES, Postmark, Mailgun, Gmail…) - set at Admin > Auth,
 * else the env vars (see auth-settings.ts for the resolution order). If the
 * provider has nothing to send with (e.g. local dev), logs the email instead
 * of sending it, so auth flows that require an email step (verification,
 * password reset) still work without an account anywhere. This is the only
 * place Songverse sends email - keep it that way, since providers' free tiers
 * have low daily/monthly send caps and this app should only ever send
 * account mail (verification, password reset, email change), a person's
 * request to connect (#79, limited per requester in PeopleService),
 * registrations for events (#593: to the person who registered, about their
 * own registration) and - only when an admin turns them on (Admin >
 * Notifications, off by default) - notifications (#236, from the
 * notifications job, one email per person per batch), never bulk or
 * marketing mail.
 *
 * Answers "logged" when nothing was sent.
 */
async function sendEmail(params: { to: string; subject: string; html: string; text: string }): Promise<"sent" | "logged"> {
  const settings = await getEffectiveAuthSettings();
  if (settings.emailProvider === "smtp" && settings.smtp) {
    await sendBySmtp(settings.smtp, { from: settings.emailFrom, ...params });
    return "sent";
  }
  if (settings.emailProvider !== "resend" || !settings.resendApiKey) {
    console.info(`[email:dev] To: ${params.to}\nSubject: ${params.subject}\n\n${params.text}`);
    return "logged";
  }
  const resend = new Resend(settings.resendApiKey);
  const { error } = await resend.emails.send({
    from: settings.emailFrom,
    to: params.to,
    subject: params.subject,
    html: params.html,
    text: params.text,
  });
  if (error) {
    throw new Error(`Failed to send email via Resend: ${error.message}`);
  }
  return "sent";
}

async function sendBySmtp(smtp: SmtpSettings, mail: { from: string; to: string; subject: string; html: string; text: string }): Promise<void> {
  const transport = createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    ...(smtp.user && { auth: { user: smtp.user, pass: smtp.password ?? "" } }),
    connectionTimeout: PROVIDER_TIMEOUT_MS,
    greetingTimeout: PROVIDER_TIMEOUT_MS,
    socketTimeout: PROVIDER_TIMEOUT_MS * 2,
  });
  try {
    await transport.sendMail(mail);
  } catch (error) {
    throw new Error(`Failed to send email via SMTP (${smtp.host}:${smtp.port}): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  } finally {
    transport.close();
  }
}

/** Admin > Auth's "Send a test email" (issue #38): "logged" when no provider is set up. */
export async function sendTestEmail(to: string): Promise<"sent" | "logged"> {
  return sendEmail({
    to,
    subject: "Songverse test email",
    text: "This is a test email from your Songverse server's Admin > Auth. Email works.",
    html: "<p>This is a test email from your Songverse server's Admin &gt; Auth. Email works.</p>",
  });
}

export async function sendVerificationEmail(to: string, url: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Verify your Songverse email",
    text: `Welcome to Songverse! Confirm your email address to finish setting up your account:\n\n${url}\n\nIf you didn't create this account, you can ignore this email.`,
    html: `
      <p>Welcome to Songverse! Confirm your email address to finish setting up your account.</p>
      <p><a href="${url}">Verify email</a></p>
      <p style="color:#666;font-size:13px">If you didn't create this account, you can ignore this email.</p>
    `,
  });
}

/** Second step of an email change: proves the user controls the new address. */
export async function sendNewEmailVerification(to: string, url: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Confirm your new Songverse email",
    text: `Confirm this address to finish changing the email on your Songverse account:\n\n${url}\n\nIf you didn't ask for this, you can ignore this email.`,
    html: `
      <p>Confirm this address to finish changing the email on your Songverse account.</p>
      <p><a href="${url}">Confirm new email</a></p>
      <p style="color:#666;font-size:13px">If you didn't ask for this, you can ignore this email.</p>
    `,
  });
}

/** First step of an email change, sent to the current address so a hijacked session can't redirect the account. */
export async function sendChangeEmailConfirmation(to: string, newEmail: string, url: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Approve your Songverse email change",
    text: `Someone asked to change the email on your Songverse account to ${newEmail}. If that was you, approve it here:\n\n${url}\n\nIf it wasn't you, ignore this email and consider changing your password - your email won't change.`,
    html: `
      <p>Someone asked to change the email on your Songverse account to <strong>${escapeHtml(newEmail)}</strong>. If that was you, approve it below.</p>
      <p><a href="${url}">Approve email change</a></p>
      <p style="color:#666;font-size:13px">If it wasn't you, ignore this email and consider changing your password - your email won't change.</p>
    `,
  });
}

/** An invitation to create an account (issue #198), for when sign-up is by invitation only. */
export async function sendSignupInvitation(to: string, url: string, inviterName: string | null): Promise<void> {
  const who = inviterName ? `${inviterName} invited you` : "You're invited";
  await sendEmail({
    to,
    subject: `${who} to Songverse`,
    text: `${who} to create an account on Songverse, for your band's or church's songs, sets and rehearsals:\n\n${url}\n\nThe invitation is for this email address and works for two weeks. If you weren't expecting it, you can ignore this email.`,
    html: `
      <p>${escapeHtml(who)} to create an account on Songverse, for your band's or church's songs, sets and rehearsals.</p>
      <p><a href="${url}">Create your account</a></p>
      <p style="color:#666;font-size:13px">The invitation is for this email address and works for two weeks. If you weren't expecting it, you can ignore this email.</p>
    `,
  });
}

/** An invitation to join a team (issue #550): signing up with it works even when sign-up is by invitation only. */
export async function sendTeamInvitation(to: string, url: string, team: string, inviterName: string | null): Promise<void> {
  const who = inviterName ? `${inviterName} invited you` : "You're invited";
  await sendEmail({
    to,
    subject: `${who} to join ${team}`,
    text: `${who} to join ${team} on Oneverse, to plan and play together:\n\n${url}\n\nSign in, or create an account, and you're in the team. The link works once, for two weeks. If you weren't expecting it, you can ignore this email.`,
    html: `
      <p>${escapeHtml(who)} to join <strong>${escapeHtml(team)}</strong> on Oneverse, to plan and play together.</p>
      <p><a href="${url}">Join ${escapeHtml(team)}</a></p>
      <p style="color:#666;font-size:13px">Sign in, or create an account, and you're in the team. The link works once, for two weeks. If you weren't expecting it, you can ignore this email.</p>
    `,
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * Someone signed up with an address that already has an account (issue #640). The sign-up's answer
 * doesn't say so (it would tell anyone which emails have accounts), so this email does, to the owner.
 * `methods` are the ways they signed in before, worded for the email ("your password", "Google").
 */
export async function sendExistingAccountEmail(to: string, url: string, methods: string[]): Promise<void> {
  const before = methods.length ? `You signed in before with ${listed(methods)}.` : "";
  await sendEmail({
    to,
    subject: "You already have a Oneverse account",
    text: `Someone, probably you, tried to create a Oneverse account with this address. You already have one, so no new account was made. Sign in instead:\n\n${url}\n\n${before ? `${before} ` : ""}Forgot your password? Choose "Forgot password?" on the sign-in page.\n\nIf it wasn't you, you can ignore this email.`,
    html: `
      <p>Someone, probably you, tried to create a Oneverse account with this address. You already have one, so no new account was made.</p>
      <p><a href="${url}">Sign in</a></p>
      <p>${before ? `${escapeHtml(before)} ` : ""}Forgot your password? Choose "Forgot password?" on the sign-in page.</p>
      <p style="color:#666;font-size:13px">If it wasn't you, you can ignore this email.</p>
    `,
  });
}

function listed(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

export async function sendPasswordResetEmail(to: string, url: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Reset your Songverse password",
    text: `Someone requested a password reset for your Songverse account:\n\n${url}\n\nIf you didn't request this, you can ignore this email - your password won't change.`,
    html: `
      <p>Someone requested a password reset for your Songverse account.</p>
      <p><a href="${url}">Reset password</a></p>
      <p style="color:#666;font-size:13px">If you didn't request this, you can ignore this email - your password won't change.</p>
    `,
  });
}

/**
 * Someone asks to connect (issue #79). The same email whether the address
 * has an account or not: without one, it's an invitation - signing up with
 * this address finds the request waiting in People.
 */
export async function sendConnectionRequestEmail(to: string, from: string, url: string): Promise<void> {
  await sendEmail({
    to,
    subject: `${from} would like to share songs with you on Songverse`,
    text: `${from} would like to share songs with you on Songverse. To say yes (or no), sign in - or sign up with this address - and open People:\n\n${url}\n\nIf you don't know them, you can ignore this email.`,
    html: `
      <p><strong>${escapeHtml(from)}</strong> would like to share songs with you on Songverse.</p>
      <p>To say yes (or no), sign in - or sign up with this address - and open People.</p>
      <p><a href="${url}">Open People</a></p>
      <p style="color:#666;font-size:13px">If you don't know them, you can ignore this email.</p>
    `,
  });
}

/**
 * Notifications by email (issue #236), put into words by the job that sends
 * them (NotificationsProcessor), in the reader's language: the lines, a
 * link into the app, and where to choose what's emailed.
 */
export async function sendNotificationEmail(
  to: string,
  email: { subject: string; lines: { title: string; body: string }[]; open: string; url: string; why: string; settingsUrl: string },
): Promise<void> {
  const text = [...email.lines.map((line) => (line.body ? `${line.title}\n${line.body}` : line.title)), `${email.open}: ${email.url}`, `${email.why} ${email.settingsUrl}`].join("\n\n");
  const items = email.lines.map((line) => `<p><strong>${escapeHtml(line.title)}</strong>${line.body ? `<br>${escapeHtml(line.body)}` : ""}</p>`).join("\n");
  await sendEmail({
    to,
    subject: email.subject,
    text,
    html: `
      ${items}
      <p><a href="${escapeHtml(email.url)}">${escapeHtml(email.open)}</a></p>
      <p style="color:#666;font-size:13px">${escapeHtml(email.why)} <a href="${escapeHtml(email.settingsUrl)}">${escapeHtml(email.settingsUrl)}</a></p>
    `,
  });
}

/**
 * About someone's registration for an event (issue #593), to the address
 * they registered with: put into words by the registrations' job, in the
 * language of the page they registered on, with the link to see, change or
 * cancel it.
 */
export async function sendRegistrationEmail(to: string, email: { subject: string; lines: string[]; open: string; url: string }): Promise<void> {
  await sendEmail({
    to,
    subject: email.subject,
    text: [...email.lines, `${email.open}: ${email.url}`].join("\n\n"),
    html: `
      ${email.lines.map((line) => `<p>${escapeHtml(line).replace(/\n/g, "<br>")}</p>`).join("\n")}
      <p><a href="${escapeHtml(email.url)}">${escapeHtml(email.open)}</a></p>
    `,
  });
}
