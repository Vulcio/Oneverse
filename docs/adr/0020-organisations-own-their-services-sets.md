# An organisation owns the sets of its services

Decided 2026-12-28 (#1037), superseding in part [0004](0004-organisations-group-teams-own-no-content.md), where sets
stayed people's and teams'. A church's Sunday service is a public event that takes place at church: its set isn't
the worship team's to delete or give away, everyone in the church should be able to open it, and more than one team
plans it.

So a set may belong to an organisation (`Setlist.ownerOrganizationId`), beside a person or a team. Only some sets
do - the services; the rest stay teams' and people's.

- Everyone in the organisation reads it.
- It names the teams of the organisation that change it (`SetEditorTeam`): their admins edit it, their members read
  it, and it's in their lists of sets. Its dates' editing teams and line-ups edit it as before (#578).
- Its admins, and whoever has a role with `canManageOrganizationSets` (given everywhere or on the organisation),
  make it, give it to the organisation or back to a team, delete it and choose its teams.
- It holds what everyone in the organisation reads (approved catalogue songs, its songs and songbooks open to all of
  it, what's shared with it). A team's song added to it is read in it as shared by who added it, as in a set shared
  to edit (#921). It plays its teams' arrangements; its own ones are the first team's.
- An organisation's event's set (#578) is the organisation's, changed by the group that would have owned it; the
  migration gave the existing ones to their organisations.

Plays still count per team: a date's plays are its team's, whoever owns the set.

## Considered Options

- Keep sets a team's and let other teams edit through dates and segments: what #578 and #887 do, but the set still
  goes with its team (deleted with it, given away by its admins) and no one outside the date's groups opens it.
- Every set of an organisation's team becoming the organisation's: rejected, most sets (rehearsals, a youth night)
  are one team's.
