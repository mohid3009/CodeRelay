# Project defense

Use these questions to explain the implementation and its limits. Trace the source paths for each answer in [the learning modules](CODEBASE_GUIDE.md).

## Following one shared edit

### 1. Why is the host also a normal client?

Using the same update path exercises the same validation and causal rules for every writer. Host authority adds management operations without introducing a second document format.

### 2. What makes a share explicit?

collect returns eligible saved files for review. The host chooses entries in a multiselect picker. Only approved text crosses the socket, and later imports repeat that decision.

### 3. Can silent disk overwrites occur during collaboration?

Editor writes target a virtual URI. Files.writeFile checks the synchronized text and waits for acknowledgment. Export opens an untitled copy so the user decides where to save.

## Making message handling predictable

### 4. Why distinguish Request from Response?

Directional types keep server-assigned fields out of normal client requests. The receiver still verifies identity from the socket because an attacker can ignore TypeScript entirely.

### 5. What does strict compilation miss?

A successful type check says nothing about the sequence of events from different sockets. Two individually valid rename messages can conflict, so the server compares revisions at execution time.

### 6. Why allow only a small set of profile characters?

Names appear in status, pickers and notifications. A predictable bounded Unicode subset keeps control characters and misleading markup out of those surfaces. It can exclude legitimate punctuation, a usability trade-off.

## Connecting native UI to state

### 7. Is command visibility an authorization check?

Visibility is a usability aid. A caller can still construct a network request. Session.handle checks the authenticated member before allowing operations regardless of which UI initiated them.

### 8. How is a closed virtual document released?

The close listener locates the binding. Room.release drops clean replicas and sends unsubscribe. Dirty bindings stay available until the server acknowledges the latest sequence.

### 9. Why avoid automatically adding the shared root as a workspace?

A workspace can trigger indexing, recommendations and tool activation. A dedicated explorer lets the user read and edit selected files without implicitly extending local project trust.

## Reading the transport

### 10. What ordering survives reconnection?

Messages on a live socket retain transport order. A new connection cannot establish which old writes were processed. State vectors and acknowledgments recover document changes while management commands require fresh state.

### 11. How is a stalled peer identified?

The server marks each socket as awaiting a pong after a ping. A missed response at the next interval ends that transport. The client also watches for server traffic so a broken path can be retried.

### 12. How do large frames affect other work?

WebSocket delivery is ordered. A history response can delay later cursor messages, while encoding occupies the same thread. History caps and buffered-byte limits bound part of the cost. Chunking would improve fairness.

## Choosing where order matters

### 13. Why separate text consistency from tree consistency?

Character sequences can merge independently generated positions. File operations must preserve uniqueness and a valid hierarchy. Serial revision checks give a simple conflict response when two moves cannot both hold.

### 14. What happens if two processes resume one identity?

The newest authenticated peer replaces the earlier socket. Message and close handlers check the current mapping, preventing the old close event from marking the replacement offline. Competing automatic retries remain a reason to use distinct profiles.

### 15. Why is an epoch stronger than a boolean editor flag?

A disconnected editor might lose and regain permission before reconnecting. A boolean would look unchanged. Incrementing the epoch on each role assignment separates old pending edits from a fresh grant.

## Understanding the replicated text

### 16. What information does a state vector carry?

It summarizes integrated clocks per Yjs client. It helps calculate which structures the receiver lacks. Deletion information is also part of update exchange, so comparing visible lengths alone cannot establish equality.

### 17. What does idempotence mean for a repeated update?

Yjs recognizes already integrated structures, so applying the same insertion twice leaves one copy. Acknowledgments and recording events may still repeat. This guarantee concerns document state, not exactly-once message processing.

### 18. Why keep a candidate server replica?

The server can apply an incoming update, inspect its resulting type, content and size and reject it without touching the accepted document. A failed candidate is destroyed and rebuilt on demand. The extra memory avoids copying the accepted state before every edit.

## Keeping editor positions meaningful

### 19. Why track transaction origins for undo?

UndoManager records local-origin transactions. Remote changes integrate under other origins, keeping a user's undo intention separate from another writer's operations. Native editor history still includes workspace edits.

### 20. Why normalize line endings?

A CRLF line break occupies two UTF-16 units in file text. An LF line break occupies one. Converting line and character positions against a shared LF model keeps insertions aligned across platforms.

### 21. How does a render avoid a network echo?

The pending stage records the exact target text. A matching editor event accepts the captured Yjs difference under a remote origin and returns before local edits are produced. A different event is handled as potential user input.

## Following moving text

### 22. Why keep presence out of durable document history?

Cursors are transient, frequent and replaceable. Durable storage would amplify writes and retain unnecessary behavioral data. Membership disconnects and heartbeat cleanup already identify stale participants.

### 23. How does follow mode avoid mutual scrolling?

A follower suppresses publishing its own cursor. Programmatic selection changes do not count as keyboard or mouse input. Two followers can stop producing positions, which avoids a self-reinforcing cursor stream.

### 24. How is cursor spoofing constrained?

The request supplies only a document and anchor pair. The server validates subscription and stamps the sender ID. The recipient derives the name and color from membership. A malicious member may still lie about their own location.

## Building an isolated file tree

### 25. Why validate paths at both ends?

The client alone knows local filesystem and link semantics. The server must independently enforce safe logical names and collisions because an alternate client can bypass the picker.

### 26. How do directory moves preserve child identity?

Session.tree updates the prefix of each descendant and increments its revision. Child IDs and Y.Docs remain stable. A later operation using an old child revision fails instead of applying to an unexpected path.

### 27. Why reject directory links during import?

A seemingly harmless directory entry can point outside the chosen root. lstat and realpath catch ordinary links and the preview limits disclosure. Concurrent hostile local filesystem changes still require stronger isolation.

## Separating identity and authority

### 28. What makes a replayed role field ineffective?

The role is looked up in server memory from the authenticated member. New guest roles come from the invitation. Changing the client schema or manipulating a UI context key never changes the server member.

### 29. Does a lock disconnect existing members?

A lock rejects new invitation joins. Resume verifies an existing credential independently. To remove a known member the host must kick them, and to block another invitation-based join the host should also revoke the link.

### 30. Why store a digest of a resume credential?

The server needs to match incoming high-entropy random secrets. A digest supports comparison without retaining the raw bearer value. A database compromise would still disclose source code and access metadata.

## Recovering after a network interruption

### 31. Why add jitter to retries?

After an outage, clients would otherwise retry at identical intervals. Randomizing each delay spreads connection establishment, authentication and synchronization work across time.

### 32. Can a participant recover after expiration?

The server removes the room and ends connections. A client still holding dirty text opens a separate local document. There is no authorized path to resurrect the old room through a stale resume token.

### 33. Which edits can disappear after a crash?

Memory rooms disappear on restart. Persistent relays release acknowledgments only after successful storage writes. A client crash before checkpointing can still lose an unsent change. Restoring a stale database backup also rolls back progress.

## Choosing the right test boundary

### 34. Why use bounded polling instead of fixed sleeps?

Polling checks the condition the test actually needs, finishing early on fast machines and reporting a named failure on timeout. Arbitrary sleeps can hide races or waste CI time.

### 35. Why test a viewer below the UI?

Disabled commands can conceal permission bugs. The direct session test constructs a valid subscription and sends a structurally valid update using the current viewer epoch. It verifies rejection and unchanged canonical text.

### 36. What remains outside the two-host test?

Test-only actions bypass interactive pickers and clipboard transfer. Assertions cover text, provider permissions, decorations and playback content, but cannot certify visual contrast, screen-reader output or behavior under a real WAN outage.

## Measuring the critical path

### 37. What does the reported bandwidth exclude?

It counts inbound client application payloads for the edit rounds. Outgoing requests, transport headers, initial state and recovery are excluded. It cannot directly predict total network billing.

### 38. Why can a small visible file become expensive?

Repeated edits retain structural history and delete sets. The server limits encoded state as well as visible bytes. A future compaction scheme must account for disconnected replicas and relative positions before replacing identities.

### 39. Why report p95 alongside the median?

A median describes a typical round and can hide stalls. The upper percentile exposes slower cases. With thirty rounds the estimate remains noisy and should be repeated under representative latency and load.

## Running a service that can restart

### 40. Why are optional health dependencies useful?

Container startup only tells us a process has begun. The database may still be initializing. Waiting for readiness prevents an avoidable first connection failure while preserving a lightweight default.

### 41. What does the Docker smoke test demonstrate?

It starts an isolated Compose project, opens a real session, confirms a PostgreSQL row and observes a Redis lease. It does not simulate partitioned writers or establish database recovery objectives.

### 42. How is a historical view separated from active files?

Timeline reconstructs detached Y.Docs from snapshots and subsequent updates. The content provider uses a different URI scheme and exposes read-only text, so scrubbing the timeline cannot issue collaborative file writes.

## Making changes reviewable

### 43. Why separate packaging from publishing?

Packaging is repeatable and can run without publisher credentials. Publication creates an external commitment under a specific identity and requires explicit authorization, release review and a version decision.

### 44. What information belongs in a reproducible issue?

Include app and runtime versions, operating system, roles, storage mode, exact operation order, and synthetic input. Replace real file contents and omit invitations and credentials so reproduction does not introduce a disclosure.

### 45. When would a protocol change need a new version?

If peers interpret the same bytes differently, a version boundary should reject incompatible frames before applying them. Updating types alone cannot coordinate deployed extensions. Provide compatibility fixtures and an upgrade order.
