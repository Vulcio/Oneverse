import { generateId, ID_PREFIXES } from "../ids/index.js";
import { mergeParts, mergeValue, type ClashChoice, type Merged, type MergeSides } from "../saving/merge.js";
import { QuizDocumentSchema, type QuizDocument, type QuizQuestion } from "./index.js";

/** A quiz saved by someone else while it was changed here (issue #776): each one's questions and settings, together. A question both changed is a clash (see `ClashChoice`). */
export function mergeQuizDocuments(sides: MergeSides<QuizDocument>, choice?: ClashChoice): Merged<QuizDocument> {
  const [base, mine, theirs] = [complete(sides.base), complete(sides.mine), complete(sides.theirs)];
  const sent = sides.sent ? complete(sides.sent) : null;
  let whole = false;
  const setting = <K extends keyof QuizDocument["settings"]>(key: K) =>
    mergeValue<QuizDocument["settings"][K]>({ base: base.settings[key], mine: mine.settings[key], theirs: theirs.settings[key], sent: sent?.settings[key] }, choice, () => {
      whole = true;
    });
  const settings = { results: setting("results"), leaderboard: setting("leaderboard"), podium: setting("podium") };
  const { parts, clashes } = mergeParts({ base: base.questions, mine: mine.questions, theirs: theirs.questions, sent: sent?.questions }, choice, copyQuestion);
  return { document: { ...theirs, settings, questions: parts }, clashes, whole };
}

function copyQuestion(question: QuizQuestion): QuizQuestion {
  return { ...structuredClone(question), id: generateId(ID_PREFIXES.quizQuestion), choices: question.choices.map((choice) => ({ ...choice, id: generateId(ID_PREFIXES.quizChoice) })) };
}

function complete(document: QuizDocument): QuizDocument {
  const read = QuizDocumentSchema.safeParse(document);
  return read.success ? read.data : document;
}
