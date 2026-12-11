import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
  deckQuizIds,
  normalizeQuizRunCode,
  QUIZ_ANSWER_GRACE_MS,
  QUIZ_RUN_CODE_ALPHABET,
  QUIZ_RUN_CODE_LENGTH,
  QUIZ_RUN_LIMITS,
  quizAnswerCheck,
  quizAnswerPoints,
  quizAsks,
  quizQuestionNumber,
  quizQuestionIsScored,
  quizQuestionForPhones,
  readDeckDocument,
  readQuizDocument,
  type JoinQuizRunRequest,
  type MoveQuizRunRequest,
  type QuizAnswerRequest,
  type QuizQuestion,
  type QuizRunAtCode,
  type QuizRunJoined,
  type QuizRunPhase,
  type QuizRunView,
  type StartQuizRunRequest,
} from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { JwtVerifierService } from "../auth/jwt-verifier.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { screenUrl } from "../common/utils/web-apps.js";
import { redis } from "../jobs/redis.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { presentQuizFiles, QUIZ_FILE_SELECT } from "./quiz-files.js";

/** Where a run changing is announced (issue #700), to every API instance: SyncServer tells the devices watching it. */
export const QUIZ_CHANNEL = "oneverse:quiz-runs:changed";

/** Answers coming in are announced at most this often for a run, from each API instance. */
const ANSWER_ANNOUNCE_MS = 250;

/** How many names the standings show. */
const STANDINGS = 10;

const RUN_SELECT = {
  id: true,
  quizId: true,
  code: true,
  open: true,
  hostUserId: true,
  phase: true,
  questionId: true,
  openedAt: true,
  closesAt: true,
  quiz: {
    select: {
      name: true,
      document: true,
      ownerScope: true,
      ownerUserId: true,
      ownerTeamId: true,
      ownerOrganizationId: true,
      files: { select: QUIZ_FILE_SELECT, orderBy: { createdAt: "asc" } },
    },
  },
} as const satisfies Prisma.QuizRunSelect;
type RunRow = Prisma.QuizRunGetPayload<{ select: typeof RUN_SELECT }>;

const PARTICIPANT_SELECT = { id: true, name: true, score: true, runId: true } as const satisfies Prisma.QuizParticipantSelect;
type ParticipantRow = Prisma.QuizParticipantGetPayload<{ select: typeof PARTICIPANT_SELECT }>;

/** Who's looking at a run: its presenter, or a phone in it. */
type Looker = { host: true } | { host: false; participant: ParticipantRow };

/**
 * A quiz's runs (issue #700): started from Play by someone who can edit the
 * quiz or the deck showing it, joined from phones with its code, and moved
 * through the questions by its presenter. Its state is the QuizRun row, read
 * fresh by every API instance; a change is announced on QUIZ_CHANNEL and the
 * devices watching it read it again over HTTP with their own rights.
 */
@Injectable()
export class QuizRunsService {
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly jwt: JwtVerifierService,
  ) {}

  /** Starts a run, or gives back the one the presenter already has open for this quiz. */
  async start(user: AuthenticatedUser, quizId: string, data: StartQuizRunRequest): Promise<QuizRunView> {
    const quiz = await this.prisma.client.quiz.findUnique({ where: { id: quizId }, select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!quiz || !(await this.access.canSeeQuiz(user, quiz))) throw new NotFoundException("Quiz not found");
    if (!(await this.access.canEdit(user, quiz)) && !(data.deckId && (await this.editsDeckShowing(user, data.deckId, quizId)))) {
      throw new ForbiddenException("Only the quiz's editors, or the editors of a deck showing it, start it");
    }
    const open = await this.prisma.client.quizRun.findFirst({ where: { quizId, hostUserId: user.id, open: true }, select: { id: true }, orderBy: { createdAt: "desc" } });
    if (open) return this.view(await this.run(open.id), { host: true });
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = Array.from({ length: QUIZ_RUN_CODE_LENGTH }, () => QUIZ_RUN_CODE_ALPHABET[randomInt(QUIZ_RUN_CODE_ALPHABET.length)]).join("");
      if (await this.prisma.client.quizRun.findFirst({ where: { code, open: true }, select: { id: true } })) continue;
      const run = await this.prisma.client.quizRun.create({ data: { quizId, code, hostUserId: user.id, deckId: data.deckId ?? null }, select: { id: true } });
      return this.view(await this.run(run.id), { host: true });
    }
    throw new ConflictException("No code is free: try again");
  }

  /** Moves a run: a question asked (its time starts), its results (its time stops), back to waiting, or over. */
  async move(user: AuthenticatedUser, runId: string, data: MoveQuizRunRequest): Promise<QuizRunView> {
    const run = await this.hosted(user, runId);
    if (!run.open) throw new ConflictException({ code: "QUIZ_RUN_ENDED", message: "This run is over" });
    const now = new Date();
    let change: Prisma.QuizRunUpdateInput;
    if (data.phase === "asking" || data.phase === "results") {
      const question = readQuizDocument(run.quiz.document).questions.find((one) => one.id === data.questionId);
      if (!question) throw new BadRequestException(["questionId must be one of the quiz's questions"]);
      if (data.phase === "asking") {
        // Asked again (the presenter went back): its time starts again; answers given stay.
        const same = run.phase === "asking" && run.questionId === question.id;
        const openedAt = same && run.openedAt ? run.openedAt : now;
        change = { phase: "asking", questionId: question.id, openedAt, closesAt: question.seconds ? new Date(openedAt.getTime() + question.seconds * 1000) : null };
      } else {
        const stillOpen = run.questionId === question.id && (!run.closesAt || run.closesAt > now);
        change = { phase: "results", questionId: question.id, ...(run.questionId === question.id ? { closesAt: stillOpen ? now : run.closesAt } : { openedAt: null, closesAt: null }) };
      }
    } else if (data.phase === "ended") change = { phase: "ended", open: false, endedAt: now };
    else change = { phase: "lobby", questionId: null, openedAt: null, closesAt: null };
    await this.prisma.client.quizRun.update({ where: { id: runId }, data: change });
    await this.announce(runId);
    return this.view(await this.run(runId), { host: true });
  }

  /** A run as its presenter (signed in) or a phone in it (its token) sees it. */
  async get(runId: string, token: string | undefined, bearer: string | undefined): Promise<QuizRunView> {
    if (token) {
      const participant = await this.participant(runId, token);
      return this.view(await this.run(runId), { host: false, participant });
    }
    const user = bearer ? await this.signedIn(bearer) : null;
    if (!user) throw new UnauthorizedException("Join the run first");
    const run = await this.hosted(user, runId);
    return this.view(run, { host: true });
  }

  /** A run as its code opens it: what it is, before joining. */
  async atCode(typed: string): Promise<QuizRunAtCode> {
    const run = await this.byCode(typed);
    const participants = await this.prisma.client.quizParticipant.count({ where: { runId: run.id } });
    return { code: run.code, name: run.quiz.name, phase: run.phase as QuizRunPhase, joinable: participants < QUIZ_RUN_LIMITS.participants };
  }

  /**
   * Joins a run: signed in, under their first name (again from any device: the
   * same player); otherwise under the name they typed. A phone joining again
   * with its token is the same player.
   */
  async join(typed: string, data: JoinQuizRunRequest, bearer: string | undefined): Promise<QuizRunJoined> {
    const run = await this.byCode(typed);
    if (data.token) {
      const known = await this.prisma.client.quizParticipant.findFirst({ where: { runId: run.id, tokenHash: hash(data.token) }, select: PARTICIPANT_SELECT });
      if (known) return { token: data.token, run: await this.view(await this.run(run.id), { host: false, participant: known }) };
    }
    const user = bearer ? await this.signedIn(bearer) : null;
    const token = randomBytes(24).toString("base64url");
    if (user) {
      const again = await this.prisma.client.quizParticipant.findUnique({ where: { runId_userId: { runId: run.id, userId: user.id } }, select: { id: true } });
      if (again) {
        const participant = await this.prisma.client.quizParticipant.update({ where: { id: again.id }, data: { tokenHash: hash(token) }, select: PARTICIPANT_SELECT });
        return { token, run: await this.view(await this.run(run.id), { host: false, participant }) };
      }
    }
    const name = user ? user.firstName : data.name;
    if (!name) throw new BadRequestException(["name is required"]);
    if ((await this.prisma.client.quizParticipant.count({ where: { runId: run.id } })) >= QUIZ_RUN_LIMITS.participants) {
      throw new ConflictException({ code: "QUIZ_RUN_FULL", message: `This run is full: ${QUIZ_RUN_LIMITS.participants} people play at most` });
    }
    const participant = await this.prisma.client.quizParticipant
      .create({ data: { runId: run.id, name: name.slice(0, QUIZ_RUN_LIMITS.name), userId: user?.id ?? null, tokenHash: hash(token) }, select: PARTICIPANT_SELECT })
      .catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictException("Already joined: join again from the same device");
        throw err;
      });
    this.announceSoon(run.id);
    return { token, run: await this.view(await this.run(run.id), { host: false, participant }) };
  }

  /** A phone's answer to the question asked: once, while its time runs; scored by how right and how quick. */
  async answer(runId: string, token: string | undefined, data: QuizAnswerRequest): Promise<QuizRunView> {
    if (!token) throw new UnauthorizedException("Join the run first");
    const participant = await this.participant(runId, token);
    const run = await this.run(runId);
    const now = Date.now();
    if (!run.open || run.phase !== "asking" || run.questionId !== data.questionId || (run.closesAt && now > run.closesAt.getTime() + QUIZ_ANSWER_GRACE_MS)) {
      throw new ConflictException({ code: "QUIZ_ANSWER_CLOSED", message: "This question isn't open for answers" });
    }
    const question = readQuizDocument(run.quiz.document).questions.find((one) => one.id === data.questionId);
    if (!question) throw new ConflictException({ code: "QUIZ_ANSWER_CLOSED", message: "This question isn't open for answers" });
    if (question.kind === "slide") throw new ConflictException({ code: "QUIZ_ANSWER_CLOSED", message: "A slide takes no answers" });
    const choiceIds = [...new Set(data.choiceIds ?? [])];
    const problem = answerProblem(question, choiceIds, data);
    if (problem) throw new BadRequestException([problem]);
    const ms = Math.max(0, now - (run.openedAt?.getTime() ?? now));
    const { correct, closeness } = question.kind === "text" ? { correct: null, closeness: 1 } : quizAnswerCheck(question, { choiceIds, value: data.value, pin: data.pin });
    const points = quizAnswerPoints(question, correct === true, ms, closeness);
    try {
      await this.prisma.client.$transaction([
        this.prisma.client.quizAnswer.create({ data: { runId, participantId: participant.id, questionId: question.id, choiceIds, text: question.kind === "text" ? (data.text ?? null) : null, value: question.kind === "slider" ? (data.value ?? null) : null, pinX: question.kind === "pin" ? (data.pin?.x ?? null) : null, pinY: question.kind === "pin" ? (data.pin?.y ?? null) : null, correct, points, ms } }),
        this.prisma.client.quizParticipant.update({ where: { id: participant.id }, data: { score: { increment: points } } }),
      ]);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictException({ code: "QUIZ_ANSWERED", message: "Already answered" });
      throw err;
    }
    this.announceSoon(runId);
    return this.view(run, { host: false, participant: { ...participant, score: participant.score + points } });
  }

  /** Whether a run can be watched for changes (the sync socket): it's still open. What it shows is read with the watcher's own rights. */
  async watchable(runId: string): Promise<boolean> {
    return !!(await this.prisma.client.quizRun.findFirst({ where: { id: runId, open: true }, select: { id: true } }));
  }

  private async view(run: RunRow, looker: Looker): Promise<QuizRunView> {
    const document = readQuizDocument(run.quiz.document);
    const phase = run.phase as QuizRunPhase;
    const index = run.questionId ? document.questions.findIndex((one) => one.id === run.questionId) : -1;
    const question = index >= 0 ? document.questions[index]! : null;
    const shown = phase === "results" || phase === "ended";
    const [participants, answers, mine, best] = await Promise.all([
      this.prisma.client.quizParticipant.count({ where: { runId: run.id } }),
      question ? this.prisma.client.quizAnswer.findMany({ where: { runId: run.id, questionId: question.id }, select: { choiceIds: true, text: true, value: true, pinX: true, pinY: true, correct: true } }) : Promise.resolve([]),
      !looker.host && question ? this.prisma.client.quizAnswer.findUnique({ where: { participantId_questionId: { participantId: looker.participant.id, questionId: question.id } }, select: { choiceIds: true, text: true, value: true, pinX: true, pinY: true, correct: true, points: true } }) : Promise.resolve(null),
      shown || (looker.host && phase !== "asking") ? this.prisma.client.quizParticipant.findMany({ where: { runId: run.id }, select: { id: true, name: true, score: true }, orderBy: [{ score: "desc" }, { joinedAt: "asc" }], take: STANDINGS }) : Promise.resolve(null),
    ]);
    const sees = looker.host || shown;
    const counts = question && sees && question.kind !== "order" ? question.choices.map((choice) => answers.filter((answer) => answer.choiceIds.includes(choice.id)).length) : null;
    const words = question?.kind === "text" && sees ? answers.flatMap((answer) => (answer.text ? [answer.text] : [])) : null;
    const values = question?.kind === "slider" && sees ? answers.flatMap((answer) => (answer.value !== null ? [answer.value] : [])) : null;
    const pins = question?.kind === "pin" && sees ? answers.flatMap((answer) => (answer.pinX !== null && answer.pinY !== null ? [{ x: answer.pinX, y: answer.pinY }] : [])) : null;
    const right = question && sees && quizQuestionIsScored(question) ? answers.filter((answer) => answer.correct).length : null;
    return {
      id: run.id,
      quizId: run.quizId,
      name: run.quiz.name,
      code: run.code,
      joinUrl: joinUrl(run.code),
      phase,
      question: question ? (looker.host || shown ? question : quizQuestionForPhones(question)) : null,
      index: index >= 0 ? index : null,
      total: document.questions.length,
      number: question && quizAsks(question) ? quizQuestionNumber(document, index).number : null,
      of: document.questions.filter(quizAsks).length,
      openedAt: run.openedAt?.getTime() ?? null,
      closesAt: run.closesAt?.getTime() ?? null,
      now: Date.now(),
      participants,
      answered: answers.length,
      counts,
      words,
      values,
      pins,
      right,
      files: presentQuizFiles(run.quiz.files),
      host: looker.host,
      you: looker.host
        ? null
        : {
            id: looker.participant.id,
            name: looker.participant.name,
            // A question's points count once its results are shown: until then, not even its own phone knows.
            score: shown || !mine ? looker.participant.score : looker.participant.score - mine.points,
            answer: mine ? { choiceIds: mine.choiceIds, text: mine.text, value: mine.value, pin: mine.pinX !== null && mine.pinY !== null ? { x: mine.pinX, y: mine.pinY } : null, correct: shown ? mine.correct : null, points: shown ? mine.points : 0 } : null,
          },
      standings: best ? best.map((one) => ({ name: one.name, score: one.score, ...(!looker.host && one.id === looker.participant.id ? { you: true as const } : {}) })) : null,
    };
  }

  private async run(runId: string): Promise<RunRow> {
    const run = await this.prisma.client.quizRun.findUnique({ where: { id: runId }, select: RUN_SELECT });
    if (!run) throw new NotFoundException("Run not found");
    return run;
  }

  private async byCode(typed: string): Promise<RunRow> {
    const code = normalizeQuizRunCode(typed);
    const found = code.length === QUIZ_RUN_CODE_LENGTH ? await this.prisma.client.quizRun.findFirst({ where: { code, open: true }, select: RUN_SELECT, orderBy: { createdAt: "desc" } }) : null;
    if (!found) throw new NotFoundException({ code: "QUIZ_RUN_NOT_FOUND", message: "No quiz is running with this code" });
    return found;
  }

  /** The run, for its presenter: whoever started it, or someone who can edit its quiz. */
  private async hosted(user: AuthenticatedUser, runId: string): Promise<RunRow> {
    const run = await this.run(runId);
    if (run.hostUserId !== user.id && !(await this.access.canEdit(user, run.quiz))) throw new NotFoundException("Run not found");
    return run;
  }

  private async participant(runId: string, token: string): Promise<ParticipantRow> {
    const participant = await this.prisma.client.quizParticipant.findFirst({ where: { runId, tokenHash: hash(token) }, select: PARTICIPANT_SELECT });
    if (!participant) throw new UnauthorizedException("Join the run first");
    return participant;
  }

  /** Whether they can edit a deck that shows this quiz. */
  private async editsDeckShowing(user: AuthenticatedUser, deckId: string, quizId: string): Promise<boolean> {
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { document: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!deck || !(await this.access.canEdit(user, deck))) return false;
    return deckQuizIds(readDeckDocument(deck.document)).includes(quizId);
  }

  /** Someone signed in on a public route (a phone joining): the bearer's, if it's good; nobody otherwise. */
  private async signedIn(bearer: string): Promise<(AuthenticatedUser & { firstName: string }) | null> {
    const token = bearer.startsWith("Bearer ") ? bearer.slice(7) : bearer;
    const payload = await this.jwt.verify(token).catch(() => null);
    if (!payload?.sub) return null;
    const user = await this.prisma.client.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, isGlobalAdmin: true, bannedAt: true, deletedAt: true, displayName: true, firstName: true } });
    if (!user || user.bannedAt || user.deletedAt) return null;
    const firstName = (user.firstName?.trim() || user.displayName.trim().split(/\s+/)[0] || "Player").slice(0, QUIZ_RUN_LIMITS.name);
    return { id: user.id, email: user.email, isGlobalAdmin: user.isGlobalAdmin, isReviewer: false, firstName };
  }

  private async announce(runId: string): Promise<void> {
    await redis()
      .publish(QUIZ_CHANNEL, runId)
      .catch(() => undefined);
  }

  /** Answers and people joining: announced together, a few times a second at most. */
  private announceSoon(runId: string) {
    if (this.pending.has(runId)) return;
    this.pending.set(
      runId,
      setTimeout(() => {
        this.pending.delete(runId);
        void this.announce(runId);
      }, ANSWER_ANNOUNCE_MS),
    );
  }
}

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function joinUrl(code: string): string {
  const base = screenUrl();
  return base ? `${base.replace(/\/$/, "")}/j/${code}` : `/j/${code}`;
}

/** What's wrong with an answer to a question, worded as a request's message; null when it's a fine one. */
function answerProblem(question: QuizQuestion, choiceIds: string[], data: Pick<QuizAnswerRequest, "text" | "value" | "pin">): string | null {
  if (question.kind === "text") return data.text ? null : "text is required";
  if (question.kind === "slider") {
    const slider = question.slider!;
    if (typeof data.value !== "number") return "value is required";
    return data.value >= slider.min && data.value <= slider.max ? null : `value must be between ${slider.min} and ${slider.max}`;
  }
  if (question.kind === "pin") return data.pin ? null : "pin is required";
  if (choiceIds.some((id) => !question.choices.some((choice) => choice.id === id))) return "choiceIds must be the question's choices";
  if (question.kind === "order") return choiceIds.length === question.choices.length && new Set(choiceIds).size === choiceIds.length ? null : "choiceIds must hold every tile, in the order put";
  if (question.kind === "multiple") return choiceIds.length > 0 ? null : "choiceIds must hold at least one choice";
  return choiceIds.length === 1 ? null : "choiceIds must hold one choice";
}
