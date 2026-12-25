# Screen theme v1

How a big screen shows a set (issue #194): a small JSON document, the same
for the web screen (`/screen`), the Google TV app (#187) and the native apps
(#165). It's described by `ScreenThemeSchema` in `@oneverse/core`
(`packages/core/src/screens/theme.ts`); the shared test cases in
`packages/core/conformance/screens.json` say how a client reads one.

## Reading a theme

Every part has defaults, so `{}` is the default look (white words on black).
A client reads a theme with `resolveScreenTheme`:

- a field it doesn't know is ignored (a later version may add some);
- a part it can't read (a colour that isn't `#rrggbb`, a font it doesn't
  have) falls back to that part's defaults, and the rest of the theme stays;
- anything that isn't a theme is the default look.

A screen gets its theme already worked out in `GET /screens/current`
(`theme`): its saved theme, else its built-in one, else the default.

## Slides stay the same

Live and every screen cut a song into the same slides (`lyricSlides`,
two lines at a time), since only "this song, slide N" crosses the network.
A theme never changes them: `lines.group` shows the slide, or its whole
section with the slide's lines picked out.

## The document

```jsonc
{
  "$schema": "screen-theme/v1",
  "text": {
    "font": "sans",          // sans, rounded, geometric, serif, elegant, condensed, display, mono
    "customFont": null,      // an uploaded font's asset id: used once it's loaded, "font" meanwhile
    "size": "auto",          // "auto" fits the longest current line; or % of the screen's shorter side (2-20)
    "weight": 600,           // 100-900
    "upperCase": false,
    "color": "#ffffff",
    "effect": "shadow",      // none, shadow, outline, glow: readability over a moving background
    "lineHeight": 1.15,
    "align": "center",       // left, center, right
    "letterSpacing": 0,      // em
    "italic": false,         // issue #395
    "shadow": null,          // { "style": "soft", "color": "#000000" }: none, soft, lifted, strong (#395)
    "outline": null,         // { "width": "thin", "color": "#0b1020" }: none, thin, medium (#395)
    "glow": null             // none, soft (#395); shadow, outline and glow all null: from "effect"
  },
  "display": {               // issue #395
    "mode": "slides",        // slides, scroll, focus, grid; one a client doesn't know: slides
    "follow": "off",         // off, line, fill: the line being sung, or its words filling, when the music is followed
    "scroll": { "anchor": "middle", "past": "dim", "coming": 0, "others": 0.82, "soften": false, "labels": false },
    "grid": { "words": true }
  },
  "sections": {              // issue #395: kinds of section set apart; null, like the rest
    "chorus": null,          // a pre-chorus and a post-chorus are styled as the chorus
    "bridge": null           // { "text": { …any text field but size }, "mark": "none", "label": false,
                             //   "transitionInto": null, "transitionWithin": null }
  },
  "lines": {
    "group": "slide",        // slide, section
    "before": 1,             // lines before the slide (0-3), with group "slide"
    "after": 1,              // lines after it (0-3)
    "contextStyle": "dim"    // dim, small, blur, hidden: the lines around the current ones
  },
  "layout": {
    "position": "center",    // top, center, bottom, lower-third (a band at the bottom, for a stream)
    "margin": 5              // kept clear all round, % of the screen (overscan)
  },
  "background": {
    "kind": "color",         // color, gradient, aurora, waves, particles, spotlight, image, video
    "media": null,           // the picture's or video's asset id, for image and video; without it, the colours
    "colors": ["#000000"],   // 1-4; the first is the base, the others the gradient's or the moving lights'
    "reactive": false,       // a pulse of light with each slide; brighter in a chorus (sectionEnergy)
    "motion": 0.5,           // 0 (still) to 1; a shader's pace, 0.5 its own
    "spin": 0,               // a shader's turn, degrees a second (-30 to 30), issue #324
    "shader": { "builtIn": null, "asset": null, "values": {} }, // for "shader": docs/screen-shader-spec.md
    "dim": 0                 // 0-0.9: darkens the background under the words
  },
  "title": { "show": true, "when": "first" },                       // first, every
  "credits": { "show": true, "where": "bottom", "when": "first-and-last" }, // bottom, top, lower-third; first, last, first-and-last, every
  "motion": {
    "transition": "fade",    // cut, fade, slide, rise, scale, blur, zoom, move (the words on both slides glide to their new place, issue #324),
                             // unveil, wipe, push, push-across, relay, settle, iris, cover, tighten, cascade, flip, depth, drift (#395);
                             // one a client doesn't know: fade
    "pace": null,            // gentle, smooth, snappy: the change's curve (#395); null, as before
    "duration": 350,         // ms per slide; a new song takes twice as long
    "reveal": "none",        // none, lines, words, letters, typewriter, glow
    "stagger": 60            // ms between pieces; a slide's words are all in within 1.6 s
  },
  "chords": { "color": "#7dd3fc", "scale": 1,                       // the band's chart
              "show": "off", "notation": "letters", "size": 0.55, "simple": false, "current": true }, // over the lyrics (#395)
  "grid": null,                                                     // widgets on a grid (below); null: the words fill the screen
  "base": { "color": null }, "video": { "source": "none" }, "masks": [] // layers (below)
}
```

## Text, sections and modes (issue #395)

- **One size per song.** With `size: "auto"` the words' size is worked out once for the song
  (`screenAutoTextSize`, from the 90th percentile of its lines' lengths), never per slide, so nothing
  jumps; a very long line wraps. A section's style never changes the size.
- **Effects** are presets: `shadow` (soft, lifted, strong, in its colour), `outline` (thin, medium:
  the letters' whole silhouette grown and drawn behind them, never a stroke of each contour) and
  `glow`. A theme made before them keeps `effect`: `screenTextEffects` reads one from the other.
- **Sections:** `screenSectionKind` says which kind a pass is (chorus for a chorus, pre-chorus or
  post-chorus; bridge; by its label for a section typed other), `screenSectionText` its text. Its
  transitions apply when a slide of that kind comes after one of another kind (`transitionInto`),
  or of the same (`transitionWithin`).
- **Modes:** `scroll` shows the whole song as arranged (its passes in order, repeats included) as
  one column; `focus` one line at a time with the music, else the slide; `grid` the song's bars
  (`chartBars`), a block per beat, each chord in the beat it starts on. Slides stay the unit:
  Next works the same in every mode.
- **Chords over the lyrics:** `lyricSlideLines` gives each slide's lines with their chords, cut as
  `lyricSlides` cuts them.

## Widgets on a grid

A theme (a "template" in the app) can place widgets on a grid (issue #268).
`grid` is null by default: the words fill the screen, as they always have.

```jsonc
"grid": {
  "columns": 12, "rows": 12,  // 1 to 24, inside the safe margin (layout.margin)
  "gap": 1,                   // between cells, % of the screen's shorter side
  "black": "all",             // what Black hides: "all", or "words" (a stage display keeps its clock)
  "widgets": [                // drawn in order: later ones on top; up to 32
    {
      "id": "clock",          // unique in the grid
      "kind": "clock",        // stage, current-slide, next-slide, current-section, next-section, song-structure, clock, analog-clock,
                              // countdown, count-up, message, song, next-song, current-item, next-item, text, date,
                              // slide-count, qr-code, song-title, credits, notes, calendar
      "layer": null,          // content or overlays (issue #280); null: its kind's
      "x": 8, "y": 0, "w": 4, "h": 2,   // first column and row (from 0), cells covered
      "options": {            // each kind reads its own and ignores the rest
        "format": "24h", "seconds": false, "date": false,        // clock
        "source": "operator", // countdown: operator, duration, until; count up: operator, song
        "duration": 300,      // countdown from "duration": seconds, from when the set item came on
        "until": "10:00",     // countdown "until": a time of day, the device's
        "overtime": "count",  // past zero: count on (red), or "stop" at 0:00
        "warn": 60,           // amber under this many seconds
        "label": "",          // a few words above it
        "text": "",           // text: its words
        "details": true,      // song: key and tempo; song-structure: a progress bar; current-item: its place (3 of 8)
        "breakpoints": []     // countdown, count up: [{ "at": 300, "color": "#f59e0b", "background": null }] - colours by time (timerColors)
      },
      "style": {
        "font": null, "color": null,           // null: the theme's
        "background": "#000000", "opacity": 0, // a panel behind it (0: none)
        "align": "center", "size": "auto",     // "auto" fits the cell; a number is % of the cell's height
        "radius": 1
      }
    }
  ]
}
```

- **stage** is the words, as the screen shows them without a grid (lyrics or
  the chart, the theme's text, lines, motion), in its cells.
- **current-slide** and **next-slide**: the slide's lines; the next one after
  a song's last slide is the next song's first.
- **song**: the title, key and tempo of the song on screen; **next-song**: the
  next song's title.
- **countdown** and **count-up**: `readScreenTimer` gives what they show and
  `formatTimer` how (core, with shared test cases). The operator's timer and
  **message** come from the set's session (issue #269).
- **calendar** (issue #291): `options.calendar` is a slide's calendar filter
  (docs/deck-document-v1.md). Its events aren't in the theme: they come with
  what a screen reads (`calendars` of `GET /screens/current` and
  `/screens/looks`, by `deckCalendarKey()`), only those marked `onScreens`.
  Each device picks the days by its own clock (`deckCalendarDays()`, by type
  with `deckCalendarByType()`). A type's `color` is a key of `ENTITY_COLORS`,
  drawn as `ENTITY_COLOR_HEX`. A change to an event, or to a type's name or
  colour, tells the screens showing a calendar of it (`announceCalendars()`).
- A widget is kept inside the grid (`placeScreenWidget`), whatever the theme
  says. A widget a client can't read - a kind from a later version - leaves
  its cells empty; the rest of the grid stays.
- `SCREEN_LAYOUT_PRESETS`: grids to start from (words, words-clock,
  stage-display).

## Layers

A screen draws a theme as layers (issue #280), from the bottom: **base**,
**video**, **media**, **content**, **overlays**, **masks**
(`SCREEN_LAYERS`). They were added to v1 without changing what any earlier
field means, so a theme written before them is drawn exactly as it was: its
base is its background's first colour, it has no video input or masks, and
its widgets are on their kind's layer.

```jsonc
"base": { "color": null },     // null: background.colors[0] (screenBaseColor)
"video": {
  "source": "none",            // none, camera: the screen's own camera or capture card, picked on the device
  "fit": "cover",              // cover, contain
  "opacity": 1
},
"masks": [                     // up to 8, drawn in order
  {
    "id": "m1",
    "kind": "cover",           // cover: black over that part; window: a hole in the media layer, down to the video and the base
    "shape": "rect",           // rect, ellipse
    "x": 0, "y": 0, "w": 20, "h": 20,  // % of the screen
    "invert": false,           // true: everything but the shape
    "feather": 0               // a soft edge, % of the screen's shorter side (0-10)
  }
]
```

- **media** is `background`. A "color" background draws nothing of its own:
  its colour is the base, so the video input shows under it.
- **content** is the words, or on a grid the widgets that show the song
  (stage, current-slide, next-slide, current-section, next-section,
  song-structure, song, next-song, current-item, next-item); **overlays** are
  the other widgets and the operator's title card. A widget's `layer`
  ("content", "overlays", or null for its kind's) moves it:
  `screenWidgetLayer`.
- A mask a client can't read is left out; the others stay.
- Which layers show is the operator's (the set's stage, `SyncLayers`: hidden,
  cleared until the slide changes, per screen or for all) less the screen's
  own `hiddenLayers`, worked out by `screenLayers` in core. The base always
  shows.

## Templates and their parts

Since issue #281 a saved template is made of parts, each its own document,
saved and edited on its own (`POST/PATCH /screen-parts`), and a screen
theme is what they compose to (`composeScreenTheme` in core):

- **screen-content/v1** (`ScreenContentThemeSchema`): `shows` ("lyrics" or
  "chart"), `text`, `lines`, `layout`, `title`, `credits`, `motion`,
  `chords` - as above. Its fonts are its files.
- **screen-background/v1** (`ScreenBackgroundThemeSchema`): `base`,
  `video`, `background`, and `reacts` - how much its movement, hue,
  brightness, elements, and a shader's rotation and scale answer effects
  (0-1). Its pictures and videos are
  its files.
- **screen-effects/v1** (`ScreenEffectsSchema`): `reactions` - `{ on: slide
  | line | word | section | chorus, target: pulse | movement | hue |
  brightness | elements | rotation | scale, amount, rise?, fall? }` -
  `rise` and `fall` in ms (0-2000, 100-6000; issue #324): how long it
  takes to reach its amount and to fall back, at once and 1400 ms without
  them (`reactionLevel`) - and `text` (`animation`: none, pulse,
  breathe, glow, shimmer, float; `amount`; `speed`).
- **screen-template/v1** (`ScreenTemplateSchema`): `tags` (audience, stage,
  presentation, lyrics, chords, signage), `grid`, `masks`; its parts are
  referred to beside it, each a built-in id or a saved part.
  A part is a preset (issue #428): the template keeps each one as it was
  when the template was saved, in `look` (`content`, `background`,
  `effects`, whole documents), and that is what its screens draw, whatever
  happens to the part afterwards. `tweaks` says what it set differently
  from the part at that time, two levels deep as the part is written
  (`{ background: { background: { motion: 0.2 } } }`). Saved without a
  `look` for a part, it takes the part as it is now, with its `tweaks`
  over it. `GET /screen-themes` lists under `updates` the parts that have
  changed since and that the template set nothing of its own on.

A composed theme carries `shows`, `reacts` and `effects` (null with none,
or when the screen has effects turned off). A screen draws the chart when
`shows` is "chart". A theme made before parts is split by
`splitScreenTheme`, and composes to the same look: a background that moved
with the song gets effects that pulse with each slide and brighten in a
chorus. The built-in parts and templates are `SCREEN_CONTENT_THEMES`,
`SCREEN_BACKGROUND_THEMES`, `SCREEN_EFFECTS` and `SCREEN_TEMPLATES`.

## A theme's files

A saved theme can have files (`ScreenThemeAsset`): a background picture or
looping video (`media`: JPEG, PNG, WebP, AVIF, GIF up to 15 MB; MP4, WebM up
to 150 MB) and fonts (`font`: WOFF2, WOFF, TTF, OTF up to 5 MB), uploaded with
`POST /screen-themes/:id/assets?kind=`. The document refers to them by id.
A screen gets them in `GET /screens/current` (`assets`), each with a signed
address it can load without a session. A client loads a font from its bytes
(the web app hands them to `FontFace`), plays a video muted and looping, and
shows the colours while a file is missing.

## Built-in themes

`SCREEN_THEME_TEMPLATES`: classic (the default), concert, chapel, sunrise,
starlight, spotlight, stream, minimal, stage-display (widgets on a grid),
stage-monitor. A screen picks one by
its id (`themeTemplate`) or a saved theme (`themeId`); their names are in the
locale files (`screens.templates.<id>`). `/screen?theme=<id>` pins one on a
device.

## Drawing it

- Animate only `transform`, `opacity` and a little `filter` (blur): the GPU
  composites them at 60 frames a second without laying anything out again.
  The web screen draws soft lights as radial gradients, not blurred shapes.
- A slide's change takes `duration`: the old slide starts going at once and
  is gone after 40% of it, the new one comes in from 15% (issue #324);
  `reveal` then brings the words in one piece after another.
- Honour the device's reduced-motion setting: still backgrounds, plain fades.
- Black (from Live) fades everything out, then shows nothing; with a grid
  whose `black` is "words", only the words widgets go.
- `screenThemeContrast` gives the lowest contrast between the words and what's
  under them; an editor warns under 4.5.
