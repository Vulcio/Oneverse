import type { CreateQuizRequest, QuizzesQuery, UpdateQuizRequest } from "../../requests/quizzes.js";
import type { JoinQuizRunRequest, MoveQuizRunRequest, QuizAnswerRequest, QuizDetail, QuizFileView, QuizMediaKind, QuizRunAtCode, QuizRunJoined, QuizRunView, QuizSave, QuizSummary, StartQuizRunRequest } from "../../quizzes/index.js";
import type { EndpointContext } from "./context.js";

/** Quizzes and polls (issue #649). */
export function quizzesEndpoints({ request }: EndpointContext) {
  const upload = <T>(path: string, file: Blob, filename: string) => {
    const form = new FormData();
    form.append("file", file, filename);
    return request<T>(path, { method: "POST", body: form });
  };
  return {
    listQuizzes: (query: QuizzesQuery = {}) => {
      const params = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === null || value === false ? [] : [[key, String(value)]])));
      return request<QuizSummary[]>(`/quizzes${params.size ? `?${params}` : ""}`);
    },
    getQuiz: (quizId: string) => request<QuizDetail>(`/quizzes/${encodeURIComponent(quizId)}`),
    createQuiz: (data: CreateQuizRequest) => request<QuizDetail>("/quizzes", { method: "POST", body: JSON.stringify(data) }),
    /** Refused with QUIZ_CHANGED (409) when someone saved since the document's revision. */
    updateQuiz: (quizId: string, data: UpdateQuizRequest) => request<QuizDetail>(`/quizzes/${encodeURIComponent(quizId)}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteQuiz: (quizId: string) => request<void>(`/quizzes/${encodeURIComponent(quizId)}`, { method: "DELETE" }),
    getQuizHistory: (quizId: string) => request<QuizSave[]>(`/quizzes/${encodeURIComponent(quizId)}/history`),
    /** A picture, a sound or a video for its questions (issue #700); a question then shows it by id. */
    uploadQuizFile: (quizId: string, kind: QuizMediaKind, file: Blob, filename: string) => upload<QuizFileView>(`/quizzes/${encodeURIComponent(quizId)}/files?kind=${kind}`, file, filename),
    /** Refused while a question shows it. */
    deleteQuizFile: (quizId: string, fileId: string) => request<void>(`/quizzes/${encodeURIComponent(quizId)}/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }),
    /** A run of the quiz (issue #700), started from Play: its presenter's open one again, or a new one with its code. */
    startQuizRun: (quizId: string, data: StartQuizRunRequest = {}) => request<QuizRunView>(`/quizzes/${encodeURIComponent(quizId)}/runs`, { method: "POST", body: JSON.stringify(data) }),
    /** A run as its presenter or a phone in it (with its token) sees it now. */
    getQuizRun: (runId: string, token?: string) => request<QuizRunView>(`/quiz-runs/${encodeURIComponent(runId)}`, token ? { headers: { "X-Quiz-Participant": token } } : undefined),
    /** A set's quizzes played from Live and still open (issue #709), as its console and screens show them. */
    listSetQuizRuns: (setlistId: string) => request<QuizRunView[]>(`/setlists/${encodeURIComponent(setlistId)}/quiz-runs`),
    /** Its presenter moves it: a question asked, its results, or over. */
    moveQuizRun: (runId: string, data: MoveQuizRunRequest) => request<QuizRunView>(`/quiz-runs/${encodeURIComponent(runId)}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** What a code opens, before joining. */
    quizRunAtCode: (code: string) => request<QuizRunAtCode>(`/quiz-runs/code/${encodeURIComponent(code)}`),
    /** Joins with a name, or (signed in) as oneself; again from the same phone with its token. */
    joinQuizRun: (code: string, data: JoinQuizRunRequest) => request<QuizRunJoined>(`/quiz-runs/code/${encodeURIComponent(code)}/join`, { method: "POST", body: JSON.stringify(data) }),
    /** A phone's answer to the question asked; once, while it's open. */
    answerQuizRun: (runId: string, token: string, data: QuizAnswerRequest) => request<QuizRunView>(`/quiz-runs/${encodeURIComponent(runId)}/answers`, { method: "POST", headers: { "X-Quiz-Participant": token }, body: JSON.stringify(data) }),
    restoreQuizSave: (quizId: string, revisionId: string) => request<QuizDetail>(`/quizzes/${encodeURIComponent(quizId)}/history/${encodeURIComponent(revisionId)}/restore`, { method: "POST" }),
  };
}
