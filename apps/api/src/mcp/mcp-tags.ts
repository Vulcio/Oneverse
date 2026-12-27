import { BadRequestException } from "@nestjs/common";
import { tagMatcher, tagPickerGroups } from "@oneverse/core";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";

/** The tags the person can use (the built-in list, their own, their teams'), in the list's order (issue #37). */
async function visibleTags(prisma: PrismaService, access: AccessPolicyService, user: AuthenticatedUser) {
  return prisma.client.tag.findMany({
    where: await access.tagsVisibleTo(user),
    select: { id: true, slug: true, label: true, translations: true, aliases: true, retired: true, sortOrder: true, group: true, scope: true, category: { select: { slug: true } } },
    orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }],
  });
}

const frenchName = (translations: unknown): string | undefined =>
  translations && typeof translations === "object" && typeof (translations as Record<string, unknown>).fr === "string" ? ((translations as Record<string, string>).fr) : undefined;

/** list_tags' answer: the tags to choose from, by category and group, with their names in English and French and their other words. */
export async function tagList(prisma: PrismaService, access: AccessPolicyService, user: AuthenticatedUser) {
  const tags = await visibleTags(prisma, access, user);
  return {
    groups: tagPickerGroups(tags, "en").map((group) => ({
      group: group.label,
      tags: group.tags.map((tag) => ({
        name: tag.label,
        ...(frenchName(tag.translations) && { fr: frenchName(tag.translations) }),
        ...(tag.aliases && typeof tag.aliases === "object" && { otherWords: tag.aliases }),
        ...(tag.scope !== "GLOBAL" && { own: tag.scope === "TEAM" ? "team" : "personal" }),
      })),
    })),
  };
}

/**
 * The ids of the tags these names are, for create_song and update_song: a
 * tag's name in English or French, its slug, or one of its other words,
 * ignoring case and accents ("grâce", "Grace", "gracious"). A name that is
 * no tag is refused, never made into one.
 */
export async function tagIdsFor(prisma: PrismaService, access: AccessPolicyService, user: AuthenticatedUser, names: readonly string[]): Promise<string[]> {
  if (names.length === 0) return [];
  const match = tagMatcher(await visibleTags(prisma, access, user));
  const unknown = names.filter((name) => !match(name));
  if (unknown.length > 0) throw new BadRequestException(`No tag is called ${unknown.map((name) => `"${name}"`).join(", ")}: choose from list_tags.`);
  return [...new Set(names.map((name) => match(name)!))];
}

/** The ids of the tags the song has that the person can see (and so may keep or remove). */
export async function currentTagIds(prisma: PrismaService, access: AccessPolicyService, user: AuthenticatedUser, songId: string): Promise<string[]> {
  const rows = await prisma.client.songVersionTag.findMany({ where: { songVersionId: songId, tag: await access.tagsVisibleTo(user) }, select: { tagId: true } });
  return rows.map((row) => row.tagId);
}
