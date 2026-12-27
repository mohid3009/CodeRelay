# Keeping editor positions meaningful

A remote edit may arrive between reading the editor and finishing an asynchronous replacement. The user can type during that interval.

## Trace the implementation

- [apps/extension/src/editor.ts](../../apps/extension/src/editor.ts)
- [packages/sync-engine/index.ts](../../packages/sync-engine/index.ts)

Editors.change converts ranges using offset against the pre-edit mirror. Replica.edit sorts descending and transacts once. Editors.render captures a stage and accepts matching editor text without treating it as a new local command.

## Why it works and what it costs

The mirror gives old positions a stable reference. A global ignore flag is simpler but can swallow real keystrokes. The second replica and replacement scan add memory and CPU costs.

## Failure to watch for

Emoji can occupy two UTF-16 units. CRLF consumes two file units but becomes one LF in the model. Incorrect conversion shifts edits on later lines.

## Exercise

Create three simultaneous edits on different lines with emoji. Apply ascending and descending order and compare offsets.

## Interview practice

**Why track transaction origins for undo?**

UndoManager records local-origin transactions. Remote changes integrate under other origins, keeping a user's undo intention separate from another writer's operations. Native editor history still includes workspace edits.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
