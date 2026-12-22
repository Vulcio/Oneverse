import { BadRequestException, type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, PayloadTooLargeException, type Type, mixin } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import type { Request } from "express";
import multer from "multer";
import { rm } from "node:fs/promises";
import { finalize, type Observable } from "rxjs";
import { UPLOAD_OPTIONS, type UploadedDiskFile, uploadsOnDisk } from "../common/uploads.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { BYTES_PER_MB, fileSizeLimitsFor, largestBytes } from "./file-size-limits.js";

/** What a multipart request holds besides its files (its fields, the parts' headers), at most: what a request says it weighs is only so exact. */
const BESIDE_FILES_BYTES = 64 * 1024;

/** The request an upload comes in, its person known (the guards run first). */
export type UploadRequest = Request & { user: AuthenticatedUser };

export interface UploadOptions<S> {
  /** The largest file, in bytes: worked out for each request, so a limit an admin changes, or one of the kind asked for, holds at once. */
  limit: number | ((request: UploadRequest) => number | Promise<number>);
  /** Several files, this many at most. */
  maxCount?: number;
  /**
   * Whether the person may add a file here, and has room for it: asked of a
   * service before the upload is read. `bytes` is what the request says it
   * brings, at least; the service checks again with the file's own size.
   */
  allowed?: { service: Type<S>; check: (service: S, request: UploadRequest, bytes: number) => Promise<unknown> };
}

/**
 * Takes in a file, or several, to temporary files (issue #780): never held
 * in memory, and removed once the request is answered. One that's too big by
 * what the request says of itself, or that isn't allowed, is refused before
 * it's read; one that turns out bigger, as soon as it does.
 */
export function UploadInterceptor<S>(field: string, options: UploadOptions<S>): Type<NestInterceptor> {
  @Injectable()
  class Interceptor implements NestInterceptor {
    constructor(private readonly modules: ModuleRef) {}

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const request = context.switchToHttp().getRequest<UploadRequest>();
      const limit = typeof options.limit === "number" ? options.limit : await options.limit(request);
      // Sent in chunks, a request doesn't say: then it's counted as it comes.
      const bytes = Math.max(0, Number(request.headers["content-length"] ?? 0) - BESIDE_FILES_BYTES);
      if (options.maxCount === undefined && bytes > limit) throw tooBig(limit);
      if (options.allowed) await options.allowed.check(this.modules.get(options.allowed.service, { strict: false }), request, bytes);
      const upload = multer({ ...UPLOAD_OPTIONS, storage: uploadsOnDisk, limits: { fileSize: limit } });
      const handler = options.maxCount === undefined ? upload.single(field) : upload.array(field, options.maxCount);
      await new Promise<void>((resolve, reject) =>
        handler(request, context.switchToHttp().getResponse(), (error: unknown) => (error ? reject(asHttpError(error, limit, field, options.maxCount)) : resolve())),
      );
      const files = [request.file, ...(Array.isArray(request.files) ? request.files : [])] as (UploadedDiskFile | undefined)[];
      return next.handle().pipe(finalize(() => void Promise.all(files.map((file) => file && rm(file.path, { force: true }).catch(() => undefined)))));
    }
  }
  return mixin(Interceptor);
}

/** The largest song file of any type (issue #163), set in Admin > Storage: the file's own type's limit is checked once the body is read. */
export const largestSongFile = async (request: UploadRequest) => largestBytes(await fileSizeLimitsFor(request.user));

const tooBig = (limit: number) => new PayloadTooLargeException(`Files can be up to ${Math.round(limit / BYTES_PER_MB)} MB`);

function asHttpError(error: unknown, limit: number, field: string, maxCount?: number) {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") return tooBig(limit);
    // One file too many comes as "Unexpected file field" (issue #202): said as what it is.
    if (error.code === "LIMIT_UNEXPECTED_FILE" && error.field === field && maxCount !== undefined) return new BadRequestException(`At most ${maxCount} files at once`);
    return new BadRequestException(error.message);
  }
  return error;
}
