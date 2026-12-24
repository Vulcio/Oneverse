import type { AttachmentTypeValue } from "../../requests/files.js";

export interface StorageLimits {
  defaultLimitMb: number;
  isBuiltIn: boolean;
  builtInDefaultMb: number;
  /** A team's pool when no role sets one (issue #160). */
  defaultTeamLimitMb: number;
  teamIsBuiltIn: boolean;
  builtInTeamDefaultMb: number;
  /** What images and videos are kept as where no organisation says (issue #910); null: the built-in ones. */
  mediaMaxSide: number | null;
  mediaMaxPictureMb: number | null;
  mediaMaxVideoMb: number | null;
}

/** An archive of what someone, a team or an organisation owns (issue #351): made, or imported. */
export interface ContentArchive {
  id: string;
  kind: "EXPORT" | "IMPORT";
  status: "PENDING" | "RUNNING" | "DONE" | "FAILED";
  trigger: "MANUAL" | "WEEKLY";
  filename: string | null;
  sizeBytes: number | null;
  /** An export: how many of each it holds. An import: an ArchiveImportSummary. */
  summary: Record<string, number> | ArchiveImportSummary | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  /** Under the API, signed (see archiveDownloadUrl): null once it can't be downloaded. */
  downloadPath: string | null;
}

/** What an archive's import did. */
export interface ArchiveImportSummary {
  created: Record<"songs" | "arrangements" | "songbooks" | "sets" | "decks" | "quizzes" | "notes" | "files" | "teams", number> & { /** Left out in an answer from before Media (issue #910). */ media?: number };
  kept: Record<"songs" | "arrangements" | "songbooks" | "sets" | "decks" | "quizzes", number> & { media?: number };
  leftOut: string[];
  leftOutCount: number;
}

/** An organisation's own bucket for its teams' files (issue #206), as its admins see it. */
export interface OwnStorageSummary {
  allowed: boolean;
  configured: boolean;
  provider: "R2" | "S3" | "B2" | "WASABI" | null;
  accountId: string | null;
  region: string | null;
  bucket: string | null;
  accessKeyIdMasked: string | null;
  state: "ACTIVE" | "LEAVING" | null;
  reachable: boolean;
  lastError: string | null;
  checkedAt: string | null;
  files: number;
  moving: number;
  /** Its admins' limits on what goes into it, in MB (null: none), and how much is there. */
  teamLimitMb: number | null;
  memberLimitMb: number | null;
  maxFileMb: number | null;
  usedBytes: number;
}

export type ArchiveOwnerRef = { scope: "user" } | { scope: "team" | "organization"; id: string };

export interface StorageUsage {
  usedBytes: number;
  /** Null means unlimited. */
  limitBytes: number | null;
}

export type StorageConfigSource = "database" | "env" | "none";

/** Admin > Storage > File size limits (issue #163): each type's, in MB. */
export interface FileSizeLimits {
  limitsMb: Record<AttachmentTypeValue, number>;
  builtInMb: Record<AttachmentTypeValue, number>;
  /** The types whose limit is saved rather than built in. */
  custom: AttachmentTypeValue[];
}
