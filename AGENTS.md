# Working on CodeRelay

Use Node 24 LTS or newer and pnpm 11.25.0 at the root. Read PROGRESS.md and preserve local changes. Keep server authorization independent of VS Code command visibility. Extend both protocol schemas alongside tests. Never log credentials, invitations, messages or document text. Use isolated profiles for editor tests.

Run pnpm typecheck, pnpm lint, pnpm test:coverage and pnpm package. Run pnpm test:e2e after editor changes. Record verified platforms and remaining gaps in PROGRESS.md. Publishing requires a maintainer's explicit approval.
