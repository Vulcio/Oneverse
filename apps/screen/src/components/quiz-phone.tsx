import { ApiError, normalizeQuizRunCode, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, QUIZ_RUN_LIMITS, SYNC_PATH, type QuizRunView } from "@oneverse/core";
import { getApiUrl } from "@oneverse/app/public-env";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { cn } from "@oneverse/ui/lib/utils";
import { Check, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";

/** A phone's token for a run's code, kept on the device: reopening the page is the same player. */
const tokenKey = (code: string) => `oneverse.quiz.${code}`;

/**
 * A phone in a quiz run (issue #700), at the screen app's /j/<code>: joined
 * in one tap when signed in at Oneverse (under their first name), otherwise
 * under a nickname. It shows the question asked with its choices' letters and
 * colours, takes one answer, and says whether it was right with the results.
 * It hears the run change on /sync (`quiz-watch`, no account needed) and reads
 * it again with its token.
 */
export function QuizPhone({ code: typed, signedInName }: { code: string; signedInName: string | null }) {
  const { t } = useTranslation();
  const code = normalizeQuizRunCode(typed);
  const [status, setStatus] = useState<"loading" | "join" | "playing" | "missing" | "full">("loading");
  const [quizName, setQuizName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [run, setRun] = useState<QuizRunView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const joined = useCallback(
    (result: { token: string; run: QuizRunView }) => {
      localStorage.setItem(tokenKey(code), result.token);
      setToken(result.token);
      setRun(result.run);
      setStatus("playing");
    },
    [code],
  );

  // Opened: the run, and back in at once with the token this phone was given.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const found = await apiClient.quizRunAtCode(code);
        if (cancelled) return;
        setQuizName(found.name);
        const kept = localStorage.getItem(tokenKey(code));
        if (kept) {
          const again = await apiClient.joinQuizRun(code, { token: kept }).catch(() => null);
          if (cancelled) return;
          if (again) return joined(again);
        }
        setStatus(found.joinable ? "join" : "full");
      } catch {
        if (!cancelled) setStatus("missing");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, joined]);

  const join = async (name?: string) => {
    setBusy(true);
    setError(null);
    try {
      joined(await apiClient.joinQuizRun(code, name ? { name } : {}));
    } catch (err) {
      if (err instanceof ApiError && err.code === "QUIZ_RUN_FULL") setStatus("full");
      else if (err instanceof ApiError && err.status === 404) setStatus("missing");
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (status === "loading") return <Shell><Loader2 className="mx-auto size-8 animate-spin text-white/60" /></Shell>;
  if (status === "missing") return <Shell><p className="text-center text-lg" data-testid="quiz-phone-missing">{t("screens.quizPhone.notFound")}</p><CodeForm /></Shell>;
  if (status === "full") return <Shell><p className="text-center text-lg">{t("screens.quizPhone.full")}</p></Shell>;
  if (status === "join") {
    return (
      <Shell>
        <h1 className="text-center text-2xl font-semibold" data-testid="quiz-phone-name">{quizName}</h1>
        {signedInName ? (
          <Button size="lg" className="h-14 w-full text-lg" disabled={busy} onClick={() => void join()} data-testid="quiz-phone-join-as">
            {t("screens.quizPhone.joinAs", { name: signedInName })}
          </Button>
        ) : (
          <NicknameForm busy={busy} onJoin={(name) => void join(name)} code={code} />
        )}
        {error ? <p className="text-center text-sm text-red-300">{error}</p> : null}
      </Shell>
    );
  }
  return <Playing run={run!} token={token!} onRun={setRun} />;
}

function NicknameForm({ busy, onJoin, code }: { busy: boolean; onJoin: (name: string) => void; code: string }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onJoin(name.trim());
  };
  return (
    <>
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1.5">
          <span className="text-sm text-white/80">{t("screens.quizPhone.nickname")}</span>
          <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={QUIZ_RUN_LIMITS.name} autoComplete="nickname" className="h-12 text-lg" data-testid="quiz-phone-nickname" />
          <span className="block text-xs text-white/60">{t("screens.quizPhone.nicknameHint")}</span>
        </label>
        <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={busy || !name.trim()} data-testid="quiz-phone-join">
          {t("screens.quizPhone.join")}
        </Button>
      </form>
      <p className="text-center text-sm text-white/70">
        {t("screens.quizPhone.orSignIn")}{" "}
        <a className="underline" href={`/auth/sign-in?${new URLSearchParams({ next: `/j/${code}` })}`} data-testid="quiz-phone-sign-in">
          {t("screens.quizPhone.signIn")}
        </a>
      </p>
    </>
  );
}

/** Where to type a code, for /j alone or a code that opened nothing. */
export function CodeForm() {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const clean = normalizeQuizRunCode(code);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (clean.length === 6) window.location.href = `/j/${clean}`;
      }}
    >
      <label className="block space-y-1.5">
        <span className="text-sm text-white/80">{t("screens.quizPhone.codeLabel")}</span>
        <Input value={code} onChange={(event) => setCode(event.target.value)} autoCapitalize="characters" autoComplete="off" placeholder="ABC123" className="h-14 text-center font-mono text-2xl tracking-[0.3em] uppercase" data-testid="quiz-phone-code" />
        <span className="block text-xs text-white/60">{t("screens.quizPhone.codeHint")}</span>
      </label>
      <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={clean.length !== 6} data-testid="quiz-phone-open">
        {t("screens.quizPhone.open")}
      </Button>
    </form>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col justify-center bg-neutral-950 px-5 py-8">
      <div className="mx-auto w-full max-w-sm space-y-6">{children}</div>
    </main>
  );
}

/** Following the run: each change heard on /sync read again with the token; a slow read every few seconds in case the socket drops. */
function useRunFollowing(runId: string, token: string, onRun: (run: QuizRunView) => void) {
  const [online, setOnline] = useState(true);
  const latest = useRef(onRun);
  latest.current = onRun;
  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const refresh = () =>
      void apiClient
        .getQuizRun(runId, token)
        .then((run) => !stopped && latest.current(run))
        .catch(() => undefined);
    const connect = () => {
      socket = new WebSocket(`${getApiUrl().replace(/^http/, "ws")}${SYNC_PATH}`);
      socket.onopen = () => {
        attempts = 0;
        setOnline(true);
        socket?.send(JSON.stringify({ type: "quiz-watch", runId }));
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as { type: string; runId?: string };
        if (message.type === "quiz" && message.runId === runId) refresh();
      };
      socket.onclose = () => {
        if (stopped) return;
        setOnline(false);
        retry = setTimeout(connect, Math.min(10_000, 500 * 2 ** attempts++));
      };
    };
    connect();
    const poll = setInterval(refresh, 8000);
    return () => {
      stopped = true;
      clearInterval(poll);
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [runId, token]);
  return online;
}

/** The seconds left on the question, by the server's clock as the phone last read it. */
const offsets = new WeakMap<QuizRunView, number>();
function useSecondsLeft(run: QuizRunView): number | null {
  // As of when it was read, not each draw.
  if (!offsets.has(run)) offsets.set(run, run.now - Date.now());
  const offset = { current: offsets.get(run)! };
  // Redrawn a few times a second while it runs; the time read as it's drawn.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (run.phase !== "asking" || !run.closesAt) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(timer);
  }, [run.phase, run.closesAt]);
  const now = Date.now();
  if (run.phase !== "asking" || !run.closesAt) return null;
  return Math.max(0, Math.ceil((run.closesAt - (now + offset.current)) / 1000));
}

function Playing({ run, token, onRun }: { run: QuizRunView; token: string; onRun: (run: QuizRunView) => void }) {
  const { t } = useTranslation();
  const online = useRunFollowing(run.id, token, onRun);
  const you = run.you!;
  return (
    <main className="flex min-h-dvh flex-col bg-neutral-950" data-testid="quiz-phone" data-phase={run.phase}>
      <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-sm">
        <span className="truncate font-medium">{run.name}</span>
        <span className="shrink-0 text-white/70" data-testid="quiz-phone-score">
          {you.name} · {you.score}
        </span>
      </header>
      {!online ? <p className="bg-amber-500/20 px-4 py-1 text-center text-xs text-amber-200">{t("screens.quizPhone.offline")}</p> : null}
      <div className="flex flex-1 flex-col px-4 py-5">
        {run.phase === "lobby" || !run.question ? (
          run.phase === "ended" ? (
            <Over run={run} />
          ) : (
            <Centered>
              <p className="text-2xl font-semibold" data-testid="quiz-phone-in">{t("screens.quizPhone.youreIn", { name: you.name })}</p>
              <p className="text-white/70">{t("screens.quizPhone.waiting")}</p>
            </Centered>
          )
        ) : run.phase === "asking" ? (
          <Asking run={run} token={token} onRun={onRun} />
        ) : run.phase === "results" ? (
          <Results run={run} />
        ) : (
          <Over run={run} />
        )}
      </div>
    </main>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="m-auto max-w-sm space-y-3 text-center">{children}</div>;
}

function Asking({ run, token, onRun }: { run: QuizRunView; token: string; onRun: (run: QuizRunView) => void }) {
  const { t } = useTranslation();
  const question = run.question!;
  const left = useSecondsLeft(run);
  const [picked, setPicked] = useState<string[]>([]);
  const [words, setWords] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setPicked([]);
    setWords("");
    setError(null);
  }, [question.id]);
  const answer = run.you?.answer;
  const media = question.media ? run.files.find((file) => file.id === question.media!.file) : undefined;

  const send = async (choiceIds: string[], text?: string) => {
    setSending(true);
    setError(null);
    try {
      onRun(await apiClient.answerQuizRun(run.id, token, { questionId: question.id, choiceIds, ...(text ? { text } : {}) }));
    } catch (err) {
      if (err instanceof ApiError && (err.code === "QUIZ_ANSWERED" || err.code === "QUIZ_ANSWER_CLOSED")) onRun(await apiClient.getQuizRun(run.id, token));
      setError(err instanceof ApiError && err.code === "QUIZ_ANSWER_CLOSED" ? t("screens.quizPhone.tooLate") : err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const header = (
    <div className="flex items-center justify-between text-sm text-white/70">
      <span>{t("screens.quizPhone.question", { index: (run.index ?? 0) + 1, total: run.total })}</span>
      {left !== null ? (
        <span className={cn("tabular-nums", left <= 5 && "text-amber-300")} data-testid="quiz-phone-left">
          {t("screens.quizPhone.secondsLeft", { count: left })}
        </span>
      ) : null}
    </div>
  );

  if (answer) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        {header}
        <Centered>
          <Check className="mx-auto size-12 text-emerald-400" />
          <p className="text-2xl font-semibold" data-testid="quiz-phone-sent">{t("screens.quizPhone.sent")}</p>
          <p className="text-white/70">{t("screens.quizPhone.sentWait")}</p>
        </Centered>
      </div>
    );
  }
  const closed = left === 0;
  return (
    <div className="flex flex-1 flex-col gap-4">
      {header}
      <h2 className="text-xl font-semibold" data-testid="quiz-phone-prompt">{question.prompt}</h2>
      {media?.kind === "picture" ? (
        <img src={media.url} alt="" className="max-h-[30vh] w-full rounded-xl object-contain" data-testid="quiz-phone-picture" />
      ) : media ? (
        <p className="text-sm text-white/70">{t("screens.quizPhone.onScreen")}</p>
      ) : null}
      {question.kind === "text" ? (
        <form
          className="mt-auto space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (words.trim()) void send([], words.trim());
          }}
        >
          <Input value={words} onChange={(event) => setWords(event.target.value)} maxLength={QUIZ_RUN_LIMITS.text} placeholder={t("screens.quizPhone.wordsPlaceholder")} className="h-12 text-lg" data-testid="quiz-phone-words" />
          <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={sending || closed || !words.trim()} data-testid="quiz-phone-send">
            {t("screens.quizPhone.send")}
          </Button>
        </form>
      ) : (
        <>
          {question.kind === "multiple" ? <p className="text-sm text-white/70">{t("screens.quizPhone.pickSeveral")}</p> : null}
          <div className={cn("mt-auto grid gap-3", question.choices.length > 2 && "grid-cols-2")}>
            {question.choices.map((choice, index) => {
              const on = picked.includes(choice.id);
              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={sending || closed}
                  onClick={() => (question.kind === "multiple" ? setPicked(on ? picked.filter((id) => id !== choice.id) : [...picked, choice.id]) : void send([choice.id]))}
                  className={cn("flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl p-4 text-left text-white shadow transition-transform active:scale-95 disabled:opacity-50", on && "ring-4 ring-white")}
                  style={{ backgroundColor: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }}
                  aria-pressed={question.kind === "multiple" ? on : undefined}
                  data-testid="quiz-phone-choice"
                >
                  <span className="text-2xl font-bold">{QUIZ_CHOICE_LETTERS[index]}</span>
                  <span className="text-base font-medium leading-tight">{choice.text}</span>
                </button>
              );
            })}
          </div>
          {question.kind === "multiple" ? (
            <Button size="lg" className="h-14 w-full text-lg" disabled={sending || closed || picked.length === 0} onClick={() => void send(picked)} data-testid="quiz-phone-send">
              {t("screens.quizPhone.send")}
            </Button>
          ) : null}
        </>
      )}
      {closed ? <p className="text-center text-amber-300">{t("screens.quizPhone.tooLate")}</p> : null}
      {error ? <p className="text-center text-sm text-red-300">{error}</p> : null}
    </div>
  );
}

function Results({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  const answer = run.you?.answer ?? null;
  const scored = run.question!.kind !== "text" && run.question!.choices.some((choice) => choice.correct);
  return (
    <Centered>
      {!scored ? (
        <p className="text-2xl font-semibold" data-testid="quiz-phone-result" data-result="poll">
          {answer ? t("screens.quizPhone.thanks") : t("screens.quizPhone.noAnswer")}
        </p>
      ) : answer?.correct ? (
        <>
          <Check className="mx-auto size-16 rounded-full bg-emerald-500 p-2" />
          <p className="text-3xl font-bold" data-testid="quiz-phone-result" data-result="right">{t("screens.quizPhone.right")}</p>
          <p className="text-xl text-emerald-300">{t("screens.quizPhone.points", { count: answer.points })}</p>
        </>
      ) : (
        <>
          <X className="mx-auto size-16 rounded-full bg-red-500 p-2" />
          <p className="text-3xl font-bold" data-testid="quiz-phone-result" data-result={answer ? "wrong" : "none"}>{answer ? t("screens.quizPhone.wrong") : t("screens.quizPhone.noAnswer")}</p>
        </>
      )}
      <p className="text-white/80">{t("screens.quizPhone.score", { count: run.you?.score ?? 0 })}</p>
      <Place run={run} />
    </Centered>
  );
}

function Over({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  return (
    <Centered>
      <p className="text-2xl font-semibold" data-testid="quiz-phone-over">{t("screens.quizPhone.over")}</p>
      <p className="text-xl">{t("screens.quizPhone.score", { count: run.you?.score ?? 0 })}</p>
      <Place run={run} />
      {run.standings && run.standings.length > 0 ? (
        <div className="pt-4 text-left">
          <p className="mb-2 text-sm text-white/70">{t("screens.quizPhone.standings")}</p>
          <ol className="space-y-1">
            {run.standings.map((one, index) => (
              <li key={index} className="flex justify-between rounded-lg bg-white/5 px-3 py-2">
                <span>
                  {index + 1}. {one.name}
                </span>
                <span className="tabular-nums">{one.score}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </Centered>
  );
}

/** Their place among the best scores, when they're in them. */
function Place({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  const at = run.standings?.findIndex((one) => one.you) ?? -1;
  return at >= 0 ? <p className="text-white/70" data-testid="quiz-phone-place">{t("screens.quizPhone.place", { place: at + 1 })}</p> : null;
}
