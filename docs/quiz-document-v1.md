# QuizDocument v1

A quiz or a poll's questions (issue #649), stored as `Quiz.document` and read with `readQuizDocument()` from
`@oneverse/core`, which checks it with `quizDocumentProblem()` too. A quiz is owned like a deck (a person's, a team's
or an organisation's) and kept in its history (`QuizRevision`, the last 100 saves); a deck shows it with a Quiz slide
([deck-document-v1.md](deck-document-v1.md#quiz-slides)).

```json
{
  "$schema": "quiz-document/v1",
  "revision": 4,
  "settings": { "results": "after" },
  "questions": [
    {
      "id": "qst_ark",
      "kind": "single",
      "prompt": "Who built the ark?",
      "choices": [{ "id": "qch_noah", "text": "Noah", "correct": true }, { "id": "qch_moses", "text": "Moses" }],
      "seconds": 20,
      "points": "standard"
    }
  ]
}
```

- `revision` goes up with every save; a save from an older one is refused (`QUIZ_CHANGED`, 409).
- `settings.results`: when the screens show a question's results - `after` each one (the Quiz slide's next step),
  only at the `end`, or `never`.
- A question's `kind` is `single` (one answer), `multiple` (several), `truefalse` (two answers) or `text` (answered
  in words, no choices). `choices` are 2 to 6, each with a `qch_` id, its `text` and `correct: true` when it's right;
  a question with one answer has one right at most. None right anywhere: it's a poll (`quizIsScored()`).
- `seconds` (5 to 300) is how long it may be answered, left out for no limit; `points` is `none`, `standard` or
  `double`; `anonymous` keeps no names with its answers.
- On a Quiz slide, `quizSteps()` is how many steps it is and `quizStep()` which question a step shows and whether
  it's asked or its results. Each choice keeps its colour and letter (`QUIZ_CHOICE_COLORS`, `QUIZ_CHOICE_LETTERS`)
  wherever it's shown. Until people answer, results are samples (`quizSampleCounts()`).
