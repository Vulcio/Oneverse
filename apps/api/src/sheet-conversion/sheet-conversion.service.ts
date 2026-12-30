import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import type { SheetConversions } from "@oneverse/core";
import type { Queue } from "bullmq";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { AttachmentsService } from "../attachments/attachments.service.js";
import { SHEET_CONVERSION_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { converterVersion, demucsHealth } from "../stem-separation/demucs-client.js";
import { serverForSong, type SeparationServer } from "../stem-separation/sonic-servers.js";
import { CONVERSION_JOB_OPTIONS, GIVEN_UP_AFTER_MS, TOOK_TOO_LONG, type SheetConversionJob } from "./sheet-conversion.processor.js";

const ASKED_AGAIN_AFTER_MS = 60_000;

/**
 * A song's PDF made into sheet music (issue #1062), from the API: whether
 * the song's Sonic server - its team's or organisation's, else the
 * instance's - has the converter, and starting one; the Worker does the rest.
 */
@Injectable()
export class SheetConversionService {
  /** Each server's converter, asked at most once a minute: every song opened wants to know. */
  private readonly converters = new Map<string, { at: number; version: Promise<string | null> }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly attachments: AttachmentsService,
    @InjectQueue(SHEET_CONVERSION_QUEUE) private readonly queue: Queue,
  ) {}

  async list(viewer: Viewer, songVersionId: string): Promise<SheetConversions> {
    await this.access.assertCanSeeSong(viewer, songVersionId);
    const [server, rows] = await Promise.all([
      serverForSong(songVersionId),
      this.prisma.client.sheetConversion.findMany({ where: { songVersionId }, orderBy: { createdAt: "desc" }, distinct: ["sourceAttachmentId"], take: 50 }),
    ]);
    return {
      converterVersion: server && (await this.converterOf(server)),
      conversions: rows.map((row) => {
        const lost = (row.status === "QUEUED" || row.status === "SUBMITTED") && givenUp(row.createdAt);
        return { id: row.id, sourceAttachmentId: row.sourceAttachmentId, status: lost ? "FAILED" : row.status, error: lost ? TOOK_TOO_LONG : row.error };
      }),
    };
  }

  async start(viewer: Viewer, songVersionId: string, attachmentId: string): Promise<SheetConversions> {
    const { attachment, canChange } = await this.attachments.findWithRights(viewer, songVersionId, attachmentId);
    if (!canChange) throw new ForbiddenException("Only its uploader or the song's editors can make sheet music from this file");
    if (attachment.type !== "PDF") throw new BadRequestException("Only a PDF can be made into sheet music");
    const server = await serverForSong(songVersionId);
    if (!server || !(await this.converterOf(server))) throw new BadRequestException("The Sonic server can't make sheet music from a PDF: it needs version 1.12 or later, with its converter");
    const running = await this.prisma.client.sheetConversion.findFirst({ where: { sourceAttachmentId: attachmentId, status: { in: ["QUEUED", "SUBMITTED"] } }, orderBy: { createdAt: "desc" } });
    if (running && !givenUp(running.createdAt)) throw new BadRequestException("This PDF is already being made into sheet music");
    const conversion = await this.prisma.client.sheetConversion.create({
      data: { songVersionId, sourceAttachmentId: attachmentId, sourceFilename: attachment.filename, requestedByUserId: viewer.id, sonicServerId: server.id, ownServer: Boolean(server.owner) },
    });
    await this.queue.add("submit", { conversionId: conversion.id, filename: attachment.filename } satisfies SheetConversionJob, CONVERSION_JOB_OPTIONS);
    return this.list(viewer, songVersionId);
  }

  private converterOf(server: SeparationServer): Promise<string | null> {
    const key = server.id ?? `instance ${server.apiUrl}`;
    const known = this.converters.get(key);
    if (known && Date.now() - known.at < ASKED_AGAIN_AFTER_MS) return known.version;
    const version = demucsHealth(server).then(converterVersion, () => null);
    this.converters.set(key, { at: Date.now(), version });
    return version;
  }
}

const givenUp = (startedAt: Date) => Date.now() - startedAt.getTime() > GIVEN_UP_AFTER_MS;
