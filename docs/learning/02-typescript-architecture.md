# Making message handling predictable

TypeScript can tell you what a variable should contain. Network bytes still need checking at runtime.

## Trace the implementation

- [packages/protocol/index.ts](../../packages/protocol/index.ts)
- [packages/client/index.ts](../../packages/client/index.ts)

kind builds Zod objects with a literal t field. request and response form discriminated unions. After unpack validates data, narrowing on t reveals exactly which payload fields exist.

## Why it works and what it costs

Deriving types from the runtime schema limits drift. A hand-written interface is lighter at runtime but a type assertion would accept malformed packets without checking them.

## Failure to watch for

A new variant on one endpoint alone can cause reconnect loops. The version field protects against incompatible frames only when maintainers change it deliberately.

## Exercise

Add a test-only schema for a bounded status string. Compare missing, null and oversized values using safeParse.

## Interview practice

**Why distinguish Request from Response?**

Directional types keep server-assigned fields out of normal client requests. The receiver still verifies identity from the socket because an attacker can ignore TypeScript entirely.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
