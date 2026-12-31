import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import {
  compareEntryCodes,
  computeSectionLabel,
  limitSongbookHits,
  partialEntryDigits,
  rankSongbookHits,
  SONGBOOK_HIT_LIMITS,
  normalizeEntryCode,
  parseOriginalSongReference,
  songbookReferences,
  validateSongbookSections,
  type SongbookSection,
} from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import type { SongVersionOwner } from "../song-versions/song-version-rows.js";
import type { AddSongbookEntryDto } from "./dto/add-songbook-entry.dto.js";
import type { CreateSongbookDto } from "./dto/create-songbook.dto.js";
import type { ImportSongbookFromCatalogDto } from "./dto/import-songbook-from-catalog.dto.js";
import type { UpdateSongbookDto } from "./dto/update-songbook.dto.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { SungService } from "../plays/sung.service.js";
import { SongOwnershipService } from "../setlists/song-ownership.service.js";
import { SectionImagesService } from "../section-images/section-images.service.js";
import { SECTIONS_SELECT, sameSections, sectionsOf } from "./songbook-volumes.js";

const DETAIL_INCLUDE = {
  entries: {
    // Not those in the bin (issue #340): back when the song's put back.
    where: { songVersion: { deletedAt: null } },
    include: { songVersion: { select: { title: true } } },
  },
  sourceCatalog: { select: { sections: true } },
  // An organisation's songbook (issue #620): whose it is, and the teams that edit it.
  ownerOrganization: { select: { id: true, name: true } },
  editorTeams: { select: { team: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.SongbookInclude;

type SongbookWithEntries = Prisma.SongbookGetPayload<{ include: typeof DETAIL_INCLUDE }>;

function byEntryCode(a: { entryCode: string | null; createdAt: Date }, b: { entryCode: string | null; createdAt: Date }): number {
  if (a.entryCode !== null && b.entryCode !== null) return compareEntryCodes(a.entryCode, b.entryCode);
  if (a.entryCode !== b.entryCode) return a.entryCode === null ? 1 : -1;
  return a.createdAt.getTime() - b.createdAt.getTime();
}

function toDetail(songbook: SongbookWithEntries) {
  const { entries, ownerOrganization, editorTeams, sourceCatalog, ...rest } = songbook;
  const sections = sectionsOf({ sections: songbook.sections, sourceCatalog });
  return {
    ...rest,
    organization: ownerOrganization,
    editorTeams: editorTeams.map((editor) => editor.team),
    sections,
    // In reading order (2 before 10), which the database's text order isn't; unnumbered ones as added.
    entries: [...entries].sort(byEntryCode).map((entry) => ({
      id: entry.id,
      songVersionId: entry.songVersionId,
      entryCode: entry.entryCode,
      songVersionTitle: entry.songVersion.title,
      sectionLabel: computeSectionLabel(entry.entryCode, sections),
    })),
  };
}

/** A chart's key, tempo, time signature ("6/8") and length, from its stored defaults; null for what it doesn't say. */
function chartFacts(stored: unknown): { key: string | null; tempo: number | null; timeSignature: string | null; durationSeconds: number | null } {
  const defaults = (stored && typeof stored === "object" ? stored : {}) as { key?: unknown; tempo?: unknown; timeSignature?: unknown; durationSeconds?: unknown };
  const signature = defaults.timeSignature as { numerator?: unknown; denominator?: unknown } | null | undefined;
  return {
    key: typeof defaults.key === "string" && defaults.key ? defaults.key : null,
    tempo: typeof defaults.tempo === "number" ? defaults.tempo : null,
    timeSignature: signature && typeof signature.numerator === "number" && typeof signature.denominator === "number" ? `${signature.numerator}/${signature.denominator}` : null,
    durationSeconds: typeof defaults.durationSeconds === "number" ? defaults.durationSeconds : null,
  };
}

@Injectable()
export class SongbooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly songVersionsService: SongVersionsService,
    private readonly access: AccessPolicyService,
    private readonly storage: StorageService,
    private readonly sets: SetlistAccessService,
    private readonly ownership: SongOwnershipService,
    private readonly sectionImages: SectionImagesService,
    private readonly sung: SungService,
  ) {}

  /**
   * Songbook entries a search reads as a reference - "HY 42", "Hymns 42",
   * "42" (issue #48) - in songbooks the user can see, whose songs they can
   * see too: exactly that number, then numbers starting with it, then
   * containing it (issue #213), ranked by @oneverse/core's
   * rankSongbookHits() as offline search ranks them; `more` for Show more,
   * `addableTo` a set's id for the songs that can go in it.
   */
  async searchEntries(user: AuthenticatedUser, query: string, more = false, addableTo?: string) {
    const references = songbookReferences(query);
    if (references.length === 0) return [];
    // Only songs that can go in that set, for its Add songs (issue #328).
    const part = addableTo ? await this.sets.findEditablePart(user, addableTo) : null;
    const songsWhere = () => (part ? this.sets.pickableWhere(user, part) : this.access.songsVisibleTo(user));
    const [books, songs] = await Promise.all([this.access.songbooksVisibleTo(user), songsWhere()]);
    // The numbers asked for, and (from two digits) the ones containing their digits (issue #213).
    const exact = references.flatMap((reference) => [...new Set([reference.code, normalizeEntryCode(reference.code)])].map((code) => ({ entryCode: { equals: code, mode: "insensitive" as const } })));
    const partial = partialEntryDigits(query).map((digits) => ({ entryCode: { contains: digits } }));
    const rows = await this.prisma.client.songbookEntry.findMany({
      where: { AND: [{ songbook: books }, { songVersion: songs }, { OR: [...exact, ...partial] }] },
      select: {
        entryCode: true,
        songbook: { select: { id: true, name: true, abbreviation: true, ...SECTIONS_SELECT } },
        songVersion: { select: { id: true, title: true, workId: true } },
      },
      take: 2000,
    });
    const limits = more ? { exact: 50, prefix: 100, contains: 100 } : SONGBOOK_HIT_LIMITS;
    const hits = limitSongbookHits(rankSongbookHits(query, rows), limits);
    // How often the set's team or organisation sang each (issue #1077).
    const sung = part ? await this.sung.countsFor(this.sung.ownerOf(part.set), hits.map((row) => row.songVersion.workId)) : null;
    return hits.map((row) => ({
      songbookId: row.songbook.id,
      songbookName: row.songbook.name,
      abbreviation: row.songbook.abbreviation,
      entryCode: row.entryCode!,
      sectionLabel: computeSectionLabel(row.entryCode, sectionsOf(row.songbook)),
      songVersionId: row.songVersion.id,
      title: row.songVersion.title,
      match: row.match,
      ...(sung && { sung: sung(row.songVersion.workId) }),
    }));
  }

  async findVisibleToUser(user: AuthenticatedUser) {
    const [songbooks, accessOf, shares] = await Promise.all([
      this.prisma.client.songbook.findMany({
        where: await this.access.songbooksVisibleTo(user),
        orderBy: { name: "asc" },
        // How many songs, for the sidebar: not those in the bin, as its page.
        include: { sourceCatalog: { select: { sections: true } }, _count: { select: { entries: { where: { songVersion: { deletedAt: null } } } } } },
      }),
      this.accessChecker(user),
      // Theirs to leave, from its menu in the list (issue #942).
      this.prisma.client.songbookShare.findMany({ where: { userId: user.id }, select: { songbookId: true } }),
    ]);
    const sharedWithMe = new Set(shares.map((share) => share.songbookId));
    return songbooks.map(({ _count, sourceCatalog, ...songbook }) => ({ ...songbook, sections: sectionsOf({ ...songbook, sourceCatalog }), access: accessOf(songbook), sharedWithMe: sharedWithMe.has(songbook.id), songCount: _count.entries }));
  }

  /**
   * A catalogue's entries already songs in the songbooks the user can see
   * that were started from it (issue #210), matched by number; and those
   * songbooks, for "Start" on the rest.
   */
  async catalogLibrary(user: AuthenticatedUser, catalogId: string) {
    const [songbooks, accessOf] = await Promise.all([
      this.prisma.client.songbook.findMany({
        where: { AND: [await this.access.songbooksVisibleTo(user), { sourceCatalogId: catalogId }] },
        orderBy: { name: "asc" },
        select: { id: true, name: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
      }),
      this.accessChecker(user),
    ]);
    const withAccess = songbooks
      .map((songbook) => ({ id: songbook.id, name: songbook.name, access: accessOf(songbook) }))
      // The ones they may add to first: that's where Start makes the song.
      .sort((a, b) => Number(a.access === "view") - Number(b.access === "view"));
    if (songbooks.length === 0) return { songbooks: withAccess, songs: [] };
    const [entries, catalogEntries] = await Promise.all([
      this.prisma.client.songbookEntry.findMany({
        where: { songbookId: { in: songbooks.map((songbook) => songbook.id) }, entryCode: { not: null } },
        select: { entryCode: true, songbookId: true, songVersion: { select: { id: true, title: true } } },
      }),
      this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId }, select: { id: true, entryCode: true } }),
    ]);
    const idOf = new Map(catalogEntries.map((entry) => [entry.entryCode, entry.id]));
    const order = new Map(withAccess.map((songbook, index) => [songbook.id, index]));
    const songs = entries
      .filter((entry) => idOf.has(entry.entryCode!))
      .sort((a, b) => order.get(a.songbookId)! - order.get(b.songbookId)!)
      .map((entry) => ({
        catalogEntryId: idOf.get(entry.entryCode!)!,
        entryCode: entry.entryCode!,
        songbookId: entry.songbookId,
        songbookName: withAccess[order.get(entry.songbookId)!]!.name,
        songVersionId: entry.songVersion.id,
        title: entry.songVersion.title,
      }));
    return { songbooks: withAccess, songs };
  }

  /**
   * What the user may do with each songbook (issue #211): "own" it (change,
   * share and delete it - its owner, its team's admins), "edit" it (shared
   * to edit: its entries and details), or only "view" it.
   */
  private async accessChecker(user: AuthenticatedUser): Promise<(songbook: { id: string; ownerScope: string; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId?: string | null }) => "own" | "edit" | "view"> {
    const [owns, teamIds] = await Promise.all([this.access.editChecker(user), this.access.teamIds(user.id)]);
    const [shares, editors] = await Promise.all([
      this.prisma.client.songbookShare.findMany({
        where: { canEdit: true, OR: [{ userId: user.id }, ...(teamIds.length ? [{ teamId: { in: teamIds } }] : [])] },
        select: { songbookId: true },
      }),
      // An organisation's songbook a team they're an admin of edits (issue #620).
      this.prisma.client.songbookEditorTeam.findMany({ where: { team: { memberships: { some: { userId: user.id, role: "ADMIN" } } } }, select: { songbookId: true } }),
    ]);
    const editable = new Set([...shares, ...editors].map((row) => row.songbookId));
    return (songbook) => (owns(songbook) ? "own" : editable.has(songbook.id) ? "edit" : "view");
  }

  /** Throws unless the user owns the songbook (its owner, its team's admins): deleting and sharing it. */
  async assertOwns(user: AuthenticatedUser, songbookId: string) {
    const songbook = await this.prisma.client.songbook.findUnique({ where: { id: songbookId }, select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!songbook) throw new NotFoundException("Songbook not found");
    await this.access.assertCanEdit(user, songbook, "songbook");
  }


  async findOne(user: AuthenticatedUser, songbookId: string) {
    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      include: DETAIL_INCLUDE,
    });
    if (!songbook) throw new NotFoundException("Songbook not found");
    await this.assertVisible(user, songbook);

    // A songbook imported from a catalog (see docs/songbooks-and-catalog.md
    // §6) doesn't eagerly materialize every entry - a "pending" entry is a
    // catalog entry with no matching SongbookEntry yet, offered here so the
    // UI can let the owner "start" it on demand.
    let pendingEntries: { catalogEntryId: string; entryCode: string; title: string }[] = [];
    if (songbook.sourceCatalogId) {
      const materializedCodes = new Set(
        songbook.entries.map((entry) => entry.entryCode).filter((code): code is string => code !== null),
      );
      const catalogEntries = await this.prisma.client.songbookCatalogEntry.findMany({
        where: { catalogId: songbook.sourceCatalogId },
      });
      pendingEntries = catalogEntries
        .filter((entry) => !materializedCodes.has(entry.entryCode))
        .sort((a, b) => compareEntryCodes(a.entryCode, b.entryCode))
        .map((entry) => ({ catalogEntryId: entry.id, entryCode: entry.entryCode, title: entry.title }));
    }

    // A songbook with no sections of its own follows its catalogue's printed volumes
    // (issue #1069); one with its own is offered them when they differ (issue #55).
    const printed = sectionsOf({ sections: null, sourceCatalog: songbook.sourceCatalog });
    const own = sectionsOf({ sections: songbook.sections, sourceCatalog: null });
    const catalogSections = printed && own && !sameSections(printed, own) ? printed : null;
    const followsCatalogSections = !!printed && !own;

    // Shared with them themselves (not only through a team): theirs to leave (issue #211).
    const sharedWithMe = (await this.prisma.client.songbookShare.count({ where: { songbookId, userId: user.id } })) > 0;
    return { ...toDetail(songbook), pendingEntries, catalogSections, followsCatalogSections, access: (await this.accessChecker(user))(songbook), sharedWithMe };
  }

  /**
   * Its songs as the Library lists them (issue #440), in its order, with what
   * a songbook's list shows besides: key, tempo, time signature and length
   * (the chart's defaults, read in the database rather than the whole chart)
   * and whether the viewer starred it. Songs they can't see are left out.
   */
  async songs(user: AuthenticatedUser, songbookId: string) {
    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, entries: { where: { songVersion: { deletedAt: null } }, select: { songVersionId: true } } },
    });
    if (!songbook) throw new NotFoundException("Songbook not found");
    await this.assertVisible(user, songbook);
    const ids = [...new Set(songbook.entries.map((entry) => entry.songVersionId))];
    if (ids.length === 0) return { songs: [] };
    const [items, defaults, favorites] = await Promise.all([
      this.songVersionsService.listItems(user, ids),
      this.prisma.client.$queryRaw<{ id: string; defaults: unknown }[]>`SELECT id, "documentJson"->'defaults' AS defaults FROM "SongVersion" WHERE id = ANY(${ids})`,
      this.prisma.client.favoriteSong.findMany({ where: { userId: user.id, songVersionId: { in: ids } }, select: { songVersionId: true } }),
    ]);
    const byId = new Map(defaults.map((row) => [row.id, chartFacts(row.defaults)]));
    const starred = new Set(favorites.map((row) => row.songVersionId));
    return { songs: items.map((item) => ({ ...item, ...(byId.get(item.id) ?? chartFacts(null)), isFavorite: starred.has(item.id) })) };
  }

  /**
   * Its sheets a converter made (issue #1057): how many, how many have places
   * to check, and those songs, the most places first. "Nothing to check" says
   * nothing was flagged, not that a sheet is right.
   */
  async sheets(user: AuthenticatedUser, songbookId: string) {
    const entries = await this.prisma.client.songbookEntry.findMany({
      where: { songbookId, songVersion: { deletedAt: null } },
      select: {
        entryCode: true,
        songVersion: {
          select: {
            id: true,
            title: true,
            attachments: {
              // Another person's private file isn't said here.
              where: { sheetReport: { isNot: null }, OR: [{ visibility: { in: ["SONG", "SHARED"] } }, { uploadedByUserId: user.id }] },
              select: { id: true, filename: true, sheetReport: { select: { toCheck: true, checked: true } } },
            },
          },
        },
      },
    });
    const all = entries.flatMap(({ entryCode, songVersion }) =>
      songVersion.attachments.map((file) => ({ songVersionId: songVersion.id, entryCode, title: songVersion.title, attachmentId: file.id, filename: file.filename, places: file.sheetReport!.checked ? 0 : file.sheetReport!.toCheck })),
    );
    const songs = all.filter((sheet) => sheet.places > 0).sort((a, b) => b.places - a.places || compareEntryCodes(a.entryCode ?? "", b.entryCode ?? ""));
    return { sheets: all.length, toCheck: songs.length, songs };
  }

  private async assertVisible(
    user: AuthenticatedUser,
    songbook: { id: string; ownerScope: string; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId?: string | null },
  ): Promise<void> {
    if (!(await this.access.canSeeSongbook(user, songbook))) throw new ForbiddenException("Not visible to you");
  }

  async create(user: AuthenticatedUser, dto: CreateSongbookDto): Promise<Prisma.SongbookGetPayload<object>> {
    const owner = await this.resolveOwnership(user, { teamId: dto.teamId, global: dto.global, organizationId: dto.organizationId });
    return this.prisma.client.songbook.create({
      data: {
        name: dto.name,
        kind: dto.kind,
        abbreviation: dto.abbreviation,
        language: dto.language,
        publisher: dto.publisher,
        year: dto.year,
        ...owner,
      },
    });
  }

  /**
   * Same USER/TEAM/GLOBAL choice used by create() and by importFromCatalog()
   * - a songbook imported from a catalog is still owned like any other
   * songbook, it just starts out with pending entries instead of none.
   */
  private async resolveOwnership(
    user: AuthenticatedUser,
    opts: { teamId?: string; global?: boolean; organizationId?: string },
  ): Promise<SongVersionOwner> {
    if ([opts.teamId, opts.global, opts.organizationId].filter(Boolean).length > 1) throw new BadRequestException("Give one owner: teamId, global or organizationId");
    if (opts.organizationId) {
      // An organisation's songbook (issue #620): made by its admins.
      const role = (await this.access.organizationRoles(user.id)).get(opts.organizationId);
      if (role !== "ADMIN") throw new ForbiddenException("Only the organisation's admins make its songbooks");
      return { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: opts.organizationId };
    }
    if (opts.global) {
      if (!user.isGlobalAdmin) throw new ForbiddenException("Only global admins can create a global songbook");
      return { ownerScope: "GLOBAL", ownerUserId: null, ownerTeamId: null };
    }
    if (opts.teamId) {
      if (!(await this.access.teamRole(user.id, opts.teamId))) throw new ForbiddenException("Not a member of this team");
      await this.access.assertSongverseTeam(opts.teamId);
      return { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: opts.teamId };
    }
    return { ownerScope: "USER", ownerUserId: user.id, ownerTeamId: null };
  }

  /**
   * Creates a new songbook linked to a catalog (docs/songbooks-and-catalog.md
   * §6). Always NUMBERED, since a catalog's entries carry a real entryCode
   * matching the printed edition. No entries are created here - they're
   * materialized lazily via materializeEntry() as the owner works through
   * findOne()'s pendingEntries list.
   */
  async importFromCatalog(
    user: AuthenticatedUser,
    dto: ImportSongbookFromCatalogDto,
  ): Promise<Prisma.SongbookGetPayload<object>> {
    const catalog = await this.prisma.client.songbookCatalog.findUnique({ where: { id: dto.catalogId } });
    if (!catalog) throw new NotFoundException("Songbook catalog not found");
    const owner = await this.resolveOwnership(user, { teamId: dto.teamId, global: dto.global, organizationId: dto.organizationId });

    return this.prisma.client.songbook.create({
      data: {
        name: catalog.name,
        kind: "NUMBERED",
        abbreviation: catalog.abbreviation,
        language: catalog.language,
        publisher: catalog.publisher,
        // No sections of its own: it follows the catalogue's (issue #1069).
        sourceCatalogId: catalog.id,
        ...owner,
      },
    });
  }

  /**
   * Turns one pending catalog entry into a real, editable song: mints a
   * blank SongVersion under the songbook's own ownership and links it in
   * with the catalog entry's number. The user still has to add lyrics/
   * chords themselves - the catalog never carries copyrighted content.
   */
  async materializeEntry(songbookId: string, catalogEntryId: string) {
    const songbook = await this.prisma.client.songbook.findUnique({ where: { id: songbookId }, include: { sourceCatalog: { select: { sections: true } } } });
    if (!songbook) throw new NotFoundException("Songbook not found");
    if (!songbook.sourceCatalogId) {
      throw new BadRequestException("This songbook was not imported from a catalog");
    }

    const catalogEntry = await this.prisma.client.songbookCatalogEntry.findUnique({
      where: { id: catalogEntryId },
    });
    if (!catalogEntry || catalogEntry.catalogId !== songbook.sourceCatalogId) {
      throw new NotFoundException("Catalog entry not found in this songbook's catalog");
    }

    const existing = await this.prisma.client.songbookEntry.findUnique({
      where: { songbookId_entryCode: { songbookId, entryCode: catalogEntry.entryCode } },
    });
    if (existing) throw new ConflictException("This catalog entry has already been imported");

    const owner = { ownerScope: songbook.ownerScope, ownerUserId: songbook.ownerUserId, ownerTeamId: songbook.ownerTeamId, ownerOrganizationId: songbook.ownerOrganizationId };
    const version = await this.songVersionsService.createFromCatalogEntry(
      owner,
      catalogEntry,
      songbook.language ?? catalogEntry.originalLanguage ?? "en",
      await this.findOriginalSong(owner, catalogEntry),
    );

    const entry = await this.prisma.client.songbookEntry.create({
      data: { songbookId, songVersionId: version.id, entryCode: catalogEntry.entryCode },
    });

    return {
      id: entry.id,
      songVersionId: entry.songVersionId,
      entryCode: entry.entryCode,
      songVersionTitle: version.title,
      sectionLabel: computeSectionLabel(entry.entryCode, sectionsOf(songbook)),
    };
  }

  /**
   * Every entry code bulk upload (docs/songbooks-and-catalog.md §7) can
   * match a filename against: real entries already in the songbook, plus
   * (for a catalog-imported songbook) codes still pending materialization.
   * A pending code is included because uploading content for it is itself
   * the "start" - no separate step needed to reconcile a lazy stub with
   * bulk content.
   */
  async entryCodesFor(songbookId: string): Promise<string[]> {
    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      select: { sourceCatalogId: true },
    });
    if (!songbook) throw new NotFoundException("Songbook not found");

    const existingEntries = await this.prisma.client.songbookEntry.findMany({
      where: { songbookId, entryCode: { not: null } },
      select: { entryCode: true },
    });
    const codes = new Set(existingEntries.map((entry) => entry.entryCode!));

    if (songbook.sourceCatalogId) {
      const catalogEntries = await this.prisma.client.songbookCatalogEntry.findMany({
        where: { catalogId: songbook.sourceCatalogId },
        select: { entryCode: true },
      });
      for (const entry of catalogEntries) codes.add(entry.entryCode);
    }
    return [...codes];
  }

  /**
   * Resolves an entry code to the SongVersion content should be attached
   * to, materializing a pending catalog entry on demand exactly like
   * materializeEntry() does interactively. Returns null when there's no
   * entry - existing or catalog-backed - for that code, so the caller
   * (the bulk upload processor) can skip it rather than guess.
   */
  async ensureEntryForCode(songbookId: string, entryCode: string): Promise<{ songVersionId: string } | null> {
    const songbook = await this.prisma.client.songbook.findUnique({ where: { id: songbookId } });
    if (!songbook) return null;

    const existing = await this.prisma.client.songbookEntry.findUnique({
      where: { songbookId_entryCode: { songbookId, entryCode } },
    });
    if (existing) return { songVersionId: existing.songVersionId };
    if (!songbook.sourceCatalogId) return null;

    const catalogEntry = await this.prisma.client.songbookCatalogEntry.findUnique({
      where: { catalogId_entryCode: { catalogId: songbook.sourceCatalogId, entryCode } },
    });
    if (!catalogEntry) return null;

    const owner = { ownerScope: songbook.ownerScope, ownerUserId: songbook.ownerUserId, ownerTeamId: songbook.ownerTeamId, ownerOrganizationId: songbook.ownerOrganizationId };
    const version = await this.songVersionsService.createFromCatalogEntry(
      owner,
      catalogEntry,
      songbook.language ?? catalogEntry.originalLanguage ?? "en",
      await this.findOriginalSong(owner, catalogEntry),
    );
    const created = await this.prisma.client.songbookEntry.create({
      data: { songbookId, songVersionId: version.id, entryCode },
    });
    return { songVersionId: created.songVersionId };
  }

  /**
   * The song a catalogue entry's "Original song" ("JEM 245", or "245" in
   * the same catalogue) has become in one of the same owner's songbooks
   * imported from that catalogue - so a translation can join its Work.
   * Null when that entry hasn't become a song there (yet).
   */
  private async findOriginalSong(
    owner: SongVersionOwner,
    entry: { catalogId: string; originalSong: string | null },
  ): Promise<{ id: string; workId: string } | null> {
    const reference = entry.originalSong ? parseOriginalSongReference(entry.originalSong) : null;
    if (!reference) return null;
    const catalog = reference.abbreviation
      ? await this.prisma.client.songbookCatalog.findFirst({
          where: { abbreviation: { equals: reference.abbreviation, mode: "insensitive" } },
          select: { id: true },
        })
      : { id: entry.catalogId };
    if (!catalog) return null;
    const found = await this.prisma.client.songbookEntry.findFirst({
      where: {
        entryCode: reference.entryCode,
        songbook: { sourceCatalogId: catalog.id, ownerScope: owner.ownerScope, ownerUserId: owner.ownerUserId, ownerTeamId: owner.ownerTeamId, ownerOrganizationId: owner.ownerOrganizationId ?? null },
      },
      select: { songVersion: { select: { id: true, workId: true } } },
      orderBy: { createdAt: "asc" },
    });
    return found?.songVersion ?? null;
  }

  async update(songbookId: string, dto: UpdateSongbookDto): Promise<Prisma.SongbookGetPayload<object>> {
    if (dto.sections === undefined) return this.prisma.client.songbook.update({ where: { id: songbookId }, data: { ...dto, sections: undefined } });
    let given: SongbookSection[];
    try {
      given = validateSongbookSections(dto.sections);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : String(error));
    }
    const songbook = await this.prisma.client.songbook.findUnique({ where: { id: songbookId }, select: { ...SECTIONS_SELECT, sourceCatalogId: true } });
    if (!songbook) throw new NotFoundException("Songbook not found");
    // None, or the catalogue's as they are: none of its own, so it goes on following them (issue #1069).
    const own = sameSections(given, sectionsOf({ sections: null, sourceCatalog: songbook.sourceCatalog })) ? [] : given;
    const saved = await this.prisma.client.$transaction(async (tx) => {
      await this.sectionImages.claim(tx, { songbookId }, own, songbook.sourceCatalogId);
      return tx.songbook.update({
        where: { id: songbookId },
        data: { ...dto, sections: own.length > 0 ? (own as unknown as Prisma.InputJsonValue) : Prisma.JsonNull },
      });
    });
    await this.sectionImages.prune({ songbookId }, own);
    return saved;
  }

  async remove(songbookId: string): Promise<void> {
    const { avatarStorageKey, sectionImages } = await this.prisma.client.songbook.delete({ where: { id: songbookId }, select: { avatarStorageKey: true, sectionImages: { select: { storageKey: true } } } });
    await this.storage.deleteUnreferenced([...(avatarStorageKey ? [avatarStorageKey] : []), ...sectionImages.map((image) => image.storageKey)]);
  }

  async addEntry(user: AuthenticatedUser, songbookId: string, dto: AddSongbookEntryDto) {
    // Only a song the user can see: a songbook shared with others opens its songs to them (issue #211).
    await this.access.assertCanSeeSong(user, dto.songVersionId);
    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      select: { kind: true, ...SECTIONS_SELECT, ownerTeamId: true, ownerOrganizationId: true },
    });
    if (!songbook) throw new NotFoundException("Songbook not found");
    if (songbook.ownerTeamId) await this.forTeam(user, songbook.ownerTeamId, dto.songVersionId, dto.teamAccess);
    else if (dto.teamAccess) throw new BadRequestException("teamAccess is only for one of your personal songs in a team's songbook");
    if (songbook.ownerOrganizationId) await this.forOrganization(user, songbook.ownerOrganizationId, dto.songVersionId, dto.organizationAccess);
    else if (dto.organizationAccess) throw new BadRequestException("organizationAccess is only for an organisation's songbook");
    if (songbook.kind === "NUMBERED" && !dto.entryCode) {
      throw new BadRequestException("entryCode is required for a NUMBERED songbook");
    }
    // Stored without a plain number's leading zeros (issue #55).
    const entryCode = songbook.kind === "NUMBERED" ? normalizeEntryCode(dto.entryCode!) : null;

    const songVersion = await this.prisma.client.songVersion.findUnique({
      where: { id: dto.songVersionId },
      select: { id: true, title: true },
    });
    if (!songVersion) throw new NotFoundException("Song version not found");

    const entry = await this.prisma.client.songbookEntry
      .create({
        data: { songbookId, songVersionId: dto.songVersionId, entryCode },
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new ConflictException("This song is already in this songbook, or its number is already taken");
        }
        throw error;
      });
    return {
      id: entry.id,
      songVersionId: entry.songVersionId,
      entryCode: entry.entryCode,
      songVersionTitle: songVersion.title,
      sectionLabel: computeSectionLabel(entry.entryCode, sectionsOf(songbook)),
    };
  }

  /**
   * A team's songbook takes only songs everyone in the team can open, as a
   * team's set does (issue #340): the team's, approved catalogue songs, and
   * those shared with it. One of the user's own personal songs is shared
   * with the team or moved to it, as `teamAccess` says; without it, refused
   * with SONG_NOT_SHARED so the app can ask.
   */
  private async forTeam(user: AuthenticatedUser, teamId: string, songVersionId: string, teamAccess: "share" | "move" | undefined): Promise<void> {
    const teamSees = await this.sets.addableWhere({ id: "", ownerUserId: null, ownerTeamId: teamId, ownerOrganizationId: null });
    if ((await this.prisma.client.songVersion.count({ where: { AND: [{ id: songVersionId }, teamSees] } })) > 0) {
      if (teamAccess) throw new BadRequestException("teamAccess is only for one of your personal songs in a team's songbook");
      return;
    }
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { ownerScope: true, ownerUserId: true } });
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { id: true, name: true } });
    const teamName = team?.name ?? "the team";
    if (song?.ownerScope !== "USER" || song.ownerUserId !== user.id) throw new BadRequestException(`Only songs everyone in ${teamName} can open go in its songbook`);
    if (!teamAccess) throw new ConflictException({ code: "SONG_NOT_SHARED", message: `Share this song with ${teamName} to add it to the team's songbook`, team });
    if (teamAccess === "share") await this.ownership.shareWithTeam(user, songVersionId, teamId, false);
    else await this.ownership.move(user, songVersionId, teamId);
  }

  /**
   * An organisation's songbook (issue #620) opens its songs to everyone in
   * the organisation, so it takes, as they are, only songs they can all open
   * already: the organisation's own, approved catalogue songs, and those
   * shared with it. A song the user can change is listed there
   * (`organizationAccess: "list"`, it stays theirs or their team's) or given
   * to the organisation ("give"); without it, refused with
   * SONG_NOT_IN_ORGANIZATION so the app can ask. Anyone else's song is refused.
   */
  private async forOrganization(user: AuthenticatedUser, organizationId: string, songVersionId: string, organizationAccess: "list" | "give" | undefined): Promise<void> {
    const song = await this.prisma.client.songVersion.findUnique({
      where: { id: songVersionId },
      select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, publicationState: true, accessGrants: { where: { grantedToOrganizationId: organizationId }, select: { id: true } } },
    });
    if (!song) throw new NotFoundException("Song version not found");
    const organization = await this.prisma.client.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
    const name = organization?.name ?? "the organisation";
    const open = (song.ownerScope === "GLOBAL" && song.publicationState === "APPROVED") || song.ownerOrganizationId === organizationId || song.accessGrants.length > 0;
    if (open && !(organizationAccess === "give" && song.ownerScope !== "GLOBAL" && song.ownerOrganizationId !== organizationId)) return;
    if (song.ownerScope === "GLOBAL" || song.ownerScope === "ORGANIZATION" || !(await this.access.canEdit(user, song))) throw new BadRequestException(`Only songs everyone in ${name} can open, or songs you can change, go in its songbook`);
    if (!organizationAccess) throw new ConflictException({ code: "SONG_NOT_IN_ORGANIZATION", message: `List this song in ${name}'s songbook, or give it to ${name}`, organization });
    if (organizationAccess === "give") await this.prisma.client.$transaction((tx) => this.ownership.handOverToOrganization(tx, [songVersionId], organizationId));
  }

  /** The teams that edit an organisation's songbook (issue #620), for its admins: Songverse teams of the organisation. */
  async setEditorTeams(user: AuthenticatedUser, songbookId: string, teamIds: string[]) {
    const songbook = await this.prisma.client.songbook.findUnique({ where: { id: songbookId }, select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!songbook) throw new NotFoundException("Songbook not found");
    if (!songbook.ownerOrganizationId) throw new BadRequestException("Only an organisation's songbook has editing teams: share it to edit instead");
    await this.access.assertCanEdit(user, songbook, "songbook");
    const ids = [...new Set(teamIds)];
    const teams = await this.prisma.client.team.findMany({ where: { id: { in: ids }, organizationId: songbook.ownerOrganizationId, usesSongverse: true }, select: { id: true } });
    if (teams.length !== ids.length) throw new BadRequestException(["teamIds must be teams of the songbook's organisation that use Songverse"]);
    await this.prisma.client.$transaction([
      this.prisma.client.songbookEditorTeam.deleteMany({ where: { songbookId, teamId: { notIn: ids } } }),
      this.prisma.client.songbookEditorTeam.createMany({ data: ids.map((teamId) => ({ songbookId, teamId })), skipDuplicates: true }),
    ]);
    return this.findOne(user, songbookId);
  }

  async removeEntry(songbookId: string, entryId: string): Promise<void> {
    const entry = await this.prisma.client.songbookEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.songbookId !== songbookId) throw new NotFoundException("Entry not found");
    await this.prisma.client.songbookEntry.delete({ where: { id: entryId } });
  }
}
