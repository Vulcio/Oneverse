# DeckDocument v1

**Status:** implementation contract (schema in `packages/core/src/slides/index.ts`, shared cases in
`packages/core/conformance/slides.json`)
**Decision:** [ADR 0015](adr/0015-decks-are-owned-documents.md)

A deck's slides and what's on them, stored in `Deck.document` (Oneverse Slides, issue #646). The deck's name and
owner are columns, never in the document. Read it with `readDeckDocument()` from `@oneverse/core`, never by casting
the JSON: it refuses another `$schema`, an unknown field (every object is strict) and an id used twice.

```jsonc
{
  "$schema": "deck-document/v1",
  "revision": 3,                       // goes up with every save; a stale save is refused (DECK_CHANGED)
  "size": { "width": 1920, "height": 1080 },   // the canvas: every place and size below is in these units
  "slides": [
    {
      "id": "sld_…",                   // kept through edits; a screen presents a slide by it
      "name": null,                    // null: its first words name it
      "hidden": false,                 // skipped on the screens
      "background": { "color": "#000000", "file": "<DeckFile id>", "kind": "picture", "fit": "cover" },
      "elements": [ /* text, picture, video, shape - drawn in order, the last on top */ ],
      "notes": "",                     // the presenter's and the stage screen's, never the audience's
      "words": "",                     // words on the slide that aren't text (a PDF page's): searched, never drawn
      "seconds": null,                 // how long it stays when the deck plays by itself (later, #651)
      "source": { "kind": "pdf", "name": "Notices.pdf", "page": 2 }   // where it came from, when imported; null if made here
    }
  ]
}
```

## Elements

Every element has an `el_` id, `x`, `y`, `w`, `h` (canvas units), and optionally `rotate` (degrees) and `opacity`.

- **text**: `paragraphs` of `runs`. A run is words with one look (`bold`, `italic`, `underline`, `color`, `size`,
  `font`, `link`); a paragraph has `align` and may be a list item (`list`: bullet or number, `level`). The box sets
  what runs don't: `font`, `size` (48), `color` (#ffffff), `lineHeight`, `valign`, `fill`. This is our own small model,
  close to PowerPoint's runs, so an import keeps its looks without carrying an editor's format.
- **picture** and **video**: a `file` (a `DeckFile` of the deck, never an address) and its `fit`; a picture may carry
  a `credit`, a video `loop` and `muted`.
- **shape**: `rect`, `ellipse` or `line`, with `fill`, `stroke`, `strokeWidth`, `radius`.

A colour is `#rrggbb`, or a brand's colour by id (`brand:primary`), which follows the brand. A font is a family name,
or a brand's font by role (`brand:heading`).

## Files

A deck's pictures, videos and imported sources are `DeckFile` rows: content-addressed in storage, counted against the
team's pool for a team's deck and the uploader's otherwise, served at signed addresses (purpose `deck-files`). A file
a slide still shows can't be deleted. `deckFileIds()` lists those the document uses, which screens keep offline.

## On the screens

`deckSlides()` cuts a deck into the screens' slides: one per shown slide, its `passId` the slide's id, its `lines`
its words (text boxes top to bottom, then `words`), which the stage screen and the operator read. `DeckSlideView` in
`@oneverse/screen` draws a slide: plain DOM in canvas units, scaled to fit, so text stays sharp at any size.

## Imports

A PDF comes in as a picture per page (`fit: contain`), its words in `words`. A PowerPoint (.pptx, issue #647) is read
on the Worker by pptxtojson and comes in editable (`apps/api/src/decks/read-pptx.ts`): text boxes as paragraphs and
runs (sizes in points scaled to the canvas, inner margins taken off the box), shapes it can draw as `shape` (others
as a rectangle with their colour), pictures as the deck's files, groups placed, a table's cells as text boxes on
their colours, notes as `notes`. Charts, video and sound are left out and counted.
