# Recovering after a network interruption

Two disconnected replicas can keep editing text already opened in memory. Rejoining begins by checking permission again.

## Trace the implementation

- [packages/client/room.ts](../../packages/client/room.ts)
- [tests/integration/recovery.test.ts](../../tests/integration/recovery.test.ts)

Binding tracks seq and ack. Room.start retries with exponential backoff and jitter. On state it checks the member epoch before requesting a vector exchange. Room.drop requests separate recovery for dirty text.

## Why it works and what it costs

Keeping the Y.Doc avoids unbounded packet replay. Drafts.save in packages/client/drafts.ts writes encrypted recovery copies by atomic replacement. The local key is kept in SecretStorage and cleared with the acknowledged draft.

## Failure to watch for

A restart in memory mode ends the session. Persistent dispatch defers replies until successful commit. An interrupted client can lose the last edits between local checkpoints. Never assume an ack is a backup.

## Exercise

Extend recovery.test.ts to downgrade then re-promote a disconnected editor before reconnect. Observe the changed epoch.

## Interview practice

**Why add jitter to retries?**

After an outage, clients would otherwise retry at identical intervals. Randomizing each delay spreads connection establishment, authentication and synchronization work across time.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
