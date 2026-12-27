import { expect, test } from "vitest";
import { Session, type Peer } from "../apps/server/src/session";
import {
  pack,
  request,
  response,
  safePath,
  unpack,
  type Response,
} from "../packages/protocol";
import { endpoint, delay } from "../packages/client";
import { encode } from "@msgpack/msgpack";
import * as Y from "yjs";
function setup() {
  const s = new Session("Lab", 4, 1);
  const messages: Response[] = [];
  const peer: Peer = {
    send: (m) => messages.push(unpack(pack(m), response)),
    close: () => {},
  };
  const a = s.connect(
    { t: "create", limit: 4, minutes: 1, title: "Lab", name: "Ana" },
    peer,
  );
  s.handle(a, { t: "invite", role: "editor" });
  const invite = messages.at(-1);
  if (invite?.t !== "invite") throw Error();
  const join = { ...invite, t: "join" as const, name: "Ben", color: a.color };
  const b = s.connect(join, peer);
  return { s, a, b, peer, join, messages };
}
test("revocation, locks, settings, resume credentials, kick and host boundaries", () => {
  const { s, a, b, peer, join, messages } = setup();
  expect(a.color).not.toBe(b.color);
  const prior = messages.filter((m) => m.t === "welcome").at(-1)!;
  s.handle(a, { t: "lock", value: true });
  expect(() => s.connect(join, peer)).toThrow("locked");
  s.handle(a, { t: "lock", value: false });
  s.handle(a, { t: "settings", limit: 2, minutes: 2 });
  expect(() => s.connect(join, peer)).toThrow("full");
  expect(() => s.handle(a, { t: "settings", limit: 1, minutes: 2 })).toThrow();
  s.handle(a, { t: "revoke" });
  expect(() => s.connect(join, peer)).toThrow("invalid");
  expect(() => s.handle(b, { t: "invite", role: "editor" })).toThrow();
  expect(() => s.handle(a, { t: "kick", id: a.id })).toThrow();
  s.handle(b, { t: "name", name: "B" });
  s.handle(a, { t: "kick", id: b.id });
  expect(() =>
    s.connect({ t: "resume", token: prior.token, room: s.room }, peer),
  ).toThrow("revoked");
  expect(s.state().members).toEqual([a]);
});
test("concurrent rename, delete, nested moves and recording retention", () => {
  const { s, a, b, messages } = setup();
  s.handle(a, { t: "record", value: true });
  s.handle(a, { t: "add", path: "src", dir: true, text: "" });
  s.handle(b, { t: "add", path: "src/a.ts", dir: false, text: "abc" });
  const [folder, file] = s.state().files;
  const rename = {
    t: "rename" as const,
    id: file.id,
    rev: 0,
    path: "src/b.ts",
  };
  s.handle(a, rename);
  expect(() => s.handle(b, { ...rename, path: "c.ts" })).toThrow("changed");
  s.handle(b, { t: "rename", id: folder.id, rev: 0, path: "lib" });
  expect(s.files.get(file.id)?.path).toBe("lib/b.ts");
  expect(() => s.handle(a, { t: "delete", id: folder.id, rev: 1 })).toThrow(
    "empty",
  );
  expect(() => s.handle(b, { t: "delete", id: file.id, rev: 2 })).toThrow();
  s.handle(a, { t: "delete", id: file.id, rev: 2 });
  expect(() => s.handle(b, rename)).toThrow("unavailable");
  s.handle(a, { t: "record", value: false });
  expect(() => s.handle(b, { t: "history" })).toThrow();
  s.handle(a, { t: "history" });
  expect(messages.at(-1)).toMatchObject({
    t: "history",
    events: expect.arrayContaining([
      expect.objectContaining({ what: "rename lib" }),
    ]),
  });
  s.handle(a, { t: "erase" });
  expect(s.events).toEqual([]);
  s.handle(b, { t: "leave" });
  expect(s.members.has(b.id)).toBe(false);
});
test("server rejects viewer updates even with a valid subscription and epoch", () => {
  const { s, a, b, messages } = setup();
  s.handle(a, { t: "add", path: "code", dir: false, text: "" });
  const [{ id }] = s.state().files;
  const doc = new Y.Doc();
  const cursor = { doc: id, a: new Uint8Array(), b: new Uint8Array() };
  expect(() => s.handle(b, { t: "presence", cursor })).toThrow();
  s.handle(b, { t: "sync", id, vector: Y.encodeStateVector(doc) });
  s.handle(b, { t: "presence", cursor });
  expect(messages.at(-1)).toMatchObject({ t: "presence", id: b.id });
  s.handle(b, { t: "chat", body: "hey", location: { doc: id, line: 1 } });
  expect(messages.at(-1)).toMatchObject({ name: b.name, color: b.color });
  s.handle(b, { t: "presence", cursor: null });
  doc.getText("text").insert(0, "abc");
  const q = {
    t: "update" as const,
    id,
    seq: 1,
    epoch: 0,
    data: Y.encodeStateAsUpdate(doc),
  };
  s.handle(a, { t: "role", role: "viewer", id: b.id });
  expect(() => s.handle(b, { ...q, epoch: 1 })).toThrow("denied");
  expect(s.files.get(id)?.doc.getText("text").toString()).toBe("");
  s.handle(a, { t: "role", role: "editor", id: b.id });
  expect(() => s.handle(b, q)).toThrow("denied");
  s.handle(b, { ...q, epoch: 2 });
  s.handle(b, { ...q, epoch: 2 });
  expect(s.files.get(id)?.doc.getText("text").toString()).toBe("abc");
  doc.getMap("bad").set("secret", true);
  expect(() =>
    s.handle(b, { ...q, epoch: 2, data: Y.encodeStateAsUpdate(doc) }),
  ).toThrow("Invalid");
});
test("path, protocol and transport policy", () => {
  for (const p of [
    "..",
    "/a",
    "foo/../test",
    "a\\b",
    "a/.Git/config",
    ".env.local",
    "build/a",
    "id_rsa",
    "x.pem",
    "CON",
    "./file",
    "x//y",
    "A:foo",
    "dist/a",
    "node_modules/x",
  ])
    expect(safePath(p), p).toBe(false);
  expect(safePath("src/日本語.ts")).toBe(true);
  expect(() => unpack(encode({ v: 2, t: "leave" }), request)).toThrow();
  expect(() =>
    unpack(encode({ v: 1, t: "role", role: "host" }), request),
  ).toThrow();
  expect(() =>
    unpack(encode({ v: 1, t: "create", name: "<img>" }), request),
  ).toThrow();
  for (const u of [
    "ws://example.com/v1",
    "ws://192.168.0.1/v1",
    "wss://x/v1?token=1",
    "wss://u:p@host/v1",
    "https://host/v1",
  ])
    expect(() => endpoint(u)).toThrow();
  for (const u of [
    "ws://127.0.0.1:7331/v1",
    "ws://192.168.1.1/v1",
    "ws://10.2.1.2/v1",
    "wss://example.com/v1",
  ])
    expect(endpoint(u, true)).toBe(u);
  expect(delay(100)).toBeLessThanOrEqual(37500);
});
