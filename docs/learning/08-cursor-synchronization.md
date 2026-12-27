# Following moving text

A numeric index can become stale when another user inserts earlier in the file. A relative position follows nearby text.

## Trace the implementation

- [apps/extension/src/editor.ts](../../apps/extension/src/editor.ts)
- [packages/client/room.ts](../../packages/client/room.ts)

Editors.selection waits 60 ms and encodes anchor and active positions. Room publishes Awareness state through server-stamped presence. Editors.draw resolves both against the mirror and paints ranges.

## Why it works and what it costs

Relative positions retain meaning across compatible histories. Absolute line numbers are cheaper but drift. Presence uses the latest observation and can be dropped without changing text.

## Failure to watch for

An anchor may reference an update still in transit. Drawing skips unresolved positions and tries again when rendering. Followers suppress rebroadcast to prevent loops.

## Exercise

Select a word, insert a line above it from another client, and compare relative and absolute cursor locations.

## Interview practice

**Why keep presence out of durable document history?**

Cursors are transient, frequent and replaceable. Durable storage would amplify writes and retain unnecessary behavioral data. Membership disconnects and heartbeat cleanup already identify stale participants.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
