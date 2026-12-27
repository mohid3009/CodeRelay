# Understanding the replicated text

A CRDT stores enough history to combine independent changes even when delivery order differs.

## Trace the implementation

- [packages/sync-engine/index.ts](../../packages/sync-engine/index.ts)
- [tests/engine.test.ts](../../tests/engine.test.ts)

Replica uses a Y.Doc with a named Y.Text. step2 wraps the missing structures from a state vector in y-protocols framing. readStep extracts the update for Y.applyUpdate.

## Why it works and what it costs

Yjs item identities allow duplicates to integrate once. A last-writer-wins whole string can erase another user's insertion. Fine-grained metadata consumes memory and may grow despite short visible text.

## Failure to watch for

Replacing a document with a freshly seeded string changes structural identities. Existing anchors and pending updates can become unusable.

## Exercise

Produce two updates and apply the later one first to a new replica. Inspect the intermediate text and final state after the missing dependency arrives.

## Interview practice

**What information does a state vector carry?**

It summarizes integrated clocks per Yjs client. It helps calculate which structures the receiver lacks. Deletion information is also part of update exchange, so comparing visible lengths alone cannot establish equality.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
