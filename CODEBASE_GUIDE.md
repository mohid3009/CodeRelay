# Codebase guide

Start in packages/protocol/index.ts and compare the discriminants with Session.handle. Read Replica and its property tests next. Follow Room.receive into Editors.render. Finish with storage and the two-host harness. The VS Code manifest lists the public surface. Server startup lives in apps/server/src/index.ts. Build and verification scripts are under scripts.

## Learning path

1. [Following one shared edit](docs/learning/01-project-overview.md)
2. [Making message handling predictable](docs/learning/02-typescript-architecture.md)
3. [Connecting native UI to state](docs/learning/03-vscode-extension-api.md)
4. [Reading the transport](docs/learning/04-websockets.md)
5. [Choosing where order matters](docs/learning/05-distributed-systems.md)
6. [Understanding the replicated text](docs/learning/06-crdt-and-yjs.md)
7. [Keeping editor positions meaningful](docs/learning/07-concurrent-editing.md)
8. [Following moving text](docs/learning/08-cursor-synchronization.md)
9. [Building an isolated file tree](docs/learning/09-virtual-filesystem.md)
10. [Separating identity and authority](docs/learning/10-authentication-and-permissions.md)
11. [Recovering after a network interruption](docs/learning/11-offline-synchronization.md)
12. [Choosing the right test boundary](docs/learning/12-testing-strategies.md)
13. [Measuring the critical path](docs/learning/13-performance-optimization.md)
14. [Running a service that can restart](docs/learning/14-deployment.md)
15. [Making changes reviewable](docs/learning/15-open-source-maintenance.md)

## Make a change safely

For a new command, update the manifest and run dispatcher, then add a two-host check. For a protocol operation, change both schemas as needed, add an authorization test, implement the server branch and only then expose it to clients. For a sync change, reproduce it in the engine tests before debugging VS Code. Use [PROJECT_DEFENSE.md](PROJECT_DEFENSE.md) to review the design.
