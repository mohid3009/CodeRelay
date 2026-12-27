# Building an isolated file tree

A URI can name content supplied by an extension. It does not need to point to a file on disk.

## Trace the implementation

- [apps/extension/src/files.ts](../../apps/extension/src/files.ts)
- [apps/extension/src/import.ts](../../apps/extension/src/import.ts)
- [apps/server/src/session.ts](../../apps/server/src/session.ts)

Files.room validates authority. readDirectory derives child entries from paths. collect checks saved text, ignore rules and link boundaries before preview. Session.tree revalidates operations and preserves identity.

## Why it works and what it costs

Virtual copies limit disk exposure. A synchronized disk mirror could feed ordinary build tools, but would require backup, conflict and trust policies for every write.

## Failure to watch for

Moving an open file changes its URI while the stable ID stays the same. A stale revision must trigger a refresh. Empty implicit directories vanish with their last child.

## Exercise

Extend tests/import.test.ts with a nested ignored directory and compare the collected paths with the preview.

## Interview practice

**Why validate paths at both ends?**

The client alone knows local filesystem and link semantics. The server must independently enforce safe logical names and collisions because an alternate client can bypass the picker.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
