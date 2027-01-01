import { Processor, WorkerHost } from "@nestjs/bullmq";
import type { Job } from "bullmq";
import { JOB_WORKER_OPTIONS, SHEET_CHARTS_QUEUE } from "../jobs/jobs.constants.js";
import { SheetChartsService, type SheetChartsJob } from "./sheet-charts.service.js";

/** A songbook's charts from its sheet music (issue #1099), one songbook at a time. Started again, it goes on where it was. */
@Processor(SHEET_CHARTS_QUEUE, { ...JOB_WORKER_OPTIONS, concurrency: 1 })
export class SheetChartsProcessor extends WorkerHost {
  constructor(private readonly charts: SheetChartsService) {
    super();
  }

  async process(job: Job<SheetChartsJob>): Promise<unknown> {
    const { runId, undoneById } = job.data;
    try {
      return await (undoneById ? this.charts.takeBack(runId, undoneById) : this.charts.make(runId));
    } catch (error) {
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await this.charts.failed(runId);
      throw error;
    }
  }
}
