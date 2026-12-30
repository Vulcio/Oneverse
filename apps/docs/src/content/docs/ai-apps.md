---
title: AI apps
description: Connect Claude, ChatGPT, Codex or another AI app to your Oneverse, so it can find your songs, sets, calendar and slides, and add songs, build sets, answer your dates, plan events and make presentations for you.
---

An AI app such as Claude, ChatGPT or Codex can use your Oneverse for you: find a song and read its chart, look through your sets and songbooks, tell you when you're playing next, or read a presentation's slides. If you let it, it can also add songs, build your sets, answer your dates, plan your teams' events and make slide presentations. It connects through Oneverse's **MCP** address (the Model Context Protocol, which these apps speak), and it acts as you: it sees and does exactly what you can, and nothing more. It never deletes a song, a set, an event or a presentation.

## Connecting an app

1. Find Oneverse's address: in Oneverse, **Settings** > **Account** > **Connected apps** shows it, with **Copy**. It's your server's API address followed by `/mcp`, such as `https://api.oneverse.top/mcp`.
2. Add it to your AI app, where it lets you add a connector or an MCP server:
   - **Claude** (claude.ai, the desktop and mobile apps): in its settings, add a custom connector with that address.
   - **Claude Code**: `claude mcp add --transport http oneverse https://api.oneverse.top/mcp`, then `/mcp` to sign in.
   - **Codex**: `codex mcp add oneverse --url https://api.oneverse.top/mcp`, then `codex mcp login oneverse`.
   - **ChatGPT** and others: wherever they add a connector or an MCP server by its address.
3. The app opens Oneverse's sign-in page. Sign in if you need to; Oneverse then asks whether to let the app use your Oneverse, and says what it may do: read only, or also add and change songs, sets, presentations and your calendar, as the app asked. Choose **Allow**, and you're back in the app.

When an app named itself as it connected, without proof of where it comes from, Oneverse says so: allow it only if you've just started connecting it yourself.

## What it can do

- Find songs (by title, words, artist, key…), and read one: its chart as ChordPro, key, tempo, time signature and credits, and how often each of your teams sang it (the last 3, 6 and 12 months, ever, and when last).
- List your songbooks and read one's songs.
- List your sets, coming or all, and read one: its songs in order, with keys, and its other items.
- Read your calendar: the dates you're in, your answers and positions, one date's line-up, and the open places you could take. If you run a team, every member's answer for a date.
- Read your organisations: their teams and positions, their members (names only), venues and event types, and their [events](/organizations/#events)' dates with each team's line-up.
- List your presentations and read one's slides, notes and movement, and the layouts a slide can be made from. Check a presentation: words too long for their place, things on top of each other, colours too close to read, slides overlapping on the canvas.
- Read Bible passages from the Bibles your server has imported.

If you let it change things, it can also:

- Add a song to your library, or a team's you're in, from ChordPro or a chart typed out with chords above the words, with its key, tempo and credits.
- Change a song you may edit: its details, or its whole chart.
- Tag your songs with themes, seasons, occasions and genres from the built-in list (see [Tags](/library/#tags)), in English or French: one at a time, or many in a row when you ask it to tag a songbook or your library. Tag changes aren't in a song's History; the app can take them off again.
- Read the songbook catalogues; for a server admin, tag their entries and set their Bible references, from the words of the songs in a songbook imported from the catalogue. Whoever starts a song from an entry gets its tags, and songs already started from it gain the new ones.
- Make a set (your own, or a team's you're an admin of), rename it or move its date.
- Add songs to a set in the key you want, slides of text, a presentation or a Bible passage; change a song's key, tempo or notes in the set; put the items in another order; take one out (the song stays in the library).
- Answer a date for you (**Signed up**, **If needed** or **Can't make it**, with a note), accept or decline a place you were given, take an open place, or add days you're away.
- For a team you run: make an event (once, or every few weeks, with the parts it needs), change it, cancel or move one date's time, and put members on a date's line-up or take them off. They're asked and told as when you do it.
- For an organisation you're an admin of: make an [event](/organizations/#events) for several of its teams at once, with its host and what it asks of each team, change it, cancel a date or move it to another day for every team, and add a team. Its host can change their event the same way. Each team's line-up is filled as for a team you run. Members, roles and the organisation's settings stay in Oneverse.
- Make a presentation in Oneverse Slides, in your team's brand: slides from the page layouts, or of its own design, with text, shapes and buttons that open another slide; topics laid out on one [canvas](/slides/#the-canvas) the view flies over; [animations and transitions](/slides/#animations-and-transitions). It checks its own work as it goes.
- Change a presentation you may change: add slides, change or copy one, put them in another order, take some out, and change what's on them, their backgrounds and their movement. Everything stays editable in Oneverse Slides.
- For a team you run: add the songs it sang in the past, from a spreadsheet you give it (an export of the planning tool you used before, a list kept by hand). It matches each row to a song by its number in a songbook (JEM0850), its CCLI number or its title, and shows you what it found and what it didn't before it adds anything. A number in a songbook made from a catalogue that nobody has started yet is started, as Start does in the songbook, and the preview lists those songs first. A song it can't find is kept by its title and, if you say so, asked for in [Requests](/library/#requests); once someone adds it, its past plays count for it. It can also make a **past set** for each date, the team's, with its songs in the order the file gives (a song asked for stays a request in it, replaced by the song once it's added, gone if the request is declined): these sets are archived like any set long past, and the whole import, its sets included, can be taken back. For a church, the past sets can be the organisation's, the team changing them (see [An organisation's set](/sets/#an-organisations-set)), if you're one of its admins or have **Manage organisation sets**. The songs it asks for are then in the organisation's Requests too, not the team's. Songs of your team's past dates with a set are counted on their own, each date once it's over. Each import can be taken back whole.
- Find [free pictures](/slides/#free-pictures) and put them on slides, always with who took them. Pictures of your own you add in Oneverse Slides; it can then use them on the slides.

Every change an AI app makes to a song is in the song's **History**, marked with the app's name ("Brice via Claude"), and can be undone there like any other. A presentation's **History** does the same: it shows the slides the app added or changed, and restores what was there before (see [History](/slides/#history)).

Each answer links to the page in Songverse, Oneverse Plan or Oneverse Slides, so you can open it there. Others' email addresses are never in an answer. Oneverse Slides' presentations are read only by those Slides is open to.

## Ready-made prompts

Oneverse gives AI apps a few prompts written out for what people ask most. Apps that show a server's prompts list them as commands or in a menu (in Claude, under the connector):

- **What's coming up for me**: your next dates, what still needs an answer, and the sets to get ready.
- **Find a song**: by its title, a line of its words or what it's about.
- **Plan a set**: songs for a coming date that fit a theme, without repeating what was played lately, added once you agree.
- **Add a song from its words and chords**: pasted from anywhere, checked against your library first.
- **Answer my dates**: goes through the dates you haven't answered, and adds your days away.
- **Fill a date's line-up**: for a team you run, who can come and a proposal for each part.
- **Make a slide presentation**: your notes turned into a presentation, shown to you as an outline first.

The ones that change things come only with an app you let change things, and the presentation's only where Oneverse Slides is open to you. The app always shows you what it will do and waits for your yes before it adds, answers or puts someone on a line-up.

## For developers and agents

- [llms.txt](https://docs.oneverse.top/llms.txt) lists these docs for AI apps, and [llms-full.txt](https://docs.oneverse.top/llms-full.txt) has every page in one file.
- [The Oneverse skill](https://docs.oneverse.top/skills/oneverse/SKILL.md) tells an agent how to use Oneverse's tools well: its words, what to read first, when to ask you. Add it to an app that takes skills (Claude, Claude Code, Codex).

## Removing an app

**Settings** > **Account** > **Connected apps** lists the apps you allowed, whether each only reads or also changes your songs, sets, calendar and presentations, when you allowed them and when they last signed in. **Remove**, then **Remove access**, stops one at once: it has to ask you again to come back.

<div data-audience="admin">

## For admins

**Admin** > **Agents** can turn AI apps off for everyone, or allow only apps from some hosts (see [Administration](/admin/#agents)).

</div>
