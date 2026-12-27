# Running a relay

## Local and LAN

Copy dist/coderelay-server.cjs to a machine with current Node 24 LTS. Run `node coderelay-server.cjs` there. Check http://127.0.0.1:7331/health. Default binding is loopback. **Start Local Server** instead runs an in-memory process in the extension host.

For a trusted LAN set HOST to 0.0.0.0 before starting Node or choose **Start LAN Server**. Restrict inbound TCP 7331 to intended peers. On both clients select LAN mode and use the server's private IPv4 URL, for example ws://192.168.1.12:7331/v1. Start the session on this endpoint before copying invitations. Plaintext exposes credentials to observers. This setup does not traverse NAT. Prefer TLS or a private VPN.

## Configuration

Use shell variables or `node --env-file=.env dist/coderelay-server.cjs`. Copy .env.example and set only necessary values. HOST and PORT control binding. MAX_ROOMS, MAX_CONNECTIONS and MAX_BYTES set ceilings. Memory sessions vanish on exit. Set DATABASE_URL to an absolute SQLite file path for persistence. Restrict access to the service identity. A PostgreSQL URL selects pg. Use a dedicated database and TLS across hosts. The service creates the sessions table.

## Admission and transport

For remote use set CREATE_KEY to a random secret of 32–256 characters in the private server environment. Use **CodeRelay: Set Server Creation Key** after configuring the exact WSS endpoint. The extension keeps this value in SecretStorage per endpoint. Submit an empty value to remove it. Only hosts creating rooms need the key. Guests authenticate with invitations. Rotating the key requires a server restart and does not invalidate existing sessions. Keep credentials off command lines and out of version control.

As an alternative to TLS termination at Caddy, the standalone Node process accepts TLS_CERT and TLS_KEY paths to a PEM certificate chain and matching private key. Set both, restrict key permissions and restart after certificate renewal. Health checks then use HTTPS. The default Compose health check assumes HTTP on its private interface and TLS at the proxy.

## Containers

Use Compose v2 with optional dependency support. `docker compose up --build -d` publishes loopback and uses a SQLite volume. `docker compose ps` shows health. Use `docker compose down` to preserve volumes.

Use PostgreSQL 14 or newer. The relay probes idle connections every two seconds and sets a 30-second idle session timeout so an abandoned writer lock can expire. Allow for this delay during failover. SQLite uses WAL with full synchronization.

For PostgreSQL set POSTGRES_PASSWORD to a strong unique value in a private .env. Set DATABASE_URL to postgresql://relay:URL_ENCODED_PASSWORD@postgres:5432/relay with the actual encoded value. Start with `docker compose --profile postgres up --build -d`. For Redis set REDIS_URL to redis://redis:6379 and include both `--profile postgres --profile redis`. Keep Redis on an isolated network.

Configure standby processes with the same PostgreSQL database and dedicated Redis. Only the process with a writer lease opens its port. Renewal runs every four seconds with a fifteen-second TTL. Route clients to a healthy listener. Treat this as experimental. Partitions and long process stalls need operator supervision. The smoke command `node scripts/docker-check.mjs` uses a disposable Compose project, loopback port 38731 and removes its volumes.

## Linux VPS and TLS

Run the Node bundle under an unprivileged service account with a private environment file. Configure systemd to use /usr/bin/node /opt/coderelay/coderelay-server.cjs and restart on failure. Keep Node on loopback behind Caddy. Point DNS to the VPS, restrict administrative access and expose only ports required for HTTPS and certificate management. Replace the domain in [Caddyfile](Caddyfile), validate proxy configuration and verify certificate issuance. Set the client URL to wss://your-domain/v1. Check HTTPS /health and a two-client join. Restrict access at the network edge and protect room creation with CREATE_KEY. Without that setting, reachable clients can create rooms.

## Backups and updates

Use SQLite online backup or stop the process before copying the database and journal files. Use PostgreSQL's custom archive format for backups. Restrict and encrypt backups and test restoration on an isolated instance. Backups contain source and credential digests. Recording deletion cannot erase old backups.

Before upgrading ask users to export important changes. Lock entry, stop gracefully, back up data and retain the previous bundle. Install the tested replacement, check health and verify resume with disposable data. Recreate Compose containers with the original profiles. Roll back the binary and compatible database together if the format changes. There is no automated migration framework. The Docker check restores a custom archive to an isolated database and compares the restored contents, then tests resume and a Redis outage. PostgreSQL holds a session-level writer lock on a dedicated connection. Use direct or session-pooled connections only. Do not share the database with legacy writers. Database errors stop traffic instead of acknowledging a write that might be lost.
