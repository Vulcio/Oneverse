# Media holds what someone chose to keep, and is matched to its uses by the file

Decided 2026-12-24 (#910, the media library). Photos, videos and sounds came into sets one at a time (#906, #909), each
the set's own, and the same picture was uploaded again for each new set. Media keeps them to be used again, in sets
first, then in Oneverse Slides, quizzes and screens.

- **Only what someone keeps is in it.** brice chose this over keeping every file added to a set: a library filled by
  itself is a heap nobody looks through. "Keep in Media" is offered where files are added, and never ticked by itself.
- **It's owned and seen as presentations are** ([0015](0015-decks-are-owned-documents.md)): a person's, a team's or an
  organisation's (`MediaFile`).
- **A use has its own file row on the same stored object.** Files are stored by the hash of their bytes, so a set's
  `DeckFile` and a `MediaFile` name one object, and neither knows the other: deleting from Media never empties a set,
  and a set's crop never changes Media's. Where something is used is found by its stored file (or its YouTube ID), not
  by a link, so what was in a set before Media counts too. A file a team has in both counts once in its storage.
- **How it's usually shown is copied, not followed.** A crop, a point of interest or an in and out point set in Media
  is where each new use starts. Changing it later leaves the sets it's in as they were prepared.
- **Images are made smaller as they arrive**, to what the organisation, or else the server, says: 4K unless said. The
  original isn't kept: Media is for screens, not an archive of photographs. Videos are never converted, so one that's
  too large is refused.
- **Deleting puts it in a bin for 30 days**, as songs are, and says first which sets still to come show it.

Collections (photos, videos and sounds kept together, to put in a set at once) follow the same two rules:

- **A collection holds anything, mixed**, so everything about one event stays together. A set's item is still one kind, so a set takes a collection by its parts: the photos as a gallery, the sounds as a playlist, each video as an item of its own.
- **A set that took one is offered what changed, never changed by it.** The item remembers its collection and the
  stored files it had then; what differs since is said to whoever changes the set, who takes it or leaves it. What was
  prepared for Sunday doesn't change unseen on Saturday.
