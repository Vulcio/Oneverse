# Quizzes are owned documents, placed in decks by reference

Decided 2026-12-11 (#649, Oneverse Slides). A quiz or a poll could have been a kind of slide, its questions stored
in the deck. brice chose to make it its own thing instead.

- **A quiz is its own document, owned like a deck.** `Quiz` is owned by a person, a team or an organisation, holds a
  QuizDocument v1 ([quiz-document-v1.md](../quiz-document-v1.md)) and keeps its history (`QuizRevision`). The same
  quiz can be shown in several decks, and edited once.
- **A deck holds it by reference**: a Quiz slide (`DeckSlide.quiz`) names the quiz, and its elements (question,
  choices, join, countdown) lay out how it looks. The questions are sent with the deck when it's opened, as its
  viewer may see them, as Bible passages are ([0015](0015-decks-are-owned-documents.md)); a quiz that's gone leaves
  the slide empty rather than breaking the deck.
- **A Quiz slide is a slide a step.** `deckSlides()` cuts it into a screen slide for each question, then its results,
  so the operator, Live, screens and Play move through it as through a slide's animations.
- **Runs belong to the quiz** (later phases): who answered what is kept with the quiz, not the deck, and a set may
  hold a quiz on its own.
