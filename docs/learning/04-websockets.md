# Reading the transport

A socket is a long-lived connection. The server can send a peer's edit immediately instead of waiting for a poll.

## Trace the implementation

- [packages/client/index.ts](../../packages/client/index.ts)
- [apps/server/src/server.ts](../../apps/server/src/server.ts)

connect configures a frame ceiling and watchdog. serve integrates WebSocketServer with Fastify. pack serializes binary MessagePack. The server authenticates the first frame before processing room operations.

## Why it works and what it costs

One ordered stream fits metadata and updates. Polling adds request overhead. Separate sockets could isolate bulk history from presence, at the cost of more authentication and ordering rules.

## Failure to watch for

A slow reader grows bufferedAmount. Termination allows resynchronization instead of building a permanent queue. A ping keeps idle failure detection independent of typing.

## Exercise

Trace a socket termination in the recovery test. Measure time from the first close event to a new welcome.

## Interview practice

**What ordering survives reconnection?**

Messages on a live socket retain transport order. A new connection cannot establish which old writes were processed. State vectors and acknowledgments recover document changes while management commands require fresh state.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
