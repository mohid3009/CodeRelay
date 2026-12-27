import { expect, test } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room } from "../../packages/client/room";
import { serve } from "../../apps/server/src/server";
import { storage } from "../../packages/storage";
import type { Response } from "../../packages/protocol";
import { patch } from "../../packages/sync-engine";
test("offline edits, persistent restart and permission downgrade", async () => {
  const folder = await mkdtemp(join(tmpdir(), "relay-")),
    file = join(folder, "test.sqlite");
  let server = await serve({ port: 0, store: await storage(file) });
  const url = "ws://127.0.0.1:" + server.port + "/v1",
    exports: string[] = [];
  let invite: Extract<Response, { t: "invite" }> | undefined;
  const host = new Room(
    url,
    (m) => {
      if (m?.t === "invite") invite = m;
    },
    () => {},
  );
  const guest = new Room(
    url,
    () => {},
    (_, s) => exports.push(s),
  );
  try {
    host.start({
      t: "create",
      name: "Host",
      title: "Code",
      minutes: 1,
      limit: 5,
    });
    await expect.poll(() => host.online).toBe(true);
    host.send({ t: "add", path: "a.ts", text: "base", dir: false });
    host.send({ t: "invite", role: "editor" });
    await expect.poll(() => !!invite).toBe(true);
    guest.start({ ...invite!, t: "join", name: "Guest" });
    await expect.poll(() => guest.online).toBe(true);
    const id = host.state!.files[0].id,
      a = host.open(id),
      b = guest.open(id);
    await expect.poll(() => a.ready && b.ready).toBe(true);
    for (const d of [a, b]) d.replica.stage().accept();
    await server.close();
    await expect.poll(() => !host.online && !guest.online).toBe(true);
    a.replica.edit([patch("base", "A base")]);
    b.replica.edit([patch("base", "base B")]);
    server = await serve({ port: server.port, store: await storage(file) });
    await expect.poll(() => a.replica.text.toString()).toBe("A base B");
    await expect.poll(() => b.replica.text.toString()).toBe("A base B");
    guest.socket!.ws.terminate();
    await expect.poll(() => !guest.online).toBe(true);
    b.replica.stage().accept();
    b.replica.edit([patch("A base B", "private")]);
    host.send({ t: "role", id: guest.id, role: "viewer" });
    await expect.poll(() => guest.me?.role).toBe("viewer");
    expect(exports).toEqual(["private"]);
    expect(a.replica.text.toString()).toBe("A base B");
  } finally {
    host.stop();
    guest.stop();
    await server.close();
    await rm(folder, { recursive: true });
  }
}, 15000);
