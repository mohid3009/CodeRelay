# Security and threat model

## Reporting

Use private vulnerability reporting on the repository host if enabled. Otherwise request a private contact from the maintainer without public exploit details. Include affected version, operating system, trust assumptions and a minimal sanitized reproduction. There is no published security audit or guaranteed response time.

## Assets and trust boundaries

Source, keystrokes, names, cursor positions, recordings and bearer credentials cross the relay boundary. The operator and database administrator can read source. TLS protects remote transport only. There is no end-to-end encryption. Use a trusted relay and protected storage. No telemetry is implemented.

| Threat                  | Control                                                                                                     | Residual risk                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Link theft              | 32 random bytes, 15 minute lifetime, one current invitation, explicit lock/revoke                           | A copied link grants entry until invalidated. Keep links out of screenshots and ticket systems                                                                      |
| Session takeover        | Separate random resume token hashed on the server, SecretStorage on clients, one active socket per identity | An attacker with a valid token can replace that connection. Rotate access by removing the member                                                                    |
| Forged identity or role | Connection-bound member, host checks, editor epoch, server-stamped presence and chat                        | Names can coincide. Inspect the ID prefix before changing roles                                                                                                     |
| File escape             | Virtual namespace, path validation, local lstat and realpath checks, explicit preview, UTF-8 decoding       | Never import from a directory actively modified by an untrusted local process. Files can change between checks. Ignore patterns cannot detect all secrets           |
| Malicious edits         | Viewer rejection, subscription checks, candidate document validation and byte ceilings                      | An editor can erase shared text, submit misleading code or consume CPU. Keep separate backups and inspect exports                                                   |
| Flood or malformed data | Binary size limits, Zod, token bucket, WebSocket origin rejection, heartbeat and backpressure               | Yjs decoding and serialization share the event loop. No formal resource isolation or built-in organization identity service                                         |
| Unsafe execution        | Native text, no webview scripting, no automatic workspace trust, application-scoped settings                | Other installed extensions and tools may react to text. Use an isolated profile and review before executing anything                                                |
| Data retention          | Memory mode, explicit recording, deletion command, session expiry                                           | Persistent snapshots include current source even without playback recording. Database journals, snapshots, exported files and recipient copies can survive deletion |

Use a firewall or private network, a TLS reverse proxy for remote connections and an external access policy for multi-tenant environments. Unless CREATE_KEY is set, anyone reaching the socket can create rooms until limits are reached. A configured key controls creation only. Use a unique random value over TLS and rotate on suspected disclosure. Do not put persistent secrets in URLs, logs, settings, git history or issue reports. The PostgreSQL and Redis connection strings are process secrets. Restrict them to server configuration.

A membership downgrade prevents subsequent accepted edits. Edits accepted before the change stay in history. Revoking an invitation leaves existing members connected. Removing a member does not invalidate a separately known invite. Lock, revoke and remove together when needed. For architectural context see [OWASP WebSocket Security](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).

## Recovery and file visibility

Host-only uploads must start with a restricted audience. Changing a grant later cannot recall text that was already delivered. A write epoch change may rescue unrelated pending edits in the same session. Ordinary chat and explicit snippets are room-wide. Location messages are filtered to readers. The operator and host can read all files and recordings.

By default an unacknowledged binding schedules a checkpoint after 100 ms online or 25 ms offline. Files are encrypted with AES-256-GCM, a random per-draft key in VS Code SecretStorage and a fresh nonce per write. Losing the profile or a crash before a successful checkpoint can lose work. On acknowledgment the extension deletes the checkpoint and its key. Rescued drafts remain available until removed through Recover Local Drafts. Disabling coderelay.saveDrafts takes effect on the next connection. Exported recordings and recovered editor copies are ordinary readable content. Only open trusted archives.

Persistent mode defers outbound effects until storage completes. Its input queue rejects new frames at 512 queued frames or 16 MiB. The token bucket charges at least one credit per frame and another for each subsequent 64 KiB block. Database errors fail closed. Use current server and client versions together.
