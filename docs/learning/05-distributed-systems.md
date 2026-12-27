# Choosing where order matters

Two people can each see a different temporary view of a file. Agreement depends on the kind of operation.

## Trace the implementation

- [apps/server/src/session.ts](../../apps/server/src/session.ts)
- [packages/storage/coordination.ts](../../packages/storage/coordination.ts)

Session.tree compares the supplied revision with the current entry. Text edits use Yjs instead. coordinate gives one active process a renewable Redis lease before serving shared data.

## Why it works and what it costs

A central sequencer makes namespace conflicts explicit. A fully replicated tree would need deterministic rules for cycles, tombstones and conflicting destination names.

## Failure to watch for

A paused process may outlive its lease. An election alone cannot fence database writes from an old writer. Keep failover supervised.

## Exercise

Run two rename attempts with the same revision in a test. Reverse the order and explain which one fails.

## Interview practice

**Why separate text consistency from tree consistency?**

Character sequences can merge independently generated positions. File operations must preserve uniqueness and a valid hierarchy. Serial revision checks give a simple conflict response when two moves cannot both hold.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
