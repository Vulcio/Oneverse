# Listing Oneverse in the AI apps' directories

Issue #751, step 6. Oneverse's MCP server works with any AI app by its address. This page is
what a listing in the apps' own directories takes, so people can find it without the address:
the texts, and what has to exist first. A server admin submits it; nothing here is sent by the
code.

The directories and their forms change often: check each one's current submission page before
starting. Notes from December 2026, from secondhand sources:
- **Claude** (Anthropic's Connectors Directory): a review form, open to any organisation; a server
  that needs an account must come with a test account. Third-party checklists also ask for tool
  titles and safety annotations (Oneverse's tools have both), a privacy policy, terms, a support
  contact and example prompts.
- **ChatGPT** (OpenAI's apps directory): submitted from the OpenAI Developer Platform after verifying
  the organisation and the domain (a token served at `/.well-known/openai-apps-challenge`), with
  test cases, a walkthrough recording and the directory's details.

## What has to exist first

- [ ] A public HTTPS server people may connect to: `https://api.oneverse.top/mcp`.
- [ ] A **privacy policy** and **terms of use** at stable addresses (the website, `apps/site`, has
      neither yet), saying what an AI app can read and change and that answers never carry other
      people's email addresses.
- [ ] A **support** address or page.
- [ ] A **test account** for each directory's reviewers: Songverse turned on, a team with a few songs
      and a set, a calendar with dates, Oneverse Slides open to it (Admin > Features), and the
      account allowed to read and change.
- [ ] Admin > Agents: AI apps on, and either no host list or one that includes the directory's app
      (`claude.ai`, `chatgpt.com`).
- [ ] For ChatGPT: the domain token served on the API's host (it would be a new route on the API,
      with its value set in Admin > Agents - not built yet).

## The listing

**Name:** Oneverse

**Short description (under 80 characters):** Songs, sets, rotas and slides for your church or band.

**Description:**

Oneverse is where churches, worship teams and bands keep their songs and chord charts (Songverse),
plan their services and who plays (Oneverse Plan) and make their slides (Oneverse Slides).
Connect it to find a song and read its chart in any key, see what you're playing this Sunday,
plan a set from your library, answer your dates, fill a line-up, or turn announcements into a
presentation in your church's brand, laid out, illustrated and animated. It acts as you, with your rights, and asks what to allow:
reading only, or reading and changing. It never deletes anything, and every change to a song or a
deck is marked with the app's name in its history.

**Category:** Productivity (or Music, where offered).

**Example prompts:**

1. What am I playing this Sunday, and in which keys?
2. Plan next Sunday's set around Psalm 23 with songs we haven't played this month.
3. Add this song to my library: (pasted lyrics and chords)
4. Which of my dates in January haven't I answered? I'm away from the 10th to the 14th.
5. Who's free for next Sunday's service, and who should play drums and keys?
6. Make slides for this week's announcements in our church's brand.
7. Make a presentation of our summer camp that flies from topic to topic, with photos.

**Tools:** read tools (`whoami`, `search_songs`, `get_song`, `list_songbooks`, `get_songbook`,
`list_sets`, `get_set`, `get_calendar`, `get_event_date`, `list_open_places`, `get_date_answers`,
`list_decks`, `get_deck`, `get_slides`, `check_deck`, `list_slide_layouts`, `list_bibles`, `get_passage`); with the person's
permission, write tools for songs, sets, answers, line-ups, events and decks. No tool deletes
anything. Each has a title and MCP annotations (`readOnlyHint`, `destructiveHint`).

**Prompts:** `my_week`, `find_song`, `plan_set`, `add_song`, `answer_dates`, `fill_lineup`,
`make_deck`.

**Sign-in:** OAuth 2.1 with PKCE, through Oneverse; Client ID Metadata Documents, with dynamic
registration as a fallback. Tokens are for the MCP resource only.

**For people:** https://docs.oneverse.top/ai-apps/ · **For agents:**
https://docs.oneverse.top/llms.txt and https://docs.oneverse.top/skills/oneverse/SKILL.md
