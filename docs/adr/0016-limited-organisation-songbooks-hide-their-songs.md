# A songbook kept to some teams hides its organisation's songs too

Decided 2026-12-08 (#665), amending [0014](0014-organisations-own-their-songbooks.md), where everyone in an
organisation read all its songbooks and songs. Some of a church's songbooks are one ministry's (the band's charts,
the youth's songs) and others shouldn't see them, and a team should be able to ask for one, to read it or to edit
it, and its admins to grant or decline that.

So an organisation's songbook says who reads it (`Songbook.readers`): everyone in the organisation (the default,
as before) or only the teams given it (`TEAMS`). A limited songbook is read by the organisation's admins, the teams
that edit it (`SongbookEditorTeam`) and the teams it's shared with (`SongbookShare.teamId`, to read).

Hiding only the songbook would leave its songs in everyone's Library and search, so the organisation's own songs
follow their songbooks: a member reads one unless every songbook it's in is limited and given to none of their
teams. Open wins: a song that's in no songbook, or in one everyone reads, stays everyone's. The organisation's
admins read them all. Songs shared with the organisation from elsewhere aren't the organisation's and keep their
own rules. A team's sets follow the team's reading, not the person's.

A team asks through `SongbookAccessRequest` (one per songbook and team: waiting or declined, with why); its
organisation's admins answer: a read share, or the team edits it (only a team that uses Songverse edits). Nothing
changes for people and teams outside organisations. The rules live in `AccessPolicyService`
(`organizationSongbookReadable`, `organizationSongReadable` and their per-team forms for sets).
