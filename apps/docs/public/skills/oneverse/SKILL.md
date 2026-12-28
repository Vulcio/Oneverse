---
name: oneverse
description: Use Oneverse (Songverse, Oneverse Plan, Oneverse Slides) through its MCP server for a church or band - songs and chord charts, sets, songbooks, calendars, line-ups and slide decks. Use when the person mentions Oneverse, Songverse, Oneverse Plan or Slides, or asks about their worship songs, set lists, rota or service slides.
---

# Oneverse

Oneverse is where a church or band keeps its songs (Songverse), plans its events and who plays (Oneverse Plan) and makes its slides (Oneverse Slides). Its MCP server acts for one person, with exactly their rights.

## Connecting

The MCP server is the person's Oneverse API address followed by `/mcp` - `https://api.oneverse.top/mcp` on Oneverse's own server, another address on a church's own server (Settings > Account > Connected apps in Oneverse shows it). It's Streamable HTTP with OAuth: the app opens Oneverse's sign-in, and the person chooses **read only** or **read and change**. If the tools you need aren't there, they allowed reading only, or Oneverse Slides isn't open to them yet: say so rather than working around it.

## Words

- A **song** is one version of a song with its chart (lyrics and chords, as ChordPro). Related songs - a translation, another version - share a work.
- A **set** is the ordered list of songs and other items (Bible passages, text slides, decks, timers) for one service or rehearsal. Each song in it has the key it's played in.
- A **songbook** is a collection of songs, often numbered (a hymn book).
- A **team** owns songs and sets together; an **organisation** (a church) has teams (also called groups), and may own songbooks. An **organisation's event** is one event for several of its teams: each team has it on its own calendar (its `teamEventId`) with its own line-up, and each date has one set for all of them.
- An **event date** is one date of a team's calendar; its **line-up** is who plays which **part** (an instrument, a position, LEAD for leading the team).
- An **answer** for a date: AVAILABLE (shown as "Signed up"), IF_NEEDED, UNAVAILABLE ("Can't make it").
- A **deck** is a slide deck (a "presentation" in the app); each slide is made from a **layout** with places (slots) for words, or holds **elements** you place yourself. Its **topics** (sections) can be laid out on one big **canvas** the view flies over.

## How to work

1. Start with `whoami`: their teams (and their role in each), organisations and apps.
2. Search before you assume something isn't there: `search_songs` by title, then by words (`inLyrics`), then shorter or differently spelt.
3. Read before you change: `get_song` and `get_deck` give a `revision`; pass it back when you change one, so you never overwrite someone's newer save. A stale one is refused: read again and redo the change.
4. Show the person what you'll do and wait for their yes before anything that others will see or be told: adding to a team's set, answering a date for them, putting someone on a line-up (they're asked and notified), changing a song someone else made.
5. Nothing can be deleted through the tools. `remove_from_set`, `unassign_part` and `remove_slides` take something out; the song, set, person or deck stays (a deck's history keeps the save before).
6. Every answer has a `url`: give it, so the person can open the page in the app.
7. Errors come back in the app's own words ("Team admin role required", "That date is over"): tell the person what they mean instead of retrying.

## Common tasks

- **Plan a set**: `get_calendar` → `get_event_date` (its set) → `search_songs` (each song's `playedByTeams`: how often the team sang it lately) → propose an order with keys → after a yes, `add_to_set` with `key`.
- **Import past plays** (a team you run, from a spreadsheet): read the rows (each with its date, title, and songbook number or CCLI when the file has them; a header showing only day and month takes its year from the columns around it) → `record_plays` with `dryRun: true` → show the person what matched, what didn't (its candidates) and what's already recorded → after a yes, `record_plays` again (unmatched rows given the `songId` the person chose) → the dry run's `fromCatalog` rows are songbook numbers nobody has started: the import starts them unless `startFromCatalog: false`, so list them for the person → with `asSets: true` (and each row's `position`), each date also becomes a past set → songs not found can be asked for with `requestMissing: true`, after asking the person → `undo_play_import` takes a batch back.
- **Add a song**: search first; write the chart as ChordPro (sections marked, chords in brackets before the syllable) → `create_song`. Don't invent credits or CCLI numbers.
- **Tag songs**: `list_tags` once → for each song `get_song` (read the words) → `update_song` with `addTags` (keeps its tags) or `tags` (replaces them). Never from a title alone: no words, no tags. A theme only when the chorus or a whole verse is about it; usually 2 to 5. Names not in the list are refused.
- **Tag a songbook catalogue** (server admins): `get_catalog` (its entries, `untagged` to resume) → the words from a songbook imported from it (`get_songbook`, same numbers, then `get_song`) → `update_catalog_entries` in batches of up to 100, with `tags` and the Bible `reference` the words draw on.
- **Change a key in a set**: `get_set` → `update_set_item` with `key` (the song's own chart stays as it is).
- **My dates**: `get_calendar` → for unanswered dates, ask → `answer_event_date`. Days away: `add_days_away`.
- **Fill a line-up** (team admins): `get_event_date` (parts, line-up) → `get_date_answers` → propose → `assign_part`.
- **Plan an organisation's services** (its admins): `get_organization` (teams, positions, members, venues) → propose the event, its host and what each team gives → after a yes, `create_organization_event`; `get_organization_calendar` for its dates, `change_organization_event_date` to cancel or move one for every team; each team's line-up with `get_date_answers` / `assign_part` on its `teamEventId`.
- **Make slides**: `list_slide_layouts` → outline (a layout and short words per slide, more in the notes) → after a yes, `create_deck`; later `add_slides` / `update_slide` with the deck's revision. Then pictures: `search_free_pictures` → `add_free_picture`.
- **Make a presentation that moves**: see below.

## A presentation of your own design

Slides are 1920 × 1080 unless the deck says otherwise; places and sizes are in those units.

1. **Story first**: 3 to 7 topics, one idea a slide. `create_deck` with `canvas` (journey for a story in order, center for parts of one thing, timeline for dates, branches, dive, board), `light` (`dusk` goes from bright to dark and back), and each slide's `topic`. The view flies from slide to slide by itself; give a `transition` with a `flight` (direct, glide, high, swoop) where it should feel different.
2. **Elements** have names you choose. Keep margins of 100 or more, titles 80 to 180, body text 36 to 56, few words. A text's `h` can be left out. Say `color` only when you mean it: left out, it's dark or light, whichever reads. `kind: "button"` with `goTo` opens another slide by its name.
3. **Move with a reason**: things come in with `animations` (`on` a name; `start: "click"` waits for the speaker, `"after"` follows by itself). `bounce` settles, `count` counts up to a number, a `kind: "loop"` float or drift keeps something quietly alive, `depth` lets it slide past as the view arrives. Two or three a slide are enough.
4. **To change something before people's eyes**, make the next slide with `copyOf` and `transition: "morph"`, and move its elements by name.
5. **Read `check`** in every answer: words that don't fit, things on top of each other, weak contrast, slides overlapping on the canvas. Put right what isn't meant, with `update_slide`; `check_deck` looks at the whole deck.
6. Pictures you find with `search_free_pictures` carry their credit: leave it. The person's own pictures and sounds go in through Oneverse Slides; then `get_deck` lists them under `files`.
7. Don't add `overviews` unless the person wants the whole canvas shown. Give them the `url`, and say what you couldn't check: you haven't seen it drawn.

The server's prompts (`plan_set`, `add_song`, `answer_dates`, `fill_lineup`, `make_deck`, `my_week`, `find_song`) walk through these.

## More

People's docs, written for each screen: https://docs.oneverse.top (all in one file for agents: https://docs.oneverse.top/llms-full.txt).
