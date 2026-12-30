import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  CATALOG_ENTRY_FIELD_KEYS,
  compareEntryCodes,
  parseCatalogFile,
  parseOriginalSongReference,
  serializeCatalogCsv,
  serializeCatalogJson,
  slugify,
  validateCatalogEntryPatch,
  validateSongbookSections,
  type CatalogEntryData,
  type CatalogEntryFieldKey,
  type CatalogEntryPatch,
  type CatalogFileProblem,
  type SongbookSection,
} from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";
import type { CatalogEntryInputDto } from "./dto/catalog-entry-input.dto.js";
import type { CreateCatalogDto } from "./dto/create-catalog.dto.js";
import type { UpdateCatalogDto } from "./dto/update-catalog.dto.js";
import { addEntryTagsToSongs } from "./catalog-tags.js";
import { applyEntryChangesToSongs } from "./catalog-songs.js";
import { SectionImagesService } from "../section-images/section-images.service.js";
import { StorageService } from "../storage/storage.service.js";
import { SongHistoryService } from "../song-versions/song-history.service.js";

type EntryRow = Prisma.SongbookCatalogEntryGetPayload<object>;

export interface CatalogEntryOriginal {
  catalogId: string;
  catalogName: string;
  catalogAbbreviation: string | null;
  entryId: string;
  entryCode: string;
  title: string;
}

export type CatalogEntryResponse = { id: string } & CatalogEntryData & { original: CatalogEntryOriginal | null; translations?: CatalogEntryOriginal[] };

export interface CatalogChange {
  entryCode: string;
  kind: "create" | "update" | "delete";
  fields: CatalogEntryFieldKey[];
}

export interface ImportCatalogResult {
  format: "csv" | "json";
  dryRun: boolean;
  /** False when nothing was saved: a dry run, or replace mode with problems in the file. */
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  deleted: number;
  problems: CatalogFileProblem[];
  unknownColumns: string[];
  /** The first CHANGE_LIST_LIMIT changes, for the preview. */
  changes: CatalogChange[];
  /** Songs already started from the entries that took a corrected fact (issue #1039); 0 in a dry run. */
  songsUpdated: number;
}

const CHANGE_LIST_LIMIT = 500;
const BULK_TRANSACTION = { timeout: 120_000, maxWait: 10_000 };

/**
 * Songbook catalogues: the facts (numbers, titles, credits...) about the
 * songs of published songbooks, read by everyone signed in and edited by
 * global admins. Import and export use the file format in
 * @oneverse/core's songbook-catalog-format (docs/songbook-catalog-format.md).
 */
@Injectable()
export class SongbookCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly history: SongHistoryService,
    private readonly sectionImages: SectionImagesService,
    private readonly storage: StorageService,
  ) {}

  findAll() {
    return this.prisma.client.songbookCatalog.findMany({ orderBy: { name: "asc" } });
  }

  async findOne(catalogId: string) {
    const catalog = await this.prisma.client.songbookCatalog.findUnique({ where: { id: catalogId } });
    if (!catalog) throw new NotFoundException("Songbook catalog not found");
    const entries = await this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId } });
    const translations = await this.translationsOf(catalog, entries);
    const responses = await this.toResponses(catalogId, sortEntries(entries));
    return { ...catalog, entries: responses.map((entry) => ({ ...entry, translations: translations.get(entry.entryCode) ?? [] })) };
  }

  /**
   * The entries, in any catalogue, whose "Original song" is one of this
   * catalogue's (issue #210), by the number they point to: "JEM 245" from
   * another catalogue, or just "245" from this one.
   */
  private async translationsOf(catalog: { id: string; abbreviation: string | null }, entries: EntryRow[]): Promise<Map<string, CatalogEntryOriginal[]>> {
    const codes = new Set(entries.map((entry) => entry.entryCode));
    const candidates = await this.prisma.client.songbookCatalogEntry.findMany({
      where: { originalSong: { not: null }, ...(catalog.abbreviation ? {} : { catalogId: catalog.id }) },
      select: { id: true, entryCode: true, title: true, originalSong: true, catalog: { select: { id: true, name: true, abbreviation: true } } },
    });
    const byCode = new Map<string, CatalogEntryOriginal[]>();
    for (const candidate of candidates) {
      const reference = parseOriginalSongReference(candidate.originalSong!);
      if (!reference || !codes.has(reference.entryCode)) continue;
      const here = reference.abbreviation
        ? reference.abbreviation.toLowerCase() === catalog.abbreviation?.toLowerCase()
        : candidate.catalog.id === catalog.id;
      if (!here || (candidate.catalog.id === catalog.id && candidate.entryCode === reference.entryCode)) continue;
      const list = byCode.get(reference.entryCode) ?? [];
      list.push({
        catalogId: candidate.catalog.id,
        catalogName: candidate.catalog.name,
        catalogAbbreviation: candidate.catalog.abbreviation,
        entryId: candidate.id,
        entryCode: candidate.entryCode,
        title: candidate.title,
      });
      byCode.set(reference.entryCode, list);
    }
    return byCode;
  }

  create(dto: CreateCatalogDto) {
    return this.prisma.client.songbookCatalog.create({ data: dto });
  }

  async update(catalogId: string, dto: UpdateCatalogDto) {
    await this.ensureExists(catalogId);
    const { sections, ...rest } = dto;
    if (sections === undefined) return this.prisma.client.songbookCatalog.update({ where: { id: catalogId }, data: rest });
    const given = validSections(sections);
    const saved = await this.prisma.client.$transaction(async (tx) => {
      await this.sectionImages.claim(tx, { catalogId }, given);
      return tx.songbookCatalog.update({ where: { id: catalogId }, data: { ...rest, sections: storedSections(given) } });
    });
    await this.sectionImages.prune({ catalogId }, given);
    return saved;
  }

  async remove(catalogId: string): Promise<void> {
    const catalog = await this.prisma.client.songbookCatalog.findUnique({ where: { id: catalogId }, select: { sections: true, sectionImages: { select: { storageKey: true } } } });
    if (!catalog) throw new NotFoundException("Songbook catalog not found");
    await this.prisma.client.$transaction(async (tx) => {
      // The songbooks following its volumes keep them (issue #1069).
      if (catalog.sections) {
        const followers = await tx.songbook.findMany({ where: { sourceCatalogId: catalogId, sections: { equals: Prisma.AnyNull } }, select: { id: true } });
        await tx.songbook.updateMany({ where: { id: { in: followers.map((songbook) => songbook.id) } }, data: { sections: catalog.sections } });
        await tx.sectionImage.createMany({ data: followers.flatMap(({ id }) => catalog.sectionImages.map(({ storageKey }) => ({ songbookId: id, storageKey }))), skipDuplicates: true });
      }
      await tx.songbookCatalog.delete({ where: { id: catalogId } });
    });
    await this.storage.deleteUnreferenced(catalog.sectionImages.map((image) => image.storageKey));
  }

  async addEntry(catalogId: string, dto: CatalogEntryInputDto): Promise<CatalogEntryResponse> {
    await this.ensureExists(catalogId);
    const data = validated(dto);
    if (!data.entryCode || !data.title) throw new BadRequestException("Number and Title are required");
    const existing = await this.prisma.client.songbookCatalogEntry.findUnique({
      where: { catalogId_entryCode: { catalogId, entryCode: data.entryCode } },
      select: { id: true },
    });
    if (existing) throw new ConflictException(`There's already an entry numbered ${data.entryCode}`);
    const entry = await this.prisma.client.songbookCatalogEntry.create({ data: { ...data, entryCode: data.entryCode, title: data.title, catalogId } });
    return (await this.toResponses(catalogId, [entry]))[0]!;
  }

  /** Changes just the fields given (as edited in the table). */
  async updateEntry(catalogId: string, entryId: string, dto: CatalogEntryInputDto, userId: string | null): Promise<CatalogEntryResponse & { songsUpdated: number }> {
    const { entry, songsUpdated } = await this.changeEntry(catalogId, entryId, validated(dto), userId);
    return { ...entry, songsUpdated };
  }

  /**
   * Changes an entry's fields, and adds the tags it gains to the songs
   * already started from it (addEntryTagsToSongs) and its corrected facts
   * to those that still had the old ones (applyEntryChangesToSongs, issue
   * #1039, in their history by `userId`); also for AI apps
   * (update_catalog_entries), with how many songs gained a tag or changed.
   */
  async changeEntry(
    catalogId: string,
    entryId: string,
    data: CatalogEntryPatch,
    userId: string | null,
  ): Promise<{ entry: CatalogEntryResponse; songsTagged: number; songsUpdated: number }> {
    const current = await this.findEntry(catalogId, entryId);
    try {
      const { entry, songsTagged, songsUpdated } = await this.prisma.client.$transaction(async (tx) => {
        const entry = await tx.songbookCatalogEntry.update({ where: { id: entryId }, data });
        const songsTagged = data.tags ? await addEntryTagsToSongs(tx, catalogId, [{ entryCode: entry.entryCode, before: current.tags, after: entry.tags }]) : 0;
        // Songs are found by the number they had (a renumbered entry is still theirs).
        const songsUpdated = await applyEntryChangesToSongs(tx, this.history, catalogId, [{ entryCode: current.entryCode, before: current, after: entry }], userId);
        return { entry, songsTagged, songsUpdated };
      }, BULK_TRANSACTION);
      return { entry: (await this.toResponses(catalogId, [entry]))[0]!, songsTagged, songsUpdated };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException(`There's already an entry numbered ${data.entryCode}`);
      }
      throw error;
    }
  }

  /** The entries of a catalogue, by number, with their ids: for AI apps. */
  async entriesOf(catalogId: string) {
    await this.ensureExists(catalogId);
    return sortEntries(await this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId } }));
  }

  async removeEntry(catalogId: string, entryId: string): Promise<void> {
    await this.findEntry(catalogId, entryId);
    await this.prisma.client.songbookCatalogEntry.delete({ where: { id: entryId } });
  }

  /**
   * Imports a CSV or JSON file into a catalogue: matches rows to entries
   * by number, adds new ones and updates changed ones ("merge"), and in
   * "replace" mode also removes entries not in the file. Rows with
   * problems are skipped and reported; replace mode saves nothing while
   * there are any, since a skipped row's entry would otherwise be removed.
   * `dryRun` only reports.
   */
  async importEntries(
    catalogId: string,
    input: { content: string; filename?: string; mode?: "merge" | "replace"; dryRun?: boolean },
    userId: string | null = null,
  ): Promise<ImportCatalogResult> {
    await this.ensureExists(catalogId);
    const file = parseCatalogFile(input.content, input.filename);
    const mode = input.mode ?? "merge";
    const problems = [...file.problems];

    // Later rows with an already-seen number are problems, not silent overwrites.
    const seen = new Map<string, number>();
    const rows = file.rows.filter(({ row, data }) => {
      const first = seen.get(data.entryCode!);
      if (first !== undefined) {
        problems.push({ row, message: `Number ${data.entryCode} is already used on row ${first}` });
        return false;
      }
      seen.set(data.entryCode!, row);
      return true;
    });

    const existing = new Map(
      (await this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId } })).map((entry) => [entry.entryCode, entry]),
    );
    const creates: { row: number; data: CatalogEntryPatch }[] = [];
    const updates: { id: string; entryCode: string; data: CatalogEntryPatch; fields: CatalogEntryFieldKey[] }[] = [];
    let unchanged = 0;
    for (const { row, data } of rows) {
      const current = existing.get(data.entryCode!);
      if (!current) {
        if (!data.title) problems.push({ row, message: `Number ${data.entryCode} is new, so it needs a Title` });
        else creates.push({ row, data });
        continue;
      }
      const fields = changedFields(current, data);
      if (fields.length === 0) unchanged++;
      else updates.push({ id: current.id, entryCode: current.entryCode, data: pick(data, fields), fields });
    }
    const deletes = mode === "replace" ? [...existing.values()].filter((entry) => !seen.has(entry.entryCode)) : [];
    problems.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));

    const fileIsUnusable = file.problems.some((problem) => problem.row === null) && file.rows.length === 0;
    const apply = !input.dryRun && !fileIsUnusable && !(mode === "replace" && problems.length > 0);
    let songsUpdated = 0;
    if (apply) {
      await this.prisma.client.$transaction(async (tx) => {
        if (creates.length > 0) {
          await tx.songbookCatalogEntry.createMany({
            data: creates.map(({ data }) => ({ ...data, entryCode: data.entryCode!, title: data.title!, catalogId })),
          });
        }
        for (const update of updates) {
          await tx.songbookCatalogEntry.update({ where: { id: update.id }, data: update.data });
        }
        await addEntryTagsToSongs(
          tx,
          catalogId,
          updates
            .filter((update) => update.fields.includes("tags"))
            .map((update) => ({ entryCode: update.entryCode, before: existing.get(update.entryCode)!.tags, after: update.data.tags ?? [] })),
        );
        // Corrected facts reach the songs started from those entries (issue #1039).
        songsUpdated = await applyEntryChangesToSongs(
          tx,
          this.history,
          catalogId,
          updates.map((update) => {
            const before = existing.get(update.entryCode)!;
            return { entryCode: update.entryCode, before, after: { ...before, ...update.data } };
          }),
          userId,
        );
        if (deletes.length > 0) {
          await tx.songbookCatalogEntry.deleteMany({ where: { id: { in: deletes.map((entry) => entry.id) } } });
        }
      }, BULK_TRANSACTION);
    }

    const changes: CatalogChange[] = [
      ...creates.map(({ data }) => ({ entryCode: data.entryCode!, kind: "create" as const, fields: [] })),
      ...updates.map(({ entryCode, fields }) => ({ entryCode, kind: "update" as const, fields })),
      ...deletes.map((entry) => ({ entryCode: entry.entryCode, kind: "delete" as const, fields: [] })),
    ].sort((a, b) => compareEntryCodes(a.entryCode, b.entryCode));

    return {
      format: file.format,
      dryRun: !!input.dryRun,
      applied: apply,
      created: creates.length,
      updated: updates.length,
      unchanged,
      deleted: deletes.length,
      problems,
      unknownColumns: file.unknownColumns,
      changes: changes.slice(0, CHANGE_LIST_LIMIT),
      songsUpdated,
    };
  }

  /** A new catalogue, details and entries, from a JSON file (CSV has nowhere to carry the name). */
  async createFromFile(input: { content: string; filename?: string }) {
    const file = parseCatalogFile(input.content, input.filename);
    if (file.format !== "json") {
      throw new BadRequestException("A CSV file only holds entries. Create the catalogue first, then import the CSV into it.");
    }
    const fatal = file.problems.find((problem) => problem.row === null);
    if (fatal) throw new BadRequestException(fatal.message);
    if (!file.details?.name) throw new BadRequestException('The file has no catalogue name ("catalog": { "name": ... })');
    const { name, sections, ...details } = file.details;
    const catalog = await this.prisma.client.songbookCatalog.create({
      data: { name, ...details, ...(sections && { sections: storedSections(validSections(sections)) }) },
    });
    const result = await this.importEntries(catalog.id, { content: input.content, filename: input.filename });
    return { catalog, import: result };
  }

  async export(catalogId: string, format: "csv" | "json"): Promise<{ filename: string; contentType: string; body: string }> {
    const catalog = await this.prisma.client.songbookCatalog.findUnique({ where: { id: catalogId } });
    if (!catalog) throw new NotFoundException("Songbook catalog not found");
    const entries = sortEntries(await this.prisma.client.songbookCatalogEntry.findMany({ where: { catalogId } })).map(toData);
    const base = slugify(catalog.abbreviation || catalog.name) || "catalog";
    if (format === "csv") {
      return { filename: `${base}.csv`, contentType: "text/csv; charset=utf-8", body: serializeCatalogCsv(entries) };
    }
    const { name, abbreviation, publisher, isbn, description, officialUrl, language } = catalog;
    const sections = (catalog.sections as SongbookSection[] | null) ?? null;
    return {
      filename: `${base}.json`,
      contentType: "application/json; charset=utf-8",
      body: serializeCatalogJson({ name, abbreviation, publisher, isbn, description, officialUrl, language, sections }, entries),
    };
  }

  /** Adds `original`: the entry each originalSong ("JEM 245", or "245" in this catalogue) points to, if it exists. */
  private async toResponses(catalogId: string, entries: EntryRow[]): Promise<CatalogEntryResponse[]> {
    const references = new Map<string, { abbreviation: string | null; entryCode: string }>();
    for (const entry of entries) {
      const reference = entry.originalSong ? parseOriginalSongReference(entry.originalSong) : null;
      if (reference) references.set(entry.id, reference);
    }
    const originals = new Map<string, CatalogEntryOriginal>();
    if (references.size > 0) {
      const abbreviations = [...new Set([...references.values()].map((r) => r.abbreviation).filter((a): a is string => !!a))];
      const catalogs = await this.prisma.client.songbookCatalog.findMany({
        where: {
          OR: [{ id: catalogId }, ...abbreviations.map((abbreviation) => ({ abbreviation: { equals: abbreviation, mode: "insensitive" as const } }))],
        },
        select: { id: true, name: true, abbreviation: true },
      });
      const catalogFor = (abbreviation: string | null) =>
        abbreviation ? catalogs.find((c) => c.abbreviation?.toLowerCase() === abbreviation.toLowerCase()) : catalogs.find((c) => c.id === catalogId);
      const targets = [...references.values()]
        .map((reference) => ({ catalog: catalogFor(reference.abbreviation), entryCode: reference.entryCode }))
        .filter((target): target is { catalog: (typeof catalogs)[number]; entryCode: string } => !!target.catalog);
      const found =
        targets.length === 0
          ? []
          : await this.prisma.client.songbookCatalogEntry.findMany({
              where: { OR: targets.map((target) => ({ catalogId: target.catalog.id, entryCode: target.entryCode })) },
              select: { id: true, catalogId: true, entryCode: true, title: true },
            });
      for (const [entryId, reference] of references) {
        const catalog = catalogFor(reference.abbreviation);
        const match = catalog && found.find((f) => f.catalogId === catalog.id && f.entryCode === reference.entryCode);
        if (catalog && match && match.id !== entryId) {
          originals.set(entryId, {
            catalogId: catalog.id,
            catalogName: catalog.name,
            catalogAbbreviation: catalog.abbreviation,
            entryId: match.id,
            entryCode: match.entryCode,
            title: match.title,
          });
        }
      }
    }
    return entries.map((entry) => ({ id: entry.id, ...toData(entry), original: originals.get(entry.id) ?? null }));
  }

  private async findEntry(catalogId: string, entryId: string): Promise<EntryRow> {
    const entry = await this.prisma.client.songbookCatalogEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.catalogId !== catalogId) throw new NotFoundException("Catalog entry not found");
    return entry;
  }

  private async ensureExists(catalogId: string): Promise<void> {
    const exists = await this.prisma.client.songbookCatalog.findUnique({ where: { id: catalogId }, select: { id: true } });
    if (!exists) throw new NotFoundException("Songbook catalog not found");
  }
}

function validated(dto: CatalogEntryInputDto): CatalogEntryPatch {
  const { data, problems } = validateCatalogEntryPatch(dto as Record<string, unknown>);
  if (problems.length > 0) throw new BadRequestException(problems.join("; "));
  return data;
}

function toData(entry: EntryRow): CatalogEntryData {
  return Object.fromEntries(CATALOG_ENTRY_FIELD_KEYS.map((key) => [key, entry[key]])) as unknown as CatalogEntryData;
}

function sortEntries(entries: EntryRow[]): EntryRow[] {
  return [...entries].sort((a, b) => compareEntryCodes(a.entryCode, b.entryCode));
}

function changedFields(current: EntryRow, data: CatalogEntryPatch): CatalogEntryFieldKey[] {
  return (Object.keys(data) as CatalogEntryFieldKey[]).filter((key) => {
    const next = data[key];
    const now = current[key];
    if (Array.isArray(next) && Array.isArray(now)) return next.join("\u0000") !== now.join("\u0000");
    return next !== now;
  });
}

function pick(data: CatalogEntryPatch, fields: CatalogEntryFieldKey[]): CatalogEntryPatch {
  return Object.fromEntries(fields.map((key) => [key, data[key]])) as CatalogEntryPatch;
}

/** Printed volumes as stored, or a 400 saying what's wrong with them (overlapping ranges, say). */
function storedSections(sections: SongbookSection[]): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  return sections.length > 0 ? (sections as unknown as Prisma.InputJsonValue) : Prisma.JsonNull;
}

function validSections(sections: unknown): SongbookSection[] {
  if (sections === null) return [];
  try {
    return validateSongbookSections(sections);
  } catch (error) {
    throw new BadRequestException(error instanceof Error ? error.message : String(error));
  }
}
