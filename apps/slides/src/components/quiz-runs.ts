import { quizStep, SYNC_PATH, type DeckDocument, type DeckQuizzes, type QuizRunView, type ScreenSlide } from "@oneverse/core";
import { getApiUrl } from "@oneverse/app/public-env";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiClient } from "#/lib/api-client";

/**
 * The runs a deck's quizzes are played with from Play (issue #700): one
 * started for each quiz it shows when Play opens (the presenter's open one
 * given back), moved as Play moves through a Quiz slide's steps - people
 * joining, a question asked, its results - and ended when Play closes.
 * Their answers come in on /sync: told a run changed, Play reads it again.
 * Someone who may not start a quiz plays it with sample answers, as before.
 */
export function useQuizRuns(document: DeckDocument, quizzes: DeckQuizzes | undefined, deckId: string | undefined, at: ScreenSlide | undefined): Record<string, QuizRunView> {
  const [runs, setRuns] = useState<Record<string, QuizRunView>>({});
  const quizIds = useMemo(
    () => [...new Set(document.slides.flatMap((slide) => (!slide.hidden && slide.quiz && quizzes?.[slide.quiz.quizId]?.document.questions.length ? [slide.quiz.quizId] : [])))].sort(),
    [document.slides, quizzes],
  );
  const key = quizIds.join(",");
  const started = useRef<Record<string, QuizRunView>>({});

  // Started when Play opens; ended when it closes.
  useEffect(() => {
    if (!key) return;
    let stopped = false;
    const ids = key.split(",");
    void Promise.all(ids.map((quizId) => apiClient.startQuizRun(quizId, deckId ? { deckId } : {}).catch(() => null))).then((list) => {
      const byQuiz = Object.fromEntries(list.flatMap((run) => (run ? [[run.quizId, run] as const] : [])));
      started.current = byQuiz;
      if (stopped) return void endAll(byQuiz);
      setRuns(byQuiz);
    });
    return () => {
      stopped = true;
      void endAll(started.current);
      started.current = {};
    };
  }, [key, deckId]);

  // Moved with Play: the Quiz slide's step says where its run is.
  const slide = at?.deck ? document.slides.find((one) => one.id === at.deck!.slideId) : undefined;
  const quizId = slide?.quiz?.quizId;
  const run = quizId ? runs[quizId] : undefined;
  const runId = run?.id;
  const target = useMemo(() => {
    const quiz = quizId ? quizzes?.[quizId] : null;
    const step = quiz ? quizStep(quiz.document, at?.deck?.step ?? 0) : null;
    if (!step) return null;
    return step.phase === "join" ? ({ phase: "lobby" } as const) : ({ phase: step.phase, questionId: step.question.id } as const);
  }, [quizId, quizzes, at?.deck?.step]);
  useEffect(() => {
    if (!runId || !target) return;
    let current = true;
    void apiClient
      .moveQuizRun(runId, target)
      .then((moved) => current && setRuns((all) => ({ ...all, [moved.quizId]: moved })))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [runId, target]);

  // Live answers and people joining.
  const runIds = Object.values(runs)
    .map((one) => one.id)
    .sort()
    .join(",");
  useEffect(() => {
    if (!runIds) return;
    const ids = runIds.split(",");
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;
    const refresh = (id: string) =>
      void apiClient
        .getQuizRun(id)
        .then((fresh) => !stopped && setRuns((all) => (all[fresh.quizId] ? { ...all, [fresh.quizId]: fresh } : all)))
        .catch(() => undefined);
    const connect = () => {
      socket = new WebSocket(`${getApiUrl().replace(/^http/, "ws")}${SYNC_PATH}`);
      socket.onopen = () => ids.forEach((id) => socket?.send(JSON.stringify({ type: "quiz-watch", runId: id })));
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as { type: string; runId?: string };
        if (message.type === "quiz" && message.runId) refresh(message.runId);
      };
      socket.onclose = () => {
        if (!stopped) retry = setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [runIds]);

  return runs;
}

function endAll(runs: Record<string, QuizRunView>) {
  return Promise.all(Object.values(runs).map((run) => apiClient.moveQuizRun(run.id, { phase: "ended" }).catch(() => undefined)));
}
