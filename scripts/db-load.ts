import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "../apps/server/src/server";
import { storage } from "../packages/storage";
import { Room, type Binding } from "../packages/client/room";
import type { Response } from "../packages/protocol";
import { service, until } from "./lab";
import { performance } from "node:perf_hooks";

async function run(db: "sqlite" | "postgres", rounds: number) {
  const dir = await mkdtemp(join(tmpdir(), "relay-load-"));
  const pg = db === "postgres" ? await service("postgres") : undefined;
  const url = pg?.url() || join(dir, "load.sqlite");
  const clients: Room[] = [];
  try {
    const store = await storage(url);
    let writes = 0,
      errors = 0,
      disconnects = 0;
    const server = await serve({
      port: 0,
      store: {
        ...store,
        async save(s) {
          writes++;
          await store.save(s);
        },
      },
    });
    const initial = "x".repeat(65536);
    const groups: {
      room: string;
      id: string;
      docs: Binding[];
      expected: string;
    }[] = [];
    try {
      for (let n = 0; n < 2; n++) {
        let invite: Extract<Response, { t: "invite" }> | undefined;
        const members = Array.from(
          { length: 5 },
          () =>
            new Room(
              "ws://127.0.0.1:" + server.port + "/v1",
              (m) => {
                if (m?.t === "invite") invite = m;
                if (m?.t === "error") errors++;
                if (!m) disconnects++;
              },
              () => {
                errors++;
              },
              false,
            ),
        );
        clients.push(...members);
        const [host, ...others] = members;
        host.start({
          t: "create",
          title: "Lab",
          name: "Host",
          limit: 5,
          minutes: 60,
        });
        await until(() => host.online, "host");
        host.send({ t: "add", path: "data.ts", text: initial, dir: false });
        host.send({ t: "invite", role: "editor" });
        await until(() => !!invite, "invite");
        for (const c of others)
          c.start({ ...invite!, t: "join", name: "Writer" });
        await until(() => members.every((c) => c.online), "writers");
        const id = host.state!.files[0].id,
          docs = members.map((c) => c.open(id));
        await until(() => docs.every((d) => d.ready), "initial sync");
        docs.forEach((d) => d.replica.stage().accept());
        groups.push({ room: host.key, id, docs, expected: initial });
      }
      writes = 0;
      const latencies: number[] = [];
      const start = performance.now();
      let peak = 0;
      for (let round = 0; round < rounds; round++) {
        const t = performance.now();
        for (const [g, group] of groups.entries()) {
          for (const [i, d] of group.docs.entries())
            d.replica.edit([{ start: 0, end: 0, text: String(5 * g + i) }]);
        }
        await until(
          () =>
            groups.every((g) =>
              g.docs.every(
                (d) =>
                  d.ack === round + 1 &&
                  d.replica.text.length === initial.length + 5 * (round + 1),
              ),
            ),
          "durable convergence at round " + round,
          20000,
          1,
        );
        for (const [g, group] of groups.entries()) {
          const value = group.docs[0].replica.text.toString();
          if (
            value.slice(5) !== group.expected ||
            value.slice(0, 5).split("").sort().join("") !==
              (g ? "56789" : "01234")
          )
            throw Error("Lost, duplicate or cross-room edit");
          group.expected = value;
          for (const d of group.docs) {
            d.replica.stage().accept();
            if (value !== d.replica.visible.toString()) throw Error("Diverged");
          }
        }
        latencies.push(performance.now() - t);
        peak = Math.max(peak, process.memoryUsage.rss());
        if ((round + 1) % 200 === 0) console.log(db, round + 1, "rounds");
      }
      const seconds = (performance.now() - start) / 1000;
      latencies.sort((a, b) => a - b);
      const at = (p: number) =>
        Number(latencies[Math.ceil(rounds * p) - 1].toFixed(2));
      if (errors || disconnects)
        throw Error("Unexpected errors or disconnects");
      console.log(
        JSON.stringify({
          db,
          rounds,
          edits: 10 * rounds,
          writes,
          seconds: +seconds.toFixed(2),
          editsPerSecond: +((10 * rounds) / seconds).toFixed(1),
          p50: at(0.5),
          p95: at(0.95),
          p99: at(0.99),
          max: at(1),
          peakMiB: +(peak / 1048576).toFixed(1),
          errors,
          disconnects,
        }),
      );
    } finally {
      clients.forEach((c) => c.stop());
      await server.close();
    }
    const disk = await storage(url);
    try {
      const saved = await disk.load();
      if (
        saved.length !== 2 ||
        groups.some(
          (g) =>
            saved
              .find((s) => s.room === g.room)
              ?.files.get(g.id)
              ?.doc.getText("text")
              .toString() !== g.expected,
        )
      )
        throw Error("Reload mismatch");
      console.log(db, "both stored documents verified");
      saved.forEach((s) => s.end());
    } finally {
      await disk.close();
    }
  } finally {
    pg?.close();
    await rm(dir, { recursive: true, force: true });
  }
}
async function main() {
  const rounds = Number(process.env.ROUNDS || 1000);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 20000)
    throw Error("Invalid rounds");
  for (const db of ["sqlite", "postgres"] as const) await run(db, rounds);
}
void main();
