import type { SonicServerOwnerRef } from "./index.js";

/** A team's or an organisation's address in the API. */
export const ownerPath = (owner: { teamId: string } | { organizationId: string }) =>
  "teamId" in owner ? `/teams/${encodeURIComponent(owner.teamId)}` : `/organizations/${encodeURIComponent(owner.organizationId)}`;

export const sonicServerPath = (owner: SonicServerOwnerRef) => ("teamId" in owner ? `/teams/${owner.teamId}/sonic-server` : `/organizations/${owner.organizationId}/sonic-server`);
