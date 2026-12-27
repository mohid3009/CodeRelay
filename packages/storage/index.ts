import { encode, decode } from "@msgpack/msgpack";
import * as Y from "yjs";
import { Session } from "../../apps/server/src/session";
import type { Store } from "../../apps/server/src/server";
function serialize(s: Session) {
  return {
    room: s.room,
    state: s.state(),
    keys: [...s.keys],
    invitation: s.invitation,
    events: s.events,
    historySize: s.historySize,
    docs: [...s.files.values()].map((f) => Y.encodeStateAsUpdate(f.doc)),
  };
}
function restore(data: Uint8Array, max: number) {
  const raw = decode(data) as ReturnType<typeof serialize>;
  const { room, state, keys, invitation, events, historySize, docs } = raw;
  const { limit, title, expires, recording, locked } = state;
  const s = new Session(title, limit, 1, max);
  Object.assign(s, {
    room,
    expires,
    keys: new Map(keys),
    invitation,
    events,
    historySize,
    recording,
    locked,
  });
  for (const m of state.members) s.members.set(m.id, { ...m, online: false });
  state.files.forEach((f, i) => {
    const doc = new Y.Doc();
    doc.getText("text");
    Y.applyUpdate(doc, docs[i]);
    s.files.set(f.id, { ...f, doc, size: docs[i].length });
  });
  return s;
}
export async function storage(url: string, max = 1048576): Promise<Store> {
  const schema =
    "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, data BYTEA NOT NULL)";
  const upsert =
    "INSERT INTO sessions(id,data) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET data=excluded.data";
  const bytes = (s: Session) =>
    Buffer.from(encode(serialize(s), { ignoreUndefined: true }));
  if (/^postgres(ql)?:/.test(url)) {
    const { Client } = await import("pg");
    const pool = new Client({
      connectionString: url,
      connectionTimeoutMillis: 5000,
      query_timeout: 10000,
      statement_timeout: 9000,
    });
    pool.on("error", () => console.error("PostgreSQL writer disconnected"));
    await pool.connect();
    const lock = await pool.query(
      "SELECT pg_try_advisory_lock(1129270853, 1380273217) AS acquired",
    );
    if (!lock.rows[0].acquired) {
      await pool.end();
      throw Error("Another relay holds the database writer lock");
    }
    // Release an abandoned writer lock even across a silent TCP partition.
    await pool.query("SET idle_session_timeout = '30s'");
    await pool.query(schema);
    return {
      async check() {
        await pool.query("SELECT 1");
      },
      async load() {
        return (await pool.query("SELECT data FROM sessions")).rows.map((r) =>
          restore(r.data, max),
        );
      },
      async save(s) {
        await pool.query(upsert, [s.room, bytes(s)]);
      },
      async remove(id) {
        await pool.query("DELETE FROM sessions WHERE id=$1", [id]);
      },
      close: () => pool.end(),
    };
  }
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(url);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000",
  );
  db.exec(schema);
  const write = db.prepare(upsert.replace("$1", "?").replace("$2", "?"));
  return {
    async load() {
      return db
        .prepare("SELECT data FROM sessions")
        .all()
        .map((r) => restore(r.data as Uint8Array, max));
    },
    async save(s) {
      write.run(s.room, bytes(s));
    },
    async remove(id) {
      db.prepare("DELETE FROM sessions WHERE id=?").run(id);
    },
    async close() {
      db.close();
    },
  };
}
