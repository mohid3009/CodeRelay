import { Room } from "../packages/client/room";
import { serve } from "../apps/server/src/server";
import type { Response } from "../packages/protocol";
import { cpus, release } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
async function until(check: () => boolean) {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > 15000) throw Error("Timeout");
    await wait(1);
  }
}
async function main() {
  const server = await serve({ port: 0 });
  let invite: Extract<Response, { t: "invite" }> | undefined,
    bytes = 0;
  const clients = Array.from(
    { length: 10 },
    () =>
      new Room(
        "ws://127.0.0.1:" + server.port + "/v1",
        (m) => {
          if (m?.t === "invite") invite = m;
        },
        () => {},
      ),
  );
  try {
    const [host, ...guests] = clients;
    host.start({
      t: "create",
      name: "Host",
      title: "Bench",
      limit: 10,
      minutes: 10,
    });
    await until(() => host.online);
    const rounds = Number(process.env.ROUNDS || 30);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 50000)
      throw Error("Invalid round count");
    const size = Math.min(
      Number(process.env.SIZE || 65536),
      1048576 - rounds * 10 - 1,
    );
    host.send({
      t: "add",
      path: "bench.txt",
      text: "x".repeat(size),
      dir: false,
    });
    host.send({ t: "invite", role: "editor" });
    await until(() => !!invite);
    for (const c of guests) c.start({ ...invite!, t: "join", name: "Dev" });
    await until(() => clients.every((c) => c.online));
    const id = host.state!.files[0].id;
    for (const c of clients)
      c.socket!.ws.on("message", (b) => {
        if (Buffer.isBuffer(b)) bytes += b.length;
      });
    const start = performance.now(),
      docs = clients.map((c) => c.open(id));
    await until(() => docs.every((d) => d.ready));
    for (const d of docs) d.replica.stage().accept();
    const initial = performance.now() - start;
    bytes = 0;
    const times: number[] = [];
    for (let n = 0; n < rounds; n++) {
      const t = performance.now();
      for (const [i, d] of docs.entries())
        d.replica.edit([{ start: 0, end: 0, text: String(i) }]);
      await until(() =>
        docs.every((d) => d.replica.text.length === size + (n + 1) * 10),
      );
      for (const d of docs) d.replica.stage().accept();
      if (new Set(docs.map((d) => d.replica.visible.toString())).size !== 1)
        throw Error("Diverged");
      times.push(performance.now() - t);
    }
    const bandwidth = bytes,
      at = performance.now();
    guests[0].socket!.ws.terminate();
    await until(() => !guests[0].online);
    docs[0].replica.edit([{ start: 1, end: 1, text: "!" }]);
    await until(
      () =>
        guests[0].online &&
        docs[1].replica.text.length === size + rounds * 10 + 1,
    );
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify(
        {
          platform: process.platform,
          release: release(),
          cpu: cpus()[0].model,
          node: process.version,
          size,
          clients: 10,
          rounds,
          initialMs: initial,
          p50Ms: times[Math.ceil(rounds * 0.5) - 1],
          p95Ms: times[Math.ceil(rounds * 0.95) - 1],
          receivedBytes: bandwidth,
          rssMiB: process.memoryUsage().rss / 1048576,
          reconnectMs: performance.now() - at,
        },
        null,
        2,
      ),
    );
  } finally {
    clients.forEach((c) => c.stop());
    await server.close();
  }
}
void main();
