import { AsyncLocalStorage } from "node:async_hooks";
import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from "@nestjs/common";
import { from, lastValueFrom, type Observable } from "rxjs";

type Release = () => Promise<void>;
const work = new AsyncLocalStorage<Release[]>();

/**
 * Runs what stores files and then writes the rows that name them - a request,
 * a background job - and keeps every object it stores from the clean-up until
 * it's over (issue #794): deleting another file with the same bytes meanwhile
 * would take the object the new row then points at.
 */
export async function keepUploads<T>(run: () => Promise<T>): Promise<T> {
  const releases: Release[] = [];
  try {
    return await work.run(releases, run);
  } finally {
    for (const release of releases) await release();
  }
}

/** Called once the work under way is over. Outside keepUploads(), never: what's kept is let go by its own time limit. */
export function whenStored(release: Release): void {
  work.getStore()?.push(release);
}

/** keepUploads() around every request. */
@Injectable()
export class KeepUploadsInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(keepUploads(() => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}
