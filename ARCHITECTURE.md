# CodeRelay architecture

The session is the unit of authority. Every socket authenticates as one server-assigned member. Sessions own membership, metadata and one Y.Doc per file. Room retains client replicas across connection failures. Paths are display properties. Stable IDs address synchronization.

## Overall system

```mermaid
flowchart LR
    V[VS Code] <--> E[Editors and Files]
    E <--> R[Room and Binding]
    R <--> Y[Replica and mirror]
    R <-->|MessagePack| S[Fastify and ws]
    S --> A[Session policy]
    A --> D[Y.Doc per file]
    A -. snapshots .-> P[(SQLite or PostgreSQL)]
    L[Redis writer lease] -.-> S
```

The server serializes metadata operations on one JavaScript event loop. Yjs resolves text conflicts. A stale rename fails, whereas concurrent insertions can both survive. Folder imports consist of individual approved adds and can partly succeed.

## Create

```mermaid
sequenceDiagram
    participant H as Host
    participant S as Server
    H->>S: create with profile and limits
    S->>S: Validate and allocate room
    S-->>H: welcome with unique ID and secret
    S-->>H: state
    H->>S: invite with role
    S-->>H: temporary token
```

The relay stores SHA-256 digests of random bearer secrets. The client keeps its resume secret in SecretStorage and only metadata in recent sessions.

## Join

```mermaid
sequenceDiagram
    participant G as Guest
    participant S as Session
    participant H as Host
    G->>S: join with room and invitation
    S->>S: Check expiry, lock, digest and capacity
    S-->>G: welcome and state
    S-->>H: state and join event
    G->>S: sync file ID and vector
    S-->>G: missing updates and server vector
```

## Edit path

```mermaid
sequenceDiagram
    participant A as Local mirror
    participant C as Canonical replica
    participant S as Relay
    participant B as Peer
    A->>C: local transaction update
    C->>S: batch with permission epoch
    S->>S: validate candidate Y.Doc
    S-->>C: ack sequence
    S-->>B: incremental update
    B->>B: stage, apply workspace edit, accept
```

Editors.change translates UTF-16 positions against LF-normalized pre-event text. Disjoint edits apply in descending order. The mirror describes what the user saw. The canonical replica can advance during an asynchronous WorkspaceEdit. Replica.stage captures a target and a difference. A matching editor event commits the staged difference without retransmission. If the user types first, the mirror preserves the meaning of their positions. Rendering reconciles again. For a matching pre-edit version, Y.Text deltas preserve disjoint ranges. A common prefix and suffix define a fallback replacement when multiple remote events or a race have invalidated those offsets.

Undo tracks the local transaction origin. Native VS Code undo also contains workspace edits, making dedicated commands preferable. Cursor anchors reference the mirror. A follower suppresses its own presence broadcasts to avoid a feedback loop.

## Permission enforcement

```mermaid
flowchart TD
    Q[Incoming frame] --> Z{Valid schema and session?}
    Z -->|No| X[Reject]
    Z -->|Yes| T{Operation}
    T -->|Management| H{Host?}
    T -->|Update| W{Writable, subscribed, current epoch?}
    T -->|Read| F{File in session?}
    H -->|No| X
    W -->|No| X
    F -->|No| X
    H -->|Yes| M[Apply operation]
    W -->|Yes| C[Validate candidate document]
    C --> M
    F -->|Yes| M
```

Files without a reader list are visible to all. Restricted files have an explicit list of member IDs plus implicit host access. Session.canRead filters metadata, subscriptions, cursors and linked chat. Losing access increments the member epoch and invalidates old offline writes. A host controls exports from local disk. Editors can create virtual text.

## Offline recovery

```mermaid
flowchart LR
    D[Disconnected] --> L[Continue in memory]
    L --> R[Resume identity with jitter]
    R --> A{Same write epoch?}
    A -->|Yes| V[Exchange vectors and merge]
    A -->|No| E[Export dirty text separately]
    E --> N[Load permitted state]
    R -->|Expired or removed| E
```

A binding is dirty when its local sequence exceeds its acknowledgment. Its Y.Doc contains pending changes. A lost acknowledgment can yield a redundant rescue buffer. Binding.backup checkpoints pending text locally with a fresh AES-GCM nonce and a per-draft SecretStorage key. On acknowledgment the checkpoint is deleted. Recovery opens a copy, never an automatic upload. Edits before the first successful checkpoint remain at risk.

## Document lifecycle

```mermaid
stateDiagram-v2
    [*] --> Shared: approved add
    Shared --> Open: sync
    Open --> Open: edits or rename by ID
    Open --> Shared: close and unsubscribe
    Shared --> Removed: host deletes
    Open --> Removed: host deletes
    Removed --> [*]
```

The server retains documents until deletion or expiry. History uses full snapshots on tree changes and every 200 events plus incremental updates. Playback constructs detached documents from the closest snapshot. An independent read-only content provider renders the result.

## Failure domains

Persistent dispatch serializes transitions, deferring replies and fan-out until the database operation completes. Adjacent edit frames can share a 3 ms batching window, up to 32 frames and 1 MiB combined. Other actions close the batch. The relay saves each affected room once before sending any replies. Separate rooms do not share a database transaction. The bounded input queue and single writer trade throughput for ordering. A failed write closes sockets and fails health checks. SQLite uses Node's built-in driver. PostgreSQL stores the same MessagePack blob with a parameterized upsert. Optional Redis selects one active process. Standbys wait before binding a port. A session-level advisory lock on the dedicated PostgreSQL connection prevents two cooperating relays from writing the same database at once. Sharding and replicated database failover remain out of scope. See [decisions](docs/decisions/README.md).
