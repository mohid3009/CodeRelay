# Running a service that can restart

A local loopback service is visible to the same computer. Remote users need a reachable address and protected transport.

## Trace the implementation

- [apps/server/src/index.ts](../../apps/server/src/index.ts)
- [packages/storage/index.ts](../../packages/storage/index.ts)
- [docker-compose.yml](../../docker-compose.yml)

main validates environment values and selects storage. storage serializes metadata and Yjs structures into a common blob. The Compose service waits for configured optional dependencies to become healthy.

## Why it works and what it costs

SQLite suits one machine. PostgreSQL permits shared database access and managed backups, but whole-session serialization remains the bottleneck. A TLS proxy separates certificates from the relay.

## Failure to watch for

A healthy HTTP endpoint confirms the listener, not collaboration correctness. Always verify a join, an edit and a restart with disposable text.

## Exercise

Run a memory server and a SQLite server on separate ports. Compare behavior after a clean shutdown using Recent Sessions.

## Interview practice

**Why are optional health dependencies useful?**

Container startup only tells us a process has begun. The database may still be initializing. Waiting for readiness prevents an avoidable first connection failure while preserving a lightweight default.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
