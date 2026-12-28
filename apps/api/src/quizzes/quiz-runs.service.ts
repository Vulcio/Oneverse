import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
  deckQuizIds,
  deckSlides,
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
  quizRunTarget,
  quizCloud,
  quizWordKey,
  readDeckDocument,
  readQuizDocument,
  setItemQuizDocument,
  type DeckQuizzes,
  type JoinQuizRunRequest,
  type MoveQuizRunRequest,
  type QuizAnswerRequest,
  type QuizQuestion,
  type QuizRunAtCode,
  type QuizRunJoined,
  type QuizRunPhase,
  type QuizRunResults,
  type HideQuizWordRequest,
  type QuizClockRequest,
  type QuizRunSummary,
  type QuizJoiningRequest,
  type QuizRunView,
  type StartQuizRunRequest,
  type SyncPresenting,
} from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { JwtVerifierService } from "../auth/jwt-verifier.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { screenUrl } from "../common/utils/web-apps.js";
import { redis } from "../jobs/redis.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { capabilitiesIn } from "../roles/capabilities.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { presentQuizFiles, QUIZ_FILE_SELECT } from "./quiz-files.js";
import { isBadWords } from "./word-filter.js";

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
  setlistId: true,
  phase: true,
  questionId: true,
  openedAt: true,
  closesAt: true,
  pausedAt: true,
  leftMs: true,
  pausedMs: true,
  joiningClosed: true,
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

/** A run as the Results page lists it (issue #711). */
const SUMMARY_SELECT = {
  id: true,
  code: true,
  createdAt: true,
  endedAt: true,
  open: true,
  phase: true,
  deckId: true,
  setlistId: true,
  setlist: { select: { name: true } },
  host: { select: { displayName: true } },
  _count: { select: { participants: true, answers: true } },
} as const satisfies Prisma.QuizRunSelect;

const PARTICIPANT_SELECT = { id: true, name: true, score: true, runId: true, joinedAt: true } as const satisfies Prisma.QuizParticipantSelect;
type ParticipantRow = Prisma.QuizParticipantGetPayload<{ select: typeof PARTICIPANT_SELECT }>;

/** Who's looking at a run: its presenter, a phone in it, or a set's screens and console following it in Live (issue #709). */
type Looker = { host: true } | { host: false; participant: ParticipantRow } | { host: false; viewer: true; console?: true };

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
      throw new ForbiddenException("Only the quiz's editors, or the editors of a presentation showing it, start it");
    }
    const open = await this.prisma.client.quizRun.findFirst({ where: { quizId, hostUserId: user.id, open: true, setlistId: null }, select: { id: true }, orderBy: { createdAt: "desc" } });
    if (open) return this.view(await this.run(open.id), { host: true });
    return this.view(await this.run(await this.create({ quizId, hostUserId: user.id, deckId: data.deckId ?? null, setlistId: null })), { host: true });
  }

  /** A new run with a code no open run has. */
  private async create(data: { quizId: string; hostUserId: string | null; deckId: string | null; setlistId: string | null }, db: Prisma.TransactionClient = this.prisma.client): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = Array.from({ length: QUIZ_RUN_CODE_LENGTH }, () => QUIZ_RUN_CODE_ALPHABET[randomInt(QUIZ_RUN_CODE_ALPHABET.length)]).join("");
      if (await db.quizRun.findFirst({ where: { code, open: true }, select: { id: true } })) continue;
      return (await db.quizRun.create({ data: { ...data, code }, select: { id: true } })).id;
    }
    throw new ConflictException("No code is free: try again");
  }

  /** Moves a run: a question asked (its time starts), its results (its time stops), back to waiting, or over. */
  async move(user: AuthenticatedUser, runId: string, data: MoveQuizRunRequest): Promise<QuizRunView> {
    const run = await this.hosted(user, runId);
    if (!run.open) throw new ConflictException({ code: "QUIZ_RUN_ENDED", message: "This run is over" });
    if (await this.moveRun(run, data)) await this.announce(runId, run.setlistId);
    return this.view(await this.run(runId), { host: true });
  }

  /** A run moved, whoever moves it: its presenter, or Live following what's presented (issue #709). Whether it changed, for the caller to announce once it's saved. */
  private async moveRun(run: RunRow, data: MoveQuizRunRequest, db: Prisma.TransactionClient = this.prisma.client): Promise<boolean> {
    const runId = run.id;
    const now = new Date();
    let change: Prisma.QuizRunUpdateInput;
    if (data.phase === "asking" || data.phase === "results" || data.phase === "leaderboard") {
      const question = readQuizDocument(run.quiz.document).questions.find((one) => one.id === data.questionId);
      if (!question) throw new BadRequestException(["questionId must be one of the quiz's questions"]);
      if (data.phase === "asking") {
        // Already asked: as it is, paused or given more time (issue #714). Asked again later: its time starts again; answers given stay.
        if (run.phase === "asking" && run.questionId === question.id) return false;
        change = { phase: "asking", questionId: question.id, openedAt: now, closesAt: question.seconds ? new Date(now.getTime() + question.seconds * 1000) : null, pausedAt: null, leftMs: null, pausedMs: 0 };
      } else {
        // Its results, or the leaderboard after them (issue #711): answering stops.
        const stillOpen = run.questionId === question.id && (!!run.pausedAt || !run.closesAt || run.closesAt > now);
        change = { phase: data.phase, questionId: question.id, pausedAt: null, leftMs: null, ...(run.questionId === question.id ? { closesAt: stillOpen ? now : run.closesAt } : { openedAt: null, closesAt: null }) };
      }
    } else if (data.phase === "podium") {
      // The final scores (issue #711): no question asked any more.
      change = { phase: "podium", questionId: null, openedAt: null, closesAt: null, pausedAt: null, leftMs: null };
    } else if (data.phase === "ended") change = { phase: "ended", open: false, endedAt: now };
    else change = { phase: "lobby", questionId: null, openedAt: null, closesAt: null, pausedAt: null, leftMs: null };
    await db.quizRun.update({ where: { id: runId }, data: change });
    return true;
  }

  /**
   * The question asked's clock (issue #714), for whoever runs it: paused
   * (answers wait, its time left kept), going again, more time, or answers
   * closed now.
   */
  async clock(user: AuthenticatedUser, runId: string, data: QuizClockRequest): Promise<QuizRunView> {
    const run = await this.hosted(user, runId);
    if (!run.open || run.phase !== "asking") throw new ConflictException({ code: "QUIZ_NOT_ASKING", message: "No question is being asked" });
    const now = new Date();
    const left = run.closesAt ? Math.max(0, run.closesAt.getTime() - now.getTime()) : null;
    let change: Prisma.QuizRunUpdateInput | null = null;
    if (data.action === "pause" && !run.pausedAt) change = { pausedAt: now, leftMs: left };
    else if (data.action === "resume" && run.pausedAt) {
      change = { pausedAt: null, leftMs: null, pausedMs: run.pausedMs + (now.getTime() - run.pausedAt.getTime()), closesAt: run.leftMs === null ? null : new Date(now.getTime() + run.leftMs) };
    } else if (data.action === "more") {
      const more = (data.seconds ?? 10) * 1000;
      // With no limit there's no time to add to.
      if (run.pausedAt && run.leftMs !== null) change = { leftMs: run.leftMs + more };
      else if (!run.pausedAt && left !== null) change = { closesAt: new Date(now.getTime() + left + more) };
    } else if (data.action === "close") {
      change = { closesAt: now, pausedAt: null, leftMs: null, ...(run.pausedAt ? { pausedMs: run.pausedMs + (now.getTime() - run.pausedAt.getTime()) } : {}) };
    }
    if (change) {
      await this.prisma.client.quizRun.update({ where: { id: runId }, data: change });
      await this.announce(runId, run.setlistId);
    }
    return this.view(await this.run(runId), { host: true });
  }

  /** Joining closed to new people, or open again (issue #783), by whoever runs it. */
  async joining(user: AuthenticatedUser, runId: string, data: QuizJoiningRequest): Promise<QuizRunView> {
    const run = await this.hosted(user, runId);
    if (!run.open) throw new ConflictException({ code: "QUIZ_RUN_ENDED", message: "This run is over" });
    if (run.joiningClosed === data.open) {
      await this.prisma.client.quizRun.update({ where: { id: runId }, data: { joiningClosed: !data.open } });
      await this.announce(runId, run.setlistId);
    }
    return this.view(await this.run(runId), { host: true });
  }

  /** Someone taken out of a run by whoever runs it (issue #714), their answers with them: a name that can't be shown. */
  async removePlayer(user: AuthenticatedUser, runId: string, participantId: string): Promise<void> {
    const run = await this.hosted(user, runId);
    const removed = await this.prisma.client.quizParticipant.deleteMany({ where: { id: participantId, runId } });
    if (removed.count === 0) throw new NotFoundException("Player not found");
    await this.announce(runId, run.setlistId);
  }

  /**
   * Live following what's presented (issue #709): a set's Quiz slide shown
   * starts its quiz's run for the set (once: one open run per quiz and set),
   * and each step moves it - people joining, a question asked, its results.
   * Whoever may present the set runs its quizzes; the run's host is who
   * first showed it (none for a screen's remote). Steps come in quick
   * succession, to any of the API's instances: they're followed one at a
   * time for a set, each going to what's `shown` when its turn comes, so the
   * run ends up on the last one (issue #789).
   */
  async followLive(setId: string, shown: () => Promise<SyncPresenting | null | undefined>, userId: string | null): Promise<void> {
    const changed = await this.prisma.client.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quiz-live:${setId}`}))`;
        return this.followStep(tx, setId, await shown(), userId);
      },
      { maxWait: 20_000, timeout: 20_000 },
    );
    if (changed) await this.announce(changed, setId);
  }

  /** The set's quiz put where what's presented says: the run that changed, if one did. */
  private async followStep(tx: Prisma.TransactionClient, setId: string, presenting: SyncPresenting | null | undefined, userId: string | null): Promise<string | null> {
    if (!presenting || presenting.black) return null;
    const item = await tx.setlistItem.findFirst({ where: { id: presenting.itemId, setlistId: setId }, select: { id: true, deck: { select: { id: true, document: true } }, quiz: { select: { id: true } } } });
    const document = item?.deck ? readDeckDocument(item.deck.document) : item?.quiz ? setItemQuizDocument(item.quiz.id, item.id) : null;
    if (!item || !document) return null;
    const quizIds = deckQuizIds(document);
    if (quizIds.length === 0) return null;
    const rows = await tx.quiz.findMany({ where: { id: { in: quizIds } }, select: { id: true, name: true, document: true } });
    const quizzes: DeckQuizzes = Object.fromEntries(rows.map((row) => [row.id, { name: row.name, document: readQuizDocument(row.document), files: [] }]));
    const shown = deckSlides({ slides: document.slides, quizzes })[presenting.slide]?.deck;
    const quizId = shown && document.slides.find((slide) => slide.id === shown.slideId)?.quiz?.quizId;
    const quiz = quizId ? quizzes[quizId] : null;
    if (!quizId || !quiz) return null;
    const target = quizRunTarget(quiz.document, shown.step ?? 0);
    if (!target) return null;
    const open = await tx.quizRun.findFirst({ where: { quizId, setlistId: setId, open: true }, select: { id: true }, orderBy: { createdAt: "desc" } });
    const run = await this.run(open?.id ?? (await this.create({ quizId, hostUserId: userId, deckId: item.deck?.id ?? null, setlistId: setId }, tx)), tx);
    // Already there (the same slide sent again, a screen reconnecting): its time keeps running.
    const there = run.phase === target.phase && (target.phase === "lobby" || target.phase === "podium" || run.questionId === target.questionId);
    const moved = !there && (await this.moveRun(run, target, tx));
    // A new run is announced at once, even when it starts where it should be (the join step).
    return moved || !open ? run.id : null;
  }

  /** A set's quizzes played from Live and still open (issue #709), as its screens and console see them. */
  async ofSet(setId: string, user?: AuthenticatedUser): Promise<QuizRunView[]> {
    const console = !!user && (await this.runsScreensOf(user, setId));
    const runs = await this.prisma.client.quizRun.findMany({ where: { setlistId: setId, open: true }, select: { id: true }, orderBy: { createdAt: "asc" } });
    // The console (issue #713) also gets the words given, to hide one by hand; the screens never do.
    return Promise.all(runs.map(async (one) => this.view(await this.run(one.id), console ? { host: false, viewer: true, console: true } : { host: false, viewer: true })));
  }

  /** A set's Live ended (issue #709): its quizzes end with it. */
  async endForSet(setId: string): Promise<void> {
    const runs = await this.prisma.client.quizRun.findMany({ where: { setlistId: setId, open: true }, select: { id: true } });
    if (runs.length === 0) return;
    await this.prisma.client.quizRun.updateMany({ where: { id: { in: runs.map((run) => run.id) } }, data: { phase: "ended", open: false, endedAt: new Date() } });
    await Promise.all(runs.map((run) => this.announce(run.id, setId)));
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
    return { code: run.code, name: run.quiz.name, phase: run.phase as QuizRunPhase, joinable: !run.joiningClosed && participants < QUIZ_RUN_LIMITS.participants, joiningClosed: run.joiningClosed };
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
    const participant = await this.addPlayer({ runId: run.id, name: name.slice(0, QUIZ_RUN_LIMITS.name), userId: user?.id ?? null, tokenHash: hash(token) })
      .catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictException("Already joined: join again from the same device");
        throw err;
      });
    this.announceSoon(run.id, run.setlistId);
    return { token, run: await this.view(await this.run(run.id), { host: false, participant }) };
  }

  /**
   * A new player, if there's room and joining is open. The run's row is held
   * while they're counted, so people joining at once are let in one after
   * the other and never go past the limit (issue #783).
   */
  private async addPlayer(data: Prisma.QuizParticipantUncheckedCreateInput): Promise<ParticipantRow> {
    return this.prisma.client.$transaction(
      async (tx) => {
        const [run] = await tx.$queryRaw<{ open: boolean; joiningClosed: boolean }[]>`SELECT open, "joiningClosed" FROM "QuizRun" WHERE id = ${data.runId} FOR NO KEY UPDATE`;
        if (!run?.open) throw new NotFoundException({ code: "QUIZ_RUN_NOT_FOUND", message: "No quiz is running with this code" });
        if (run.joiningClosed) throw new ConflictException({ code: "QUIZ_JOINING_CLOSED", message: "Joining is closed for this quiz" });
        if ((await tx.quizParticipant.count({ where: { runId: data.runId } })) >= QUIZ_RUN_LIMITS.participants) {
          throw new ConflictException({ code: "QUIZ_RUN_FULL", message: `This run is full: ${QUIZ_RUN_LIMITS.participants} people play at most` });
        }
        return tx.quizParticipant.create({ data, select: PARTICIPANT_SELECT });
      },
      // A whole room joins at once: they wait their turn.
      { maxWait: 20_000, timeout: 20_000 },
    );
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
    if (run.pausedAt) throw new ConflictException({ code: "QUIZ_PAUSED", message: "The quiz is paused: answer when it starts again" });
    const question = readQuizDocument(run.quiz.document).questions.find((one) => one.id === data.questionId);
    if (!question) throw new ConflictException({ code: "QUIZ_ANSWER_CLOSED", message: "This question isn't open for answers" });
    if (question.kind === "slide") throw new ConflictException({ code: "QUIZ_ANSWER_CLOSED", message: "A slide takes no answers" });
    const choiceIds = [...new Set(data.choiceIds ?? [])];
    const problem = answerProblem(question, choiceIds, data);
    if (problem) throw new BadRequestException([problem]);
    // How quick, the time it was paused left out (issue #714).
    const ms = Math.max(0, now - (run.openedAt?.getTime() ?? now) - run.pausedMs);
    const { correct, closeness } = question.kind === "text" ? { correct: null, closeness: 1 } : quizAnswerCheck(question, { choiceIds, value: data.value, pin: data.pin });
    // Words checked first (issue #713): one on a bad-word list is kept, never shown.
    const words = question.kind === "cloud" ? (data.words ?? []) : [];
    const given = question.kind === "text" && data.text ? [data.text] : words;
    // Kept off too: a word whoever runs it already hid for this question, and, when each is shown by hand, one not shown yet.
    const before = given.length ? await this.wordsSoFar(runId, question.id) : { hidden: new Set<string>(), shown: new Set<string>() };
    const waits = question.kind === "cloud" && question.reveal === "approved";
    const hiddenWords = [...new Set(given.filter((word) => isBadWords(word) || before.hidden.has(quizWordKey(word)) || (waits && !before.shown.has(quizWordKey(word)))).map(quizWordKey))];
    const points = quizAnswerPoints(question, correct === true, ms, closeness);
    try {
      await this.prisma.client.$transaction([
        this.prisma.client.quizAnswer.create({ data: { runId, participantId: participant.id, questionId: question.id, choiceIds, text: question.kind === "text" ? (data.text ?? null) : null, words, hiddenWords, value: question.kind === "slider" || question.kind === "rating" ? (data.value ?? null) : null, pinX: question.kind === "pin" ? (data.pin?.x ?? null) : null, pinY: question.kind === "pin" ? (data.pin?.y ?? null) : null, correct, points, ms } }),
        this.prisma.client.quizParticipant.update({ where: { id: participant.id }, data: { score: { increment: points } } }),
      ]);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictException({ code: "QUIZ_ANSWERED", message: "Already answered" });
      throw err;
    }
    this.announceSoon(runId, run.setlistId);
    return this.view(run, { host: false, participant: { ...participant, score: participant.score + points } });
  }

  /** A quiz's runs for its Results page (issue #711): every one for its editors, their own for someone who ran one. */
  async forQuiz(user: AuthenticatedUser, quizId: string): Promise<QuizRunSummary[]> {
    const quiz = await this.prisma.client.quiz.findUnique({ where: { id: quizId }, select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!quiz || !(await this.access.canSeeQuiz(user, quiz))) throw new NotFoundException("Quiz not found");
    const all = await this.access.canEdit(user, quiz);
    const runs = await this.prisma.client.quizRun.findMany({ where: { quizId, ...(all ? {} : { hostUserId: user.id }) }, select: SUMMARY_SELECT, orderBy: { createdAt: "desc" } });
    return this.summaries(runs);
  }

  /** A run's results (issue #711): its players ranked, each question asked counted. */
  async results(user: AuthenticatedUser, runId: string): Promise<QuizRunResults> {
    const run = await this.readable(user, runId);
    const document = readQuizDocument(run.quiz.document);
    const [players, answers] = await Promise.all([
      this.prisma.client.quizParticipant.findMany({ where: { runId }, select: { id: true, name: true, score: true }, orderBy: [{ score: "desc" }, { joinedAt: "asc" }] }),
      this.prisma.client.quizAnswer.findMany({ where: { runId }, select: { participantId: true, questionId: true, choiceIds: true, text: true, words: true, hiddenWords: true, value: true, correct: true, ms: true } }),
    ]);
    const [summary] = await this.summaries([run]);
    const asked = document.questions.filter(quizAsks);
    return {
      run: summary!,
      quizId: run.quizId,
      quizName: run.quiz.name,
      players: players.map((player, index) => {
        const theirs = answers.filter((answer) => answer.participantId === player.id);
        return { id: player.id, place: index + 1, name: player.name, score: player.score, right: theirs.filter((answer) => answer.correct === true).length, answered: theirs.length };
      }),
      questions: asked.map((question, index) => {
        const given = answers.filter((answer) => answer.questionId === question.id);
        const scored = question.kind !== "text" && quizQuestionIsScored(question);
        return {
          id: question.id,
          number: index + 1,
          prompt: question.prompt,
          kind: question.kind,
          anonymous: !!question.anonymous,
          answered: given.length,
          right: scored ? given.filter((answer) => answer.correct === true).length : null,
          // A Puzzle's tile: how many put it in its right place; any other choice: how many chose it.
          choices: question.choices.map((choice, at) => ({ id: choice.id, text: choice.text, correct: question.kind === "order" || !!choice.correct, count: given.filter((answer) => (question.kind === "order" ? answer.choiceIds[at] === choice.id : answer.choiceIds.includes(choice.id))).length })),
          words: question.kind === "text" || question.kind === "cloud" ? wordsReviewed(given) : [],
          values: question.kind === "slider" || question.kind === "rating" ? given.flatMap((answer) => (answer.value !== null ? [answer.value] : [])) : [],
          averageMs: given.length ? Math.round(given.reduce((sum, answer) => sum + answer.ms, 0) / given.length) : null,
        };
      }),
    };
  }

  /** A run's results as a spreadsheet (issue #711): a row a player, each question's answer and points; an anonymous question's answers left blank. */
  async resultsCsv(user: AuthenticatedUser, runId: string): Promise<string> {
    const run = await this.readable(user, runId);
    const document = readQuizDocument(run.quiz.document);
    const asked = document.questions.filter(quizAsks);
    const [players, answers] = await Promise.all([
      this.prisma.client.quizParticipant.findMany({ where: { runId }, select: { id: true, name: true, score: true }, orderBy: [{ score: "desc" }, { joinedAt: "asc" }] }),
      this.prisma.client.quizAnswer.findMany({ where: { runId }, select: { participantId: true, questionId: true, choiceIds: true, text: true, words: true, hiddenWords: true, value: true, pinX: true, pinY: true, correct: true, points: true } }),
    ]);
    const header = ["Place", "Name", "Score", "Right answers", ...asked.flatMap((question, index) => [`${index + 1}. ${question.prompt}`, `${index + 1}. Points`])];
    const rows = players.map((player, index) => {
      const theirs = answers.filter((answer) => answer.participantId === player.id);
      return [
        index + 1,
        player.name,
        player.score,
        theirs.filter((answer) => answer.correct === true).length,
        ...asked.flatMap((question) => {
          const answer = theirs.find((one) => one.questionId === question.id);
          if (!answer) return ["", ""];
          // Words kept off the screens (issue #713) are marked as such.
          const text = question.anonymous ? "" : answerText(question, answer);
          return [answer.hiddenWords.length && text ? answerTextMarked(question, answer) : text, answer.points];
        }),
      ];
    });
    return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  /**
   * A word hidden by hand, or shown again (issue #713): every answer to the
   * question that has it, however it's written. Shown again, it's shown even
   * if a bad-word list caught it: whoever runs the quiz has the last word.
   */
  async hideWord(user: AuthenticatedUser, runId: string, data: HideQuizWordRequest): Promise<void> {
    const run = await this.hosted(user, runId);
    const key = quizWordKey(data.word);
    const answers = await this.prisma.client.quizAnswer.findMany({ where: { runId, questionId: data.questionId }, select: { id: true, text: true, words: true } });
    const having = answers.filter((answer) => [answer.text ?? "", ...answer.words].some((word) => word && quizWordKey(word) === key));
    // One word changed in place, so words hidden or shown at once don't undo each other.
    const ids = having.map((answer) => answer.id);
    if (ids.length && data.hidden) await this.prisma.client.$executeRaw`UPDATE "QuizAnswer" SET "hiddenWords" = array_append("hiddenWords", ${key}) WHERE id = ANY(${ids}) AND NOT (${key} = ANY("hiddenWords"))`;
    else if (ids.length) await this.prisma.client.$executeRaw`UPDATE "QuizAnswer" SET "hiddenWords" = array_remove("hiddenWords", ${key}) WHERE id = ANY(${ids})`;
    await this.announce(runId, run.setlistId);
  }

  /** The words given so far to a question (issue #713), as quizWordKey has them: those hidden, and those shown. */
  private async wordsSoFar(runId: string, questionId: string): Promise<{ hidden: Set<string>; shown: Set<string> }> {
    const answers = await this.prisma.client.quizAnswer.findMany({ where: { runId, questionId }, select: { text: true, words: true, hiddenWords: true } });
    const hidden = new Set(answers.flatMap((answer) => answer.hiddenWords));
    const shown = new Set(answers.flatMap((answer) => [...(answer.text ? [answer.text] : []), ...answer.words].map(quizWordKey).filter((key) => !answer.hiddenWords.includes(key))));
    return { hidden, shown };
  }

  /** A run's results deleted (issue #711), its players and answers with it: once it's over. */
  async remove(user: AuthenticatedUser, runId: string): Promise<void> {
    const run = await this.readable(user, runId);
    if (run.open) throw new ConflictException({ code: "QUIZ_RUN_OPEN", message: "This quiz is still being played: end it first" });
    await this.prisma.client.quizRun.delete({ where: { id: runId } });
  }

  /** The run, for its results: the quiz's editors, and whoever ran it. */
  private async readable(user: AuthenticatedUser, runId: string): Promise<RunRow & Prisma.QuizRunGetPayload<{ select: typeof SUMMARY_SELECT }>> {
    const run = await this.prisma.client.quizRun.findUnique({ where: { id: runId }, select: { ...RUN_SELECT, ...SUMMARY_SELECT } });
    if (!run || !(run.hostUserId === user.id || (await this.access.canEdit(user, run.quiz)))) throw new NotFoundException("Run not found");
    return run;
  }

  private async summaries(runs: Prisma.QuizRunGetPayload<{ select: typeof SUMMARY_SELECT }>[]): Promise<QuizRunSummary[]> {
    const deckIds = [...new Set(runs.flatMap((run) => (run.deckId && !run.setlistId ? [run.deckId] : [])))];
    const decks = deckIds.length ? await this.prisma.client.deck.findMany({ where: { id: { in: deckIds } }, select: { id: true, name: true } }) : [];
    return runs.map((run) => ({
      id: run.id,
      code: run.code,
      createdAt: run.createdAt.toISOString(),
      endedAt: run.endedAt?.toISOString() ?? null,
      open: run.open,
      phase: run.phase as QuizRunPhase,
      players: run._count.participants,
      answers: run._count.answers,
      from: run.setlistId || run.setlist ? { kind: "set", name: run.setlist?.name ?? null } : run.deckId ? { kind: "deck", name: decks.find((deck) => deck.id === run.deckId)?.name ?? null } : null,
      host: run.host?.displayName ?? null,
    }));
  }

  /** Whether a run can be watched for changes (the sync socket): it's still open. What it shows is read with the watcher's own rights. */
  async watchable(runId: string): Promise<boolean> {
    return !!(await this.prisma.client.quizRun.findFirst({ where: { id: runId, open: true }, select: { id: true } }));
  }

  private async view(run: RunRow, looker: Looker): Promise<QuizRunView> {
    const player = "participant" in looker ? looker.participant : null;
    // The set's screens and console (issue #709) see the counts as they come, as its presenter does.
    const follows = looker.host || "viewer" in looker;
    const document = readQuizDocument(run.quiz.document);
    const phase = run.phase as QuizRunPhase;
    const index = run.questionId ? document.questions.findIndex((one) => one.id === run.questionId) : -1;
    const question = index >= 0 ? document.questions[index]! : null;
    const shown = phase === "results" || phase === "leaderboard" || phase === "podium" || phase === "ended";
    // Who's in (issue #714), for whoever runs it, to remove one.
    const reviews = looker.host || ("viewer" in looker && !!looker.console);
    const players = reviews ? await this.prisma.client.quizParticipant.findMany({ where: { runId: run.id }, select: { id: true, name: true }, orderBy: { joinedAt: "asc" } }) : null;
    const [participants, answers, mine, best, ahead] = await Promise.all([
      this.prisma.client.quizParticipant.count({ where: { runId: run.id } }),
      question ? this.prisma.client.quizAnswer.findMany({ where: { runId: run.id, questionId: question.id }, select: { choiceIds: true, text: true, words: true, hiddenWords: true, value: true, pinX: true, pinY: true, correct: true } }) : Promise.resolve([]),
      player && question ? this.prisma.client.quizAnswer.findUnique({ where: { participantId_questionId: { participantId: player.id, questionId: question.id } }, select: { choiceIds: true, text: true, words: true, value: true, pinX: true, pinY: true, correct: true, points: true } }) : Promise.resolve(null),
      shown || (follows && phase !== "asking") ? this.prisma.client.quizParticipant.findMany({ where: { runId: run.id }, select: { id: true, name: true, score: true }, orderBy: [{ score: "desc" }, { joinedAt: "asc" }], take: STANDINGS }) : Promise.resolve(null),
      // A phone's place among everyone (issue #711): those ahead, ties going to who joined first, as the standings have it.
      player && shown ? this.prisma.client.quizParticipant.count({ where: { runId: run.id, OR: [{ score: { gt: player.score } }, { score: player.score, joinedAt: { lt: player.joinedAt } }] } }) : Promise.resolve(null),
    ]);
    const sees = follows || shown;
    const counts = question && sees && question.kind !== "order" ? question.choices.map((choice) => answers.filter((answer) => answer.choiceIds.includes(choice.id)).length) : null;
    // Words (issue #713): never the hidden ones; a word cloud's come to the screens as they're given.
    const visible = (answer: { hiddenWords: string[] }) => (word: string) => !answer.hiddenWords.includes(quizWordKey(word));
    const words = question?.kind === "text" && sees ? answers.flatMap((answer) => (answer.text ? [answer.text] : []).filter(visible(answer))) : null;
    // A cloud kept for its results (issue #713) isn't drawn while it's asked, by anyone: Play's screen is its host's.
    const cloud = question?.kind === "cloud" && sees && !(question.reveal === "results" && phase === "asking") ? quizCloud(answers.flatMap((answer) => answer.words.filter(visible(answer)))) : null;
    const review = reviews && (question?.kind === "text" || question?.kind === "cloud") ? wordsReviewed(answers) : null;
    const values = (question?.kind === "slider" || question?.kind === "rating") && sees ? answers.flatMap((answer) => (answer.value !== null ? [answer.value] : [])) : null;
    const pins = question?.kind === "pin" && sees ? answers.flatMap((answer) => (answer.pinX !== null && answer.pinY !== null ? [{ x: answer.pinX, y: answer.pinY }] : [])) : null;
    const right = question && sees && quizQuestionIsScored(question) ? answers.filter((answer) => answer.correct).length : null;
    return {
      id: run.id,
      quizId: run.quizId,
      name: run.quiz.name,
      code: run.code,
      joinUrl: joinUrl(run.code),
      phase,
      // The console (issue #714) sees the right answers as its presenter does.
      question: question ? (looker.host || shown || reviews ? question : quizQuestionForPhones(question)) : null,
      index: index >= 0 ? index : null,
      total: document.questions.length,
      number: question && quizAsks(question) ? quizQuestionNumber(document, index).number : null,
      of: document.questions.filter(quizAsks).length,
      openedAt: run.openedAt?.getTime() ?? null,
      closesAt: run.closesAt?.getTime() ?? null,
      now: Date.now(),
      paused: run.pausedAt && phase === "asking" ? { left: run.leftMs } : null,
      players,
      participants,
      joiningClosed: run.joiningClosed,
      answered: answers.length,
      counts,
      words,
      cloud,
      review,
      values,
      pins,
      right,
      files: presentQuizFiles(run.quiz.files),
      host: looker.host,
      you: !player
        ? null
        : {
            id: player.id,
            name: player.name,
            // A question's points count once its results are shown: until then, not even its own phone knows.
            score: shown || !mine ? player.score : player.score - mine.points,
            place: ahead === null ? null : ahead + 1,
            answer: mine ? { choiceIds: mine.choiceIds, text: mine.text, words: mine.words, value: mine.value, pin: mine.pinX !== null && mine.pinY !== null ? { x: mine.pinX, y: mine.pinY } : null, correct: shown ? mine.correct : null, points: shown ? mine.points : 0 } : null,
          },
      standings: best ? best.map((one) => ({ name: one.name, score: one.score, ...(player && one.id === player.id ? { you: true as const } : {}) })) : null,
    };
  }

  private async run(runId: string, db: Prisma.TransactionClient = this.prisma.client): Promise<RunRow> {
    const run = await db.quizRun.findUnique({ where: { id: runId }, select: RUN_SELECT });
    if (!run) throw new NotFoundException("Run not found");
    return run;
  }

  private async byCode(typed: string): Promise<RunRow> {
    const code = normalizeQuizRunCode(typed);
    const found = code.length === QUIZ_RUN_CODE_LENGTH ? await this.prisma.client.quizRun.findFirst({ where: { code, open: true }, select: RUN_SELECT, orderBy: { createdAt: "desc" } }) : null;
    if (!found) throw new NotFoundException({ code: "QUIZ_RUN_NOT_FOUND", message: "No quiz is running with this code" });
    return found;
  }

  /** The run, for its presenter: whoever started it, someone who can edit its quiz, or, played from Live, whoever may run the set's screens (issue #709). */
  private async hosted(user: AuthenticatedUser, runId: string): Promise<RunRow> {
    const run = await this.run(runId);
    if (run.hostUserId === user.id || (await this.access.canEdit(user, run.quiz)) || (run.setlistId && (await this.runsScreensOf(user, run.setlistId)))) return run;
    throw new NotFoundException("Run not found");
  }

  /** Whether they may run a set's screens: its editors, or a role's canOperateScreens on its team (as Live has it). */
  private async runsScreensOf(user: AuthenticatedUser, setId: string): Promise<boolean> {
    const set = await this.prisma.client.setlist.findUnique({ where: { id: setId }, select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!set) return false;
    if ((await new SetlistAccessService(this.prisma, this.access).access(user, set)).canEdit) return true;
    return (await capabilitiesIn(this.prisma.client, user.id, set.ownerTeamId)).canOperateScreens;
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

  /** Told to the devices watching the run, and, played from Live, to its set's (issue #709): `runId` or `runId:setId`. */
  private async announce(runId: string, setId?: string | null): Promise<void> {
    await redis()
      .publish(QUIZ_CHANNEL, setId ? `${runId}:${setId}` : runId)
      .catch(() => undefined);
  }

  /** Answers and people joining: announced together, a few times a second at most. */
  private announceSoon(runId: string, setId?: string | null) {
    if (this.pending.has(runId)) return;
    this.pending.set(
      runId,
      setTimeout(() => {
        this.pending.delete(runId);
        void this.announce(runId, setId);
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
function answerProblem(question: QuizQuestion, choiceIds: string[], data: Pick<QuizAnswerRequest, "text" | "value" | "pin" | "words">): string | null {
  if (question.kind === "text") return data.text ? null : "text is required";
  if (question.kind === "cloud") return data.words?.length ? null : "words must hold at least one word";
  if (question.kind === "rating") {
    const max = question.rating?.max ?? 5;
    return typeof data.value === "number" && Number.isInteger(data.value) && data.value >= 1 && data.value <= max ? null : `value must be a whole number from 1 to ${max}`;
  }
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

/** An answer as a spreadsheet cell (issue #711): the choices' words, a Puzzle's order, a number, a spot, words. */
function answerText(question: QuizQuestion, answer: { choiceIds: string[]; text: string | null; words: string[]; value: number | null; pinX: number | null; pinY: number | null }): string {
  if (question.kind === "text") return answer.text ?? "";
  if (question.kind === "cloud") return answer.words.join("; ");
  if (question.kind === "rating") return answer.value === null ? "" : String(answer.value);
  if (question.kind === "slider") return answer.value === null ? "" : `${answer.value}${question.slider?.unit ? ` ${question.slider.unit}` : ""}`;
  if (question.kind === "pin") return answer.pinX === null || answer.pinY === null ? "" : `${Math.round(answer.pinX * 100)}%, ${Math.round(answer.pinY * 100)}%`;
  const words = answer.choiceIds.map((id) => question.choices.find((choice) => choice.id === id)?.text ?? "");
  return words.join(question.kind === "order" ? " > " : "; ");
}

/** A spreadsheet cell: quoted when it needs to be, and never run as a formula. */
function csvCell(value: string | number): string {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The words given to a question (issue #713), counted however they're
 * written, for whoever runs it: hidden when caught by a bad-word list or
 * hidden by hand.
 */
function wordsReviewed(answers: { text: string | null; words: string[]; hiddenWords: string[] }[]): { word: string; count: number; hidden: boolean; caught: boolean }[] {
  const hidden = new Set(answers.flatMap((answer) => answer.hiddenWords));
  return quizCloud(answers.flatMap((answer) => [...(answer.text ? [answer.text] : []), ...answer.words])).map((one) => ({ ...one, hidden: hidden.has(quizWordKey(one.word)), caught: isBadWords(one.word) }));
}

/** An answer's words for the spreadsheet (issue #713), each one kept off the screens marked "(hidden)". */
function answerTextMarked(question: QuizQuestion, answer: { text: string | null; words: string[]; hiddenWords: string[] }): string {
  const mark = (word: string) => (answer.hiddenWords.includes(quizWordKey(word)) ? `(hidden) ${word}` : word);
  if (question.kind === "cloud") return answer.words.map(mark).join("; ");
  return answer.text ? mark(answer.text) : "";
}
