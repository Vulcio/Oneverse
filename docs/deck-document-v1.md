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
      "hidden": false,                 // skipped on the screens, unless a goTo opens it
      "background": { "color": "#000000", "file": "<DeckFile id>", "kind": "picture", "fit": "cover" },
      "elements": [ /* text, picture, video, sound, youtube, shape, passage, widget - drawn in order, the last on top */ ],
      "notes": "",                     // the presenter's and the stage screen's, never the audience's
      "words": "",                     // words on the slide that aren't text (a PDF page's): searched, never drawn
      "seconds": null,                 // seconds it stays after its last click before moving on by itself (PowerPoint's "After"); null: on a click
      "overview": true,                // shows the whole canvas (issue #858), left out otherwise
      "section": "dsec_…",             // the section it's in (issue #690), left out when none
      "layout": "picture-words",       // the layout it was made from (issue #680), left out otherwise
      "transition": { "effect": "push", "direction": "right", "duration": 0.7 },   // how it comes in (issue #652); left out, the template's
      "animations": [ /* its elements' animations, in the order they play (issue #652); left out when none */ ],
      "source": { "kind": "pdf", "name": "Notices.pdf", "page": 2 }   // where it came from, when imported; null if made here
    }
  ],
  "sections": [ { "id": "dsec_…", "name": "Welcome" } ],  // the sections' names (issue #690), left out when none
  "fonts": [ { "family": "Raleway", "weight": 700, "italic": false, "file": "<DeckFile id>" } ],  // fonts it carries (issue #718), left out when none
  "layouts": [ { "id": "dlay_…", "name": "Title and Content", "background": { … }, "elements": [ … ] } ],   // its own layouts (issue #720)
  "theme": { "colors": [ { "name": "Accent 1", "color": "#4472c4" } ], "fonts": { "heading": "Calibri Light", "body": "Calibri" } }   // its theme (issue #720)
}
```

A deck's own `layouts` (issue #720: a PowerPoint's slide layouts, read on import by `pptxLayouts()` in
`apps/api/src/decks/pptx-layouts.ts`, each drawn as a slide made from it) are slides
to start others from: a background and elements, a placeholder being an empty text box with its `placeholder` prompt
or a shape that `holds` a picture. Never shown on screens; `deckSlideFromLayout()` makes a slide from one, with fresh
ids. Its `theme` (a PowerPoint's first master's) is offered in the editor: its colours beside every colour (picked as
they are), its fonts in the font list and for new text where there's no brand.

A section (issue #690) is a name over a run of slides: each slide says which one it's in, the deck keeps their
names. Its slides stay together (`deckSectionRuns()` reads them in runs; one moved among another section's slides
joins it, `deckMoveSlides()`), a slide naming a section the deck doesn't have is in none, and a section no slide is in
is dropped (`deckTidySections()`). They're only for the people making and presenting the deck: screens never show them.

## Animations and transitions

A slide's `transition` (issue #652) is how it comes in over the one before: `fade`, `push`, `wipe`, `cover`,
`uncover`, `zoom`, `dissolve` (small squares at random) or `none` (a cut), from a `direction` (`left`, `right`, `up`, `down`; the right when left out), over
`duration` seconds. The slide's animations start once it's over, or with it when `overlap` is `true` (issue #884). Left out, the screen's template decides, as for a song.

`morph` (PowerPoint's Morph) moves each element the slide shares with the one before from its old box to its new one
(moved, turned, resized, the two looks cross-fading) while the rest fades. `deckMorphPairs()` in core pairs them, in
this order: the same `morph` key starting with `!!`; the same element, or one copied from it (an element's optional
`morph` names the element it was copied from, set by `copyDeckSlide`); the same words; the same picture; for shapes,
the same `morph` key (PowerPoint's name for the shape, kept when a deck is imported) or the same path. An element an
animation brings in isn't paired: it comes in by its animation, after the Morph.

`canvas` (issue #831) flies the view from the slide before to this one over the deck's map (`canvas.ts` in core). A
slide's optional `place` is where it is there: `{ "x": 1.35, "y": 0, "scale": 1, "turn": 0 }`, its middle counted in
slides (1 is a slide's width across, a slide's height down), how big it is and how far it's turned, in degrees. Left
out, it's on a path in the slides' order, four to a row, there and back (`deckPlaces()`). A copied slide has no place.
The backgrounds stay still and blend; reduced motion makes it a cut. The transition's optional `flight` (issue #862) is how
it flies: `direct`, `glide` (left out), `high` or `swoop`, each backing off and leaning its own amount (`deckFlight()`); `curve` (0.3 to 3) and `lean`
(degrees) replace them (issue #889). An
element's optional `depth`, -1 to 1, makes it go by faster (nearer) or slower (farther) than its slide on the way, in its
place when the view is.

A document's optional `canvas`, `{ "layout": "board" }` (issues #858, #859: `board`, `journey`, `center`, `dive`, `timeline` or `branches`, in `canvas-layouts.ts`), makes its sections **topics**: `deckTopics()` gives each a
place, for any number of them, and `deckPlaces()` puts its slides inside it. A section's own `place` (moved with its slides by
`deckPlaceTopic()`) wins over the layout's, as a slide's does. A slide with `"overview": true` shows the whole canvas under
its own elements: every slide, or a section's `cover` (a background, as a slide's) in place of its slides, with the topics'
names; it has no `place`, being wherever everything is seen (`deckCanvasView()`). Pressed there, what `deckOverviewStops()` lists
is gone to, as a `goTo`. In a flight, `deckPassed()` says which other slides are seen on the way, and `deckSlidesOn()` which
small ones lie on a slide at rest. Without `canvas`, nothing of this shows but overviews. The light behind a canvas
(`deckLit()`, `deckOnBackground()`) is written on the slides' own backgrounds: nothing else is stored.

Its `animations` play in order, each on an element or a group (`target`, an `el_` or `grp_` id; one the slide no
longer has is skipped):

```jsonc
{
  "id": "anm_…",
  "target": "el_…",                  // or a group's grp_ id: its elements move as one, about the group's middle
  "kind": "entrance",                // entrance, emphasis, exit, path or loop
  "effect": "fly",                   // entrance: appear fade fly float wipe zoom grow count; emphasis: pulse spin grow teeter confetti;
                                     // exit: disappear fade fly float wipe zoom shrink; path: line; loop: float drift pulse sway spin
  "start": "click",                  // click (the next step), with (the one before) or after (the one before ends)
  "delay": 0, "duration": 0.5,       // seconds
  "direction": "left",               // fly, float, wipe: where it comes from or goes to
  "byParagraph": true,               // a text box a paragraph at a time, each its own click when it starts on one
  "bounce": true,                    // fly, float, zoom, grow (entrance) and path: a little past its place, then back
  "amount": 360,                     // spin: degrees; grow: how much bigger; count: the number it counts from (0 left out);
                                     // loop: how far it goes (1 left out; a spin below 0 turns the other way)
  "to": [400, 0]                     // path: where it ends, from where it is, in canvas units
  "from": [0, 300]                   // path: where it starts (left out: where it is); a PowerPoint's path may start elsewhere
}
```

A `loop` (issue #862) moves its target for as long as the slide is shown, a round every `duration`, on top of what its
other animations do; it shows and hides nothing, and what follows it is timed from the animation before it. `count` counts
each number of a text up to what's written (`deckCountText()`), and `confetti` is thrown from its target. With reduced
motion, and wherever a slide is drawn still (tiles, thumbnails, print), nothing loops and the numbers are as written.

A slide's clicks are its **steps**: step 0 is the slide as it arrives, with what plays by itself then (what comes in on
a click is hidden until it does), each click the next step (`deckSlideBuild()`, `deckBuildStates()`). `deckSlides()`
makes a screen slide a step (`part` and `deck.step`), so Next in Live and in Play goes through a slide's steps before
the next slide; a screen keeps the slide drawn while its steps play, and one joining or going back shows the step as it
ends. Animations are played with the Web Animations API (`packages/screen/src/lib/deck-motion.ts`).

## Elements

Every element has an `el_` id, `x`, `y`, `w`, `h` (canvas units), and optionally `rotate` (degrees), `opacity` and
`flip` (`h`, `v` or `hv`: mirrored before it's turned, as in PowerPoint). Elements sharing a `group` (a `grp_` id) are chosen, moved and
lined up as one in the editor; screens draw them as any others, and they sit together in the stack. An element made
by a layout has a `slot` ("title", "picture-2"): when the deck changes size, `deckFitSlides()` draws the layout again and
moves each slot's element to its new place, keeping its words, picture and look.

An animation on a click may name what's pressed to play it instead of the next step (`press`, an `el_` or `grp_` id, issue
#832): it's out of the steps, with what starts with or after it, up to the next click. Several waiting for the same thing
take turns, a press each, then from the first again. What was pressed, and at which step, goes with what's presented
(`SyncPresenting.pressed`), kept by the session as long as one of the slide's steps is shown; `deckBuildStates()` says what it leaves shown, `deckPressPlayed()`
what the last press plays.

An **html** element (issue #768) is an `.html` file of the deck's (kind `html`) run walled off (`htmlDeckSource()`). It's its
slide, its `pages` the slide's steps named by their `titles`; with `box: true` (issue #832) it's a piece of its slide, of any
size, whose pages are its own and which draws no ground. What whoever presents does in it (`HtmlAct`) goes in
`SyncPresenting.pressed` too, as a press of the element with its `act`, and every screen does it again; a field typed further
or a slider slid on replaces its last act (`htmlActsSince()`). It's heard only on screens and in Play.
With a `part` (issue #897) it's only what works on one `page` of its file: the elements at `paths` in the page, the rest
hidden, the page laid out `view` big and its box `at` put where the element is. It does the page's own "next" as its slide's
steps go. `over` names the slide's elements that draw the same, still: they're hidden once it works, and are what's seen where
it doesn't run (the editor, a thumbnail, a printed page, an app without the frame).

An element with a `goTo` (a slide's `sld_` id) goes to that slide when whoever presents presses it, in Play or on the
operator's console (`deckGoTos()`); screens draw nothing for it. It may name a hidden slide ("On the screens" below); one the
deck no longer has does nothing. A slide made from an HTML presentation's page has `source.kind` `html` (`deckSlidesFromHtml()`).

- **`shadow`**, on any element: `color`, `alpha`, how soft (`blur`) and how far it falls across (`x`) and down (`y`) the slide, in the deck's units; it
  doesn't turn with the element. It's thrown by what's drawn: the letters of a text with no `fill`, a picture's own outline (`deckShadowCss()`).
- **text**: `paragraphs` of `runs`. A run is words with one look (`bold`, `italic`, `underline`, `color`, `size`,
  `font`, `link`, `letterSpacing`, and `outline`: a colour the words are drawn hollow in, and `script`: `super` or `sub`, raised or lowered at two thirds of the size); a paragraph has `align`, its own `lineHeight` (times the size of the largest words on each line) or `lineExact` (every line that high, in the deck's units, whatever its words' size), `spaceBefore` and `spaceAfter` (none
  above a box's first paragraph), and may be a list item (`list`: bullet or number, `level`; an empty item shows no
  bullet). A list item may have a bullet of its own (`marker`: `char`, `file`, a picture of the deck's drawn instead of the sign, three quarters of its size high, `color`, and `size` as a share of the words'; a number takes its colour and size), a
  `numbering` (`1.`, `a)`, `(I)`…) and the number its list `start`s at: what each shows is `deckListMarkers()`'s to say, never a client's own count. `indent`
  is where a paragraph's words start and `firstLine` how far its first line starts from there (a list's sign hangs in a negative one); without
  them a list takes our own, by level. `tabs` are where its tabs stop (`at`, and `align` when the words after end there or are centred on it), then every
  `tabEvery` (144); `deckTabStop()` says which comes next. All are in the deck's units, from the box's left edge. The box sets what runs don't: `font`, `size` (48), `color` (#ffffff), `lineHeight` (1.2, about PowerPoint's
  single spacing), `valign`, `fill`, and `nowrap` for lines that run on past its edge. This is our own small model,
  close to PowerPoint's runs, so an import keeps its looks without carrying an editor's format. A box may be `bold` and
  set a `letterSpacing` for all its words, and carry a `placeholder`: what goes in it, shown faded in the editor while
  it's empty. An empty box isn't drawn on screens.
- **picture** and **video**: a `file` (a `DeckFile` of the deck, never an address) and its `fit`; a picture may carry
  a `credit`, rounded corners (`radius`, or `round` for an ellipse), a `crop` (the share cut off each side, `l`, `t`,
  `r`, `b`; a negative one leaves room) an outline it's cut to (`path` and `pathBox`, as a shape's), and a slow `zoom` while its slide is shown (issue #909:
  `by` how much, towards `x`, `y` as shares of its box, over `seconds`; `out` starts close and goes back); a video
  `loop`, `muted`, and where it starts and stops in seconds, tenths allowed (`start`, `end`, issue #906). A video may also be
  heard in other languages and have subtitles (issue #996): `audio`, each a sound `file` played with the video in place of its own sound, its
  `language` and `original` on the one played unless another is picked; `captions`, each a `file` (a `DeckFile` of kind `captions`, WebVTT) and its
  `language`; and `language`, its own sound's. Either may have a `filter` (issue #327), as may a slide's `background`: `builtIn`, one of core's
  `PICTURE_FILTERS`, or `file`, a shader of the deck's (a `DeckFile` of kind `shader`), and `values`, its controls'
  (those left out are the shader's own). A filter that isn't known, or can't be drawn, leaves the picture as it is.
  See [the shader spec](screen-shader-spec.md#filters).
- **sound** (issue #722): a `file` (a `DeckFile` of kind `sound`), `loop`, and where it starts and stops as a
  video's (`start`, `end`, issue #909). Heard while its slide is shown on a
  screen, in Play and Live, never drawn there; its box is where the editor shows it (a speaker).
- **youtube** (issue #688): a YouTube video by its ID (`video`, never an address), with where it starts and ends in
  seconds (`start`, `end`), `loop` and `muted`. Screens that are online play it in YouTube's privacy-enhanced player
  (`deckYouTubeEmbed()`), as YouTube's terms ask, while its slide is shown; offline, in the editor and in previews it's
  drawn as its picture (`deckYouTubePicture()`). It's never downloaded, so Pulse and screens without the internet
  show the picture only.
- **widget** (issue #911): one of the screens' widgets that mean something on a slide (`widget`: `clock`,
  `analog-clock`, `date`, `countdown`, `count-up`, `qr-code`, `next-item`, `calendar`), its `options` (all optional; each kind reads
  its own), and `font`, `size` (left out, its text fits its box), `color`, `align`, `fill` and `radius`. It's drawn by
  the templates' own code, through `deckScreenWidget()`. A timer's `source` is `slide` (left out: from when its slide
  comes up, for `duration` seconds), `until` (an hour, HH:MM) or `operator` (the operator's, by the name in `timer`).
  Each device counts `slide` itself, so a page reloaded starts it again. In print and in a PowerPoint it stands still
  (`deckTimerStill()`).
  A `calendar` (issue #650) keeps only its filter, in `options.calendar`: `organizationId` or `teamId`, `subTeams`,
  `typeIds`, `when` (`upcoming`, `today`, `week`, `next-week`, `month`, `days` with `days`), `count`, `layout` (`list`,
  `week`, `ticker`, `one`), `byType` (a list's events under their types), `pictures` (small ones in a list), `seconds` (each event's turn with `one`, by the clock: `deckCalendarTurn()`), `weekStart`, `hideTimes`, `hidePlaces`, `showTeams`. Its events come beside the document, in the deck's
  `calendars` by `deckCalendarKey()`: only those marked `onScreens`, whoever reads. Each device picks the days with
  `deckCalendarDays()`, by its own clock.
- **shape**: `rect`, `ellipse`, `line` (from its top left corner to its bottom right, mirrored by `flip` to run another
  way) or `path` (SVG path data in `path`, drawn in a box `pathBox` wide and high stretched over the element's: an
  arrow, a star, an icon), with `fill`, `gradient` (see below), `stroke`, `strokeWidth`, `dash` (`dash` or `dot`), `radius`. A line's `start`
  and `end` may carry a mark (`kind`: `arrow`, `triangle`, `stealth`, `diamond` or `oval`; `width` and `length`:
  `small`, `medium` or `large`, against the line's width), its tip at the line's end. A shape that `holds` `picture` or
  `video` is a layout's place for one: the editor shows it with a mark and puts the one chosen there, in its place and
  outline (`deckFillHolder()`); screens don't draw it.
- **passage** (issue #648): verses of a Bible by reference, never their text. `bible` is an imported Bible
  (`{ "bibleId" }`) or a YouVersion version (`{ "youversionId" }`), `reference` the verses as that Bible names the
  book ("John 3:16-17"). The verses are read whenever the deck is (`DeckDetail.passages`, `SetItemDeck.passages`,
  keyed by `deckPassageKey()`), only where the Bible allows that use - a Bible that may not be projected sends none
  to screens. A passage put in a deck is cut into slides as a screen template cuts a passage item
  (`deckPassagePieces()`): each slide's element names only the verses it shows, and `part` says which piece of them
  when a verse goes on over several slides. `lines`, `lineLength`, `verseLines`, `sentences` and `numbers` are how
  `deckPassageText()` puts them on lines, the same on every client; `font`, `size` (64), `color`, `lineHeight`,
  `align` (center), `valign` (middle) and `fill` its look. Its Bible's copyright shows under its verses.

A slide holds up to 400 elements, a path up to 100,000 characters (`DECK_LIMITS`).

A colour is `#rrggbb`, or a brand's colour by id (`brand:primary`), which follows the brand. A font is a family name,
or a brand's font by role (`brand:heading`). They come from the deck's brand kit (`Deck.brandId`, issue #648): a
colour drawn with its dark side, as screens draw a brand's colours; with no brand, or one without that colour or
font, the default (no fill, Inter).

A slide's background picture or video may have an `opacity` (0 to 1, issue #935) when only part of it shows over its
`color`, as a PowerPoint's see-through background does.

A shape, a text box and a slide's background may also carry a `gradient` over their `fill` (or `color`): `kind`
(`linear`, `radial` from the middle), `angle` (a linear one's direction in CSS degrees: 180 runs top to bottom) and two
to ten `stops`, each `at` (0 to 1 along it), a `color` and an optional `alpha`. The `fill` stays as the one colour that
stands for it where only one can be shown, and choosing a fill in the editor takes the gradient off.

A family name is kept as written ("Calibri", "Lato Light"), and `deckFont()` in core says how screens draw it: the name
first, so a device that has the font uses it, then a free font bundled with the app (never fetched from Google). That's
the same family when it's free (Lato, Montserrat, Roboto), a font made to the same widths when there is one (Carlito
for Calibri, Caladea for Cambria, Arimo for Arial and Helvetica, Tinos for Times New Roman, Cousine for Courier New,
Gelasio for Georgia, Comic Relief for Comic Sans MS), else the nearest look-alike (Nunito Sans for Avenir, Jost for Futura), else what the name hints
at, else Inter. Weight and width words in the name are read ("Light" is 300, "Condensed" narrows a stand-in that can).
`useDeckFonts()` in `@oneverse/screen` loads a slide's stand-ins when it's shown. A look-alike whose font we've measured
(`DECK_FONT_WIDTHS`: Verdana, Tahoma, Arial Narrow, Palatino…) is drawn as wide as that font, so words wrap where they did: the
CSS names a family of its own (`deckWidthFamily()`) before the look-alike, made of its faces with `size-adjust`; a client
that can't do that draws the look-alike as it is.

A deck may carry fonts of its own (issue #718: a PowerPoint's embedded fonts): `fonts` lists each face (the family as
its text names it, its `weight` and `italic`) with the deck's file holding it (kind `font`: TrueType, OpenType, WOFF
or WOFF2). A variable font also says the heaviest it goes to (`weightTo`), and one of several files a family's letters
are in, the letters it's for (`range`, CSS's `unicode-range`); both came with the fonts written into an HTML
presentation (issue #882), sent as a deck's file of kind `font` and refused for the same embedding rights as below
(`apps/api/src/decks/font-file.ts`). A weight in a run's name ("Host Grotesk Black") is drawn with the family's face.
`useDeckEmbeddedFonts()` hands each to the browser as a FontFace of that family, so a run naming it is drawn with it
before the device's own font or any stand-in. On import, each face is taken out of its Embedded OpenType
(`apps/api/src/decks/pptx-fonts.ts`; MicroType Express, how PowerPoint packs them, unpacked by `mtx-decompressor`,
MPL-2.0), and one whose embedding rights (fsType) are restricted or bitmap-only is left out.

## Quiz slides

A slide with `quiz: { quizId }` is a Quiz slide (issue #649): it shows a quiz - its own owned document, a
QuizDocument v1 ([quiz-document-v1.md](quiz-document-v1.md)) - and never copies its questions. Its elements are laid
out like any others (`deckQuizSlide()` makes one), and four kinds draw from the question its step shows:
**question** (`font`, `size`, `color`, `align`, `valign`, `bold`: the question's words), **choices** (`font`, `size`,
`color`, `radius`, `gap`: a tile an answer while it's asked, a bar an answer with the right ones ticked for its
results), **join** (`color`, `fill`: the address's QR code and the code to join with) and **countdown** (`font`,
`size`, `color`, `fill`: its time). On another slide, or without its quiz, they show nothing on screens and say what
goes there in the editor. A deck is sent its quizzes when it's opened (`DeckDetail.quizzes`, by id, `null` for one
gone or not the viewer's to see); `deckQuizIds()` lists them.

## Files

A deck's pictures, videos, fonts, filters and imported sources are `DeckFile` rows: content-addressed in storage, counted against the
team's pool for a team's deck and the uploader's otherwise, served at signed addresses (purpose `deck-files`). A file
a slide still shows can't be deleted. `deckFileIds()` lists those the document uses, which screens keep offline.

## On the screens

`deckSlides()` cuts a deck into the screens' slides: one per shown slide (one a step for a slide whose animations wait
for clicks, one a step of its quiz for a Quiz slide - each question asked, then its results when they show after each
one), its `passId` the slide's id, its `lines`
its words (text boxes top to bottom, a passage by its reference, then `words`), which the stage screen and the operator read. `DeckSlideView` in
`@oneverse/screen` draws a slide: plain DOM in canvas units, scaled to fit, so text stays sharp at any size.

The hidden slides a `goTo` opens (`deckOpenedSlides()`, issue #844) are cut after all the others, each with an `aside`:
the slides Back and Next go to from it. `slidesInOrder()` counts those before them, and `stepSlide()` is the one way to
move by one. A slide drawn once and still (a thumbnail, a printed page) shows the step `deckSlideFace()` gives.

## Imports

A PDF comes in as a picture per page (`fit: contain`), its words in `words`. A PowerPoint (.pptx, issue #647) is read
on the Worker by our own reader (issue #903, below) and comes in editable (`apps/api/src/decks/read-pptx.ts`): text boxes as paragraphs and
runs (sizes in points scaled to the canvas, inner margins taken off the box, spacing kept), shapes as `shape` (any
outline PowerPoint draws as a `path`; an elbow connector as its straight lines), pictures as the deck's files, groups
placed, turned and mirrored as they are, a table's cells as text boxes on their colours with their lines, notes as
`notes`, everything in the order it's stacked. Pictures keep their crop and the outline they're cut to, lines their
arrowheads; a see-through fill under a solid line becomes two shapes (an element's `opacity` is the whole of it); long
paths are rounded to a two-thousandth of their box. A YouTube video put in as an online video becomes a `youtube`
element; charts are drawn from their figures as shapes and words (`pptx-chart.ts`), SmartArt from the drawing PowerPoint
keeps of it, another program's object as its picture. What a slide can't hold is left out and counted, never the whole
import.

An old PowerPoint (.ppt, PowerPoint 97 to 2003, issue #841) is read by our own reader (`ppt-*.ts`, from Microsoft's
published MS-PPT and MS-ODRAW) and written as a .pptx package in memory, every look worked out on its shapes and words,
then goes the same way (`pptxFromPpt`). An OpenDocument presentation (.odp, OpenOffice's and LibreOffice's, issue #837)
is too (`odp-*.ts`, from OASIS's OpenDocument 1.3; `pptxFromOdp`), its master pages as slide layouts. Windows' drawings (WMF, EMF), in any of these files, are drawn as PNG
(`metafile.ts`).

Once done, the deck's `importing` says so until it's closed (`DELETE /decks/:id/import`) or another file comes in:
`state: "done"`, how many slides came in (`done`), and for a PowerPoint what didn't (`leftOut`: `charts`, `media`,
`pictures` that couldn't be read, other `elements`, `text` cut for length, and `shapes` drawn as their box).

The reader (`apps/api/src/decks/pptx-*.ts`) takes a package in layers, each a file of its own:

- `office-xml.ts` reads a part's XML (OpenDocument's too), `pptx-parts.ts` the package: each part once, with what it
  points to, and one side of what's said in two ways (`mc:AlternateContent`);
- `pptx-deck.ts` puts a slide together with its layout, master and theme: what a slide doesn't say is asked of them, in
  that order;
- `pptx-paint.ts` works out colours, fills, lines and shadows; `pptx-geometry.ts` outlines, PowerPoint's 187 ready-made
  shapes among them (`pptx-presets.ts`, made from the standard's own definitions); `pptx-text.ts` words, lists and tabs;
  `pptx-table.ts` a table's style, PowerPoint's usual one included, which files name without writing it;
- `read-pptx.ts` draws it all as a deck's elements: the simplest that show the same (a rectangle before a path).

What a sample file showed goes in their specs as a small package (`pptx.sample.ts`), never the file itself.
