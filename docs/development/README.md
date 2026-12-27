# Developing and verifying

Install with pnpm install --frozen-lockfile. Workspace dependencies and scripts live at the root. pnpm dev and pnpm dev:server run the relay via tsx. pnpm dev:extension watches both bundles. pnpm build rebuilds both. pnpm format runs Prettier. Check pnpm typecheck, pnpm lint, pnpm test, pnpm test:integration, pnpm test:coverage, pnpm benchmark and pnpm package.

## Two independent windows

Open this folder in VS Code. Launch CodeRelay Host and CodeRelay Guest from Run and Debug. Their profiles live under .vscode-test. Start one loopback server, create a session, import a saved file, and join from the second window. Type at the same position, change selections and compare contents. Use **Undo My Edit**. Demote the guest, disconnect and resume with Recent Sessions. Share a second file and follow a switch. Exchange snippets, record, type again and inspect the timeline. End as host and verify disconnection.

Run `pnpm test:e2e` with @vscode/test-electron. Set VSCODE_PATH to an executable to avoid a fallback download. Two isolated profiles use a real relay, temporary invitation file and test-only interface for dialog actions. The test checks editor text and creation of decoration types. Appearance, permission dialogs and accessibility require human inspection.

To verify the package independently, install it into a clean user-data directory and extensions directory with VS Code CLI. Set RELAY_EXTENSION to the absolute installed extension folder and run `node scripts/e2e.mjs`. The server bundle must already be built. Inspect VSIX contents with a ZIP viewer. No repository source or node_modules are needed on the installed client.

## Troubleshooting

- Connection refused often means the server stopped or the invitation references another person's loopback. Use **Run Diagnostics** and **Open Logs**.
- A rejected invitation may be over 15 minutes old, superseded, locked or full. A disconnected identity counts toward capacity. Use **Recent Sessions** or ask the host to remove stale identities.
- For read-only files check membership and the URI. Export before closing if uncertain about acknowledgments. Edit the shared copy.
- A failed health check with optional databases warrants checking credentials and container health. Keep environment files private.

## Later publication

The preview omits a Marketplace publisher. VS Code supplies a fallback identity. Create your own publisher through the [VS Code publishing guide](https://code.visualstudio.com/api/working-with-extensions/publishing-extension), add the exact publisher and a real repository URL to apps/extension/package.json, review licenses and rerun isolated installation. The manual release workflow only prepares artifacts.

## Release checks

The TLS integration case uses OpenSSL to generate a one-day test certificate under a temporary directory. Set OPENSSL to the executable path if it is unavailable on PATH or Windows Git is installed outside Program Files. No trust store changes are needed.

For Linux desktop checks on a Windows development machine run the final two Docker commands in [PROGRESS.md](../../PROGRESS.md). Use --init so Xvfb receives startup signals. The container uses its own clipboard and synthetic session text. The image downloads VS Code and builds the source locally. The Linux test image is separate from the production relay image.

On macOS use the application executable as VSCODE_PATH or let the test runner download the editor. Run the same type, lint, test and packaging scripts before starting the two-host test. In each OS verify keyboard navigation, high-contrast labels and screen-reader announcements of participant roles, unread messages and changes of status. Confirm that a guest cannot see a host-only import or open its URI, and that changing a grant while offline produces a separate recovery copy.

After ending a recorded session try Open Recording Archive from a disconnected profile. Restrict archive files like source code. Exercise destructive draft deletion only with synthetic files. Rehearse failure of the production proxy and database in a staging environment before rollout.
