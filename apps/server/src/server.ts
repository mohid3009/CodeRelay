import { createHash, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { WebSocketServer } from "ws";
import {
  MB,
  unpack,
  request,
  pack,
  type Member,
  type Response,
  type Request,
} from "../../../packages/protocol";
import { Session, fail } from "./session";
export interface Store {
  check?(): Promise<void>;
  load(): Promise<Session[]>;
  save(s: Session): Promise<void>;
  remove(room: string): Promise<void>;
  close(): Promise<void>;
}
export async function serve({
  host = "127.0.0.1",
  port = 7331,
  maxConnections = 128,
  maxRooms = 32,
  maxBytes = MB,
  store,
  logger = false,
  accessKey,
  tls,
  onFailure,
}: {
  host?: string;
  port?: number;
  maxConnections?: number;
  maxRooms?: number;
  maxBytes?: number;
  store?: Store;
  logger?: boolean;
  accessKey?: string;
  tls?: { cert: Buffer; key: Buffer };
  onFailure?: () => void;
} = {}) {
  const app = Fastify({
    ...(tls ? { https: tls } : {}),
    logger,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
  });
  const rooms = new Map<string, Session>();
  for (const s of (await store?.load()) || []) {
    if (s.expires <= Date.now()) {
      s.end("Session expired");
      await store?.remove(s.room);
    } else rooms.set(s.room, s);
  }
  const dirty = new Set<Session>();
  const digest = (value: string) => createHash("sha256").update(value).digest();
  let failed = false,
    closing = false,
    queuedBytes = 0,
    queuedFrames = 0;
  let chain = Promise.resolve();
  let effects: (() => void)[] | undefined;
  const emit = (effect: () => void) => {
    if (effects) effects.push(effect);
    else effect();
  };
  // Only adjacent document updates share a commit. Membership, access, tree
  // and lifecycle changes always close the batch, preserving wire order.
  type Batch = { actions: Array<() => void>; size: number };
  let collecting: Batch | undefined;
  function seal() {
    collecting = undefined;
  }
  // Serialize persisted mutations. Nothing from an uncommitted transition
  // (including authorization changes and invitations) may leave the relay.
  function dispatch(
    action: () => void,
    size = 0,
    update = false,
    probe = false,
  ) {
    if (failed || closing) return;
    if (!store) {
      action();
      dirty.clear();
      return;
    }
    queuedBytes += size;
    queuedFrames++;
    if (
      update &&
      collecting &&
      collecting.actions.length < 32 &&
      collecting.size + size <= MB
    ) {
      collecting.actions.push(action);
      collecting.size += size;
      return;
    }
    const batch: Batch = { actions: [action], size };
    collecting = update ? batch : undefined;
    const ready = update
      ? new Promise<void>((done) =>
          setTimeout(() => {
            if (collecting === batch) seal();
            done();
          }, 3),
        )
      : undefined;
    chain = chain
      .then(async () => {
        if (ready) await ready;
        queuedBytes -= batch.size;
        queuedFrames -= batch.actions.length;
        if (failed) return;
        if (probe) await store.check?.();
        effects = [];
        for (const apply of batch.actions) apply();
        const out = effects;
        effects = undefined;
        for (const s of dirty) {
          if (s.expires) await store.save(s);
          else await store.remove(s.room);
        }
        dirty.clear();
        for (const write of out) write();
      })
      .catch(() => {
        effects = undefined;
        failed = true;
        app.log.error(
          "Persistent transition failed. Relay unavailable until restart.",
        );
        for (const socket of wss.clients) socket.terminate();
        onFailure?.();
      });
  }
  app.get("/health", async (_, reply) =>
    failed ? reply.code(503).send({ ok: false }) : { ok: true },
  );
  const wss = new WebSocketServer({
    server: app.server,
    path: "/v1",
    maxPayload: 4 * MB,
    perMessageDeflate: false,
    verifyClient: ({ origin }: { origin?: string }) => !origin,
  });
  wss.on("connection", (ws) => {
    if (failed || closing || wss.clients.size > maxConnections)
      return ws.close(1013);
    let room: Session | undefined,
      user: Member | undefined,
      alive = true,
      credits = 300,
      last = Date.now();
    const auth = setTimeout(() => ws.terminate(), 10000);
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 15000);
    ws.on("pong", () => (alive = true));
    const peer = {
      send(m: Response) {
        if (ws.bufferedAmount > 16 * MB) return ws.terminate();
        emit(() => {
          if (ws.readyState === 1) ws.send(pack(m));
        });
      },
      close() {
        emit(() => ws.close());
      },
    };
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearTimeout(auth);
      clearInterval(heartbeat);
      dispatch(() => {
        if (room && user && room.peers.get(user.id) === peer) {
          room.disconnect(user);
          dirty.add(room);
        }
      });
    });
    ws.on("message", (data, binary) => {
      if (
        !binary ||
        !Buffer.isBuffer(data) ||
        queuedFrames >= 512 ||
        queuedBytes + data.byteLength > 16 * MB
      )
        return ws.terminate();
      let parsed: Request | undefined;
      try {
        parsed = unpack(data, request);
      } catch {
        /* Report invalid frames in transport order. */
      }
      dispatch(
        () => {
          if (!user && ws.readyState !== 1) return;
          let q: Request | undefined;
          try {
            const now = Date.now();
            credits =
              Math.min(300, credits + (now - last) / 10) -
              Math.ceil(Math.max(1, data.byteLength) / 65536);
            last = now;
            if (credits < 0 || !binary || !Buffer.isBuffer(data))
              return ws.close(1008);
            if (!parsed) fail("Invalid message");
            q = parsed;
            if (!room || !user) {
              if (q.t !== "create" && q.t !== "join" && q.t !== "resume")
                return ws.close(1008);
              if (q.t === "create") {
                if (
                  accessKey &&
                  !timingSafeEqual(digest(accessKey), digest(q.accessKey || ""))
                )
                  fail("Session creation key required");
                if (rooms.size >= maxRooms) fail("Server full");
                room = new Session(q.title, q.limit, q.minutes, maxBytes);
                rooms.set(room.room, room);
              } else room = rooms.get(q.room) || fail("Session ended");
              if (room.expires <= now) fail("Session expired");
              user = room.connect(q, peer);
              clearTimeout(auth);
            } else {
              if (room.peers.get(user.id) !== peer || room.expires <= now)
                return ws.close(1008);
              room.handle(user, q);
              if (!room.expires) rooms.delete(room.room);
            }
            if (
              !["sync", "unsubscribe", "presence", "chat", "history"].includes(
                q.t,
              )
            )
              dirty.add(room);
          } catch (e) {
            const body =
              q &&
              e instanceof Error &&
              e.message.length < 80 &&
              !e.message.includes("0x")
                ? e.message
                : "Invalid message";
            peer.send({
              t: "error",
              body,
              fatal: !user,
              id: q && (q.t === "update" || q.t === "sync") ? q.id : undefined,
            });
            if (!user) emit(() => ws.close(1008));
          }
        },
        data.byteLength,
        parsed?.t === "update",
      );
    });
  });
  const probe = store?.check
    ? setInterval(() => {
        if (!queuedFrames) dispatch(() => {}, 0, false, true);
      }, 2000)
    : undefined;
  const timer = setInterval(
    () =>
      dispatch(() => {
        for (const s of rooms.values())
          if (s.expires <= Date.now()) {
            s.end("Session expired");
            rooms.delete(s.room);
            dirty.add(s);
          }
      }),
    500,
  );
  try {
    await app.listen({ port, host });
  } catch (e) {
    clearInterval(timer);
    clearInterval(probe);
    throw e;
  }
  const address = app.server.address();
  return {
    app,
    rooms,
    port: typeof address === "object" && address ? address.port : port,
    async close() {
      closing = true;
      clearInterval(timer);
      clearInterval(probe);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await app.close();
      await chain;
      await store?.close();
      for (const s of rooms.values()) s.end();
      rooms.clear();
    },
  };
}
