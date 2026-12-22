import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { StorageEngine } from "multer";

/**
 * Every upload's options (issue #130): browsers send a file's name in
 * UTF-8, but multer (busboy) reads it as Latin-1 unless told - "même"
 * became "mÃªme".
 */
export const UPLOAD_OPTIONS = { defParamCharset: "utf8" } as const;

/** An upload on disk (issue #780): a temporary file, there until the request is answered, with its bytes' hash. */
export interface UploadedDiskFile {
  path: string;
  sha256: string;
  size: number;
  mimetype: string;
  originalname: string;
}

/** Where uploads wait to be stored: a folder of their own, so what a crash left can be found. */
const UPLOADS_DIR = join(tmpdir(), "oneverse-uploads");
/** Longer than any upload takes: older ones were left by a process that stopped. */
const LEFT_BEHIND_MS = 24 * 60 * 60 * 1000;

/**
 * Writes an upload to a temporary file as it comes, hashing it on the way
 * (storage names objects by their hash), so none is ever whole in memory.
 */
export const uploadsOnDisk: StorageEngine = {
  _handleFile(_req, file, callback) {
    const path = join(UPLOADS_DIR, randomUUID());
    // Known before it's written: multer removes it by its path if the request stops halfway.
    file.path = path;
    const hash = createHash("sha256");
    let size = 0;
    const counted = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk);
        size += chunk.length;
        done(null, chunk);
      },
    });
    const written = mkdir(UPLOADS_DIR, { recursive: true }).then(() => pipeline(file.stream, counted, createWriteStream(path)));
    written.then(
      () => callback(null, { path, size, sha256: hash.digest("hex") } as Partial<Express.Multer.File>),
      (error: unknown) => void rm(path, { force: true }).finally(() => callback(error)),
    );
  },
  _removeFile(_req, file, callback) {
    rm(file.path, { force: true }).then(() => callback(null), callback);
  },
};

/** Its first bytes: enough to tell what it is without reading it whole. */
export async function uploadHead(file: Pick<UploadedDiskFile, "path">, bytes: number): Promise<Buffer> {
  const handle = await open(file.path);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** All of it, in memory: only for a kind whose limit is small (a picture, a shader), once its size is checked. */
export const readUpload = (file: Pick<UploadedDiskFile, "path">): Promise<Buffer> => readFile(file.path);

/** Removes the uploads a process that stopped left behind. */
export async function sweepUploads(): Promise<void> {
  for (const name of await readdir(UPLOADS_DIR).catch(() => [])) {
    const path = join(UPLOADS_DIR, name);
    const age = Date.now() - ((await stat(path).catch(() => null))?.mtimeMs ?? Date.now());
    if (age > LEFT_BEHIND_MS) await rm(path, { force: true });
  }
}
