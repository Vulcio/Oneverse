import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { emptyQuizDocument, quizDocumentProblem, quizIsScored, readQuizDocument, type CreateQuizRequest, type DeckQuizzes, type QuizDetail, type QuizDocument, type QuizSave, type QuizSummary, type QuizzesQuery, type UpdateQuizRequest } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { saveQuizDocument } from "./quiz-history.js";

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
  ) {}

  /** The quizzes they see, newest change first: their own, their teams' and their organisations' (or one owner's). */
  async list(user: AuthenticatedUser, query: QuizzesQuery): Promise<QuizSummary[]> {
    const visible = await this.access.quizzesVisibleTo(user);
    const only: Prisma.QuizWhereInput = query.mine ? { ownerScope: "USER", ownerUserId: user.id } : query.teamId ? { ownerTeamId: query.teamId } : query.organizationId ? { ownerOrganizationId: query.organizationId } : {};
    const quizzes = await this.prisma.client.quiz.findMany({ where: { AND: [visible, only] }, select: QUIZ_SELECT, orderBy: { updatedAt: "desc" }, take: 500 });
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
    const quiz = await this.prisma.client.quiz.create({ data: { name: data.name, document: document as unknown as Prisma.InputJsonValue, ...owner }, select: QUIZ_SELECT });
    return present(quiz, true);
  }

  /** Its name, or its questions: ones edited from an older revision than the one saved are refused (QUIZ_CHANGED); the ones before are kept in its history. */
  async update(user: AuthenticatedUser, quizId: string, data: UpdateQuizRequest): Promise<QuizDetail> {
    await this.changeable(user, quizId);
    if (data.document) {
      const document = checked(data.document as QuizDocument);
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
    await this.changeable(user, quizId);
    await this.prisma.client.quiz.delete({ where: { id: quizId } });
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
    const current = readQuizDocument(quiz.document);
    await this.prisma.client.$transaction((tx) => saveQuizDocument(tx, quizId, { ...readQuizDocument(revision.document), revision: current.revision }, user.id, { name: revision.name }));
    return this.get(user, quizId);
  }

  /** A deck's quizzes (its Quiz slides') as its viewer may see them: null for one gone or not theirs to see. */
  async forDeck(viewer: Viewer, quizIds: readonly string[]): Promise<DeckQuizzes> {
    if (quizIds.length === 0) return {};
    const quizzes = await this.prisma.client.quiz.findMany({ where: { id: { in: [...quizIds] } }, select: { id: true, name: true, document: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    const found = new Map(quizzes.map((quiz) => [quiz.id, quiz]));
    const answer: DeckQuizzes = {};
    for (const id of quizIds) {
      const quiz = found.get(id);
      answer[id] = quiz && (await this.access.canSeeQuiz(viewer, quiz)) ? { name: quiz.name, document: readQuizDocument(quiz.document) } : null;
    }
    return answer;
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

function summary(quiz: QuizRow, canEdit: boolean): QuizSummary {
  const document = readQuizDocument(quiz.document);
  return {
    id: quiz.id,
    name: quiz.name,
    ...owner(quiz),
    questions: document.questions.length,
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
    canEdit,
    createdAt: quiz.createdAt.toISOString(),
    updatedAt: quiz.updatedAt.toISOString(),
  };
}
