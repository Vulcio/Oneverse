import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { emptyQuizDocument, quizAsks, quizDocumentProblem, quizFileIds, quizIsScored, quizWithoutMissingFiles, readQuizDocument, type CreateQuizRequest, type DeckQuizzes, type QuizDetail, type QuizDocument, type QuizFileView, type QuizMediaKind, type QuizSave, type QuizSummary, type QuizzesQuery, type UpdateQuizRequest } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { sendFile } from "../files/send-file.js";
import { MediaService } from "../media/media.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { MediaLimitsService } from "../storage/media-limits.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { StorageService } from "../storage/storage.service.js";
import type { Request, Response } from "express";
import { isValidQuizFileSignature, presentQuizFiles, QUIZ_FILE_LIMITS, QUIZ_FILE_SELECT, quizFileType } from "./quiz-files.js";
import { lockQuiz, saveQuizDocument } from "./quiz-history.js";

const QUIZ_SELECT = {
  id: true,
  name: true,
  document: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  createdAt: true,
  updatedAt: true,
  ownerTeam: { select: { name: true } },
  ownerOrganization: { select: { name: true } },
  files: { select: QUIZ_FILE_SELECT, orderBy: { createdAt: "asc" } },
} as const satisfies Prisma.QuizSelect;
type QuizRow = Prisma.QuizGetPayload<{ select: typeof QUIZ_SELECT }>;

/**
 * Quizzes and polls (issue #649, ADR 0017): owned like decks - a person's,
 * a team's or an organisation's - and held by decks by reference (a Quiz
 * slide), their questions kept in their history on every save. Who sees and
 * changes one is AccessPolicyService's (quizzesVisibleTo, canSeeQuiz, canEdit).
 */
@Injectable()
export class QuizzesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly limits: MediaLimitsService,
    private readonly media: MediaService,
  ) {}

  /** The quizzes they see, newest change first: their own, their teams' and their organisations' (or one owner's). */
  async list(user: AuthenticatedUser, query: QuizzesQuery): Promise<QuizSummary[]> {
    const visible = await this.access.quizzesVisibleTo(user);
    const only: Prisma.QuizWhereInput = query.mine ? { ownerScope: "USER", ownerUserId: user.id } : query.teamId ? { ownerTeamId: query.teamId } : query.organizationId ? { ownerOrganizationId: query.organizationId } : {};
    const quizzes = await this.prisma.client.quiz.findMany({ where: { AND: [visible, only] }, select: { ...QUIZ_SELECT, files: false }, orderBy: { updatedAt: "desc" }, take: 500 });
    const canEdit = await this.access.editChecker(user);
    return quizzes.map((quiz) => summary(quiz, canEdit(quiz)));
  }

  async get(user: AuthenticatedUser, quizId: string): Promise<QuizDetail> {
    const quiz = await this.visible(user, quizId);
    return present(quiz, await this.access.canEdit(user, quiz));
  }

  async create(user: AuthenticatedUser, data: CreateQuizRequest): Promise<QuizDetail> {
    const owner = await this.ownerFor(user, data);
    const document = data.document ? checked({ ...(data.document as QuizDocument), revision: 0 }) : emptyQuizDocument();
    if (quizFileIds(document).length > 0) throw new BadRequestException(["document shows files: add them to the quiz once it's made"]);
    const quiz = await this.prisma.client.quiz.create({ data: { name: data.name, document: document as unknown as Prisma.InputJsonValue, ...owner }, select: QUIZ_SELECT });
    return present(quiz, true);
  }

  /** Its name, or its questions: ones edited from an older revision than the one saved are refused (QUIZ_CHANGED); the ones before are kept in its history. */
  async update(user: AuthenticatedUser, quizId: string, data: UpdateQuizRequest): Promise<QuizDetail> {
    await this.changeable(user, quizId);
    if (data.document) {
      const document = checked(data.document as QuizDocument);
      await this.assertOwnFiles(quizId, document);
      await this.prisma.client.$transaction(async (tx) => {
        const saved = await saveQuizDocument(tx, quizId, document, user.id, { name: data.name ?? undefined });
        if (!saved) throw new ConflictException({ code: "QUIZ_CHANGED", message: "Someone saved this quiz since you opened it: open it again to see their changes" });
      });
    } else if (data.name) {
      await this.prisma.client.quiz.update({ where: { id: quizId }, data: { name: data.name } });
    }
    return this.get(user, quizId);
  }

  /** With its history; a deck's Quiz slide showing it then shows nothing until another is chosen. */
  async remove(user: AuthenticatedUser, quizId: string): Promise<void> {
    const quiz = await this.changeable(user, quizId);
    await this.prisma.client.quiz.delete({ where: { id: quizId } });
    await this.storage.deleteUnreferenced(quiz.files.map((file) => file.storageKey));
  }

  /** Its saves, newest first: when, by whom, how many questions. */
  async history(user: AuthenticatedUser, quizId: string): Promise<QuizSave[]> {
    await this.visible(user, quizId);
    const revisions = await this.prisma.client.quizRevision.findMany({
      where: { quizId },
      select: { id: true, revision: true, name: true, document: true, createdAt: true, user: { select: { id: true, displayName: true } } },
      orderBy: { revision: "desc" },
    });
    return revisions.map((revision) => ({
      id: revision.id,
      revision: revision.revision,
      name: revision.name,
      questions: readQuizDocument(revision.document).questions.length,
      savedAt: revision.createdAt.toISOString(),
      savedBy: revision.user ? { id: revision.user.id, displayName: revision.user.displayName } : null,
    }));
  }

  /** A save brought back, as a new save (the current one kept in the history too). */
  async restore(user: AuthenticatedUser, quizId: string, revisionId: string): Promise<QuizDetail> {
    const quiz = await this.changeable(user, quizId);
    const revision = await this.prisma.client.quizRevision.findFirst({ where: { id: revisionId, quizId }, select: { name: true, document: true } });
    if (!revision) throw new NotFoundException("This save isn't in the quiz's history");
    // Media removed since is left out.
    const old = quizWithoutMissingFiles(readQuizDocument(revision.document), new Set(quiz.files.map((file) => file.id)));
    await this.prisma.client.$transaction(async (tx) => {
      // On top of what's saved now, even a moment ago: that's in the history too.
      await lockQuiz(tx, quizId);
      const now = await tx.quiz.findUniqueOrThrow({ where: { id: quizId }, select: { document: true } });
      await saveQuizDocument(tx, quizId, { ...old, revision: readQuizDocument(now.document).revision }, user.id, { name: revision.name });
    });
    return this.get(user, quizId);
  }

  /** A deck's quizzes (its Quiz slides') as its viewer may see them: null for one gone or not theirs to see. */
  async forDeck(viewer: Viewer, quizIds: readonly string[]): Promise<DeckQuizzes> {
    if (quizIds.length === 0) return {};
    const quizzes = await this.prisma.client.quiz.findMany({ where: { id: { in: [...quizIds] } }, select: { id: true, name: true, document: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, files: { select: QUIZ_FILE_SELECT } } });
    const found = new Map(quizzes.map((quiz) => [quiz.id, quiz]));
    const answer: DeckQuizzes = {};
    for (const id of quizIds) {
      const quiz = found.get(id);
      answer[id] = quiz && (await this.access.canSeeQuiz(viewer, quiz)) ? { name: quiz.name, document: readQuizDocument(quiz.document), files: presentQuizFiles(quiz.files) } : null;
    }
    return answer;
  }

  /**
   * The quizzes a deck in a set shows (issue #709), for everyone the set is
   * shown to, screens included, as its slides are: whoever put a quiz in the
   * deck could see it (`DecksService.assertSeenQuizzes`). A deleted one is null.
   */
  async inSet(quizIds: readonly string[]): Promise<DeckQuizzes> {
    if (quizIds.length === 0) return {};
    const quizzes = await this.prisma.client.quiz.findMany({ where: { id: { in: [...quizIds] } }, select: { id: true, name: true, document: true, files: { select: QUIZ_FILE_SELECT } } });
    const found = new Map(quizzes.map((quiz) => [quiz.id, quiz]));
    return Object.fromEntries(quizIds.map((id) => {
      const quiz = found.get(id);
      return [id, quiz ? { name: quiz.name, document: readQuizDocument(quiz.document), files: presentQuizFiles(quiz.files) } : null];
    }));
  }

  /** Refused when they can't change the quiz, or its files have no room for `bytes` more: asked before a file is read. */
  async assertCanAddFile(user: AuthenticatedUser, quizId: string, bytes: number): Promise<void> {
    await this.quota.assertCanStoreOn(user.id, await this.changeable(user, quizId), bytes);
  }

  /** A picture, a sound or a video for its questions (issue #700); a question then shows it by id. Counts against the quiz's team's pool, else the uploader's. */
  async addFile(user: AuthenticatedUser, quizId: string, kind: QuizMediaKind, file: UploadedDiskFile): Promise<QuizFileView> {
    const quiz = await this.changeable(user, quizId);
    const type = quizFileType(kind, file.mimetype);
    if (!type) throw new BadRequestException(kind === "picture" ? "A picture is a JPEG, PNG, WebP, AVIF or GIF file" : kind === "audio" ? "A sound is an MP3, M4A, AAC, OGG, WAV, WebM or FLAC file" : "A video is an MP4 or WebM file");
    if (file.size > QUIZ_FILE_LIMITS[kind]) throw new PayloadTooLargeException(`This file is over ${Math.round(QUIZ_FILE_LIMITS[kind] / 1024 / 1024)} MB`);
    // As its team or organisation keeps them (issue #910).
    const { file: kept, width, height } = await this.limits.fit(quiz, kind === "audio" ? "sound" : kind, file);
    await this.quota.assertCanStoreOn(user.id, quiz, kept.size);
    const stored = await this.storage.putUpload(kept, type);
    const created = await this.prisma.client.quizFile.create({
      data: { quizId, kind, storageKey: stored.hash, mimeType: type, filename: file.originalname.slice(0, 200), sizeBytes: stored.sizeBytes, width, height, uploadedByUserId: user.id },
      select: QUIZ_FILE_SELECT,
    });
    return presentQuizFiles([created])[0]!;
  }

  /** Something of Media (issue #910) for its questions: a file of its own on the same stored object. */
  async addFromMedia(user: AuthenticatedUser, quizId: string, mediaId: string): Promise<QuizFileView> {
    const quiz = await this.changeable(user, quizId);
    const file = await this.media.asFile(user, quiz, mediaId);
    const kind: QuizMediaKind = file.kind === "sound" ? "audio" : file.kind;
    if (file.sizeBytes > QUIZ_FILE_LIMITS[kind]) throw new PayloadTooLargeException(`This file is over ${Math.round(QUIZ_FILE_LIMITS[kind] / 1024 / 1024)} MB`);
    // Picked again: the one it has.
    const there = await this.prisma.client.quizFile.findFirst({ where: { quizId, kind, storageKey: file.storageKey }, select: QUIZ_FILE_SELECT });
    return presentQuizFiles([there ?? (await this.prisma.client.quizFile.create({ data: { quizId, ...file, kind }, select: QUIZ_FILE_SELECT }))])[0]!;
  }

  /** Refused while a question shows it. */
  async removeFile(user: AuthenticatedUser, quizId: string, fileId: string): Promise<void> {
    const quiz = await this.changeable(user, quizId);
    const file = quiz.files.find((one) => one.id === fileId);
    if (!file) throw new NotFoundException("File not found");
    if (quizFileIds(readQuizDocument(quiz.document)).includes(fileId)) throw new ConflictException("A question still shows this file: take it off the question first");
    await this.prisma.client.quizFile.delete({ where: { id: fileId } });
    await this.storage.deleteUnreferenced([file.storageKey]);
  }

  async sendFile(fileId: string, expires: string | undefined, signature: string | undefined, req: Request, res: Response): Promise<void> {
    const file = await this.prisma.client.quizFile.findUnique({ where: { id: fileId }, select: { storageKey: true, mimeType: true, filename: true, sizeBytes: true } });
    if (!file || !isValidQuizFileSignature(fileId, file.storageKey, expires, signature)) throw new ForbiddenException("This address has expired");
    await sendFile(this.storage, file, req, res, "inline");
  }

  /** A quiz's questions show only its own files. */
  private async assertOwnFiles(quizId: string, document: QuizDocument) {
    const ids = quizFileIds(document);
    if (ids.length === 0) return;
    const files = await this.prisma.client.quizFile.findMany({ where: { quizId, id: { in: ids } }, select: { id: true, kind: true } });
    const kinds = new Map(files.map((file) => [file.id, file.kind]));
    for (const question of document.questions) {
      if (question.media && kinds.get(question.media.file) !== question.media.kind) throw new BadRequestException(["document shows a file that isn't one of this quiz's, or not as what it is"]);
    }
  }

  private async ownerFor(user: AuthenticatedUser, data: Pick<CreateQuizRequest, "teamId" | "organizationId">): Promise<Pick<Prisma.QuizUncheckedCreateInput, "ownerScope" | "ownerUserId" | "ownerTeamId" | "ownerOrganizationId">> {
    if (data.teamId && data.organizationId) throw new BadRequestException(["Give teamId or organizationId, not both"]);
    if (data.teamId) {
      if (!(await this.access.canEdit(user, { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: data.teamId }))) throw new ForbiddenException("Only the team's admins make quizzes for it");
      return { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: data.teamId, ownerOrganizationId: null };
    }
    if (data.organizationId) {
      if (!(await this.access.canEdit(user, { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: data.organizationId }))) throw new ForbiddenException("Only the organisation's admins make quizzes for it");
      return { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: data.organizationId };
    }
    return { ownerScope: "USER", ownerUserId: user.id, ownerTeamId: null, ownerOrganizationId: null };
  }

  private async visible(user: AuthenticatedUser, quizId: string): Promise<QuizRow> {
    const quiz = await this.prisma.client.quiz.findUnique({ where: { id: quizId }, select: QUIZ_SELECT });
    if (!quiz || !(await this.access.canSeeQuiz(user, quiz))) throw new NotFoundException("Quiz not found");
    return quiz;
  }

  private async changeable(user: AuthenticatedUser, quizId: string): Promise<QuizRow> {
    const quiz = await this.visible(user, quizId);
    await this.access.assertCanEdit(user, quiz, "quiz");
    return quiz;
  }
}

/** A quiz's own problem (an id twice, a question without its choices), as a request's. */
function checked(document: QuizDocument): QuizDocument {
  const problem = quizDocumentProblem(document);
  if (problem) throw new BadRequestException([`document ${problem}`]);
  return document;
}

function owner(quiz: Pick<QuizRow, "ownerScope" | "ownerUserId" | "ownerTeamId" | "ownerOrganizationId" | "ownerTeam" | "ownerOrganization">) {
  return {
    ownerScope: quiz.ownerScope as "USER" | "TEAM" | "ORGANIZATION",
    ownerUserId: quiz.ownerUserId,
    ownerTeamId: quiz.ownerTeamId,
    ownerOrganizationId: quiz.ownerOrganizationId,
    ownerName: quiz.ownerTeam?.name ?? quiz.ownerOrganization?.name ?? null,
  };
}

function summary(quiz: Omit<QuizRow, "files">, canEdit: boolean): QuizSummary {
  const document = readQuizDocument(quiz.document);
  return {
    id: quiz.id,
    name: quiz.name,
    ...owner(quiz),
    questions: document.questions.filter(quizAsks).length,
    firstPrompt: document.questions[0]?.prompt || null,
    scored: quizIsScored(document),
    canEdit,
    updatedAt: quiz.updatedAt.toISOString(),
  };
}

function present(quiz: QuizRow, canEdit: boolean): QuizDetail {
  return {
    id: quiz.id,
    name: quiz.name,
    ...owner(quiz),
    document: readQuizDocument(quiz.document),
    files: presentQuizFiles(quiz.files),
    canEdit,
    createdAt: quiz.createdAt.toISOString(),
    updatedAt: quiz.updatedAt.toISOString(),
  };
}
