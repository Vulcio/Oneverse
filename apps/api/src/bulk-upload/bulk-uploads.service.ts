import { Injectable, NotFoundException } from "@nestjs/common";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

/**
 * Files uploaded into a songbook at once, counted as one (issue #1098): sent
 * in parts, each file a job of its own, over when the last part is in and
 * every file was dealt with. Whoever sent them is told then, once.
 */
@Injectable()
export class BulkUploadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** `files` more in the upload `id`, or in a new one. */
  async add(userId: string, songbookId: string, files: number, id?: string): Promise<{ id: string; total: number }> {
    const uploads = this.prisma.client.bulkUpload;
    const select = { id: true, total: true } as const;
    if (!id) return uploads.create({ data: { songbookId, requestedByUserId: userId, total: files }, select });
    const [upload] = await uploads.updateManyAndReturn({ where: { id, songbookId, requestedByUserId: userId, finishedAt: null }, data: { total: { increment: files }, closed: false }, select });
    if (!upload) throw new NotFoundException("This upload is over: start another one");
    return upload;
  }

  /** Files counted in that never will be queued, and the upload with them: it stops there. */
  async notComing(id: string, files: number): Promise<void> {
    await this.prisma.client.bulkUpload.update({ where: { id }, data: { total: { decrement: files }, closed: true } });
    await this.finish(id);
  }

  /** No more parts come. `total`: only if none came since there were that many. */
  async close(id: string, total?: number): Promise<void> {
    await this.prisma.client.bulkUpload.updateMany({ where: { id, closed: false, ...(total !== undefined && { total }) }, data: { closed: true } });
    await this.finish(id);
  }

  /** One of its files dealt with. */
  async count(id: string, outcome: "done" | "failed"): Promise<void> {
    await this.prisma.client.bulkUpload.updateMany({ where: { id }, data: { [outcome]: { increment: 1 } } });
    await this.finish(id);
  }

  private async finish(id: string): Promise<void> {
    const upload = await this.prisma.client.bulkUpload.findUnique({ where: { id }, include: { songbook: { select: { name: true } } } });
    if (!upload?.closed || upload.done + upload.failed < upload.total) return;
    const { count } = await this.prisma.client.bulkUpload.updateMany({ where: { id, finishedAt: null }, data: { finishedAt: new Date() } });
    // None of its files had a place: the page that sent them said so.
    if (count === 0 || upload.total === 0) return;
    const { done, failed } = upload;
    await this.notifications.taskOver(upload.requestedByUserId, { kind: "BULK_UPLOAD", subject: upload.songbook.name, failed: done === 0, counts: { done, failed }, url: `/songbooks/${upload.songbookId}` });
  }
}
