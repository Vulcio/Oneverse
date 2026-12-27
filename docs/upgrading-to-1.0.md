# Upgrading from 0.9 to 1.0

For whoever runs a server on 0.9.0. The general steps are Deploy.md's
[Upgrading](../Deploy.md#6-versions-upgrading-and-rolling-back); this page is
what's particular to 1.0. What people see is in the docs'
[What's new](https://docs.oneverse.top/whats-new/).

## Before you start

- **PostgreSQL 19 or newer is required.** 0.9.0 ran on 16, 17 or 18. On an
  older one, 1.0's API stops as it starts, having changed nothing. Moving the
  database is a copy into a new one, with the API and the Worker stopped.
- **Going back needs the old database.** The migrations change data, so 0.9.0
  can't run on a database 1.0 has started on. Keep the old Postgres, untouched,
  until you're sure.
- **Every setting you have still works.** No environment variable was removed
  or renamed, and no new one is required.

## Steps

1. In Admin > Backups, press **Back up now** and wait for it to say done.
2. Move to Postgres 19: Deploy.md's
   [Moving to a new Postgres major](../Deploy.md#moving-to-a-new-postgres-major),
   steps 2 to 4 (a new `postgres:19` database, the API and the Worker stopped,
   the copy, the counts compared). Already on 19: skip this.
3. Set `DATABASE_URL` on the API and the Worker to the new database, and deploy
   both at 1.0. The API applies the 1.0 migrations as it starts: a few seconds,
   longer with a large library.
4. Deploy the web apps at 1.0, straight after: 0.9.0's planning pages ask
   for things 1.0's API no longer has ([below](#what-changed-in-the-api)).
5. Check `/health` says 1.0 and Admin > Metadata > **Background jobs** that the
   Worker does too. Sign in, open a song and play its audio, open a set and a
   date of the calendar. Then **Back up now** again.

0.9.0 itself runs on Postgres 19, but can't back it up (its image has the
clients for 16 to 18): do steps 2 to 5 in one sitting.

If your API app overrides the image's start command, take the new one from
`Dockerfile.api`: Prisma now reads the database's address from
`prisma.config.ts` (`--config` in place of `--schema`), and the Postgres check
runs first. The Worker's command, `node dist/worker.js`, is unchanged.
A `POSTGRES_CLIENTS` build argument set for 0.9.0 should go: the image has the
client for 19.

**Going back to 0.9.0:** deploy its images again with `DATABASE_URL` set to the
old database. What was done since step 2 is lost.

## What changes by itself

- **The Grid view is for global admins only,** while its bars are reworked. In
  0.9.0 everyone had it. To keep it for everyone: Admin > Features > Grid view >
  **Everyone**, or `FEATURES_FOR_EVERYONE=gridView`. Set exports, Oneverse
  Slides, quizzes, the backing band and sets' public links start for admins too.
- **AI apps can connect** (Claude, ChatGPT and others), each person allowing
  their own, with their own rights. It's on: turn it off in Admin > Agents, or
  with `AGENTS_ENABLED=false`.
- **Teams lead their events.** The technical roles (Technician, Media operator,
  Sound engineer) become leading places of the team that asked for them, and
  the people on them stay on them. Those roles people had listed on their
  profile are cleared. The Keyboard instrument becomes Synth.
- **Organisations' event presets become event types,** with the same teams and
  positions. A preset's event title and its place, when typed rather than
  chosen from the locations, aren't kept.
- **With organisations on, Songverse is a team's or one's own.** Everyone with
  songs, songbooks or arrangements of their own, or in no team, keeps theirs.
  Someone only in teams that just plan no longer has Songverse; a team's admins,
  or the person themselves, turn it on. Without organisations, nothing changes.
- **Storage limits count every kind of file,** backgrounds, brands and pictures
  included, not only songs' files. Whoever is over their limit keeps everything
  but can't add more; a role with a larger limit (Admin > Roles) makes room.
- **Other people's email addresses are hidden** in teams, organisations, sets'
  guests and people. The server's admins still see them in Admin > Users.

## New, if you want it

Each is in Deploy.md or in Admin, off or unset until you choose it:

| What | Where |
| --- | --- |
| Oneverse Slides, a new app | Deploy.md, "Oneverse Slides app": `Dockerfile.slides` or `oneverse-slides`, and `SLIDES_URL` |
| Email through any SMTP server, beside Resend | Admin > Auth, or `EMAIL_PROVIDER=smtp` and `SMTP_*` |
| Errors sent to Sentry or GlitchTip | Admin > Error reporting, or `ERROR_REPORTING_*` |
| Free pictures for slides (Pexels, Pixabay) | Admin > Free pictures, or `PEXELS_API_KEY`, `PIXABAY_API_KEY` |
| People ask for an organisation as they sign up | Admin > Users, or `SIGNUP_ORGANIZATION_REQUESTS=true` |
| Address suggestions for organisations | Admin > Organisations, or `ADDRESS_LOOKUP=true` |

Planiverse is now called Oneverse Plan. Its Dockerfile, image and
`PLANIVERSE_URL` keep their names, and so can your address. If you do move an
app to another domain, `REDIRECT_HOSTS` on it sends the old one's links on.

## What changed in the API

For whoever calls the API with something else than Oneverse's own apps. The web
apps are deployed with it, so they need nothing. Compared: every operation of
both versions' OpenAPI documents, the sync socket's messages, and 0.9.0's own
API tests run against 1.0.

**Removed or refused**

| 0.9.0 | 1.0 |
| --- | --- |
| `GET`, `POST /organizations/{id}/event-presets`, `DELETE …/event-presets/{presetId}` | `/organizations/{id}/event-types` |
| Instrument `KEYBOARD` | `SYNTH`; `KEYBOARD` is refused |
| `TECHNICIAN`, `MEDIA_OPERATOR`, `SOUND_ENGINEER` as an event's part | The team's leaders (`leaders`), line-up part `LEAD`; refused as parts |
| Someone without an account on a line-up with only `guestName` | `guestEmail` is needed too |
| A preset's `title`, `place` | Not kept on an event type |
| `GET /musicbrainz/recordings/search`, `/musicbrainz/recordings/{mbid}`, `/musicbrainz/works/{mbid}` | Gone: no app used them |

**Answers and rules that changed**

- `email` is gone from the members of a team and of an organisation, from a
  set's guests, from people and requests to connect, and from who submitted a
  song. Admin's own pages keep it.
- A song may have no artist: `artists` can be empty, and `writtenBy` then names
  its composer. Saving a song without one is no longer refused.
- Whoever makes a group in an organisation runs it without being in it:
  `currentUserRole` is null, and `canManage` says what they may do.
- A group that only plans has sets, and an event has one set, shared by every
  team on it.
- A date's notification leads to the date's page, `/events/{id}/{date}`.
- A set's leader can take the screens from an operator who locked them.
- The song search also matches composers and lyricists.
- `GET /suggestions` answers whoever may review something, with what they may
  review, instead of refusing everyone who isn't a catalogue reviewer.
- With organisations on, making a song, a songbook, an arrangement or a file
  answers 403 `SONGVERSE_OFF` for someone without Songverse.

**Values an older client may not know.** Treat an unknown one as "something
else", not as an error: owner scope `ORGANIZATION`, a file's visibility `SET`,
line-up part `LEAD`, the instruments `OBOE`, `FRENCH_HORN` and `CHOIR`, and set
items that are decks or quizzes.

**The sync socket** (`/sync`) only gained messages and optional fields: every
message a 0.9.0 client sends is still understood. A client that meets a message type it doesn't know
should ignore it.

Oneverse Pulse from 0.9.0's time links to a 1.0 server and mirrors its sets, by
0.9.0's own Pulse tests.

There's no minimum client version yet: Oneverse's web apps always ship with the
API. It comes with the first app that people install and update themselves
(#165).
