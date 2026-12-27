<p align="center"><img src="apps/extension/resources/icon.png" width="92" alt="CodeRelay connected brackets"></p>

# CodeRelay

**Pair program in VS Code on your own server.** Share selected text files, invite an editor or viewer, and see each other’s cursors while typing. No account required.

[Quick start](#install-and-try-it) · [Self-hosting](docs/deployment/README.md) · [Security](SECURITY.md) · [Benchmarks](docs/performance.md) · [Contributing](CONTRIBUTING.md)

| Host · Dark theme                                                                                            | Guest editor · Light theme                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| [![CodeRelay host with shared files, guest cursor and session controls](docs/session.png)](docs/session.png) | [![CodeRelay guest with host cursor, shared TypeScript and live chat](docs/guest.png)](docs/guest.png) |

These screenshots were captured in real VS Code test windows using sample code. Select either image for a full-size view.

- **Collaborate live.** Yjs merges concurrent edits. Follow a participant across files, discuss snippets and share locations in chat.
- **Control access.** Restrict individual files, change roles and revoke invitations. The host’s original files stay untouched.
- **Recover work.** Reconnect after interruptions, rescue encrypted local drafts or replay an explicitly recorded session.
- **Choose storage.** Run in memory, persist to SQLite or use PostgreSQL with an optional Redis-coordinated standby.

**Release candidate 0.2.0** · MIT licensed. The relay can read shared content. Use a trusted network and export any shared changes you want to keep.

## Install and try it

Use VS Code desktop 1.100 or newer, Node 24.14 or newer and pnpm 11.25.0. Build the local extension from this repository.

```powershell
git clone https://github.com/mohid3009/CodeRelay.git
cd CodeRelay
pnpm install --frozen-lockfile
pnpm package
code --install-extension ./dist/coderelay.vsix
```

Alternatively use Extensions → Install from VSIX in each profile. Reload existing windows. No separate Node installation is needed for the bundled server.

1. In the first window run **CodeRelay: Start Local Server**, then **Start Session**. Choose a name, session title, capacity and lifetime.
2. Open a saved UTF-8 file in a trusted workspace. Run **Share Current File** and approve the preview. Continue in the shared tab. Use **Share Folder** for several files.
3. Choose **Copy Invitation Link** and select editor. In a second window use **Join Session**, paste the link and verify the endpoint. Use separate profiles for distinct recent-session identities. This is a paste link, not a browser deep link.
4. Open the same entry under **Shared Files**. Type at both ends of a line. Try **Undo My Edit**, **Send Selection to Chat** and **Share Location in Chat**. Click the other participant to follow. Click the status bar to stop.
5. The host can use **Manage Permissions**, **Remove Participant**, **Lock Session**, **Revoke Invitations** and **Session Settings**. New invitations invalidate earlier ones. After removal, rotate the link as well.
6. **Start Recording** captures text and activity for host playback. Use **View Session History** to pause, change speed, jump or export. Choose **Export Shared File** and Save As to keep a file. **End Session** ends access for everyone.

## Build from source

If you need pnpm, install it with `npm install --global pnpm@11.25.0`. From the cloned repository, build and start a standalone development server.

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm dev:server
```

The server listens at `ws://127.0.0.1:7331/v1`. Use either that process or the bundled server on that port. A standalone bundled build runs with `node dist/coderelay-server.cjs`. For Docker use `docker compose up --build -d`. See [deployment](docs/deployment/README.md) for network settings, databases, TLS and backups.

Run `code .` and launch **CodeRelay Host** and **CodeRelay Guest** in Run and Debug. For watch mode use `pnpm dev:extension`. The [developer guide](docs/development/README.md) covers tests, troubleshooting and packaging. Run `pnpm typecheck`, `pnpm lint`, `pnpm test:coverage`, `pnpm test:e2e` and `pnpm benchmark`. See [measurements](docs/performance.md) and [verification status](PROGRESS.md).

## How it works

A native TreeView and a FileSystemProvider present session files. A staged Yjs replica handles concurrent local and remote edits, with relative positions for cursor anchoring. A Fastify process with WebSockets arbitrates membership and file operations. It stores sessions in memory by default. SQLite or PostgreSQL can retain restart snapshots. Redis can coordinate a standby. See [architecture](ARCHITECTURE.md), [wire protocol](docs/protocol/README.md) and [design decisions](docs/decisions/README.md).

## Settings

Search VS Code Settings for `coderelay`. Settings have application scope. Credentials go into VS Code SecretStorage.

| Setting under coderelay                        | Default                | Purpose                                                               |
| ---------------------------------------------- | ---------------------- | --------------------------------------------------------------------- |
| displayName                                    | prompt                 | Name seen by others                                                   |
| serverUrl                                      | ws://127.0.0.1:7331/v1 | Relay endpoint                                                        |
| serverMode                                     | local                  | LAN adds plaintext private IPv4 support. Use wss for remote endpoints |
| cursorColor                                    | #3794ff                | Preferred RGB. Server resolves duplicates                             |
| showRemoteCursors, showParticipantNames        | true                   | Selections and labels                                                 |
| showJoinNotifications, enableChatNotifications | true                   | System and chat notices                                               |
| autoReconnect                                  | true                   | Retry with jitter                                                     |
| followMode                                     | untilInput             | Choose manual to keep following                                       |
| maxFileSize                                    | 1048576                | Import byte ceiling                                                   |
| ignorePatterns                                 | empty                  | Additional gitignore patterns                                         |
| enableSessionHistory                           | true                   | Allows explicit recording, initially inactive                         |
| saveDrafts                                     | true                   | Encrypted local recovery checkpoints for unacknowledged changes       |
| logLevel                                       | info                   | off, info or debug                                                    |
| connectionTimeout                              | 10000                  | Connection timeout in milliseconds                                    |

## Before remote use

Configure a dedicated server with TLS, a random CREATE_KEY and restricted network access. Use **CodeRelay: Set Server Creation Key** on hosts after configuring their endpoint. Guests join using an invitation. Upgrade the relay and clients together before relying on file restrictions. Previously downloaded code cannot be recalled. See [deployment and recovery](docs/deployment/README.md).

## Boundaries

- Hosts can choose readers at import or use **Manage File Access** for individual files. Editors can create virtual entries and rename unrestricted files. Only hosts can import through the local picker and delete entries. Empty directories can be created explicitly. Folder imports include the selected folder name.
- Text is LF internally. Current-file imports use the last saved copy. Binary files, links, ignored paths and many secret filenames are excluded. Always review the preview. No automatic disk merge or terminal sharing.
- Native undo can contain remote operations. Prefer the dedicated undo commands. Remote changes can mark tabs dirty. Saving a virtual tab confirms server receipt. It does not write to the original path.
- **Recover Local Drafts** opens encrypted checkpoints of unsent work as separate text. Persistent relays wait for database writes before acknowledgment. **Open Recording Archive** replays trusted .relay exports offline. Ended rooms cannot be reopened.
- Resource limits, preview trade-offs and remaining verification are in [PROGRESS.md](PROGRESS.md). See the [roadmap](ROADMAP.md) and [contribution guide](CONTRIBUTING.md).

## Learn and contribute

Start with [CODEBASE_GUIDE.md](CODEBASE_GUIDE.md), explore the [learning modules](docs/learning/01-project-overview.md), and practice with [PROJECT_DEFENSE.md](PROJECT_DEFENSE.md). This implementation, its tests and its documentation were substantially authored with OpenAI Codex. Independent human review is encouraged. [MIT license](LICENSE).
