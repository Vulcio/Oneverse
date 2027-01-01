import "../zod-config.js";
import { z } from "zod";
import { optional } from "./fields.js";

/**
 * Roles (issue #160): what someone may do beyond their own and their teams'
 * songs, given to users and to teams in Admin.
 */
const roleFields = {
  name: z.string().trim().min(1, "name must not be empty").max(60),
  description: z.string().trim().max(300),
  canReview: z.boolean(),
  canSeparateStems: z.boolean(),
  canConvertSheets: z.boolean().describe("Makes sheet music from the PDFs of the songs they can edit (issue #1091)"),
  canKeepLosslessAudio: z.boolean().describe("Lossless audio uploads keep their original, as FLAC"),
  canUploadAudio: z.boolean().describe("Uploads audio files (recording in Songverse needs no role)"),
  canOperateScreens: z.boolean().describe("Controls what's presented on the screens of the sets they can open, beside the set's leader"),
  canCue: z.boolean().describe("Moves the screens of the sets they can open to the next or previous song or section (issue #322)"),
  canRoute: z.boolean().describe("Changes what the screens of the sets they can open draw - their layers and overlays - without presenting (issue #322)"),
  canManageScreens: z.boolean().describe("Pairs, changes and disconnects the screens of their teams and organisations, without being their admin (issue #322)"),
  canManageRegistrations: z.boolean().describe("Manages the registrations of their teams' and organisations' events, without being their admin (issue #593)"),
  canManageOrganizationSets: z.boolean().describe("Makes, gives away and deletes their organisations' sets and names the teams that change them, without being their admin (issue #1037)"),
  canUseOwnStorage: z.boolean().describe("Connects an organisation's own bucket for its teams' files, as one of its admins, when Admin > Organisations allows it (issue #206)"),
  teamAssignable: z.boolean().describe("A team's or an organisation's admins give it to their own members, only on their team or organisation (issue #270)"),
  stemSeparationMonthlyLimit: z.number().int().min(1).max(10_000).nullable().describe("Null uses Admin > Songverse Sonic's"),
  storageLimitMb: z.number().int().min(0).max(1_000_000).nullable().describe("A storage tier (MB); null gives none"),
};

/** POST /admin/roles */
export const CreateRoleSchema = z.strictObject({
  name: roleFields.name,
  description: optional(roleFields.description),
  canReview: optional(roleFields.canReview),
  canSeparateStems: optional(roleFields.canSeparateStems),
  canConvertSheets: optional(roleFields.canConvertSheets),
  canKeepLosslessAudio: optional(roleFields.canKeepLosslessAudio),
  canUploadAudio: optional(roleFields.canUploadAudio),
  canOperateScreens: optional(roleFields.canOperateScreens),
  canCue: optional(roleFields.canCue),
  canRoute: optional(roleFields.canRoute),
  canManageScreens: optional(roleFields.canManageScreens),
  canManageRegistrations: optional(roleFields.canManageRegistrations),
  canManageOrganizationSets: optional(roleFields.canManageOrganizationSets),
  canUseOwnStorage: optional(roleFields.canUseOwnStorage),
  teamAssignable: optional(roleFields.teamAssignable),
  stemSeparationMonthlyLimit: roleFields.stemSeparationMonthlyLimit.optional(),
  storageLimitMb: roleFields.storageLimitMb.optional(),
});
export type CreateRoleRequest = z.input<typeof CreateRoleSchema>;
export type CreateRoleInput = z.output<typeof CreateRoleSchema>;

/** PATCH /admin/roles/:id: a field left out keeps its value. */
export const UpdateRoleSchema = z.strictObject({
  name: optional(roleFields.name),
  description: optional(roleFields.description),
  canReview: optional(roleFields.canReview),
  canSeparateStems: optional(roleFields.canSeparateStems),
  canConvertSheets: optional(roleFields.canConvertSheets),
  canKeepLosslessAudio: optional(roleFields.canKeepLosslessAudio),
  canUploadAudio: optional(roleFields.canUploadAudio),
  canOperateScreens: optional(roleFields.canOperateScreens),
  canCue: optional(roleFields.canCue),
  canRoute: optional(roleFields.canRoute),
  canManageScreens: optional(roleFields.canManageScreens),
  canManageRegistrations: optional(roleFields.canManageRegistrations),
  canManageOrganizationSets: optional(roleFields.canManageOrganizationSets),
  canUseOwnStorage: optional(roleFields.canUseOwnStorage),
  teamAssignable: optional(roleFields.teamAssignable),
  stemSeparationMonthlyLimit: roleFields.stemSeparationMonthlyLimit.optional(),
  storageLimitMb: roleFields.storageLimitMb.optional(),
});
export type UpdateRoleRequest = z.input<typeof UpdateRoleSchema>;
export type UpdateRoleInput = z.output<typeof UpdateRoleSchema>;

/**
 * POST /teams/:id/roles and /organizations/:id/roles (their admins, issues
 * #206 and #300): a role of their own, given only there. What the server's
 * roles allow that's theirs to run: separating stems and making sheet music on
 * their own Sonic server, the screens of their sets, and - an organisation's - room in its
 * own bucket and uploading audio there. Reviewing and the server's own
 * rights stay Admin > Roles'.
 */
export const CreateOwnRoleSchema = z.strictObject({
  name: roleFields.name,
  description: optional(roleFields.description),
  canSeparateStems: optional(roleFields.canSeparateStems),
  canConvertSheets: optional(roleFields.canConvertSheets),
  canKeepLosslessAudio: optional(roleFields.canKeepLosslessAudio),
  canUploadAudio: optional(roleFields.canUploadAudio),
  canOperateScreens: optional(roleFields.canOperateScreens),
  canCue: optional(roleFields.canCue),
  canRoute: optional(roleFields.canRoute),
  canManageScreens: optional(roleFields.canManageScreens),
  canManageRegistrations: optional(roleFields.canManageRegistrations),
  canManageOrganizationSets: optional(roleFields.canManageOrganizationSets),
  canStoreFiles: optional(z.boolean().describe("An organisation's: keeps files in its own bucket (issue #206), within its storage tier, else the organisation's default")),
  stemSeparationMonthlyLimit: roleFields.stemSeparationMonthlyLimit.optional(),
  storageLimitMb: roleFields.storageLimitMb.optional(),
});
export type CreateOwnRoleRequest = z.input<typeof CreateOwnRoleSchema>;
export type CreateOwnRoleInput = z.output<typeof CreateOwnRoleSchema>;

/** PATCH /teams/:id/roles/:roleId and /organizations/:id/roles/:roleId: a field left out keeps its value. */
export const UpdateOwnRoleSchema = CreateOwnRoleSchema.partial();
export type UpdateOwnRoleRequest = z.input<typeof UpdateOwnRoleSchema>;
export type UpdateOwnRoleInput = z.output<typeof UpdateOwnRoleSchema>;

/** PUT /admin/users/:id/roles and /admin/teams/:id/roles: the roles they have from now on. */
export const AssignRolesSchema = z.strictObject({
  roleIds: z.array(z.string().min(1).max(40)).max(100),
});
export type AssignRolesRequest = z.input<typeof AssignRolesSchema>;

/** Admin > Instruments (issue #166): an instrument added to the list, its name in English and French. */
const instrumentFields = {
  label: z.string().trim().min(1, "label must not be empty").max(40),
  labelFr: z.string().trim().max(40).describe("Empty: the English name"),
};

/** POST /admin/instruments */
export const CreateInstrumentSchema = z.strictObject({
  label: instrumentFields.label,
  labelFr: optional(instrumentFields.labelFr),
});
export type CreateInstrumentRequest = z.input<typeof CreateInstrumentSchema>;

/** PATCH /admin/instruments/:id: a field left out keeps its value. */
export const UpdateInstrumentSchema = z.strictObject({
  label: optional(instrumentFields.label),
  labelFr: optional(instrumentFields.labelFr),
});
export type UpdateInstrumentRequest = z.input<typeof UpdateInstrumentSchema>;
