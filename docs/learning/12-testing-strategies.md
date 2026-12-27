# Choosing the right test boundary

A small test can check position math quickly. Only an editor host can demonstrate how VS Code actually dispatches editor events.

## Trace the implementation

- [tests/engine.test.ts](../../tests/engine.test.ts)
- [tests/integration/recovery.test.ts](../../tests/integration/recovery.test.ts)
- [apps/extension/test/run.cjs](../../apps/extension/test/run.cjs)

fast-check generates edits across three replicas. Integration tests open real loopback sockets. run launches extension actions in isolated profiles and uses a local file barrier to coordinate both windows.

## Why it works and what it costs

Each layer isolates a different failure. Mocking sockets can make timing deterministic but cannot reveal framing limits or connection replacement behavior.

## Failure to watch for

A convergence-only test can pass if all clients lose the same edit. Pair it with an explicit expected value such as AbaseB and verify authorization independently.

## Exercise

Introduce a delayed delivery to one replica and assert both eventual text equality and the survival of a known insertion.

## Interview practice

**Why use bounded polling instead of fixed sleeps?**

Polling checks the condition the test actually needs, finishing early on fast machines and reporting a named failure on timeout. Arbitrary sleeps can hide races or waste CI time.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
