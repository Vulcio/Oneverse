import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { fetch } from "undici";
import { PROVIDER_TIMEOUT_MS } from "../metadata/provider-timeout.js";
import { checkOutsideUrl, outsideDispatcher, type OutsideAddressRules } from "../security/outside-address.js";

/**
 * How an AI agent's Client ID Metadata Document is read (issue #751): the
 * address is the app's own (`https://claude.ai/oauth/mcp.json`), so it's an
 * outside download (CLAUDE.md): https only, never a private host, every
 * address the name resolves to checked as it connects, no redirect followed
 * (the plugin sees the 3xx and refuses it), and a time limit.
 *
 * Through undici's own fetch, as every other caller of `outsideDispatcher`:
 * Node's built-in fetch bundles an older undici that can't drive this
 * version's Agent, and fails every request ("invalid onRequestStart method").
 */
export function clientMetadataFetch(rules: OutsideAddressRules): ClientMetadataResourceFetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    checkOutsideUrl(url, rules);
    const timeout = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const headers = new Headers(init?.headers);
    if (!headers.has("accept")) headers.set("accept", "application/json");
    const response = await fetch(url, { method: init?.method ?? "GET", headers: Object.fromEntries(headers), redirect: "manual", signal, dispatcher: outsideDispatcher(rules) });
    return response as unknown as Response;
  };
}

export const fetchClientMetadata = clientMetadataFetch({ allowPrivate: false });
