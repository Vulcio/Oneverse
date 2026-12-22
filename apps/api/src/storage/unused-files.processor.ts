import { Processor, WorkerHost } from "@nestjs/bullmq";
import type { Job } from "bullmq";
import { JOB_WORKER_OPTIONS, UNUSED_FILES_QUEUE } from "../jobs/jobs.constants.js";
import { type UnusedFilesJob, UnusedFilesService } from "./unused-files.service.js";

/** Looks for stored files nothing uses, and deletes those an admin said to (issue #794). */
@Processor(UNUSED_FILES_QUEUE, JOB_WORKER_OPTIONS)
export class UnusedFilesProcessor extends WorkerHost {
  constructor(private readonly unusedFiles: UnusedFilesService) {
    super();
  }

  process(job: Job<UnusedFilesJob>) {
    return this.unusedFiles.run(job.data);
  }
}
