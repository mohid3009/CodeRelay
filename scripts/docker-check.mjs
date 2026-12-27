import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { encode, decode } from "@msgpack/msgpack";
import WebSocket from "ws";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { strict as assert } from "node:assert";
const project = "relay-check-" + randomBytes(5).toString("hex");
const password = randomBytes(24).toString("hex");
function compose(...args) {
  return execFileSync(
    "docker",
    [
      "compose",
      "-p",
      project,
      "--profile",
      "postgres",
      "--profile",
      "redis",
      ...args,
    ],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...process.env,
        BIND_ADDRESS: "127.0.0.1",
        PORT: "38731",
        POSTGRES_PASSWORD: password,
        CREATE_KEY: "",
        DATABASE_URL: "postgresql://relay:" + password + "@postgres:5432/relay",
        REDIS_URL: "redis://redis:6379",
      },
    },
  ).trim();
}
try {
  compose("up", "--build", "-d", "--wait", "--wait-timeout", "90");
  const ws = new WebSocket("ws://127.0.0.1:38731/v1");
  await once(ws, "open");
  ws.send(
    encode({
      v: 1,
      t: "create",
      name: "A",
      title: "Test",
      minutes: 10,
      limit: 3,
    }),
  );
  const welcome = decode((await once(ws, "message"))[0]);
  assert.equal(welcome.t, "welcome");
  ws.close();
  await wait(1500);
  assert.equal(
    compose(
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "relay",
      "-Atc",
      "select count(*) from sessions;",
    ),
    "1",
  );
  assert.equal(
    compose("exec", "-T", "redis", "redis-cli", "exists", "coderelay:writer"),
    "1",
  );
  // Restore the snapshot into a separate database on the disposable PostgreSQL service.
  const pg = (...args) => compose("exec", "-T", "postgres", ...args);
  pg("pg_dump", "-U", "relay", "-Fc", "-f", "/tmp/relay.backup", "relay");
  pg("createdb", "-U", "relay", "verification");
  pg(
    "pg_restore",
    "-U",
    "relay",
    "-d",
    "verification",
    "--exit-on-error",
    "/tmp/relay.backup",
  );
  const fingerprint = (db) =>
    pg(
      "psql",
      "-U",
      "relay",
      "-d",
      db,
      "-Atc",
      "select id,octet_length(data),encode(sha256(data),'hex') from sessions",
    );
  assert.equal(fingerprint("verification"), fingerprint("relay"));
  assert.equal(
    pg(
      "psql",
      "-U",
      "relay",
      "-Atc",
      "select pg_try_advisory_lock(1129270853,1380273217)",
    ),
    "f",
  );
  console.log("Backup restoration and exclusive writer lock verified");
  // Restart the disposable writer, then recover the same identity from PostgreSQL.
  compose("stop", "relay");
  compose("up", "-d", "--wait", "--wait-timeout", "90", "relay");
  async function resume() {
    const client = new WebSocket("ws://127.0.0.1:38731/v1");
    await once(client, "open");
    client.send(
      encode({ v: 1, t: "resume", room: welcome.room, token: welcome.token }),
    );
    const reply = decode((await once(client, "message"))[0]);
    assert.equal(reply.id, welcome.id);
    client.close();
  }
  await resume();
  console.log("PostgreSQL restoration and Redis lease verified");
  // Remove the network dependency for this isolated stack and check fail-closed behavior.
  compose("stop", "redis");
  await wait(13000);
  const accepting = await fetch("http://127.0.0.1:38731/health", {
    signal: AbortSignal.timeout(2000),
  }).then(
    (r) => r.ok,
    () => false,
  );
  assert.equal(accepting, false);
  compose("up", "-d", "--wait", "--wait-timeout", "90", "redis");
  compose("up", "-d", "--wait", "--wait-timeout", "90", "relay");
  await resume();
  console.log("Redis outage shutdown and recovery verified");
} finally {
  compose("down", "-v", "--rmi", "local");
}
