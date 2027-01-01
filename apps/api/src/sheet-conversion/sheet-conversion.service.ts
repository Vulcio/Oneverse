import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import type { SheetConversions } from "@oneverse/core";
import type { Queue } from "bullmq";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { AttachmentsService } from "../attachments/attachments.service.js";
import { SHEET_CONVERSION_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { converterVersion, demucsHealth } from "../stem-separation/demucs-client.js";
import { SonicAccessService } from "../stem-separation/sonic-access.service.js";
import type { SeparationServer } from "../stem-separation/sonic-servers.js";
import { CONVERSION_JOB_OPTIONS, givenUp, TOOK_TOO_LONG, type SheetConversionJob } from "./sheet-conversion.processor.js";

export const NOT_GRANTED = "Making sheet music from PDFs needs a role that allows it: an admin gives it";
const ASKED_AGAIN_AFTER_MS = 60_000;

/**
 * A song's PDF made into sheet music (issue #1062), from the API: whether
 * the song's Sonic server - its team's or organisation's, else the
 * instance's - has the converter and the viewer a role for it, and starting
 * one; the Worker does the rest.
 */
@Injectable()
export class SheetConversionService {
  /** Each server's converter, asked at most once a minute: every song opened wants to know. */
  private readonly converters = new Map<string, { at: number; version: Promise<string | null> }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly attachments: AttachmentsService,
    private readonly sonic: SonicAccessService,
    @InjectQueue(SHEET_CONVERSION_QUEUE) private readonly queue: Queue,
  ) {}

  async list(viewer: Viewer, songVersionId: string): Promise<SheetConversions> {
    await this.access.assertCanSeeSong(viewer, songVersionId);
    const [{ server, refusal }, rows] = await Promise.all([
      this.check(viewer, songVersionId),
      this.prisma.client.sheetConversion.findMany({ where: { songVersionId }, orderBy: { createdAt: "desc" }, distinct: ["sourceAttachmentId"], take: 50 }),
    ]);
    return {
      converterVersion: server && !refusal ? await this.converterOf(server) : null,
      conversions: rows.map((row) => {
        const lost = (row.status === "QUEUED" || row.status === "SUBMITTED") && givenUp(row.sentAt);
        return { id: row.id, sourceAttachmentId: row.sourceAttachmentId, status: lost ? "FAILED" : row.status, error: lost ? TOOK_TOO_LONG : row.error };
      }),
    };
  }

  async start(viewer: Viewer, songVersionId: string, attachmentId: string): Promise<SheetConversions> {
    const { attachment, canChange } = await this.attachments.findWithRights(viewer, songVersionId, attachmentId);
    if (!canChange) throw new ForbiddenException("Only its uploader or the song's editors can make sheet music from this file");
    if (attachment.type !== "PDF") throw new BadRequestException("Only a PDF can be made into sheet music");
    const { server, refusal } = await this.check(viewer, songVersionId);
    if (refusal === "not-granted") throw new ForbiddenException(NOT_GRANTED);
    if (!server) throw new BadRequestException("Making sheet music from PDFs isn't set up, or is turned off: an admin sets it up in Admin > Songverse Sonic");
    if (!(await this.converterOf(server))) throw new BadRequestException("The Sonic server can't make sheet music from a PDF: it needs version 1.12 or later, with its converter");
    const running = await this.prisma.client.sheetConversion.findFirst({ where: { sourceAttachmentId: attachmentId, status: { in: ["QUEUED", "SUBMITTED"] } }, orderBy: { createdAt: "desc" } });
    if (running && !givenUp(running.sentAt)) throw new BadRequestException("This PDF is already being made into sheet music");
    const conversion = await this.prisma.client.sheetConversion.create({
      data: { songVersionId, sourceAttachmentId: attachmentId, sourceFilename: attachment.filename, requestedByUserId: viewer.id, sonicServerId: server.id, ownServer: Boolean(server.owner) },
    });
    await this.queue.add("submit", { conversionId: conversion.id, filename: attachment.filename } satisfies SheetConversionJob, CONVERSION_JOB_OPTIONS);
    return this.list(viewer, songVersionId);
  }

  /** The server this song's PDFs would go to, and whether `viewer` may send them (issue #1091). */
  private async check(viewer: Viewer, songVersionId: string) {
    const song = await this.prisma.client.songVersion.findUniqueOrThrow({ where: { id: songVersionId }, select: { ownerScope: true, ownerTeamId: true } });
    return this.sonic.check(viewer, song.ownerScope === "TEAM" ? song.ownerTeamId : null, "sheets");
  }

  converterOf(server: SeparationServer): Promise<string | null> {
    const key = server.id ?? `instance ${server.apiUrl}`;
    const known = this.converters.get(key);
    if (known && Date.now() - known.at < ASKED_AGAIN_AFTER_MS) return known.version;
    const version = demucsHealth(server).then(converterVersion, () => null);
    this.converters.set(key, { at: Date.now(), version });
    return version;
  }
}
