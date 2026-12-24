# Decks are owned documents, put in sets by reference, drawn by the screens' renderer

Decided 2026-12-07 (#646, Oneverse Slides). A church's slides - notices, a sermon's points, a welcome loop - are
made once and shown many times, by several teams. Three choices follow from that.

- **A deck is its own document, owned like a song.** `Deck` is owned by a person, a team or an organisation
  (`OwnershipScope`), with its history (`DeckRevision`) and files (`DeckFile`). Organisations own decks as they own
  songbooks ([0014](0014-organisations-own-their-songbooks.md)): the notices are the church's, not one team's.
  Decks are not Songverse content, so making one doesn't need Songverse turned on (no `SongverseGuard`).
- **A set holds a deck by reference** (`SetlistItem.deckId`, the `DECK` kind), never a copy: a change made in
  Oneverse Slides is on the screens at the next slide. Whoever can open the set sees the decks in it; adding one
  needs to see it. One's own put in a team's set is shared with those who change that set, while it's in it
  (`SetlistItem.sharedByUserId`), or moved to the team (#898). The exception is a set's own photos, video or audio (#906, #909):
  a deck with `Deck.setMedia`, made and deleted with its item, owned as the set is and never listed in Oneverse
  Slides - so everything that shows a deck shows them - until someone turns it into a presentation.
- **Our own format, drawn by the screens' own renderer.** A deck is a DeckDocument v1
  ([deck-document-v1.md](../deck-document-v1.md)), in canvas units, and `DeckSlideView` in `@oneverse/screen` draws
  it the same in the editor, on a TV, in Pulse and on the operator's tiles. PowerPoint, PDF and later formats are
  imported into it rather than shown by a third-party viewer, so the stage view, notes, sync, offline copies and
  the brand kit work for slides as they do for songs. A PDF comes in as a picture per page (its words kept for the
  stage screen and search); PPTX comes in as editable elements (S2).
