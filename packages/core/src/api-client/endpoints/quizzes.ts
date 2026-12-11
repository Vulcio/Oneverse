import type { CreateQuizRequest, QuizzesQuery, UpdateQuizRequest } from "../../requests/quizzes.js";
import type { QuizDetail, QuizSave, QuizSummary } from "../../quizzes/index.js";
import type { EndpointContext } from "./context.js";

/** Quizzes and polls (issue #649). */
export function quizzesEndpoints({ request }: EndpointContext) {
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
    restoreQuizSave: (quizId: string, revisionId: string) => request<QuizDetail>(`/quizzes/${encodeURIComponent(quizId)}/history/${encodeURIComponent(revisionId)}/restore`, { method: "POST" }),
  };
}
