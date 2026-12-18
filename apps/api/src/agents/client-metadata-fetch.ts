import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { PROVIDER_TIMEOUT_MS } from "../metadata/provider-timeout.js";
import { checkOutsideUrl, outsideDispatcher } from "../security/outside-address.js";

const RULES = { allowPrivate: false };

/**
 * How an AI agent's Client ID Metadata Document is read (issue #751): the
 * address is the app's own (`https://claude.ai/oauth/mcp.json`), so it's an
 * outside download (CLAUDE.md): https only, never a private host, every
 * address the name resolves to checked as it connects, no redirect followed
 * (the plugin sees the 3xx and refuses it), and a time limit.
 */
export const fetchClientMetadata: ClientMetadataResourceFetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  checkOutsideUrl(url, RULES);
  const timeout = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(url, { ...init, redirect: "manual", signal, dispatcher: outsideDispatcher(RULES) } as RequestInit);
};
