# CodeRelay 0.2.0 — release candidate

The local package is built. Source is prepared for GitHub. No Marketplace release or external deployment was performed. This candidate is ready for controlled evaluation. Production sign-off remains open for the checks below.

## Implementation

The original eight phases produced the strict TypeScript workspace, Fastify and WebSocket relay, Yjs replicas, virtual files, native UI, chat, recording, tests and distribution bundles. The current hardening pass adds the following changes.

- Session creation can require CREATE_KEY. The extension stores its credential by endpoint in SecretStorage. Native TLS accepts TLS_CERT and TLS_KEY together. Invitations remain short lived.
- Hosts can grant access at import using privateAdd or change access with Manage File Access. The relay filters metadata, sync, edits, presence and linked chat by file ID. Removing access invalidates old write epochs. Unlinked chat remains room-wide.
- Persistent dispatch serializes transitions and defers outbound effects until successful database writes. A failed commit closes connections and fails health. PostgreSQL uses one dedicated connection with an advisory writer lock. A watchdog stops a relay that loses Redis renewal.
- Encrypted profile-local checkpoints preserve pending work. Recover Local Drafts opens an independent copy. Open Recording Archive supports current and legacy exports without a live server. The read-only timeline stays separate from the workspace.
- Disjoint remote edits use observed Yjs deltas when the editor version matches. A single replacement remains the race fallback. Theme changes recreate decorations, and participants and messages have accessibility labels.
- The README includes host and guest screenshots from isolated VS Code sessions. The learning guides, protocol, architecture, security notes, deployment guide and workflows reflect the changes.

## Local verification

Windows 10.0.26300, Node 26.13.1, pnpm 11.25.0 and VS Code 1.151.1. Linux checks used Docker Desktop, Node 24 on Debian and VS Code desktop under Xvfb.

- Frozen installation, formatting, strict type checking, lint, build and packaging passed. The runtime audit was clean. Full pnpm audit found two moderate minimatch advisories in the VSIX packager. A scoped override to minimatch 11.0.22 removed them and the full audit, build and test suite passed. This is a registry check and does not constitute a security assessment.
- Vitest passed 18 tests in eight files. The integration-only rerun passed seven tests. The engine suite includes 75 randomized examples. V8 coverage measured 86.76% statements, 82.2% branches, 84.7% functions and 89.86% lines. See vitest.config.mts for scope. Editor UI, Redis coordination and bootstrap are exercised separately.
- TLS testing used a temporary certificate with client verification enabled. Missing and incorrect creation keys were rejected. Database failure testing withheld acknowledgment and returned unhealthy status.
- Two isolated VS Code hosts passed on Windows and Linux. Tests cover concurrent text, selections, membership, offline editing, grants and revocation, viewer restrictions, file changes, chat, follow, recording and cleanup. The guest used high contrast. Linux exercised the isolated X clipboard. The Windows package was installed in a fresh directory outside the repository, its bundle matched the build hash, and both hosts ran that installed bundle.
- The disposable Docker check restored a PostgreSQL archive into a separate database and compared row fingerprints. It verified writer exclusion, resume after restart, fail-closed behavior on Redis outage and resume after restoration.
- [Measurements](docs/performance.md) include a ten-client 10,000-edit stress run in memory and 10,000 edits each on SQLite and PostgreSQL 16. Both stores reloaded exactly with zero client errors or disconnects. Bounded batching reduced snapshot writes to 2,011 per backend. Full text equality was checked after each round.
- Loopback partitions covered lost acknowledgments, two-way isolation, offline demotion, Redis standby takeover and PostgreSQL writer loss. The relay now probes idle database connections and limits how long abandoned PostgreSQL sessions can retain the lock. No false acknowledgment was observed.
- Final artifact is dist/coderelay.vsix. SHA-256 is 149016F2A724165BC91C04D02616434D33540D7B2127C6F0443E9456EB1B82E6. The standalone bundle is dist/coderelay-server.cjs.

## Remaining release checks and boundaries

1. Run the native macOS host tests on macOS hardware. The workflow now includes editor runs on all three platforms.
2. Perform keyboard and screen-reader review with users. Automated high-contrast and label checks do not verify actual spoken output. The two-host harness automates actions behind interactive pickers.
3. Test the intended production proxy, real certificates, LAN and WAN devices, multi-host partitions and sustained production-scale contention. The local tests used one physical machine. Persistent mode serializes complete snapshots, so measure capacity before increasing limits.
4. Arrange an independent security review before internet exposure. Stay on a restricted network during evaluation.
5. Shared source remains a virtual copy. Export explicitly before ending. Native undo can contain workspace edits. Prefer Undo My Edit and Redo My Edit. Recordings remain bounded. An ACL cannot retract existing local copies. Drafts are checkpoints with a brief pre-write loss window and require the original local SecretStorage profile.

## Resume from the repository root

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm test:integration
pnpm test:coverage
pnpm package
pnpm test:e2e
pnpm benchmark
pnpm benchmark:db
pnpm test:partitions
node scripts/docker-check.mjs
docker build -f tests/Dockerfile.linux -t coderelay-linux-check:local .
docker run --init --rm --shm-size=1g coderelay-linux-check:local
```

Use pnpm dev:server and the Run and Debug configurations for manual testing. See [developer notes](docs/development/README.md).
