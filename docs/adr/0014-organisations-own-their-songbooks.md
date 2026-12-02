# An organisation owns its songbooks and the songs in them

Decided 2026-12-01 (#620, tracker #624), reversing part of [0004](0004-organisations-group-teams-own-no-content.md).
Until now songs, songbooks and sets were owned by a person or a team,
never by an organisation: an organisation only grouped teams, and a song reached a whole organisation by being
shared with it to view (#350). A church needs more: songbooks that are the church's, not one team's, that every
team reads (the hosts showing the words, the music team playing them) and that the teams it names keep up to date,
and those songbooks' songs must not leave with the person or team that first typed them.

So an organisation owns songbooks, and the songs given to it (`OwnershipScope.ORGANIZATION`,
`ownerOrganizationId` on `Songbook` and `SongVersion`). Only songs and songbooks: sets, arrangements, tags and files
stay people's and teams'. An organisation gets songs only through its songbooks (given as they're added, or with a
songbook given to it, or made in it by who edits it).

- Everyone in the organisation reads its songbooks, their songs (its own and those listed there) and the songbooks
  shared with it (`SongbookShare.organizationId`, always to view).
- Its admins change, share and delete them. They name the teams that edit a songbook (`SongbookEditorTeam`); as
  everywhere else, what a team may edit its admins edit: its entries and details, and the chart, details and credits
  of the organisation's songs in it.
- Global admins have no more rights over them than over a team's.
- An organisation that owns songs or songbooks isn't deleted until they are.

The rules live in `AccessPolicyService`, with the rest. Song files of an organisation's songs go to its own storage
when it has one (#206); they count against the uploader's pool otherwise, as before.
