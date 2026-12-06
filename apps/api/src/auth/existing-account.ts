import { prisma } from "@oneverse/db";
import { sendExistingAccountEmail } from "./email.js";

/**
 * Sign-up with an address that already has an account (issue #640). BetterAuth answers it as if an
 * account had been made, so nobody can find out which addresses have one; without this, nothing was
 * sent and the person waited for a verification email that never came. The owner gets an email
 * instead, to sign in where they were (an invitation's page, say), and how they signed in before.
 */
export async function existingAccountSignUp(user: { id: string; email: string }, request: Request | undefined, allowedOrigins: string[], signInPage: string): Promise<void> {
  const [accounts, passkeys] = await Promise.all([
    prisma.account.findMany({ where: { userId: user.id }, select: { providerId: true } }),
    prisma.passkey.count({ where: { userId: user.id } }),
  ]);
  const providers = new Set(accounts.map((account) => account.providerId));
  const methods = [
    ...(providers.has("credential") ? ["your password"] : []),
    ...(providers.has("google") ? ["Google"] : []),
    ...(passkeys > 0 ? ["a passkey"] : []),
  ];
  await sendExistingAccountEmail(user.email, signInAddress(await callbackOf(request), allowedOrigins, signInPage), methods);
}

async function callbackOf(request: Request | undefined): Promise<string | undefined> {
  try {
    const body = (await request?.json()) as { callbackURL?: unknown } | undefined;
    return typeof body?.callbackURL === "string" ? body.callbackURL : undefined;
  } catch {
    return undefined;
  }
}

/** Back where they signed up (one of the apps' pages, which asks them to sign in), else the sign-in page. */
export function signInAddress(callbackURL: string | undefined, allowedOrigins: string[], signInPage: string): string {
  if (!callbackURL) return signInPage;
  try {
    const url = new URL(callbackURL);
    return allowedOrigins.includes(url.origin) ? url.href : signInPage;
  } catch {
    return signInPage;
  }
}
