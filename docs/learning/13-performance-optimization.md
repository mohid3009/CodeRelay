# Measuring the critical path

Typing feels fast when work stays small and other participants see changes promptly. Measure before changing the design.

## Trace the implementation

- [scripts/benchmark.ts](../../scripts/benchmark.ts)
- [apps/server/src/session.ts](../../apps/server/src/session.ts)
- [packages/client/room.ts](../../packages/client/room.ts)

The benchmark issues ten simultaneous insertions per round. Binding.flush merges local updates after 15 ms. Session.update validates against a retained candidate replica and only then mutates the accepted document.

## Why it works and what it costs

Batching reduces overhead at the expense of delay. Reusing the candidate avoids reconstructing it on every insertion, though whole-document validation still costs CPU.

## Failure to watch for

Starting at the byte ceiling leaves no space for inserts. That mistake caused a timeout until the harness reserved 301 bytes. Compare measurements only under equivalent workloads.

## Exercise

Collect five fresh 64 KiB runs and summarize median and worst p95. Explain why these two statistics answer different questions.

## Interview practice

**What does the reported bandwidth exclude?**

It counts inbound client application payloads for the edit rounds. Outgoing requests, transport headers, initial state and recovery are excluded. It cannot directly predict total network billing.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
