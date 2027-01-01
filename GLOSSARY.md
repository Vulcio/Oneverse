# Oneverse

Oneverse is a family of apps for churches and other groups that make music and run events together: one account,
one server, several apps that share people, teams, songs, sets and screens. This glossary is the one vocabulary
for all of them, in the app, the docs, issues and code reviews. Decisions behind it are in [docs/adr/](docs/adr/).

## Products

**Oneverse**:
The whole product family and the one account people sign in with.
_Avoid_: Songverse (for the whole product, its name before 2026-10-21)

**Oneverse home**:
The app people land in after signing in, at app.oneverse.top: their organisations, teams, news and the apps they can open.
_Avoid_: hub, account app, Oneverse (alone, for this app)

**Songverse**:
The musicians' app: songs, songbooks, sets, practice and Live.
_Avoid_: Oneverse (for this app), the web app

**Your own Songverse**:
Songverse turned on for one person (`User.personalSongverse`, issue #622): their own songs plus their organisations' songbooks to read. With organisations, Songverse is someone's through a team that uses it, as a server admin, or this; without organisations, everyone's.
_Avoid_: personal account, Songverse licence

**Oneverse Plan**:
The planning app, for those who organise: calendars, events, line-ups and organisations' groups, on its own at plan.oneverse.top. Listed among someone's apps when they run a team or an organisation, or host one of its events (issue #948).
_Avoid_: Planiverse (its name until 2026-11-20)

**Oneverse Slides**:
The presentation app, at slides.oneverse.top (issue #646): presentations made there or imported, shown on the same screens and in the same live sessions as songs.
_Avoid_: Slideverse (its working name until 2026-12-07)

**Oneverse Screen**:
The native display app for TVs (Android TV first) that opens the screen page or shows an NDI source.
_Avoid_: screen app (for this app)

**Oneverse Pulse**:
The box at the venue that keeps a live session and its screens running when the internet goes.
_Avoid_: the player, songverse-player, Songverse Player

**Songverse Sonic**:
The server that splits recordings into stems, analyses them (tempo, beats, key, sections, chords) and makes sheet music from PDFs, each a feature with a right of its own; a separate project other clients can use.
_Avoid_: Demucs server, stem server

**Rail**:
The column of Songverse's sidebar naming its groups - Library, Sets, My calendar, Community, Tools, Screens, Admin - beside the panel listing what's in the one open; an entry of a group can be pinned to it (issue #672). Oneverse Slides has one too (issue #690): Presentations, Recent and Shared while browsing, a presentation's panels (Slides, Layers, Layouts, Media, Bible, Brand) while one is open; and since issue #855 every app, each in its own two colours, its logo (the app switcher) on top and one's account at the foot.

**Community**:
The rail's group holding Teams, Organisations and People ("Communauté" in French).

## People and groups

**Account**:
One person's sign-in, the same in every Oneverse app.
_Avoid_: user (in what people read)

**Profile**:
How a person appears to others: name, picture, what they play or do.

**Organisation**:
A church, club or school that teams are part of, and that plans events across them.
_Avoid_: org, church (as a term), workspace

**Team**:
People who work together and share what the team owns: a band, a welcome team, a kids' service. A team may stand alone or be part of an organisation, and may sit under another team.
_Avoid_: group (for a team), worship team (as a term)

**Planning-only team**:
A team that plans events but has no songs, songbooks or sets of its own.

**Admin**:
A member who runs a team or an organisation; **server admin** for whoever runs the whole server.
_Avoid_: owner (for a person running a team), global admin (in what people read)

**Role**:
A named set of rights given to people and teams beyond their own content: review songs, split stems, run screens.
_Avoid_: permission, capability (in what people read)

**Position**:
A place at an event that one required team fills, with how many people it needs (one unless the event asks for more): Music, Host, Speaker, Welcome.
_Avoid_: role (for this), part, slot, Music leader (as a fixed job)

**Required team**:
A team or sub-team an event or event type needs people from; its members offer to fill the event's positions.
_Avoid_: group needed, filling team

**Background task**:
Something long a person started that carries on while they're elsewhere (stems, sheet music, an import, a backup, slides from a file): shown in the bell while it runs, told once when it's over. What the server does on its own isn't one.
_Avoid_: job (the queue's word), process, operation

## Songs

**Song**:
One work as people sing it: its title, chart, credits and files, in one language, owned by a person, a team or the catalogue.
_Avoid_: work, song version, track

**Related song**:
Another song linked to a song: its original, a translation of it, an adaptation of it. It may be known only by its title and credits, with no chart or files.
_Avoid_: version (for a translation), parent song

**Version**:
How a person or a team plays a song: its order, key, capo, tempo and changes on some passes, pointing at the song's own sections, never a copy of it. A radio edit or a simplified version is a version.
_Avoid_: arrangement (for this), copy, setup

**Arrangement**:
An optional free-text description of a version's instrumentation: "String quartet", "Acoustic".
_Avoid_: arrangement (for the version itself)

**Usual version**:
The version a team picks by default when the song goes in one of its sets.
_Avoid_: default version, default arrangement

**Chart**:
A song's music as written: its sections, lines, words, chords and the order it's sung in.
_Avoid_: lyrics (for the whole chart), lead sheet, chord sheet

**Contents** (of a song):
What a song has, of what the viewer can see: lyrics, chords, a PDF, sheet music, a video. Small icons in the Library, a column and a filter (`SongContents`, issue #1102). "Contenu" in French.
_Avoid_: media, attachments (files alone), status

**Sheet music**:
The notes of a song on staves, from a MusicXML file among its files, shown as a view beside the chart (`LiveView.SHEET`, issue #1043). It isn't the chart: each has its own words and chords. "Partition" in French.
_Avoid_: score (in what people read), PDF (a scan or a print of it)

**Report** (of a converted sheet):
What a PDF to MusicXML converter wasn't sure of in the sheet it made, kept with the file: its places to check (`SheetReport`, issue #1057). "Rapport" in French; a place to check is an "endroit à vérifier". Someone **checks** a sheet beside its PDF and marks each place as right, ignored or corrected (issue #1054); "review" stays the catalogue's.

**Voice** (of sheet music):
A line of it someone sings or plays: soprano, alto, tenor, bass, a second voice, the piano (`SheetVoice`). "Voix" in French.
_Avoid_: part (a position on an event)

**Section**:
A named part of a chart: Verse 1, Chorus, Bridge.

**Song order**:
The sequence the sections are sung in, repeats included.
_Avoid_: flow (in what people read), roadmap, structure

**Songbook**:
A collection of songs, numbered like a printed book or not. A person's, a team's, the catalogue's, or an
organisation's (read by all its members, edited by the teams it names: its **editing teams**). An organisation's **default songbook** is the one songs made for it go in.
_Avoid_: library (for a songbook)

**Library**:
Every song a person can open: their own, their teams', shared with them, and the catalogue's.

**Catalogue**:
The server's shared songs, open to everyone, that a reviewer checked before they joined it.
_Avoid_: global songs, public library

**Songbook catalogue**:
The facts about a published songbook's songs - numbers, titles, credits, keys - without their words,
kept by the server's admins ("Songbook catalog" in the app). A songbook started from it gets its
numbers. One of its numbers is one song: each owner who starts it in their songbook has a **copy** of
their own (its own chart, files and history), and a person who can open several sees one (issue #1039).
_Avoid_: catalogue (alone: the server's shared songs)

**Stems**:
A recording's parts on their own (vocals, drums, bass…), split by Songverse Sonic or uploaded.
_Avoid_: tracks, multitracks (for split stems)

**Multitrack**:
Stems recorded or uploaded together for one song, played in the stem player.

## Sets and events

**Share** ("partage" in French):
Who something is open to besides those who own it, by name: a person, a team or an organisation, to view or to edit (issue #921: `SetlistShare` for a set, `DeckShare` for a presentation). An organisation views only. Whoever it reaches never deletes it, gives it away or shares it on.
_Avoid_: guest (someone who joined a set by its share link), invite

**Set**:
An ordered list of items prepared for one occasion, owned by a person, a team or an organisation (a church service, issue #1037, changed by the teams it names). In French, "déroulé" (issue #672; "liste de chants" before).
_Avoid_: setlist, playlist, service order

**Sung** (a song, on a date):
A song in a past set of a team's or an organisation's, or in an imported record of old services (`SongPlay`, issues #1028 and #1077). Counted by date, any version of it, whichever copy of its catalogue number. An organisation's count is its own sets', whichever team played. **New**: never sung there, once the record is two months old. In French, "chanté" and "Nouveau".
_Avoid_: views, usage, plays (in the UI; "played often" is the older, per-team warning)

**Set media** (a set's own photos, video or audio):
An item of a set holding photos (a gallery), one video, a file or YouTube's, or audio (one track or several), put there without making a presentation (issues #906 and #909; crops, points of interest and in and out points are the item's, never the file's; `Deck.setMedia`, a deck of the set's own, deleted with its item and not listed in Oneverse Slides). In the UI, "Photos", "Video" and "Audio".
_Avoid_: media item, slideshow

**Media**:
The photos, videos (files or YouTube's) and sounds a person, a team or an organisation chose to keep to use again (`MediaFile`, issue #910), on Oneverse's Media page. Only what someone keeps is there; a use of it in a set (set media), on a slide or in a quiz is its own, starting from how it's usually shown. In French, "médiathèque".
_Avoid_: media library, assets, gallery (a set's photos)

**Collection**:
Photos, videos and sounds of one person's, team's or organisation's Media kept together (`MediaCollection`, issue #910), with how a set shows and plays them at first. Put in a set at once: its photos as a gallery, its sounds as a playlist, each video by itself. A photo can be in several. A set has its own use of it, and is offered what changed in the collection since, never changed by it.
_Avoid_: album, folder, playlist (what one of sounds is in a set)

**Segment**:
A named part of a set, shown as a heading in its running order: Welcome, Worship, Message (issue #887; `SetSegment`). What's under it is in it, down to the next one; one may be empty, and two may have the same name. An event type keeps its usual ones. One may belong to a team (`SetSegment.teamId`): that team's editors change what's in it and nothing else, and its members see the set. One may repeat (`SetSegment.repeats`): after its last item, back to its first, until someone moves on. "Segment" in French too.
_Avoid_: section (a song's or a presentation's), part (a place on an event)

**Autoplay**:
A presentation in a set playing by its slides' own times (issue #895; `SetlistItem.autoplay`, on unless turned off there). "Lecture automatique" in French. What starts the next item by itself is `SetlistItem.autoNext`: after a time, or once this one is finished.
_Avoid_: transition (a musicians' note between two songs, or a slide's), auto-advance

**Set item**:
One entry of a set: a song (in one of its versions), slides of text, a Bible passage, or a song request.
_Avoid_: entry, element

**Song request**:
A song asked for in a set by someone who plans it and can't find it - its title and artist, maybe a link and a note - shown as a "Requested" line until a music leader puts a song in its place or declines it (issue #621; `SetlistItemKind.REQUEST`). An organisation may limit how many one set takes ("Song requests per set").
_Avoid_: suggestion (that's a change proposed to a song), wish

**Music leader**:
Who edits a set in a team that uses Songverse: they answer its song requests. Not a role or a field, a description.
_Avoid_: worship leader (as a term)

**Event**:
Something a team or an organisation holds on a date: a service, a rehearsal, a meeting; it may repeat.
_Avoid_: service (as a term), occurrence

**Event date**:
One occurrence of an event, with its answers, its line-up and maybe its set - one set for all the teams the event needs. In the app, where an event repeats, an occurrence is "this event" and the whole is "all events" ("Edit this event", "Edit all events"), as in common calendars (issue #611); the code keeps `TeamEvent` and `TeamEventDate`.
_Avoid_: series (for a repeating event: a series is a theme, below)

**Series**:
A theme some events share - a sermon series, Advent, a summer camp - with its own page listing them; an organisation's or a team's. An event is in one series or none (issue #612).
_Avoid_: theme (light/dark, screens), category, series (for a repeating event)

**Rehearsal**:
A time to practise for an event date, before it (up to two weeks), for the people signed up for that date; they say if they come, which never changes the line-up. A team's choice ("Rehearsals", off at first). The date's leaders and the team's admins plan it; a team's **usual rehearsal** is one for every date of an event, some days before, that a date may change or cancel for itself (issue #635; a `TeamEvent` with `rehearsalForId`, and `rehearsalForDate` for one date's own).
_Avoid_: practice (as a term), soundcheck (part of an event, not a rehearsal)

**Editing team**:
A team of an event whose admins and people on a date's line-up edit that date's set; the event's other teams view it. One date can make a viewing team an editing team.
_Avoid_: set team, owner team (the set still belongs to one team)

**Ask to edit**:
Someone who views a date's set asks its editors to let them edit it, for that date; they grant or decline.
_Avoid_: access request

**Event type**:
A kind of event a team or an organisation holds (Service, Rehearsal, Meeting), with its required teams and positions.
_Avoid_: event preset, template (for this)

**Organiser**:
The member who runs an organisation's event: they're told about it and see how its teams are covered. Not a position: the Host position is someone else's job at the event.
_Avoid_: host (for this), owner, coordinator

**Line-up**:
Who is on for an event date, in which position.
_Avoid_: rota, roster, assignment (in what people read)

**Set leader**:
Someone filling a position that leads its event date's set (Music, Host, as its event type says), named as its leader; editing the set is the editing teams' line-up's (issue #578), not only the leaders'.
_Avoid_: music leader (as a fixed job), set owner

**Suggestion**:
A change someone proposes to a song or a set they can't edit (another key, another order), for whoever can edit it to take or decline.
_Avoid_: proposal, change request, pull request

**Open place**:
A position of an event date that members of other teams may take.

**Empty place**:
A place a date still needs someone for: a position not filled, no leader, or fewer people than the team wants. Its team may have people asked about it ahead of time.
_Avoid_: gap, vacancy

**Switch**:
Someone on a line-up offering one person their place, for that person's own on another date or for nothing in return; only the two of them see it until it's accepted.
_Avoid_: swap (the code's word for a replacement), trade

**Replacement**:
Someone to take one's place on a line-up, looked for among everyone who could.

**Registration**:
Someone signed up for an event date, with or without an account: the places they take, their answers, and what it costs. An event's registration is set up once and each date has its own list.
_Avoid_: booking (that's a room's or resource's), signup, RSVP (that's a member's answer), ticket (a QR code for one place, later)

**Upload link**:
What a team's admin emails someone on the line-up without an account, so they send files for that date: one per place, good until the date is over. Their files belong to the date.

**Place kind**:
What a registration counts, with its own limit and maybe a price: Adult, Child, Bus seat, Meal.
_Avoid_: ticket type, category

**Waiting list**:
Registrations past the limits, given the places that free up in the order they came, each when its places fit.

**Venue**:
A place events happen at, with its address and time zone: a church building, a rented hall, a home where a homegroup meets. An organisation's or a team's.
_Avoid_: location, site

**Room**:
A space inside a venue that events book: Main hall, Kids room 1, Kitchen. A venue may have none.
_Avoid_: space, area

**Resource**:
A thing an organisation or a team owns that events book: the van, the portable PA, a screen on wheels.
_Avoid_: equipment, asset, item

**Booking**:
A room or resource held for an event date, from its setup to its teardown. Never two at once for the same room or resource.
_Avoid_: reservation

**Clash**:
A booking refused because the room or resource is already booked then; the person is told by which event.
_Avoid_: conflict, double booking

**Teams that clash**:
Two teams of an organisation's event nobody serves in both of on the same date, said on the event or its type; an admin may still put someone on both by hand.
_Avoid_: incompatible team, conflicting team (a room already booked is a plain clash)

**Manager** (of a room or resource):
Whoever confirms its bookings when it requires approval; until then a booking is requested.
_Avoid_: owner, approver

## Screens

**Screen**:
A display paired to show sets: a TV, a projector, a stage monitor, a stream output.
_Avoid_: display, output (as a term), receiver

**Screen target**:
What a screen is used for, and so the look it starts with: Audience, Stage, Stream or Band.
_Avoid_: screen role, screen kind

**Pairing**:
One link between a screen and a person, team or organisation, made with the code the screen shows; a screen can hold several and shows one at a time, switched on the screen or by showing a set on another (Show on a screen).
_Avoid_: profile (for this)

**Template**:
How a screen shows a set's content: its widgets and layout, and the presets for words, background and effects.
_Avoid_: theme, screen theme, look

**Preset**:
A saved, reusable setting for one side of a template: the words, the background or the effects; built in or a team's own.
_Avoid_: part, content theme, background theme

**Widget**:
Something a template or a slide shows that keeps itself up to date or stands beside the words: a clock, a logo, a title, a timer, a calendar of coming events.

**Brand**:
A team's or organisation's logos, colours, fonts and links, for templates and widgets to use.

**Layer**:
One level of what a screen shows (background, words, widgets, messages), that can be hidden or cleared on its own.

**Presentation** ("présentation" in French):
An owned document of slides (a person's, a team's or an organisation's), made in Oneverse Slides and put in a set like a song (`Deck`, `SetlistItem.deckId`; code, ids and the API say deck).
_Avoid_: deck (in the UI and the docs), slideshow

**Public link** ("lien public" in French):
An address that opens a presentation's slides, or a whole set, without an account, viewing only, until it's turned off (or, for a presentation, until a day chosen). A presentation's is `DeckLink` (issue #905; Slides' `/view/<token>`); a set's is `SetPhoneLink`, called "phones" in the code (issues #818, #933; the screen app's `/m/<code>`), and its page follows what's presented.
_Avoid_: share link (a set's, which people join signed in), share to phones

**Oneverse file**:
A presentation whole in one file (`.oneverse`), with the files its slides show and its quizzes, to keep or to open on another server (`readDeckPackage()`, issue #848): an archive of one presentation. "Fichier Oneverse" in French.
_Avoid_: export, archive (for one presentation)

**Quiz**:
An owned set of questions (a person's, a team's or an organisation's), made in Oneverse Slides and shown in a presentation by a **Quiz slide**, a question a step, then its results (`Quiz`, `DeckSlide.quiz`, issue #649). One with no right answers is a **poll** ("sondage" in French); "quiz" in French too.
_Avoid_: survey, test, game

**Puzzle**, **Slider**, **Pin answer** (question kinds):
Questions answered by putting tiles in order, picking a number on a scale, or dropping a pin on a picture (`order`, `slider`, `pin`, issue #702). "Puzzle", "Curseur", "Épingle" in French.
_Avoid_: ordering, range, hotspot

**Slide** (of a quiz):
A step of a quiz's story between its questions, a title and words, that asks nothing (`kind: "slide"`, issue #704); not a presentation's slide.
_Avoid_: interlude, story card

**Run** (of a quiz):
A quiz played with phones (`QuizRun`, issue #700): started from Play, joined with its six-letter **code** at the screen app's `/j`, its people **players** (`QuizParticipant`) who answer on their phones and score points. "Partie" in French.
_Avoid_: session, game (in code), room

**Slide** (of a presentation):
One page of a presentation, drawn as it was made, with its notes for the presenter; not one of a song's slides, which a template cuts from its words.
_Avoid_: page (except for a PDF's, before it becomes a slide)

**Filter** (of a picture):
What changes how a slide's picture, video or background looks without changing its file - halftone, lens, paper, ribbed glass, or one of the presentation's own: a shader and its controls' values (`DeckFilter`, issue #327). "Filtre" in French.
_Avoid_: effect (a screen's, set off by the song)

**Layout** (of a slide):
A ready-made slide to start from (title, picture and words, steps…), drawn in the presentation's size and brand, its empty boxes saying what goes in them; a slide remembers its layout so it's laid out again when the presentation changes size (`DeckSlide.layout`, `slot`, issue #680). "Mise en page" in French.
_Avoid_: template (a screen's), page template, slide master

**Section** (of a presentation):
A named run of a presentation's slides (welcome, message, closing), over them in the slide list, the grid of all slides and Live; a slide says which one it's in (`DeckSlide.section`, `DeckDocument.sections`, issue #690). "Section" in French too. Not a song's section.
_Avoid_: chapter, group of slides

**Topic** (of a presentation):
A section with a place on the presentation's canvas, moved with its slides, when the canvas is laid out by topic (`DeckDocument.canvas`, `DeckSection.place`, issue #858). Its **cover** is the colour or picture an overview shows with its name in place of its slides (`DeckSection.cover`). "Thème" and "couverture" in French. A song's theme and the brand's are other things.
_Avoid_: zone, frame, chapter

**Overview** (in a presentation):
A slide that shows the whole canvas, its topics named, where pressing one flies to it (`DeckSlide.overview`, issue #858). "Vue d'ensemble" in French.
_Avoid_: map, home slide

**Layout** (of a canvas):
How a presentation's topics sit on its canvas - board, journey, around a centre, dive in, timeline, branches - swapped without touching the slides (`DeckDocument.canvas.layout`, issue #859). "Disposition" in French, where a slide's layout is "mise en page". What's behind them all is the canvas's **light** ("lumière").
_Avoid_: template, theme

**Animation** (on a slide):
An element coming in, standing out, going out or moving along a path, on a click, with the one before or after it (`DeckSlide.animations`, issue #652), or one that **keeps moving** while the slide is shown (a loop in code, "En continu" in French, issue #862). A slide's clicks are its **steps**: Next plays the next one before the next slide. "Animation" and "étape" in French.
_Avoid_: build (except in code comments), effect (that's what an animation does: fade, fly…)

**Transition** (of a slide):
How a presentation's slide comes in over the one before (fade, push, wipe, cover, uncover, zoom, dissolve, morph; `DeckSlide.transition`, issue #652); left out, the screen's template's. "Transition" in French too.

**Canvas** (of a presentation):
The map a presentation's slides sit on, each at its place, and the transition that flies the view over it from one slide to the next (`deckPlaces`, `deckFlight`). "Canevas" in French.

**Morph** (a transition):
The transition that moves what two slides share from its place on one to its place on the other, the rest fading (PowerPoint's Morph; `deckMorphPairs`). "Morphose" in French, as PowerPoint says.

**Operator**:
Whoever is in charge of a live session's screens, from the operator console or Live; there is always one, and they can take the screens over at any moment.
_Avoid_: tech, media person

## Live

**Live**:
Songverse's mode for playing a set on stage, song after song, beside Edit and Practice.
_Avoid_: stage view, performance mode

**Live session**:
One running of a set, live: what plays, where everyone is in it and what the screens show, shared by every device in it until it ends.
_Avoid_: sync session, room, sync play (for the session itself)

**Sync play**:
Everyone in a live session following where it is, in time: the song, the section, the line and the metronome. On by default.
_Avoid_: sync, follow mode

**Sync level**:
How closely one person follows a live session: to the line, to the section, to the song, or not at all; at any level but none, the metronome stays in time.
_Avoid_: sync mode

**Controller**:
Anyone who may move a live session along (song, section, line, slide): the set leaders, the operator and whoever they let; several at once, the last move counts.
_Avoid_: presenter, lines lead

**Leader**:
The set leader a live session takes its music from (tempo, metronome, what plays), one at a time; they can overrule any controller.
_Avoid_: master, music lead, host (for this)

**Presenting**:
What a live session's screens show right now: an item and its slide, or black.
_Avoid_: projecting, casting

**Slide**:
What a screen shows at once of a set item: a few lines of a song, a paragraph of text, a few verses.

**Fallback**:
Oneverse Pulse running a live session at the venue while the internet is gone, and handing it back after ("secours" in French).
_Avoid_: takeover, failover, offline mode
