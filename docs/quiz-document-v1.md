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
- Issue #702 adds three kinds. `order` (a Puzzle): its `choices` are its tiles, 2 to 6, in their right order, none
  marked `correct`; phones get them shuffled (`quizShuffled()`, seeded by the question's id, never in order) and
  answer with every `choiceIds` in the order put. `slider`: no choices, `slider: { "min", "max", "step", "unit"?,
  "answer", "margin" }`, answered with `value`; right within `margin`, scored by closeness (full points on the
  answer, half at the margin's edge). `pin`: no choices, its `media` a picture and `zones: [{ "x", "y", "w", "h" }]`
  (1 to 6, fractions of the picture), answered with `pin: { "x", "y" }` (fractions too); right inside a zone.
  `quizAnswerCheck()` says whether an answer is right and how close.
- A `slide` (issue #704) is a step of the story between the questions: its `prompt` is its title, `text` the words
  under it (600 characters at most), an optional `media`; no choices, `points: "none"`. It's one step on the Quiz
  slide (no results), takes no answers, and isn't counted among the questions (`quizAsks()`,
  `quizQuestionNumber()`).
- Issue #713 adds two kinds, neither scored (`points: "none"`, no choices). `cloud` (a Word cloud): answered with
  `words`, 1 to 3 entries of at most 30 characters; counted by `quizCloud()`, one entry a word however it's written
  (`quizWordKey()`: capitals, accents and spaces aside). `rating`: `rating: { "max": 5 | 10, "low"?, "high"? }` (the
  words at its ends, 40 characters at most), answered with a whole `value` from 1 to `max`. A cloud's `reveal` says when its words reach the screens: left
  out as they're sent, `"results"` with its results only, `"approved"` each once whoever runs it shows it (a word
  waits in `hiddenWords` until then; one already shown is shown at once in answers sent after).
- `seconds` (5 to 300) is how long it may be answered, left out for no limit; `points` is `none`, `standard` or
  `double`; `anonymous` keeps no names with its answers.
- A question may show one of the quiz's files (issue #700): `media: { "file": "<QuizFile id>", "kind": "picture" |
  "audio" | "video", "fit": "contain" | "cover" }`. Its files are `QuizFile` rows (`POST /quizzes/:id/files?kind=`),
  sent with the quiz (`files`, signed addresses) and deleted with it; a question shows only its own quiz's files, as
  what they are (`quizFileIds()`), and a save brought back drops the media whose file is gone
  (`quizWithoutMissingFiles()`).
- On a Quiz slide, `quizSteps()` is how many steps it is and `quizStep()` what a step shows: first people joining
  (`join`, step 0), then each question asked, then its results (`quizStepOf()` the other way). Each choice keeps its colour and letter (`QUIZ_CHOICE_COLORS`, `QUIZ_CHOICE_LETTERS`)
  wherever it's shown. Until people answer, results are samples (`quizSampleCounts()`).

## Runs

A quiz played with phones (issue #700) is a `QuizRun`: started from Play by someone who can edit the quiz, or edit
a deck showing it (`POST /quizzes/:id/runs`, the presenter's open one given back), with a six-letter `code` from
`QUIZ_RUN_CODE_ALPHABET` (no O/0, I/1). Its state is its row - `phase` (`lobby`, `asking`, `results`, `ended`),
`questionId`, `openedAt` and `closesAt` - moved by its presenter (`PATCH /quiz-runs/:id`) and read fresh by every API
instance; a change is announced on Redis (`QUIZ_CHANNEL`) and `/sync` tells the connections that sent
`{ "type": "quiz-watch", "runId" }` (no sign-in needed) with `{ "type": "quiz", "runId" }`, never what changed: each
reads the run again with its own rights.

- Phones join at the screen app's `/j/<code>` (`joinUrl`, from `SCREEN_URL`): `POST /quiz-runs/code/:code/join`,
  signed in under their first name (the same player from any device), otherwise with `name`. They get a `token`,
  stored hashed (`QuizParticipant.tokenHash`), sent as `X-Quiz-Participant`.
- A phone sees the question asked without its right answers (`quizQuestionForPhones()`), its own answer, and with
  the results whether it was right, its points and the best scores (`standings`, its own place marked `you`). The
  presenter sees the answers counted as they come.
- Answers (`QuizAnswer`) are taken once per question, while it's asked, until `closesAt` plus
  `QUIZ_ANSWER_GRACE_MS`. Right means exactly the right choices (`quizAnswerIsCorrect()`), the tiles in order, a value within the margin or a pin in a zone (`quizAnswerCheck()`, stored as `QuizAnswer.value`, `pinX`, `pinY`); points are
  `quizAnswerPoints()`: 1,000 at once down to 500 at the end of the time (30 s with none), twice for `double`; a Slider's are multiplied by its closeness. A run's view numbers its questions without the slides (`number`, `of`) and, to the presenter and with the results, gives a Slider's `values`, a Pin's `pins` and how many were `right`.
- Its presenter controls the clock (issue #714, `POST /quiz-runs/:id/clock`, `QuizClockSchema`): `pause` keeps the
  time left (`pausedAt`, `leftMs`, null without a limit) and answers are refused (`QUIZ_PAUSED`) until `resume` sets
  `closesAt` again; the time paused (`pausedMs`) doesn't count against an answer's speed. `more` adds `seconds`
  (10 by default), `close` ends the time now; any of them outside a question asked is `QUIZ_NOT_ASKING`. Moving to
  the results, the podium or the lobby clears a pause. The view says `paused: { left }` to everyone, and gives the
  presenter and the set's consoles `players`; `DELETE /quiz-runs/:id/participants/:pid` takes one out, and their
  token stops working.
- At most `QUIZ_RUN_LIMITS.participants` (500) people in a run. Runs, their players and answers are kept until the
  quiz is deleted.

## In sets and Live

A set holds a quiz on its own (issue #709) as a `QUIZ` item (`SetlistItem.quizId`): its view's `quiz` is a deck of
one Quiz slide (`SetItemQuiz`, from `setItemQuizDocument(quizId, itemId, look)` in core, its ids fixed so every
client cuts the same slides) in the set team's default brand; a deck in a set brings its quizzes (`SetItemDeck.quizzes`).
Clients draw `setItemDeck(view)` and cut it with `setItemDeckCut()`. A deck may only be saved with quizzes its saver
can open, besides those it already showed, since anyone who opens the set sees them.

A run from Live has `QuizRun.setlistId`: presenting a quiz step (`SyncPresenting`) starts the set's run of that quiz,
or moves it - the join step to `lobby`, a question's steps to `asking` and `results` - for whoever may present the set
(its editors, `canOperateScreens`); the set's `end` op ends its runs, as does `PATCH /quiz-runs/:id` with
`phase: "ended"`. Its changes also reach the set's connections as `{ "type": "quiz", "runId" }`, and screens read
their set's runs with `GET /screens/current/quiz-runs`, the console with `GET /setlists/:id/quiz-runs`: counts as the
host sees them, the question as phones see it while it's asked.

## Leaderboard, podium and results

`settings.leaderboard` and `settings.podium` (both `true` by default, issue #711) apply to a quiz with right answers
(`quizIsScored`). The Quiz slide then has a `leaderboard` step after a scored question's results (not after the last
one when a podium follows) and a `podium` step after the last question (`quizSteps`). A run follows them with the
phases `leaderboard` (its question kept, answering over) and `podium` (no question); `quizRunTarget(document, step)`
says where a step takes a run, the same for Play, Live and the console. With the results, a phone's `you.place` is
its place among everyone (ties to whoever joined first, as `standings`).

A quiz's runs are listed with `GET /quizzes/:id/runs` (every run for its editors, their own for someone who ran one),
read with `GET /quiz-runs/:id/results` and as a spreadsheet with `GET /quiz-runs/:id/results.csv` (a row a player; an
anonymous question's answers left blank; a cell starting `=`, `+`, `-` or `@` kept as text), and deleted, once over,
with `DELETE /quiz-runs/:id` (409 `QUIZ_RUN_OPEN` before).

## Words checked first

Answers in words (`text` and `cloud`, issue #713) are checked when they're sent against `obscenity` (English) and
`french-badwords-list` (French), both MIT, in `apps/api/src/quizzes/word-filter.ts`. A word caught is kept, its key
in the answer's `hiddenWords`, and never sent to screens or phones (a run view's `words` and `cloud`). Whoever runs
the quiz gets every word in the view's `review` (`{ word, count, hidden }`), and `POST /quiz-runs/:id/words`
(`{ questionId, word, hidden }`) hides a word in every answer that has it, or shows it again, a caught one too; a word
hidden by hand is hidden in answers sent after. The results list the same words, and the CSV marks hidden ones
"(hidden)".
