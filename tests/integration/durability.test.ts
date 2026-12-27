import { test, expect } from "vitest";
import { serve } from "../../apps/server/src/server";
import { Room } from "../../packages/client/room";
import { setTimeout as wait } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import WebSocket from "ws";
import { pack, unpack, response } from "../../packages/protocol";
const create = {
  t: "create",
  name: "Host",
  title: "Lab",
  limit: 2,
  minutes: 5,
} as const;
test("persistent server withholds acknowledgments during commit and becomes unhealthy on storage failure", async () => {
  let release!: () => void;
  const block = new Promise<void>((done) => (release = done));
  let waiting = false,
    fail = false;
  const server = await serve({
    port: 0,
    store: {
      async load() {
        return [];
      },
      async save(s) {
        if (fail) throw Error("test");
        if ([...s.files.values()][0]?.doc.getText("text").length) {
          waiting = true;
          await block;
        }
      },
      async remove() {},
      async close() {},
    },
  });
  const r = new Room(
    "ws://127.0.0.1:" + server.port + "/v1",
    () => {},
    () => {},
    false,
  );
  try {
    r.start(create);
    await expect.poll(() => r.online).toBe(true);
    r.send({ t: "add", path: "a", text: "", dir: false });
    await expect.poll(() => r.state?.files.length).toBe(1);
    const b = r.open(r.state!.files[0].id);
    await expect.poll(() => b.ready).toBe(true);
    b.replica.edit([{ start: 0, end: 0, text: "hello" }]);
    await expect.poll(() => waiting).toBe(true);
    await wait(50);
    expect(b.ack).toBe(0);
    release();
    await expect.poll(() => b.ack).toBe(1);
    fail = true;
    b.replica.edit([{ start: 0, end: 0, text: "x" }]);
    await expect.poll(() => !r.online).toBe(true);
    expect(b.ack).toBe(1);
    expect((await server.app.inject("/health")).statusCode).toBe(503);
  } finally {
    release();
    r.stop();
    await server.close();
  }
});
test("TLS socket validates the server certificate and creation key", async () => {
  const dir = await mkdtemp(join(tmpdir(), "relay-tls-"));
  const openssl =
    process.env.OPENSSL ||
    (process.platform === "win32"
      ? join(
          process.env.ProgramFiles || "C:/Program Files",
          "Git",
          "usr",
          "bin",
          "openssl.exe",
        )
      : "openssl");
  const accessKey = "test-only-" + "x".repeat(32);
  try {
    execFileSync(
      openssl,
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        "key.pem",
        "-out",
        "cert.pem",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
      ],
      { cwd: dir, stdio: "pipe", windowsHide: true },
    );
    const cert = await readFile(join(dir, "cert.pem"));
    const server = await serve({
      port: 0,
      accessKey,
      tls: { cert, key: await readFile(join(dir, "key.pem")) },
    });
    try {
      for (const key of [undefined, "a".repeat(32), accessKey]) {
        const socket = new WebSocket("wss://127.0.0.1:" + server.port + "/v1", {
          ca: cert,
        });
        await once(socket, "open");
        socket.send(pack({ ...create, accessKey: key }));
        const [data] = await once(socket, "message");
        const reply = unpack(data, response);
        expect(reply.t).toBe(key === accessKey ? "welcome" : "error");
        socket.close();
      }
      expect(server.rooms.size).toBe(1);
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});
test("idle loss of the PostgreSQL writer fails health without waiting for an edit", async () => {
  let failures = 0;
  const server = await serve({
    port: 0,
    onFailure() {
      failures++;
    },
    store: {
      async load() {
        return [];
      },
      async save() {},
      async close() {},
      async remove() {},
      async check() {
        throw Error("link down");
      },
    },
  });
  try {
    expect((await server.app.inject("/health")).statusCode).toBe(200);
    await expect.poll(() => failures, { timeout: 5000 }).toBe(1);
    expect((await server.app.inject("/health")).statusCode).toBe(503);
  } finally {
    await server.close();
  }
}, 8000);

test("adjacent edits wait for commit and a metadata operation separates subsequent commits", async () => {
  const saved: string[] = [];
  let release!: () => void;
  const block = new Promise<void>((done) => (release = done));
  const server = await serve({
    port: 0,
    store: {
      async load() {
        return [];
      },
      async close() {},
      async remove() {},
      async save(s) {
        const file = [...s.files.values()][0];
        if (!file) return;
        saved.push(file.doc.getText("text").toString() + "-" + s.locked);
        if (saved.length === 2) await block;
      },
    },
  });
  const r = new Room(
    "ws://127.0.0.1:" + server.port + "/v1",
    () => {},
    () => {},
    false,
  );
  try {
    r.start(create);
    await expect.poll(() => r.online).toBe(true);
    r.send({ t: "add", path: "a", dir: false, text: "" });
    await expect.poll(() => r.state?.files.length).toBe(1);
    const b = r.open(r.state!.files[0].id);
    await expect.poll(() => b.ready).toBe(true);
    for (const c of ["A", "B", "C"]) {
      if (c === "C") r.send({ t: "lock", value: true });
      b.replica.edit([{ start: 0, end: 0, text: c }]);
      b.flush();
    }
    await expect.poll(() => saved.length).toBe(2);
    expect(b.ack).toBe(0);
    release();
    await expect.poll(() => b.ack).toBe(3);
    expect(saved.slice(-3)).toEqual(["BA-false", "BA-true", "CBA-true"]);
    expect(r.state?.locked).toBe(true);
  } finally {
    release();
    r.stop();
    await server.close();
  }
});
