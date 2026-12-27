import { expect, test } from "vitest";
import WebSocket from "ws";
import { once } from "node:events";
import { serve } from "../../apps/server/src/server";
import { Room } from "../../packages/client/room";
test("malformed frames, expiration and healthy shutdown", async () => {
  const server = await serve({ port: 0 });
  const url = "ws://127.0.0.1:" + server.port + "/v1";
  const r = new Room(
    url,
    () => {},
    () => {},
  );
  try {
    expect((await server.app.inject("/health")).json()).toEqual({ ok: true });
    for (const frame of ["bad", Buffer.from([255]), Buffer.alloc(4194305)]) {
      const ws = new WebSocket(url);
      await once(ws, "open");
      ws.send(frame);
      await once(ws, "close");
    }
    r.start({ t: "create", title: "A", name: "A", minutes: 1, limit: 1 });
    await expect.poll(() => r.online).toBe(true);
    server.rooms.get(r.key)!.expires = Date.now() - 1;
    await expect.poll(() => r.status).toBe("Session expired");
    expect(server.rooms.size).toBe(0);
  } finally {
    r.stop();
    await server.close();
  }
});
