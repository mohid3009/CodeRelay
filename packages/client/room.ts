import { randomUUID } from "node:crypto";
import type { Drafts } from "./drafts";
import { connect, delay } from "./index";
import type { Request, Response, State, Cursor } from "../protocol";
import { Replica, readStep } from "../sync-engine";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
export class Binding {
  replica: Replica;
  private draftId = randomUUID();
  private checkpoint?: NodeJS.Timeout;
  backup() {
    clearTimeout(this.checkpoint);
    this.checkpoint = undefined;
    if (!this.room.drafts) return;
    const path =
      this.room.state?.files.find((f) => f.id === this.id)?.path || this.id;
    this.room.drafts.save(
      this.draftId,
      this.seq > this.ack
        ? { path, text: this.replica.text.toString(), at: Date.now() }
        : undefined,
    );
  }
  seq = 0;
  ack = 0;
  ready = false;
  pending: Uint8Array[] = [];
  timer?: NodeJS.Timeout;
  constructor(
    public id: string,
    public epoch: number,
    private room: Room,
  ) {
    this.replica = new Replica((data) => {
      this.seq++;
      if (this.room.drafts)
        this.checkpoint ??= setTimeout(
          () => this.backup(),
          this.room.online ? 100 : 25,
        );
      if (!this.ready || !this.room.online) return;
      this.pending.push(data);
      this.timer ??= setTimeout(() => this.flush(), 15);
    });
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pending.length && this.ready && this.room.online)
      this.send(Y.mergeUpdates(this.pending));
    this.pending = [];
  }
  send(data: Uint8Array) {
    this.room.send({
      t: "update",
      id: this.id,
      data,
      seq: this.seq,
      epoch: this.epoch,
    });
  }
  sync() {
    this.ready = false;
    this.pending = [];
    this.room.send({
      t: "sync",
      id: this.id,
      vector: Y.encodeStateVector(this.replica.doc),
    });
  }
  destroy() {
    clearTimeout(this.timer);
    this.backup();
    this.replica.destroy();
  }
}
export class Room {
  state?: State;
  id = "";
  key = "";
  status = "Connecting";
  online = false;
  docs = new Map<string, Binding>();
  cursors = new Map<string, Cursor>();
  awareness = new Awareness(new Y.Doc());
  socket?: ReturnType<typeof connect>;
  private retry?: NodeJS.Timeout;
  private attempts = 0;
  private resume?: Extract<Request, { t: "resume" }>;
  private stopped = false;
  constructor(
    public url: string,
    private changed: (m?: Response) => void,
    private recover: (path: string, text: string) => void,
    private auto = true,
    private timeout = 10000,
    public drafts?: Drafts,
  ) {
    this.awareness.on("update", () => {
      if (this.online)
        this.send({
          t: "presence",
          cursor: this.awareness.getLocalState()?.cursor ?? null,
        });
    });
  }
  get me() {
    return this.state?.members.find((m) => m.id === this.id);
  }
  get editable() {
    return !!this.me && this.me.role !== "viewer" && !this.stopped;
  }
  send(m: Request) {
    return !!(this.online && this.socket?.send(m));
  }
  start(hello: Request) {
    clearTimeout(this.retry);
    const c = connect(
      this.url,
      hello,
      (m) => {
        if (c === this.socket) this.receive(m);
      },
      () => {
        if (c !== this.socket || this.stopped) return;
        this.online = false;
        this.cursors.clear();
        for (const d of this.docs.values()) d.ready = false;
        this.status = "Offline";
        if (this.auto && this.resume) {
          this.status = "Reconnecting";
          this.retry = setTimeout(
            () => this.start(this.resume!),
            delay(this.attempts++),
          );
        }
        this.changed();
      },
      this.timeout,
    );
    this.socket = c;
  }
  open(id: string) {
    let d = this.docs.get(id);
    if (!d) {
      if (!this.online || !this.me) throw Error("Offline");
      d = new Binding(id, this.me.epoch, this);
      this.docs.set(id, d);
      d.sync();
    }
    return d;
  }
  release(id: string) {
    const d = this.docs.get(id);
    if (d && d.seq === d.ack) {
      this.send({ t: "unsubscribe", id });
      this.drop(d);
    }
  }
  private drop(d: Binding) {
    if (d.seq > d.ack)
      this.recover(
        this.state?.files.find((f) => f.id === d.id)?.path || d.id,
        d.replica.text.toString(),
      );
    d.destroy();
    this.docs.delete(d.id);
  }
  private receive(m: Response) {
    switch (m.t) {
      case "welcome":
        this.id = m.id;
        this.key = m.room;
        this.resume = { t: "resume", room: m.room, token: m.token };
        break;
      case "state": {
        const me = m.members.find((u) => u.id === this.id);
        if (!me) return this.stop("Access revoked");
        const reload: string[] = [];
        for (const d of this.docs.values()) {
          if (!m.files.some((f) => f.id === d.id)) this.drop(d);
          else if (d.epoch !== me.epoch) {
            this.drop(d);
            reload.push(d.id);
          }
        }
        this.state = m;
        for (const id of this.cursors.keys())
          if (
            !m.members.find((u) => u.id === id)?.online ||
            !m.files.some((f) => f.id === this.cursors.get(id)?.doc)
          )
            this.cursors.delete(id);
        if (!this.online) {
          this.online = true;
          this.status = "Connected";
          this.attempts = 0;
          for (const d of this.docs.values()) d.sync();
        }
        for (const id of reload) this.open(id);
        break;
      }
      case "sync": {
        const d = this.docs.get(m.id);
        if (!d) break;
        d.replica.remote(readStep(m.data));
        d.ready = true;
        if (d.seq > d.ack && this.editable)
          d.send(Y.encodeStateAsUpdate(d.replica.doc, m.vector));
        break;
      }
      case "ack": {
        const d = this.docs.get(m.id);
        if (d) {
          d.ack = Math.max(d.ack, m.seq);
          if (d.seq === d.ack) d.backup();
        }
        break;
      }
      case "update":
        this.docs.get(m.id)?.replica.remote(m.data);
        break;
      case "presence":
        if (m.cursor) this.cursors.set(m.id, m.cursor);
        else this.cursors.delete(m.id);
        break;
      case "error":
        if (m.fatal) {
          this.stop(m.body);
          return;
        }
        if (m.id) {
          const d = this.docs.get(m.id);
          if (d) {
            this.drop(d);
            if (this.state?.files.some((f) => f.id === m.id)) this.open(m.id);
          }
        }
    }
    this.changed(m);
  }
  stop(status = "Session ended") {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.retry);
    this.online = false;
    this.status = status;
    this.socket?.close();
    for (const d of this.docs.values()) this.drop(d);
    this.cursors.clear();
    this.awareness.doc.destroy();
    this.state = undefined;
    this.changed();
  }
}
