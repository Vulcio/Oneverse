import { ApiError, normalizeQuizRunCode, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, QUIZ_CLOUD_LIMITS, QUIZ_RUN_LIMITS, quizQuestionIsScored, SYNC_PATH, type QuizAnswerRequest, type QuizRunView } from "@oneverse/core";
import { getApiUrl } from "@oneverse/app/public-env";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { cn } from "@oneverse/ui/lib/utils";
import { ArrowDown, ArrowUp, Check, Loader2, MapPin, Pause, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent } from "react";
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
export function QuizPhone({ code: typed, signedInName, meeting }: { code: string; signedInName: string | null; /** On a phone following a set (issue #818), by its code: no screen to look at, so the phone says and plays it all. */ meeting?: string }) {
  return (
    <MeetingHere.Provider value={meeting ?? null}>
      <QuizOnPhone code={typed} signedInName={signedInName} />
    </MeetingHere.Provider>
  );
}

/** The meeting's code (issue #818) when the quiz is played on its page; null beside a screen. */
const MeetingHere = createContext<string | null>(null);

function QuizOnPhone({ code: typed, signedInName }: { code: string; signedInName: string | null }) {
  const { t } = useTranslation();
  const meeting = useContext(MeetingHere);
  const code = normalizeQuizRunCode(typed);
  const [status, setStatus] = useState<"loading" | "join" | "playing" | "missing" | "full" | "closed" | "busy" | "removed">("loading");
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
        if (found.joinable) return setStatus("join");
        // Full, or joining closed (issue #783): someone signed in who's already playing gets back in.
        const back = signedInName ? await apiClient.joinQuizRun(code, {}).catch(() => null) : null;
        if (cancelled) return;
        if (back) return joined(back);
        setStatus(found.joiningClosed ? "closed" : "full");
      } catch (err) {
        if (cancelled) return;
        // A meeting's code (issue #818), typed where a quiz's is.
        if (!meeting && err instanceof ApiError && err.status === 404 && (await apiClient.openPhoneLink(code).catch(() => null))) return window.location.replace(`/m/${code}`);
        if (!cancelled) setStatus(err instanceof ApiError && err.status === 429 ? "busy" : "missing");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, joined, signedInName, meeting]);

  const join = async (name?: string) => {
    setBusy(true);
    setError(null);
    try {
      joined(await apiClient.joinQuizRun(code, name ? { name } : {}));
    } catch (err) {
      if (err instanceof ApiError && err.code === "QUIZ_RUN_FULL") setStatus("full");
      else if (err instanceof ApiError && err.code === "QUIZ_JOINING_CLOSED") setStatus("closed");
      else if (err instanceof ApiError && err.status === 404) setStatus("missing");
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (status === "loading") return <Shell><Loader2 className="mx-auto size-8 animate-spin text-muted-foreground" /></Shell>;
  if (status === "missing") return <Shell><p className="text-center text-lg" data-testid="quiz-phone-missing">{t(meeting ? "screens.quizPhone.over" : "screens.quizPhone.notFound")}</p>{meeting ? null : <CodeForm />}</Shell>;
  // Taken out by whoever runs it (issue #714).
  if (status === "removed") return <Shell><p className="text-center text-lg" data-testid="quiz-phone-removed">{t("screens.quizPhone.removed")}</p></Shell>;
  if (status === "closed") return <Shell><p className="text-center text-lg" data-testid="quiz-phone-closed">{t("screens.quizPhone.closed")}</p></Shell>;
  if (status === "busy") return <Shell><p className="text-center text-lg">{t("screens.quizPhone.busy")}</p></Shell>;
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
        {error ? <p className="text-center text-sm text-destructive">{error}</p> : null}
      </Shell>
    );
  }
  return (
    <Playing
      run={run!}
      token={token!}
      onRun={setRun}
      onGone={() => {
        localStorage.removeItem(tokenKey(code));
        setStatus("removed");
      }}
    />
  );
}

function NicknameForm({ busy, onJoin, code }: { busy: boolean; onJoin: (name: string) => void; code: string }) {
  const { t } = useTranslation();
  const meeting = useContext(MeetingHere);
  const [name, setName] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onJoin(name.trim());
  };
  return (
    <>
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1.5">
          <span className="text-sm text-foreground/80">{t("screens.quizPhone.nickname")}</span>
          <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={QUIZ_RUN_LIMITS.name} autoComplete="nickname" className="h-12 text-lg" data-testid="quiz-phone-nickname" />
          <span className="block text-xs text-muted-foreground">{t(meeting ? "screens.quizPhone.nicknameHintAlone" : "screens.quizPhone.nicknameHint")}</span>
        </label>
        <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={busy || !name.trim()} data-testid="quiz-phone-join">
          {t("screens.quizPhone.join")}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        {t("screens.quizPhone.orSignIn")}{" "}
        <a className="underline" href={`/auth/sign-in?${new URLSearchParams({ next: meeting ? `/m/${meeting}` : `/j/${code}` })}`} data-testid="quiz-phone-sign-in">
          {t("screens.quizPhone.signIn")}
        </a>
      </p>
    </>
  );
}

/** Where to type a code, for /j alone or a code that opened nothing. */
export function CodeForm({ label }: { /** What the code is; left out, the one on the screen. */ label?: string }) {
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
        <span className="text-sm text-foreground/80">{label ?? t("screens.quizPhone.codeLabel")}</span>
        <Input value={code} onChange={(event) => setCode(event.target.value)} autoCapitalize="characters" autoComplete="off" placeholder="ABC123" className="h-14 text-center font-mono text-2xl tracking-[0.3em] uppercase" data-testid="quiz-phone-code" />
        <span className="block text-xs text-muted-foreground">{t("screens.quizPhone.codeHint")}</span>
      </label>
      <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={clean.length !== 6} data-testid="quiz-phone-open">
        {t("screens.quizPhone.open")}
      </Button>
    </form>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main data-phone-page className="flex min-h-dvh flex-col justify-center bg-background text-foreground px-5 py-8">
      <div className="mx-auto w-full max-w-sm space-y-6">{children}</div>
    </main>
  );
}

/** Following the run: each change heard on /sync read again with the token; a slow read every few seconds in case the socket drops. */
function useRunFollowing(runId: string, token: string, onRun: (run: QuizRunView) => void, onGone: () => void) {
  const [online, setOnline] = useState(true);
  const latest = useRef(onRun);
  latest.current = onRun;
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const refresh = () =>
      void apiClient
        .getQuizRun(runId, token)
        .then((run) => !stopped && latest.current(run))
        // No longer in it: taken out by whoever runs it (issue #714).
        .catch((err) => !stopped && err instanceof ApiError && (err.status === 401 || err.status === 404) && gone.current());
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
  const paused = !!run.paused;
  useEffect(() => {
    if (run.phase !== "asking" || !run.closesAt || paused) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(timer);
  }, [run.phase, run.closesAt, paused]);
  const now = Date.now();
  // Paused (issue #714): the time it had left, standing still.
  if (run.phase === "asking" && run.paused) return run.paused.left === null ? null : Math.ceil(run.paused.left / 1000);
  if (run.phase !== "asking" || !run.closesAt) return null;
  return Math.max(0, Math.ceil((run.closesAt - (now + offset.current)) / 1000));
}

function Playing({ run, token, onRun, onGone }: { run: QuizRunView; token: string; onRun: (run: QuizRunView) => void; onGone: () => void }) {
  const { t } = useTranslation();
  const meeting = useContext(MeetingHere);
  const online = useRunFollowing(run.id, token, onRun, onGone);
  const you = run.you!;
  return (
    <main data-phone-page className="flex min-h-dvh flex-col bg-background text-foreground" data-testid="quiz-phone" data-phase={run.phase}>
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-sm">
        <span className="truncate font-medium">{run.name}</span>
        <span className="shrink-0 text-muted-foreground" data-testid="quiz-phone-score">
          {you.name} · {you.score}
        </span>
      </header>
      {!online ? <p className="bg-warning/15 px-4 py-1 text-center text-xs text-warning">{t("screens.quizPhone.offline")}</p> : null}
      <div className="flex flex-1 flex-col px-4 py-5">
        {run.phase === "podium" ? (
          <Over run={run} final />
        ) : run.phase === "lobby" || !run.question ? (
          run.phase === "ended" ? (
            <Over run={run} />
          ) : (
            <Centered>
              <p className="text-2xl font-semibold" data-testid="quiz-phone-in">{t("screens.quizPhone.youreIn", { name: you.name })}</p>
              <p className="text-muted-foreground">{t(meeting ? "screens.quizPhone.waitingAlone" : "screens.quizPhone.waiting")}</p>
            </Centered>
          )
        ) : run.phase === "asking" ? (
          <Asking run={run} token={token} onRun={onRun} />
        ) : run.phase === "results" || run.phase === "leaderboard" ? (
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
  const meeting = useContext(MeetingHere);
  const question = run.question!;
  const left = useSecondsLeft(run);
  const [picked, setPicked] = useState<string[]>([]);
  const [words, setWords] = useState("");
  // A Puzzle's tiles as put so far, a Slider's number, a Pin's spot (issue #702).
  const [order, setOrder] = useState<string[]>(() => question.choices.map((choice) => choice.id));
  const [value, setValue] = useState<number>(() => sliderStart(question.slider));
  const [pin, setPin] = useState<{ x: number; y: number } | null>(null);
  // A Word cloud's entries (issue #713).
  const [entries, setEntries] = useState<string[]>(() => Array.from({ length: QUIZ_CLOUD_LIMITS.entries }, () => ""));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setPicked([]);
    setWords("");
    setOrder(question.choices.map((choice) => choice.id));
    setValue(sliderStart(question.slider));
    setPin(null);
    setEntries(Array.from({ length: QUIZ_CLOUD_LIMITS.entries }, () => ""));
    setError(null);
    // A question's id names it: its choices and scale come with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);
  const answer = run.you?.answer;
  const media = question.media ? run.files.find((file) => file.id === question.media!.file) : undefined;

  const send = async (choiceIds: string[], text?: string, more: Pick<QuizAnswerRequest, "value" | "pin" | "words"> = {}) => {
    setSending(true);
    setError(null);
    try {
      onRun(await apiClient.answerQuizRun(run.id, token, { questionId: question.id, choiceIds, ...(text ? { text } : {}), ...more }));
    } catch (err) {
      if (err instanceof ApiError && (err.code === "QUIZ_ANSWERED" || err.code === "QUIZ_ANSWER_CLOSED")) onRun(await apiClient.getQuizRun(run.id, token));
      setError(err instanceof ApiError && err.code === "QUIZ_ANSWER_CLOSED" ? t("screens.quizPhone.tooLate") : err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const header = (
    <div className="flex items-center justify-between text-sm text-muted-foreground">
      <span>{run.number ? t("screens.quizPhone.question", { index: run.number, total: run.of }) : null}</span>
      {left !== null ? (
        <span className={cn("tabular-nums", left <= 5 && "text-warning")} data-testid="quiz-phone-left">
          {t("screens.quizPhone.secondsLeft", { count: left })}
        </span>
      ) : null}
    </div>
  );

  // A slide between the questions (issue #704): nothing to answer.
  if (question.kind === "slide") {
    return (
      <Centered>
        {meeting ? null : <p className="text-sm uppercase tracking-wide text-muted-foreground" data-testid="quiz-phone-look">{t("screens.quizPhone.lookUp")}</p>}
        <p className="text-2xl font-semibold" data-testid="quiz-phone-slide">{question.prompt}</p>
        {meeting && question.text ? <p className="text-lg whitespace-pre-line text-foreground/80">{question.text}</p> : null}
      </Centered>
    );
  }
  if (answer) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        {header}
        <Centered>
          <Check className="mx-auto size-12 text-success" />
          <p className="text-2xl font-semibold" data-testid="quiz-phone-sent">{t("screens.quizPhone.sent")}</p>
          <p className="text-muted-foreground">{t(meeting ? "screens.quizPhone.sentWaitAlone" : "screens.quizPhone.sentWait")}</p>
        </Centered>
      </div>
    );
  }
  // Paused (issue #714): answers wait; what's typed so far stays.
  if (run.paused) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        {header}
        <h2 className="text-xl font-semibold">{question.prompt}</h2>
        <Centered>
          <Pause className="mx-auto size-12 rounded-full border-2 border-warning p-2 text-warning" />
          <p className="text-2xl font-semibold" data-testid="quiz-phone-paused">{t("screens.quizPhone.paused")}</p>
          <p className="text-muted-foreground">{t("screens.quizPhone.pausedWait")}</p>
        </Centered>
      </div>
    );
  }
  const closed = left === 0;
  return (
    <div className="flex flex-1 flex-col gap-4">
      {header}
      <h2 className="text-xl font-semibold" data-testid="quiz-phone-prompt">{question.prompt}</h2>
      {question.kind === "pin" && media?.kind === "picture" ? (
        <>
          <p className="text-sm text-muted-foreground">{t("screens.quizPhone.pinHint")}</p>
          <PinPicker url={media.url} ratio={media.width && media.height ? media.width / media.height : 16 / 9} pin={pin} disabled={sending || closed} onPin={setPin} />
          <Button size="lg" className="mt-auto h-14 w-full text-lg" disabled={sending || closed || !pin} onClick={() => pin && void send([], undefined, { pin })} data-testid="quiz-phone-send">
            {t("screens.quizPhone.send")}
          </Button>
        </>
      ) : media?.kind === "picture" ? (
        <img src={media.url} alt="" className="max-h-[30vh] w-full rounded-xl object-contain" data-testid="quiz-phone-picture" />
      ) : media && meeting ? (
        // No screen plays it (issue #818): the phone does, when it's asked to.
        media.kind === "video" ? <video key={media.id} src={media.url} controls playsInline className="max-h-[40vh] w-full rounded-xl" data-testid="quiz-phone-media" /> : <audio key={media.id} src={media.url} controls className="w-full" data-testid="quiz-phone-media" />
      ) : media ? (
        <p className="text-sm text-muted-foreground">{t("screens.quizPhone.onScreen")}</p>
      ) : null}
      {question.kind === "pin" ? null : question.kind === "order" ? (
        <>
          <p className="text-sm text-muted-foreground">{t("screens.quizPhone.orderHint")}</p>
          <ol className="mt-auto flex flex-col gap-2" data-testid="quiz-phone-tiles">
            {order.map((id, at) => {
              const index = question.choices.findIndex((choice) => choice.id === id);
              const choice = question.choices[index]!;
              const move = (by: -1 | 1) => setOrder((all) => {
                const next = [...all];
                [next[at], next[at + by]] = [next[at + by]!, next[at]!];
                return next;
              });
              return (
                <li key={id} className="flex items-center gap-2 rounded-2xl p-2 pl-3 text-white" style={{ backgroundColor: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }} data-testid="quiz-phone-tile" data-letter={QUIZ_CHOICE_LETTERS[index]}>
                  <span className="w-6 text-lg font-bold tabular-nums">{at + 1}</span>
                  <span className="flex-1 text-base font-medium leading-tight">{choice.text}</span>
                  <Button variant="secondary" size="icon" className="size-11" disabled={at === 0 || sending || closed} onClick={() => move(-1)} aria-label={t("screens.quizPhone.moveUp")} data-testid="quiz-phone-tile-up">
                    <ArrowUp />
                  </Button>
                  <Button variant="secondary" size="icon" className="size-11" disabled={at === order.length - 1 || sending || closed} onClick={() => move(1)} aria-label={t("screens.quizPhone.moveDown")} data-testid="quiz-phone-tile-down">
                    <ArrowDown />
                  </Button>
                </li>
              );
            })}
          </ol>
          <Button size="lg" className="h-14 w-full text-lg" disabled={sending || closed} onClick={() => void send(order)} data-testid="quiz-phone-send">
            {t("screens.quizPhone.send")}
          </Button>
        </>
      ) : question.kind === "slider" && question.slider ? (
        <div className="mt-auto space-y-4">
          <p className="text-center text-5xl font-bold tabular-nums" data-testid="quiz-phone-value">
            {value.toLocaleString()}
            {question.slider.unit ? <span className="ml-2 text-2xl font-medium text-muted-foreground">{question.slider.unit}</span> : null}
          </p>
          <input type="range" min={question.slider.min} max={question.slider.max} step={question.slider.step} value={value} disabled={sending || closed} onChange={(event) => setValue(Number(event.target.value))} className="h-10 w-full accent-sky-500" aria-label={t("screens.quizPhone.sliderValue")} data-testid="quiz-phone-slider" />
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>{question.slider.min.toLocaleString()}</span>
            <span>{question.slider.max.toLocaleString()}</span>
          </div>
          <Input type="number" inputMode="decimal" value={String(value)} min={question.slider.min} max={question.slider.max} step={question.slider.step} disabled={sending || closed} onChange={(event) => { const next = Number(event.target.value); if (Number.isFinite(next)) setValue(Math.min(question.slider!.max, Math.max(question.slider!.min, next))); }} className="h-12 text-center text-lg" aria-label={t("screens.quizPhone.sliderValue")} data-testid="quiz-phone-number" />
          <Button size="lg" className="h-14 w-full text-lg" disabled={sending || closed} onClick={() => void send([], undefined, { value })} data-testid="quiz-phone-send">
            {t("screens.quizPhone.send")}
          </Button>
        </div>
      ) : question.kind === "cloud" ? (
        <form
          className="mt-auto space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const sent = entries.map((one) => one.trim()).filter(Boolean);
            if (sent.length) void send([], undefined, { words: sent });
          }}
        >
          {entries.map((entry, index) => (
            <Input key={index} value={entry} onChange={(event) => setEntries(entries.map((one, at) => (at === index ? event.target.value : one)))} maxLength={QUIZ_CLOUD_LIMITS.length} placeholder={t("screens.quizPhone.cloudPlaceholder", { number: index + 1 })} className="h-12 text-lg" aria-label={t("screens.quizPhone.cloudPlaceholder", { number: index + 1 })} data-testid="quiz-phone-cloud-word" />
          ))}
          <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={sending || closed || !entries.some((one) => one.trim())} data-testid="quiz-phone-send">
            {t("screens.quizPhone.send")}
          </Button>
        </form>
      ) : question.kind === "rating" ? (
        <div className="mt-auto space-y-3">
          <div className={"grid grid-cols-5 gap-2"} data-testid="quiz-phone-rating">
            {Array.from({ length: question.rating?.max ?? 5 }, (_, index) => index + 1).map((value) => (
              <Button key={value} variant="secondary" className="h-14 text-xl font-bold" disabled={sending || closed} onClick={() => void send([], undefined, { value })} data-testid="quiz-phone-rate" data-value={value}>
                {value}
              </Button>
            ))}
          </div>
          {question.rating?.low || question.rating?.high ? (
            <p className="flex justify-between text-sm text-muted-foreground">
              <span>{question.rating.low}</span>
              <span>{question.rating.high}</span>
            </p>
          ) : null}
        </div>
      ) : question.kind === "text" ? (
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
          {question.kind === "multiple" ? <p className="text-sm text-muted-foreground">{t("screens.quizPhone.pickSeveral")}</p> : null}
          <div className={cn("mt-auto grid gap-3", question.choices.length > 2 && "grid-cols-2")}>
            {question.choices.map((choice, index) => {
              const on = picked.includes(choice.id);
              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={sending || closed}
                  onClick={() => (question.kind === "multiple" ? setPicked(on ? picked.filter((id) => id !== choice.id) : [...picked, choice.id]) : void send([choice.id]))}
                  className={cn("flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl p-4 text-left text-white shadow transition-transform active:scale-95 disabled:opacity-50", on && "ring-4 ring-foreground")}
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
      {closed ? <p className="text-center text-warning">{t("screens.quizPhone.tooLate")}</p> : null}
      {error ? <p className="text-center text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

function Results({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  const meeting = useContext(MeetingHere);
  const answer = run.you?.answer ?? null;
  const scored = run.question!.kind !== "text" && quizQuestionIsScored(run.question!);
  const slider = run.question!.kind === "slider" ? run.question!.slider : undefined;
  return (
    <Centered>
      {!scored ? (
        <p className="text-2xl font-semibold" data-testid="quiz-phone-result" data-result="poll">
          {answer ? t("screens.quizPhone.thanks") : t("screens.quizPhone.noAnswer")}
        </p>
      ) : answer?.correct ? (
        <>
          <Check className="mx-auto size-16 rounded-full bg-emerald-600 p-2 text-white" />
          <p className="text-3xl font-bold" data-testid="quiz-phone-result" data-result="right">{t("screens.quizPhone.right")}</p>
          <p className="text-xl text-success">{t("screens.quizPhone.points", { count: answer.points })}</p>
        </>
      ) : (
        <>
          <X className="mx-auto size-16 rounded-full bg-red-600 p-2 text-white" />
          <p className="text-3xl font-bold" data-testid="quiz-phone-result" data-result={answer ? "wrong" : "none"}>{answer ? t("screens.quizPhone.wrong") : t("screens.quizPhone.noAnswer")}</p>
        </>
      )}
      {slider ? <p className="text-foreground/80" data-testid="quiz-phone-answer-was">{t("screens.quizPhone.answerWas", { value: `${slider.answer.toLocaleString()}${slider.unit ? ` ${slider.unit}` : ""}` })}</p> : null}
      {meeting ? <Said run={run} /> : null}
      <p className="text-foreground/80">{t("screens.quizPhone.score", { count: run.you?.score ?? 0 })}</p>
      <Place run={run} />
      {meeting && run.phase === "leaderboard" ? <Standings run={run} /> : null}
    </Centered>
  );
}

/** What everyone answered, on a phone with no screen to look at (issue #818): each choice's count, the right one marked, a Puzzle's tiles in their order, or the words given. */
function Said({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  const question = run.question!;
  const words = run.cloud?.map((one) => one.word) ?? run.words ?? [];
  if (words.length > 0) return <p className="text-lg text-balance" data-testid="quiz-phone-said">{[...new Set(words)].slice(0, 40).join(" · ")}</p>;
  if (question.choices.length === 0) return null;
  return (
    <ul className="space-y-1 text-left" data-testid="quiz-phone-said">
      {question.choices.map((choice, index) => (
        <li key={choice.id} className={cn("flex items-center gap-3 rounded-lg bg-foreground/5 px-3 py-2", choice.correct && "font-semibold")}>
          <span className="grid size-7 shrink-0 place-items-center rounded-md text-sm font-bold text-white" style={{ backgroundColor: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }}>{question.kind === "order" ? index + 1 : QUIZ_CHOICE_LETTERS[index]}</span>
          <span className="flex-1">{choice.text}</span>
          {choice.correct ? <Check className="size-5 shrink-0 text-success" aria-label={t("screens.quizPhone.rightAnswer")} /> : null}
          {run.counts ? <span className="tabular-nums text-muted-foreground">{run.counts[index]}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** The end of the quiz, or its final scores on the podium (issue #711) before it ends. */
function Over({ run, final = false }: { run: QuizRunView; final?: boolean }) {
  const { t } = useTranslation();
  return (
    <Centered>
      {final ? (
        <p className="text-2xl font-semibold" data-testid="quiz-phone-final">{t("screens.quizPhone.final")}</p>
      ) : (
        <p className="text-2xl font-semibold" data-testid="quiz-phone-over">{t("screens.quizPhone.over")}</p>
      )}
      <p className="text-xl">{t("screens.quizPhone.score", { count: run.you?.score ?? 0 })}</p>
      <Place run={run} />
      <Standings run={run} />
    </Centered>
  );
}

/** The best scores, their own among them or not. */
function Standings({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  if (!run.standings?.length) return null;
  return (
    <div className="pt-4 text-left">
      <p className="mb-2 text-sm text-muted-foreground">{t("screens.quizPhone.standings")}</p>
      <ol className="space-y-1">
        {run.standings.map((one, index) => (
          <li key={index} className="flex justify-between rounded-lg bg-foreground/5 px-3 py-2">
            <span>
              {index + 1}. {one.name}
            </span>
            <span className="tabular-nums">{one.score}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Their place among everyone (issue #711), or among the best scores from an older server. */
function Place({ run }: { run: QuizRunView }) {
  const { t } = useTranslation();
  const at = run.you?.place ?? (run.standings?.findIndex((one) => one.you) ?? -1) + 1;
  return at > 0 ? <p className="text-muted-foreground" data-testid="quiz-phone-place">{t("screens.quizPhone.place", { place: at })}</p> : null;
}

/** Where a Slider starts: the middle of its scale, on a step. */
function sliderStart(slider: { min: number; max: number; step: number } | undefined): number {
  if (!slider) return 0;
  return Math.round((slider.min + (slider.max - slider.min) / 2 - slider.min) / slider.step) * slider.step + slider.min;
}

/** A Pin answer's picture (issue #702): a tap puts the pin, another moves it. */
function PinPicker({ url, ratio, pin, disabled, onPin }: { url: string; ratio: number; pin: { x: number; y: number } | null; disabled: boolean; onPin: (pin: { x: number; y: number }) => void }) {
  return (
    <div
      className="relative w-full touch-none overflow-hidden rounded-xl bg-black"
      style={{ aspectRatio: String(ratio) }}
      onPointerDown={(event) => {
        if (disabled) return;
        const rect = event.currentTarget.getBoundingClientRect();
        onPin({ x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) });
      }}
      data-testid="quiz-phone-pin-picture"
    >
      <img src={url} alt="" draggable={false} className="pointer-events-none size-full object-fill" />
      {pin ? <MapPin className="pointer-events-none absolute size-9 -translate-x-1/2 -translate-y-full fill-red-500 text-white drop-shadow" style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }} data-testid="quiz-phone-pin" /> : null}
    </div>
  );
}
