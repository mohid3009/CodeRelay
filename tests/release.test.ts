import { test, expect } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Drafts } from "../packages/client/drafts";
import { exportArchive, importArchive } from "../packages/protocol/archive";
import { encode } from "@msgpack/msgpack";
import * as Y from "yjs";
import { Session, type Peer } from "../apps/server/src/session";
import type { Response } from "../packages/protocol";
import { storage } from "../packages/storage";
test("encrypted recovery persists across reloads, latest checkpoint wins and ack removes it", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-drafts-"));
  const keys = new Map<string, string>();
  const vault = {
    async get(k: string) {
      return keys.get(k);
    },
    async store(k: string, v: string) {
      keys.set(k, v);
    },
    async delete(k: string) {
      keys.delete(k);
    },
  };
  const failure = () => {
    throw Error("draft failed");
  };
  try {
    const journal = new Drafts(root, vault, failure);
    journal.save("A", { text: "first", path: "a.ts", at: 10 });
    journal.save("A", { text: "private changes", path: "a.ts", at: 11 });
    await journal.flush();
    const restored = new Drafts(root, vault, failure);
    const [{ id }] = await restored.list();
    expect(
      (await readFile(join(root, id + ".draft"))).includes("private changes"),
    ).toBe(false);
    expect(await restored.read(id)).toEqual({
      text: "private changes",
      path: "a.ts",
      at: 11,
    });
    journal.save("A", undefined);
    await journal.flush();
    expect(await restored.list()).toHaveLength(0);
    expect(keys.size).toBe(0);
  } finally {
    await rm(root, { recursive: true });
  }
});
test("recordings reopen after end, including preview exports, malformed archives fail closed", () => {
  const s = new Session("Lab", 2, 10);
  const a = s.connect(
    { t: "create", name: "A", title: "Lab", minutes: 10, limit: 2 },
    { send() {}, close() {} },
  );
  s.handle(a, { t: "add", path: "a.ts", dir: false, text: "hello" });
  s.handle(a, { t: "record", value: true });
  const bytes = exportArchive(s.events),
    legacy = encode(s.events, { ignoreUndefined: true });
  s.end();
  const events = importArchive(bytes);
  expect(events).toEqual(importArchive(legacy));
  const d = new Y.Doc();
  Y.applyUpdate(d, events[0].files![0].data);
  expect(d.getText("text").toString()).toBe("hello");
  expect(() => importArchive(encode({ v: 4, t: "history", events }))).toThrow();
  expect(() => importArchive(encode([]))).toThrow();
  expect(() => importArchive(new Uint8Array(17 * 1024 * 1024))).toThrow();
});
test("file grants filter tree, updates, location links and presence through restart", async () => {
  const s = new Session("Lab", 5, 10);
  const sent: Response[] = [],
    guest: Response[] = [];
  const peer = (out: Response[]): Peer => ({
    send: (m) => out.push(m),
    close() {},
  });
  const a = s.connect(
    { t: "create", name: "A", title: "Lab", minutes: 10, limit: 5 },
    peer(sent),
  );
  s.handle(a, { t: "invite", role: "editor" });
  const invite = sent.at(-1);
  if (invite?.t !== "invite") throw Error();
  const b = s.connect({ ...invite, t: "join", name: "B" }, peer(guest));
  const add = {
    t: "privateAdd",
    path: "limited.ts",
    text: "private",
    readers: [],
  } as const;
  s.handle(a, { ...add, readers: [] });
  const [file] = s.state().files,
    id = file.id;
  expect(s.state(b.id).files).toHaveLength(0);
  expect(JSON.stringify(guest)).not.toContain("limited.ts");
  const sync = {
    t: "sync",
    id,
    vector: Y.encodeStateVector(new Y.Doc()),
  } as const;
  expect(() => s.handle(b, sync)).toThrow("unavailable");
  expect(() => s.handle(b, { t: "access", id, readers: null })).toThrow(
    "Host only",
  );
  s.handle(a, sync);
  s.handle(a, {
    t: "chat",
    body: "limited.ts",
    location: { doc: id, line: 0 },
  });
  s.handle(a, {
    t: "presence",
    cursor: { doc: id, a: new Uint8Array(), b: new Uint8Array() },
  });
  expect(guest.at(-1)).toMatchObject({ t: "presence", cursor: null });
  expect(JSON.stringify(guest)).not.toContain("limited.ts");
  s.handle(a, { t: "access", id, readers: [b.id] });
  s.handle(b, sync);
  expect(guest.at(-1)?.t).toBe("sync");
  s.handle(a, { t: "access", id, readers: [] });
  expect(s.subscriptions.get(b.id)?.has(id)).toBe(false);
  expect(() =>
    s.handle(b, { t: "update", id, data: new Uint8Array(), epoch: 0, seq: 2 }),
  ).toThrow("unavailable");
  const store = await storage(":memory:");
  await store.save(s);
  const [copy] = await store.load();
  expect(copy.state(b.id).files).toEqual([]);
  expect(copy.state(a.id).files[0].path).toBe("limited.ts");
  await store.close();
});
