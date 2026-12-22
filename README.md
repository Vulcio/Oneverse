<div align="center">

<img src="apps/site/public/favicon.svg" alt="" width="72" height="72">

# Oneverse

**One home for your whole community: the songs, the rotas and the screens.**

For worship teams, bands and the churches and groups around them.<br>
Open source, in English and French, on any phone, tablet or laptop.

[**Open Oneverse**](https://app.oneverse.top) · [Website](https://oneverse.top) · [Docs](https://docs.oneverse.top) · [Host it yourself](#host-it-yourself) · [Contribute](#for-developers)

[![CI](https://github.com/Vulcio/Oneverse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Vulcio/Oneverse/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Vulcio/Oneverse)](https://github.com/Vulcio/Oneverse/releases)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue)](LICENSE)

<img src="apps/docs/src/assets/screenshots/en/live.jpg" alt="Live: Amazing Grace on stage, in A with a capo on 2, the section being played lit up and the chords of the next bars along the top" width="860">

</div>

## Why Oneverse

- 🎸 **Every song, ready to play.** Drop in a PDF, a photo, ChordPro or plain text and get a clean chart, in your key, with your capo.
- 🎚️ **Practise with the real band.** Split a recording into stems, mute your own part, change the key or slow it down.
- 🎯 **Play as one.** One person leads; every tablet follows the song, the section and the beat.
- 📺 **Run the whole room.** Lyrics, Bible passages, timers and messages on as many screens as you like.
- 📅 **Know who's on.** Events, line-ups and rotas for every team, from the band to the welcome desk.
- 🤖 **Ask your AI.** Claude, ChatGPT and others can plan a set or find Sunday's songs, with your rights and your say.
- 📶 **Keep going without a network.** Your next sets are already on your device.
- 🔓 **Own it.** Free software you can run on your own server, and take your content out of whenever you like.

## Songverse: for musicians

<table>
<tr>
<td width="50%"><img src="apps/docs/src/assets/screenshots/en/practice-song.jpg" alt="Practice: the chart, the notes on it, the chords of each bar and the recording's player"></td>
<td width="50%"><img src="apps/docs/src/assets/screenshots/en/song-editor.jpg" alt="The song editor: sections, chords over the words, and the order the song is sung in"></td>
</tr>
<tr>
<td><b>Practise</b><br>The chart, your notes and the recording on one page, with views for singers and drummers, a metronome, a tuner and a recorder.</td>
<td><b>Write and arrange</b><br>Move chords and sections around, edit together at the same time, and give each band its own version without copying the song.</td>
</tr>
</table>

<img src="apps/docs/src/assets/screenshots/en/tracks.jpg" alt="Tracks: lead vocal, drums, bass and piano stems, with the lyrics and sections above them" width="860">

**Stems that keep time.** Mute, solo and mix each part, loop a section, and transpose or change the speed as it plays. The click follows the recording's own beats. The splitting is done by [Songverse Sonic](https://github.com/Vulcio/songverse-sonic), which you can run on your own machine.

Also in there: numbered songbooks and catalogues, translations and other versions kept together, song history you can go back through, sharing with people, teams and guests by link, and set lists with a key and version for each song.

## Screen: for the room

<table>
<tr>
<td width="50%"><img src="apps/docs/src/assets/screenshots/en/operator-view.jpg" alt="The operator's view: the running order and every slide of the song, ready to press"></td>
<td width="50%"><img src="apps/docs/src/assets/screenshots/en/screen-shader.jpg" alt="Making a moving background: a preview with lyrics, and sliders for its colours, speed and blur"></td>
</tr>
<tr>
<td><b>One console</b><br>Follow the band's leader or take over: slides, timers, messages and layers, from the mouse or the keyboard.</td>
<td><b>Your look</b><br>Templates for the audience, the stage and the stream, with moving backgrounds you can shape yourself.</td>
</tr>
</table>

Open a browser on the TV, type the code it shows into Oneverse, and it's paired. A set stays on the screen's own device, so it carries on when the network drops.

## Oneverse Plan: for everyone's calendar

<img src="apps/docs/src/assets/screenshots/en/planiverse.jpg" alt="My calendar in Oneverse Plan: the next rehearsals and services, with buttons to lead, join or say you can't come" width="860">

Events that need several teams, positions to fill, availability, registrations and reminders by email or push. People answer in one press, and each date's set opens straight in Songverse.

## Oneverse Slides: presentations in the set <sup>early access</sup>

<img src="apps/docs/src/assets/screenshots/en/slides.jpg" alt="The slide editor: the deck's slides on the left, the open slide in the middle, its design on the right" width="860">

Make slides in your own brand or import PowerPoint and PDF files, then show them beside the songs on the same screens. Add quizzes and polls people answer from their phones. On a new server, only admins see Slides until it's opened to everyone in Admin > Features.

## Works with your AI apps

Connect Claude, ChatGPT, Codex or any app that speaks [MCP](https://modelcontextprotocol.io) and ask it things like:

> *What am I playing on Sunday?*<br>
> *Plan a set around Psalm 23 with songs we haven't played lately.*<br>
> *Who can play next week?*

It acts as you, reads only or also makes changes as you choose, and never deletes anything. Add `https://api.oneverse.top/mcp` to your app, or read [how to connect one](https://docs.oneverse.top/ai-apps/).

## Host it yourself

Every part is a Docker image, published for each [release](https://github.com/Vulcio/Oneverse/releases) on GitHub's registry. You need PostgreSQL 19, Redis and, for files, a local disk or S3-compatible storage such as Cloudflare R2.

[Deploy.md](Deploy.md) takes you from an empty server to a working one, with backups. Moving from 0.9? Read [the upgrade notes](docs/upgrading-to-1.0.md) first.

## The family

| | For | Where |
| --- | --- | --- |
| **Oneverse** | Signing in, your home page, teams and account | [app.oneverse.top](https://app.oneverse.top) · `apps/oneverse` |
| **Songverse** | Songs, sets, practice and Live | [songverse.top](https://songverse.top) · `apps/web` |
| **Oneverse Plan** | Events, line-ups and calendars | [plan.oneverse.top](https://plan.oneverse.top) · `apps/planiverse` |
| **Oneverse Slides** | Slide decks, quizzes and polls (early access) | [slides.oneverse.top](https://slides.oneverse.top) · `apps/slides` |
| **Screen** | What big screens open, and the operator's console | [screen.oneverse.top](https://screen.oneverse.top) · `apps/screen` |
| **Songverse Sonic** | Splitting recordings into stems, finding tempo, beats and sections | [songverse-sonic](https://github.com/Vulcio/songverse-sonic) |
| **Oneverse Screen** | A display app for Android (in development) | [oneverse-screen](https://github.com/Vulcio/oneverse-screen) |
| **Oneverse Pulse** | A player for the room itself, for when the internet goes (in development) | [oneverse-pulse](https://github.com/Vulcio/oneverse-pulse) |

They share one account, the same teams and the same sets, through one API (`apps/api`).

## For developers

TypeScript throughout: NestJS, Prisma and PostgreSQL behind the API, BullMQ on Redis for the jobs, React 19 with TanStack Start, Tailwind CSS and Base UI in front, in one pnpm workspace.

You need Node 22.18 or newer, pnpm and Docker.

```sh
pnpm install
docker compose up -d postgres redis
cp apps/api/.env.example apps/api/.env       # then fill in the values
cp apps/web/.env.example apps/web/.env
cp packages/db/.env.example packages/db/.env
pnpm db:migrate
pnpm dev
```

| Songverse | API | Plan | Oneverse (sign-in) | Screen | Slides | Docs | Website |
| --- | --- | --- | --- | --- | --- | --- | --- |
| :3000 | :3001 | :3002 | :3003 | :3004 | :3005 | :4321 | :4322 |

Before you push: `pnpm lint`, `pnpm type-check`, `pnpm test` and `pnpm unused`, and the [end-to-end suites](e2e/README.md) your change touches (`pnpm e2e`).

Good places to start: [the glossary](GLOSSARY.md) for the product's words, [the architecture](docs/oneverse-architecture.md) for where it's going, [the decisions](docs/adr) for why, and [the open issues](https://github.com/Vulcio/Oneverse/issues) for what's next. Coding agents start with [AGENTS.md](AGENTS.md).

## Licence and thanks

Oneverse is free software under the [GNU Affero General Public License, version 3](LICENSE): use it, study it, share it, change it. If you run a changed copy for other people, offer them its source: point `SOURCE_CODE_URL` in `packages/core/src/constants/index.ts` at yours, and the apps link to it.

Songs, charts, recordings and anything else people add are theirs, not covered by this licence.

It stands on a lot of open-source work and open data. [Thank you to everyone behind it](docs/credits.md).
