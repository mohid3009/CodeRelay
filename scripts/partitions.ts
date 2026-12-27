import { strict as assert } from "node:assert";
import { createServer, connect, type Socket } from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { Room } from "../packages/client/room";
import type { Response } from "../packages/protocol";
import { service, until } from "./lab";

// Local, disposable, byte-transparent links. Drop data while leaving both TCP
// endpoints open to exercise silent loss rather than a graceful disconnect.
async function link(port: number) {
  const sockets = new Set<Socket>();
  const policy = { up: true, down: true };
  const server = createServer((client) => {
    const upstream = connect(port, "127.0.0.1");
    for (const [from, to, dir] of [
      [client, upstream, "up"],
      [upstream, client, "down"],
    ] as const) {
      sockets.add(from);
      from.on("error", () => from.destroy());
      from.on("close", () => {
        sockets.delete(from);
        if (policy[dir]) to.destroy();
      });
      from.on("data", (chunk) => {
        if (policy[dir] && !to.destroyed && !to.write(chunk)) from.pause();
      });
      to.on("drain", () => from.resume());
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  const reset = () => {
    for (const s of sockets) s.destroy();
  };
  return {
    port: address.port,
    policy,
    reset,
    close() {
      reset();
      server.close();
    },
  };
}
async function available() {
  const listener = await link(1);
  listener.close();
  return listener.port;
}
type Invite = Extract<Response, { t: "invite" }>;
async function main() {
  const cleanup: Array<() => void> = [];
  const processes: ChildProcess[] = [];
  const manage = <T extends { close: () => void }>(v: T) => {
    cleanup.unshift(() => v.close());
    return v;
  };
  try {
    const pg = manage(await service("postgres")),
      redis = manage(await service("redis"));
    const redisLink = manage(await link(redis.port)),
      dbLink = manage(await link(pg.port));
    const health = (port: number) =>
      fetch("http://127.0.0.1:" + port + "/health", {
        signal: AbortSignal.timeout(650),
      }).then(
        (r) => r.ok,
        () => false,
      );
    async function boot(database: number, lease: number) {
      const port = await available();
      const proc = spawn(process.execPath, ["apps/server/dist/index.cjs"], {
        windowsHide: true,
        stdio: "ignore",
        env: {
          ...process.env,
          HOST: "127.0.0.1",
          PORT: String(port),
          DATABASE_URL: pg.url(database),
          REDIS_URL: redis.url(lease),
          TLS_KEY: undefined,
          TLS_CERT: undefined,
          CREATE_KEY: undefined,
        },
      });
      processes.push(proc);
      return { port, proc };
    }
    const first = await boot(pg.port, redisLink.port);
    await until(() => health(first.port), "primary", 15000, 150);
    const second = await boot(dbLink.port, redis.port);
    const guestLink = manage(await link(first.port));
    let invitation: Invite | undefined;
    let credential: Extract<Response, { t: "welcome" }> | undefined;
    const rescue: string[] = [];
    function client(port: number, host = false) {
      const c = new Room(
        "ws://127.0.0.1:" + port + "/v1",
        (m) => {
          if (host && m?.t === "welcome") credential = m;
          if (m?.t === "invite") invitation = m;
        },
        (_, text) => rescue.push(text),
      );
      cleanup.unshift(() => c.stop());
      return c;
    }
    const a = client(first.port, true),
      b = client(guestLink.port);
    a.start({
      t: "create",
      name: "Owner",
      title: "Lab",
      minutes: 10,
      limit: 3,
    });
    await until(() => a.online, "owner");
    a.send({ t: "add", path: "sample", text: "base", dir: false });
    a.send({ t: "invite", role: "editor" });
    await until(() => !!invitation, "invite");
    b.start({ ...invitation!, t: "join", name: "Guest" });
    await until(() => b.online, "join");
    const id = a.state!.files[0].id,
      ad = a.open(id),
      bd = b.open(id);
    await until(() => ad.ready && bd.ready, "sync");
    ad.replica.stage().accept();
    bd.replica.stage().accept();
    guestLink.policy.down = false;
    bd.replica.edit([{ start: 0, end: 0, text: "G" }]);
    await until(() => ad.replica.text.toString() === "Gbase", "one-way write");
    assert.equal(bd.ack, 0);
    guestLink.policy.up = false;
    ad.replica.stage().accept();
    ad.replica.edit([{ start: 5, end: 5, text: "H" }]);
    bd.replica.edit([{ start: 0, end: 0, text: "X" }]);
    await until(() => ad.ack === 1, "owner commit");
    await sleep(200);
    assert.equal(ad.replica.text.toString(), "GbaseH");
    const started = performance.now();
    await until(() => !b.online, "watchdog", 48000, 50);
    guestLink.policy.up = guestLink.policy.down = true;
    guestLink.reset();
    await until(
      () =>
        b.online &&
        bd.ready &&
        bd.ack === 2 &&
        ad.replica.text.toString() === "XGbaseH",
      "merge",
    );
    assert.equal(bd.replica.text.toString(), "XGbaseH");
    console.log(
      "Lost acknowledgment and two-way partition healed without duplicates in ms",
      Math.round(performance.now() - started),
    );
    guestLink.policy.up = false;
    bd.replica.stage().accept();
    bd.replica.edit([{ start: 0, end: 0, text: "private" }]);
    await sleep(80);
    a.send({ t: "role", id: b.id, role: "viewer" });
    await until(() => b.me?.role === "viewer", "revocation");
    assert.equal(rescue.length, 1);
    assert.equal(ad.replica.text.toString(), "XGbaseH");
    guestLink.policy.up = true;
    b.stop();
    assert.equal(await health(second.port), false);
    redisLink.policy.up = redisLink.policy.down = false;
    const cut = performance.now();
    await until(
      () => first.proc.exitCode !== null,
      "old writer exit",
      16000,
      100,
    );
    assert.equal(first.proc.exitCode, 1);
    const stopped = performance.now();
    await until(() => health(second.port), "standby takeover", 20000, 150);
    console.log(
      "Redis partition: writer stopped and standby ready in ms",
      Math.round(stopped - cut),
      Math.round(performance.now() - cut),
    );
    a.stop();
    const resume = {
      t: "resume" as const,
      room: credential!.room,
      token: credential!.token,
    };
    async function recover(port: number) {
      const c = client(port);
      c.start(resume);
      await until(() => c.online, "resume");
      assert.equal(c.id, credential!.id);
      const doc = c.open(id);
      await until(() => doc.ready, "restore");
      assert.equal(doc.replica.text.toString(), "XGbaseH");
      doc.replica.stage().accept();
      return { c, doc };
    }
    const { c, doc } = await recover(second.port);
    dbLink.policy.up = dbLink.policy.down = false;
    const lost = performance.now();
    doc.replica.edit([{ start: 0, end: 0, text: "pending" }]);
    await until(
      () => second.proc.exitCode !== null,
      "database timeout",
      17000,
      100,
    );
    assert.equal(second.proc.exitCode, 1);
    assert.equal(doc.ack, 0);
    c.stop();
    assert.equal(rescue.length, 2);
    console.log(
      "PostgreSQL partition: no false ack, shutdown ms",
      Math.round(performance.now() - lost),
    );
    // Keep the abandoned PostgreSQL channel half-open. Its advisory lock must
    // expire server-side before a new process can safely acquire it.
    await sleep(22000);
    const third = await boot(pg.port, redis.port);
    await until(() => health(third.port), "database recovery", 20000, 150);
    await recover(third.port);
    console.log("Stored text and identity verified after both partitions");
  } finally {
    for (const child of processes)
      if (child.exitCode === null) {
        child.kill();
        await once(child, "exit").catch(() => {});
      }
    for (const finish of cleanup) finish();
  }
}
void main();
