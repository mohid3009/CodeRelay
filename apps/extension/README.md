# CodeRelay

Pair program in VS Code with shared virtual files. No account is required. The server can read session contents.

## Start a pair

1. Run **CodeRelay: Start Local Server** on one machine, or configure a self-hosted endpoint with **CodeRelay: Configure Server**.
2. Run **CodeRelay: Start Session**. Choose your name, session title, capacity and duration.
3. Open a saved UTF-8 file. Run **CodeRelay: Share Current File** and review the selection. Edit the copy in the CodeRelay sidebar. The original stays on disk.
4. Run **CodeRelay: Copy Invitation Link**, select editor or viewer, and privately send the link. It lasts 15 minutes. Making another link revokes it.
5. In another window run **CodeRelay: Join Session**, paste the link and check the endpoint. A loopback address works only on the same computer.
6. Open **Shared Files**. Use **Undo My Edit** and **Redo My Edit** for local undo. Use **Export Shared File**, then Save As to keep a local copy.

## Working together

Click a participant to follow them. Stop via the status bar. Use **Send Chat Message**, **Send Selection to Chat** and **Share Location in Chat**. The host can change permissions, remove members, revoke invitations and lock entry. Offline identities count toward capacity. **Recent Sessions** resumes an existing identity using VS Code secret storage.

Recording is off initially. **Start Recording** captures source text, file changes and participant events. The host can view, export and delete this history before ending the room. Server persistence can retain data independently. Chat is temporary.

Use **Manage File Access** to restrict a file or grant it to additional members. Select the audience at import to avoid disclosing it even briefly. Existing copies cannot be recalled. **Open Recording Archive** reads trusted exports without a connection. Exports contain plaintext source.

## Networking and privacy

Use **Set Server Creation Key** for protected endpoints. Clear it by submitting an empty value. Pending edits are checkpointed locally with encryption by default. Turn off coderelay.saveDrafts before connecting to disable future checkpoints. Open or delete older drafts with **Recover Local Drafts**.

The bundled server binds to loopback. On a trusted private network use **Start LAN Server**, configure the host's private IPv4 URL such as `ws://192.168.1.20:7331/v1`, and set server mode to LAN on both machines. LAN traffic is plaintext. Remote servers require `wss://`. Do not expose the bundled server to the internet. Review every import and treat guest code as untrusted. No terminals or debugger sessions are shared.

Check **Run Diagnostics** and **Open Logs** when a connection fails. Keep the host window running. Export work before ending a session. Use **Recover Local Drafts** after a window crash. Unsaved changes can be lost between checkpoints. Default limit is 1 MiB per text file including edits. This release candidate has no independent security audit.
