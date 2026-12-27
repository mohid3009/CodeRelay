# Following one shared edit

Think of a session as a shared notebook with a guest list. Importing a saved file adds a page. Editing the page never writes to the original file.

## Trace the implementation

- [apps/extension/src/extension.ts](../../apps/extension/src/extension.ts)
- [packages/client/room.ts](../../packages/client/room.ts)
- [apps/server/src/session.ts](../../apps/server/src/session.ts)

activate registers commands. begin creates a Room. Session.connect chooses a role. Files.readFile starts synchronization when a user first opens a page.

## Why it works and what it costs

Tracing the URI through Files distinguishes an original disk tab from a shared copy. A write-through agent would make builds convenient but grant guests indirect disk access.

## Failure to watch for

If the host types in the original tab, no peer receives changes. Inspect the URI scheme before debugging the network.

## Exercise

Draw the exact calls from Share Current File through the first sync. Mark every place source text changes process.

## Interview practice

**Why is the host also a normal client?**

Using the same update path exercises the same validation and causal rules for every writer. Host authority adds management operations without introducing a second document format.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
