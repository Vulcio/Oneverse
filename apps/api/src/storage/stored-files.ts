import { Prisma } from "@oneverse/db";

/**
 * Every kind of stored file (issue #780): the columns that name an object in
 * storage, and what each kind means for clean-up, backups and storage limits.
 * The one list for all three - `stored-files.spec.ts` fails when the database
 * has a storage key that isn't here.
 */
export interface StoredFileKind {
  /** The table, and its columns that hold an object's key. */
  table: string;
  keys: string[];
  /** Only its rows whose object is in the server's own storage. */
  onServer?: string;
  /** Why the server's backup leaves it out. */
  notBackedUp?: string;
  /** What it counts against, or why it doesn't. */
  counts: CountedFiles[] | string;
}

/** A kind's files as they count: against a team's pool when what they're on is a team's, else against a person. In SQL, `f` the file's row, `p` what it's on. */
interface CountedFiles {
  join: string;
  team: string;
  person: string;
  bytes: string;
}

const PICTURE = "A small picture the server makes itself";
const EVENT_PICTURE = "Made small by the server, or counted in the Media it was picked from";

/** A deck's or a quiz's file that its team, or its person, keeps in Media too (issue #910) counts there, once. */
const NOT_IN_MEDIA = `NOT EXISTS (SELECT 1 FROM "MediaFile" m WHERE m."storageKey" = f."storageKey" AND (m."ownerTeamId" = p."ownerTeamId" OR (p."ownerTeamId" IS NULL AND m."ownerTeamId" IS NULL AND m."uploadedByUserId" = f."uploadedByUserId")))`;

export const STORED_FILES: StoredFileKind[] = [
  // Songs' files, and a lossless original kept beside one (issue #182). In an organisation's own bucket (issue #206), they're its own to keep and pay for.
  {
    table: "Attachment",
    keys: ["storageKey", "originalStorageKey"],
    onServer: `f."storedInOrganizationId" IS NULL`,
    counts: [{ join: `JOIN "SongVersion" p ON p.id = f."songVersionId"`, team: `p."ownerTeamId"`, person: `f."uploadedByUserId"`, bytes: `f."sizeBytes"::bigint + COALESCE(f."originalSizeBytes", 0)` }],
  },
  { table: "User", keys: ["avatarStorageKey"], counts: PICTURE },
  // Song artwork (issue #85): the same album's is often shared by several songs. A binned song's too.
  { table: "SongVersion", keys: ["imageStorageKey"], counts: PICTURE },
  // Artist pictures (issue #86).
  { table: "Artist", keys: ["imageStorageKey"], counts: PICTURE },
  // Teams' and songbooks' pictures (issue #161), and series' (issue #612).
  { table: "Team", keys: ["avatarStorageKey"], counts: PICTURE },
  { table: "Songbook", keys: ["avatarStorageKey"], counts: PICTURE },
  // Songbooks' and catalogues' sections' (issue #1075).
  { table: "SectionImage", keys: ["storageKey"], counts: PICTURE },
  { table: "EventSeries", keys: ["avatarStorageKey"], counts: PICTURE },
  // Events', their dates' and their types' (issue #947).
  { table: "TeamEvent", keys: ["pictureStorageKey"], counts: EVENT_PICTURE },
  { table: "OrganizationEvent", keys: ["pictureStorageKey"], counts: EVENT_PICTURE },
  { table: "TeamEventDate", keys: ["pictureStorageKey"], counts: EVENT_PICTURE },
  { table: "TeamEventType", keys: ["pictureStorageKey"], counts: EVENT_PICTURE },
  // Screen parts' pictures, videos, shaders and fonts (issue #194), and those of a template made before parts.
  {
    table: "ScreenThemeAsset",
    keys: ["storageKey"],
    counts: [
      { join: `JOIN "ScreenPart" p ON p.id = f."partId"`, team: `p."ownerTeamId"`, person: `p."ownerUserId"`, bytes: `f."sizeBytes"` },
      { join: `JOIN "ScreenTheme" p ON p.id = f."themeId"`, team: `p."ownerTeamId"`, person: `p."ownerUserId"`, bytes: `f."sizeBytes"` },
    ],
  },
  // Brands' logos, backgrounds and fonts (issue #279).
  { table: "BrandAsset", keys: ["storageKey"], counts: [{ join: `JOIN "Brand" p ON p.id = f."brandId"`, team: `p."ownerTeamId"`, person: `f."uploadedByUserId"`, bytes: `f."sizeBytes"` }] },
  // Bible files waiting to be imported (issue #301).
  { table: "Bible", keys: ["sourceStorageKey"], counts: "A global admin's, gone once it's imported" },
  // People's, teams' and organisations' archives, and ones waiting to be imported (issue #351).
  {
    table: "ContentArchive",
    keys: ["storageKey"],
    notBackedUp: "A copy of files the backup already has, made again weekly and kept two weeks: a restored server shows them as gone, and the next ones are made",
    counts: "A copy of what counts already, kept two weeks",
  },
  // What's kept in Media (issue #910), and the small pictures the server makes of it.
  { table: "MediaFile", keys: ["storageKey", "previewStorageKey"], counts: [{ join: `JOIN "MediaFile" p ON p.id = f.id`, team: `p."ownerTeamId"`, person: `f."uploadedByUserId"`, bytes: `f."sizeBytes"` }] },
  // Decks' pictures, videos and the files they came from (issue #646).
  { table: "DeckFile", keys: ["storageKey"], counts: [{ join: `JOIN "Deck" p ON p.id = f."deckId" AND ${NOT_IN_MEDIA}`, team: `p."ownerTeamId"`, person: `f."uploadedByUserId"`, bytes: `f."sizeBytes"` }] },
  // Quizzes' pictures, sounds and videos (issue #700).
  { table: "QuizFile", keys: ["storageKey"], counts: [{ join: `JOIN "Quiz" p ON p.id = f."quizId" AND ${NOT_IN_MEDIA}`, team: `p."ownerTeamId"`, person: `f."uploadedByUserId"`, bytes: `f."sizeBytes"` }] },
  // Files a speaker without an account sent for a team's date (issue #526): the team's.
  { table: "TeamEventFile", keys: ["storageKey"], counts: [{ join: `JOIN "TeamEvent" p ON p.id = f."eventId"`, team: `p."teamId"`, person: `NULL::text`, bytes: `f."sizeBytes"` }] },
];

/** Whether anything in the server's storage still names this object: one row, `used`. */
export function isUsedSql(hash: string): Prisma.Sql {
  const each = STORED_FILES.flatMap((kind) => kind.keys.map((key) => Prisma.sql`EXISTS (SELECT 1 FROM ${Prisma.raw(`"${kind.table}" f WHERE ${kind.onServer ?? "true"} AND f."${key}"`)} = ${hash})`));
  return Prisma.sql`SELECT ${Prisma.join(each, " OR ")} AS used`;
}

/** Every object in the server's storage something names (issue #794): rows of `key`. */
export function usedKeysSql(): Prisma.Sql {
  return keysSql(STORED_FILES);
}

/** Every object a backup copies: rows of `key`. */
export function backedUpKeysSql(): Prisma.Sql {
  return keysSql(STORED_FILES.filter((kind) => !kind.notBackedUp));
}

function keysSql(kinds: StoredFileKind[]): Prisma.Sql {
  const each = kinds.flatMap((kind) => kind.keys.map((key) => `SELECT f."${key}" AS key FROM "${kind.table}" f WHERE ${kind.onServer ?? "true"} AND f."${key}" IS NOT NULL`));
  return Prisma.raw(`${each.join(" UNION ")} ORDER BY key`);
}

/** What teams' pools, or people themselves, use: rows of `owner` and `bytes`, of everyone or of one. */
export function usedBytesSql(whose: "team" | "person", id?: string): Prisma.Sql {
  const each = STORED_FILES.flatMap((kind) =>
    typeof kind.counts === "string"
      ? []
      : kind.counts.map((counted) => {
          const owner = Prisma.raw(counted[whose]);
          const which = whose === "team" ? "true" : `${counted.team} IS NULL`;
          const rows = Prisma.raw(`${counted.bytes} AS bytes FROM "${kind.table}" f ${counted.join} WHERE ${kind.onServer ?? "true"} AND ${which}`);
          return Prisma.sql`SELECT ${owner} AS owner, ${rows} AND ${owner} ${id === undefined ? Prisma.sql`IS NOT NULL` : Prisma.sql`= ${id}`}`;
        }),
  );
  return Prisma.sql`SELECT owner, SUM(bytes) AS bytes FROM (${Prisma.join(each, " UNION ALL ")}) used GROUP BY owner`;
}
