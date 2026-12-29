# ADR 0039: The file limit of a board counts the files in use

- Status: Accepted (2026-12-29, by the product owner, as proposed)
- Date: 2026-12-27
- Issues: #1082 (part 1), #1160 (part 2), #1161 (part 3)
- Builds on: [ADR 0011](0011-board-document-persistence.md) (the stored document and its version), [ADR 0017](0017-internal-api-authentication.md) (internal calls), [ADR 0032](0032-board-snapshots.md) (kept versions)

## Context

A board holds at most `MAX_FILES_PER_BOARD` files (200), counted as objects in the store. Files are only deleted with their
board, so a board on which 200 images were ever placed refuses every upload, also when its canvas shows none of them. The
business backend stores the document as a Yjs state it cannot read, so it does not know which files are used.

## Decision

The owner decided on 2026-12-27:

- The realtime service reports after a save which files the document refers to, and the backend removes the others after a
  grace period. A file that a kept version refers to stays.
- An image that only a kept version shows does not count towards the limit. A board stores at most five times the limit of files.

**The report.** `PUT /internal/boards/{id}/file-references` with `{ version, fileIds, listedFileIds }`: the `fileId` of every image element
that is not deleted, the ids the `files` map lists, and the version of the stored document it was read from. It is sent after a successful save and once after
a stored board was loaded, so a full board or a copy gets its first report without a change. An older or repeated version
changes nothing. A failed report does not fail the save; the next save reports again. The backend keeps per file whether the
last report named it and since when it is unused; a board without a report counts its stored objects.

**Kept versions** (#1160). A version's row holds the files its live image elements use, or null while that is unknown. The
answer to a report names up to five unknown versions of the board; the realtime service reads them and stores their lists
through an internal route. So a report is sent after every save, also when nothing about the files changed.

**The grace period.** A file that is unused is not removed at once: an undo, a paste or a version restored may bring it back,
and a report may lag behind an upload. `UnusedSince` records since when it has been unused. The grace period is 30 days, as long
as automatic versions are kept.

**Removal** (#1161). The answer to a report names the `files` entries whose file has expired; the realtime service removes them
(only those no live element uses), because a client uploads no file the map lists. For the same reason it names
entries whose file is not stored, such as those of a board opened from an old version. A nightly job then deletes the files the map
no longer lists. Doubt keeps a file: a missing report, a report of another version than the stored document's (the one of the last
save failed or is late; a compaction reports too), a report without the map's ids or a version with an unknown list deletes
nothing of the board.

**Three parts.**

1. (#1082) The report and the count. Nothing is deleted.
2. (#1160) Record which files a kept version refers to.
3. (#1161) Delete the files that have been unused on the canvas for the grace period and that no kept version refers to.

## Consequences

- Deleting images makes room for new ones. Until part 3 they stay in the store, up to five times the limit per board (1,000 by
  default); after that the board refuses uploads again.
- A list that is wrong only changes what the limit counts; in part 3 it would delete, so part 3 has to allow for a report that
  is missing or late.
- A new internal interface between the realtime service and the backend, and two new tables (`BoardFiles`, `BoardFileReports`).
- A file that was uploaded but never reached the document counts as used until a report of a newer version is sent: at the
  latest when the list next changes.
