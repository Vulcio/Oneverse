---
title: AI apps
description: Connect Claude, ChatGPT, Codex or another AI app to your Oneverse, so it can find your songs, sets, calendar and slides, and add songs and build sets for you.
---

An AI app such as Claude, ChatGPT or Codex can use your Oneverse for you: find a song and read its chart, look through your sets and songbooks, tell you when you're playing next, or read a deck's slides. If you let it, it can also add songs and build your sets. It connects through Oneverse's **MCP** address (the Model Context Protocol, which these apps speak), and it acts as you: it sees and does exactly what you can, and nothing more. It never deletes a song or a set.

## Connecting an app

1. Find Oneverse's address: in Oneverse, **Settings** > **Account** > **Connected apps** shows it, with **Copy**. It's your server's API address followed by `/mcp`, such as `https://api.oneverse.top/mcp`.
2. Add it to your AI app, where it lets you add a connector or an MCP server:
   - **Claude** (claude.ai, the desktop and mobile apps): in its settings, add a custom connector with that address.
   - **Claude Code**: `claude mcp add --transport http oneverse https://api.oneverse.top/mcp`, then `/mcp` to sign in.
   - **Codex**: `codex mcp add oneverse --url https://api.oneverse.top/mcp`, then `codex mcp login oneverse`.
   - **ChatGPT** and others: wherever they add a connector or an MCP server by its address.
3. The app opens Oneverse's sign-in page. Sign in if you need to; Oneverse then asks whether to let the app use your Oneverse, and says what it may do: read only, or also add and change songs and sets, as the app asked. Choose **Allow**, and you're back in the app.

When an app named itself as it connected, without proof of where it comes from, Oneverse says so: allow it only if you've just started connecting it yourself.

## What it can do

- Find songs (by title, words, artist, key…), and read one: its chart as ChordPro, key, tempo, time signature and credits.
- List your songbooks and read one's songs.
- List your sets, coming or all, and read one: its songs in order, with keys, and its other items.
- Read your calendar: the dates you're in, your answers and positions, and one date's line-up.
- List your decks and read one's slides and notes.
- Read Bible passages from the Bibles your server has imported.

If you let it change things, it can also:

- Add a song to your library, or a team's you're in, from ChordPro or a chart typed out with chords above the words, with its key, tempo and credits.
- Change a song you may edit: its details, or its whole chart.
- Make a set (your own, or a team's you're an admin of), rename it or move its date.
- Add songs to a set in the key you want, slides of text or a Bible passage; change a song's key, tempo or notes in the set; put the items in another order; take one out (the song stays in the library).

Every change an AI app makes to a song is in the song's **History**, marked with the app's name ("Brice via Claude"), and can be undone there like any other.

Each answer links to the page in Songverse, Oneverse Plan or Oneverse Slides, so you can open it there. Others' email addresses are never in an answer. Oneverse Slides' decks are read only by those Slides is open to.

## Removing an app

**Settings** > **Account** > **Connected apps** lists the apps you allowed, whether each only reads or also changes your songs and sets, when you allowed them and when they last signed in. **Remove**, then **Remove access**, stops one at once: it has to ask you again to come back.

<div data-audience="admin">

## For admins

**Admin** > **Agents** can turn AI apps off for everyone, or allow only apps from some hosts (see [Administration](/admin/#agents)).

</div>
