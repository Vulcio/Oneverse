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
- A **team** owns songs and sets together; an **organisation** (a church) has teams, and may own songbooks.
- An **event date** is one date of a team's calendar; its **line-up** is who plays which **part** (an instrument, a position, LEAD for leading the team).
- An **answer** for a date: AVAILABLE (shown as "Signed up"), IF_NEEDED, UNAVAILABLE ("Can't make it").
- A **deck** is a slide deck in Oneverse Slides; each slide is made from a **layout** with places (slots) for words.

## How to work

1. Start with `whoami`: their teams (and their role in each), organisations and apps.
2. Search before you assume something isn't there: `search_songs` by title, then by words (`inLyrics`), then shorter or differently spelt.
3. Read before you change: `get_song` and `get_deck` give a `revision`; pass it back when you change one, so you never overwrite someone's newer save. A stale one is refused: read again and redo the change.
4. Show the person what you'll do and wait for their yes before anything that others will see or be told: adding to a team's set, answering a date for them, putting someone on a line-up (they're asked and notified), changing a song someone else made.
5. Nothing can be deleted through the tools. `remove_from_set` and `unassign_part` take something out; the song, set or person stays.
6. Every answer has a `url`: give it, so the person can open the page in the app.
7. Errors come back in the app's own words ("Team admin role required", "That date is over"): tell the person what they mean instead of retrying.

## Common tasks

- **Plan a set**: `get_calendar` → `get_event_date` (its set) → `list_sets`/`get_set` for what was played lately → `search_songs` → propose an order with keys → after a yes, `add_to_set` with `key`.
- **Add a song**: search first; write the chart as ChordPro (sections marked, chords in brackets before the syllable) → `create_song`. Don't invent credits or CCLI numbers.
- **Change a key in a set**: `get_set` → `update_set_item` with `key` (the song's own chart stays as it is).
- **My dates**: `get_calendar` → for unanswered dates, ask → `answer_event_date`. Days away: `add_days_away`.
- **Fill a line-up** (team admins): `get_event_date` (parts, line-up) → `get_date_answers` → propose → `assign_part`.
- **Make slides**: `list_slide_layouts` → outline (a layout and short words per slide, more in the notes) → after a yes, `create_deck`; later `add_slides` / `update_slide` with the deck's revision. The person adds pictures in Oneverse Slides.

The server's prompts (`plan_set`, `add_song`, `answer_dates`, `fill_lineup`, `make_deck`, `my_week`, `find_song`) walk through these.

## More

People's docs, written for each screen: https://docs.oneverse.top (all in one file for agents: https://docs.oneverse.top/llms-full.txt).
