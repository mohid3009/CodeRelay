import { randomBytes, createHash } from "node:crypto";
import type {
  Member,
  Request,
  State,
  Response,
  HistoryEvent,
  Cursor,
  FileInfo,
} from "../../../packages/protocol";
import { MB, safePath } from "../../../packages/protocol";
import { step2 } from "../../../packages/sync-engine";
import * as Y from "yjs";
export const random = (length = 16) => randomBytes(length).toString("hex");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export type Peer = { send: (m: Response) => void; close: () => void };
type Entry = FileInfo & { doc: Y.Doc; size: number; shadow?: Y.Doc };
export function fail(body: string): never {
  throw new Error(body);
}
export class Session {
  room = random();
  members = new Map<string, Member>();
  keys = new Map<string, string>();
  peers = new Map<string, Peer>();
  cursors = new Map<string, Cursor>();
  files = new Map<string, Entry>();
  invitation?: { hash: string; until: number; role: "editor" | "viewer" };
  locked = false;
  expires: number;
  events: HistoryEvent[] = [];
  recording = false;
  historySize = 0;
  subscriptions = new Map<string, Set<string>>();
  constructor(
    public title: string,
    public limit: number,
    minutes: number,
    public maxBytes = MB,
  ) {
    this.expires = Date.now() + minutes * 60000;
  }
  canRead(member: string, file: string) {
    const f = this.files.get(file);
    return (
      !!f &&
      (this.members.get(member)?.role === "host" ||
        !f.readers ||
        f.readers.includes(member))
    );
  }
  state(member?: string): State {
    return {
      t: "state",
      title: this.title,
      limit: this.limit,
      expires: this.expires,
      locked: this.locked,
      recording: this.recording,
      members: [...this.members.values()],
      files: [...this.files.values()]
        .filter((f) => !member || this.canRead(member, f.id))
        .map(({ id, path, dir, rev, readers }) => ({
          readers:
            !member || this.members.get(member)?.role === "host"
              ? readers
              : undefined,
          id,
          path,
          dir,
          rev,
        })),
    };
  }
  broadcast(m: Response, except?: string) {
    for (const [id, p] of this.peers) {
      if (id === except) continue;
      if (m.t === "state") p.send(this.state(id));
      else if (
        m.t === "presence" &&
        m.cursor &&
        !this.canRead(id, m.cursor.doc)
      )
        p.send({ ...m, cursor: null });
      else if (
        m.t === "chat" &&
        m.location &&
        !this.canRead(id, m.location.doc)
      )
        continue;
      else p.send(m);
    }
  }
  notice(m: Member, body: string) {
    this.broadcast({
      t: "chat",
      body,
      name: m.name,
      color: m.color,
      system: true,
      at: Date.now(),
    });
    this.log(m, body);
  }
  connect(
    q: Extract<Request, { t: "create" | "join" | "resume" }>,
    peer: Peer,
  ) {
    let token: string, m: Member;
    if (q.t === "resume") {
      token = q.token;
      const id = this.keys.get(digest(token));
      m = (id && this.members.get(id)) || fail("Access revoked");
      const prior = this.peers.get(m.id);
      prior?.send({
        t: "error",
        fatal: true,
        body: "Session resumed in another window",
      });
      prior?.close();
      this.cursors.delete(m.id);
    } else {
      const role =
        q.t === "create" && !this.members.size
          ? "host"
          : q.t === "join" &&
              !this.locked &&
              this.invitation &&
              this.invitation.until > Date.now() &&
              this.invitation.hash === digest(q.token)
            ? this.invitation.role
            : fail("Invitation invalid, expired or locked");
      if (this.members.size >= this.limit) fail("Session full");
      token = random(32);
      let color = q.color || "#3794ff";
      while (
        [...this.members.values()].some(
          (u) => u.color.toLowerCase() === color.toLowerCase(),
        )
      )
        color = "#" + random(3);
      m = { id: random(), role, name: q.name, color, epoch: 0, online: true };
      this.keys.set(digest(token), m.id);
      this.members.set(m.id, m);
    }
    m.online = true;
    this.peers.set(m.id, peer);
    this.subscriptions.set(m.id, new Set());
    peer.send({ t: "welcome", id: m.id, room: this.room, token });
    this.broadcast(this.state());
    for (const [id, cursor] of this.cursors)
      if (this.canRead(m.id, cursor.doc))
        peer.send({ t: "presence", id, cursor });
    this.notice(m, "joined");
    return m;
  }
  disconnect(m: Member, remove = false) {
    m.online = false;
    this.peers.delete(m.id);
    this.subscriptions.delete(m.id);
    this.cursors.delete(m.id);
    if (remove) {
      this.members.delete(m.id);
      for (const f of this.files.values())
        if (f.readers) f.readers = f.readers.filter((id) => id !== m.id);
      for (const [k, v] of this.keys) if (v === m.id) this.keys.delete(k);
    }
    this.broadcast(this.state());
    this.notice(m, remove ? "left" : "disconnected");
  }
  end(reason = "Session ended") {
    this.expires = 0;
    for (const p of this.peers.values()) {
      p.send({ t: "error", body: reason, fatal: true });
      p.close();
    }
    this.peers.clear();
    for (const f of this.files.values()) {
      f.doc.destroy();
      f.shadow?.destroy();
    }
    this.files.clear();
    this.events = [];
  }
  log(m: Member, what: string, tree = false, id?: string, data?: Uint8Array) {
    if (!this.recording) return;
    const files =
      tree || this.events.length % 200 === 0
        ? [...this.files.values()].map(({ id, path, dir, rev, doc }) => ({
            id,
            path,
            dir,
            rev,
            data: Y.encodeStateAsUpdate(doc),
          }))
        : undefined;
    const e = {
      by: m.name,
      what,
      at: Date.now(),
      files,
      id,
      data: files ? undefined : data,
    };
    this.historySize +=
      512 +
      (data?.length || 0) +
      (files?.reduce((n, f) => n + f.data.length + 2048, 0) || 0);
    if (this.historySize > 10 * MB || this.events.length >= 20000) {
      this.recording = false;
      this.broadcast(this.state());
      this.broadcast({
        t: "error",
        fatal: false,
        body: "Recording capacity reached",
      });
      return;
    }
    this.events.push(e);
  }
  handle(m: Member, q: Request) {
    const p = this.peers.get(m.id) || fail("Disconnected");
    const host = m.role === "host";
    if (q.t === "leave") {
      if (host) return this.end();
      this.disconnect(m, true);
      return p.close();
    }
    if (q.t === "name") {
      m.name = q.name;
      return this.broadcast(this.state());
    }
    if (q.t === "chat") {
      if (q.location && !this.canRead(m.id, q.location.doc))
        fail("Unknown file");
      return this.broadcast({
        t: "chat",
        body: q.body,
        name: m.name,
        color: m.color,
        at: Date.now(),
        location: q.location,
        system: false,
      });
    }
    if (q.t === "presence") {
      if (q.cursor && !this.subscriptions.get(m.id)?.has(q.cursor.doc))
        fail("Unknown document");
      if (q.cursor) this.cursors.set(m.id, q.cursor);
      else this.cursors.delete(m.id);
      return this.broadcast(
        { t: "presence", id: m.id, cursor: q.cursor },
        m.id,
      );
    }
    if (q.t === "unsubscribe") {
      this.subscriptions.get(m.id)?.delete(q.id);
      return;
    }
    if (q.t === "sync" || q.t === "update") {
      const f = this.files.get(q.id) || fail("File unavailable");
      if (!this.canRead(m.id, q.id)) fail("File unavailable");
      if (f.dir) fail("Directory");
      const sub = this.subscriptions.get(m.id)!;
      if (q.t === "sync") {
        sub.add(f.id);
        return p.send({
          t: "sync",
          id: f.id,
          data: step2(f.doc, q.vector),
          vector: Y.encodeStateVector(f.doc),
        });
      }
      if (m.role === "viewer" || m.epoch !== q.epoch || !sub.has(f.id))
        fail("Edit permission denied");
      this.update(f, q.data);
      for (const [id, s] of this.subscriptions)
        if (id !== m.id && s.has(f.id))
          this.peers.get(id)?.send({ t: "update", id: f.id, data: q.data });
      this.log(m, "edited " + f.path, false, f.id, q.data);
      return p.send({ t: "ack", seq: q.seq, id: f.id });
    }
    if (q.t === "privateAdd") {
      if (!host || q.readers.some((id) => !this.members.has(id)))
        fail("Invalid file access");
      this.tree(
        { t: "add", path: q.path, dir: false, text: q.text },
        q.readers,
      );
      this.log(m, "Added restricted " + q.path, true);
      return this.broadcast(this.state());
    }
    if (q.t === "add" || q.t === "rename" || q.t === "delete") {
      if (!host && (m.role === "viewer" || q.t === "delete"))
        fail("Permission denied");
      if (!host && q.t === "rename") {
        const f = this.files.get(q.id);
        if (!f || !this.canRead(m.id, q.id)) fail("File unavailable");
        if (
          f.readers ||
          [...this.files.values()].some(
            (c) => c.readers && c.path.startsWith(f.path + "/"),
          )
        )
          fail("Host only");
      }
      this.tree(q);
      this.log(m, q.t + " " + ("path" in q ? q.path : q.id), true);
    } else {
      if (!host) fail("Host only");
      switch (q.t) {
        case "access": {
          const f = this.files.get(q.id) || fail("File unavailable");
          if (f.dir || q.readers?.some((id) => !this.members.has(id)))
            fail("Invalid file access");
          for (const member of this.members.values()) {
            if (
              member.role !== "host" &&
              this.canRead(member.id, f.id) &&
              q.readers &&
              !q.readers.includes(member.id)
            )
              member.epoch++;
          }
          f.readers = q.readers ? [...new Set(q.readers)] : undefined;
          f.rev++;
          for (const [id, sub] of this.subscriptions) {
            if (!this.canRead(id, q.id)) {
              sub.delete(q.id);
              if (this.cursors.get(id)?.doc === q.id) this.cursors.delete(id);
            }
          }
          for (const [id, p] of this.peers)
            for (const u of this.members.keys()) {
              const c = this.cursors.get(u);
              if (!c || c.doc === q.id)
                p.send({
                  t: "presence",
                  id: u,
                  cursor: c && this.canRead(id, c.doc) ? c : null,
                });
            }
          this.log(m, "Changed access to " + f.path, true);
          break;
        }
        case "invite": {
          const token = random(32);
          this.invitation = {
            hash: digest(token),
            role: q.role,
            until: Date.now() + 900000,
          };
          return p.send({ t: "invite", room: this.room, token });
        }
        case "revoke":
          this.invitation = undefined;
          break;
        case "end":
          return this.end();
        case "lock":
          this.locked = q.value;
          break;
        case "settings":
          if (q.limit < this.members.size) fail("Remove members first");
          this.limit = q.limit;
          this.expires = Date.now() + q.minutes * 60000;
          break;
        case "kick":
        case "role": {
          const u = this.members.get(q.id) || fail("Unknown member");
          if (u.role === "host") fail("Cannot change host");
          if (q.t === "kick") {
            const old = this.peers.get(q.id);
            old?.send({ t: "error", body: "Access revoked", fatal: true });
            this.disconnect(u, true);
            old?.close();
            return;
          }
          u.role = q.role;
          u.epoch++;
          this.notice(u, "is now " + q.role);
          break;
        }
        case "record":
          this.recording = q.value;
          this.notice(m, q.value ? "started recording" : "stopped recording");
          if (q.value && this.events.length > 1) this.log(m, "snapshot", true);
          break;
        case "history":
          return p.send({ t: "history", events: this.events });
        case "erase":
          this.events = [];
          this.historySize = 0;
          this.recording = false;
          break;
        default:
          fail("Unexpected message");
      }
    }
    this.broadcast(this.state());
  }
  private update(f: Entry, data: Uint8Array) {
    const shadow = f.shadow || new Y.Doc();
    try {
      const text = shadow.getText("text");
      if (!f.shadow) Y.applyUpdate(shadow, Y.encodeStateAsUpdate(f.doc));
      Y.applyUpdate(shadow, data);
      if (
        shadow.store.pendingDs ||
        shadow.store.pendingStructs ||
        shadow.share.size !== 1 ||
        text.length > this.maxBytes ||
        Buffer.byteLength(text.toString()) > this.maxBytes ||
        text
          .toDelta()
          .some(
            (d: { insert: unknown; attributes?: unknown }) =>
              typeof d.insert !== "string" || d.attributes,
          ) ||
        /[\r\0]/.test(text.toString())
      )
        fail("Invalid text update");
      const size = Y.encodeStateAsUpdate(shadow).length;
      if (size > 2800000) fail("Document history full");
      this.capacity(size - f.size);
      Y.applyUpdate(f.doc, data);
      f.size = size;
      f.shadow = shadow;
    } catch (e) {
      f.shadow = undefined;
      shadow.destroy();
      throw e;
    }
  }
  private capacity(extra: number) {
    if ([...this.files.values()].reduce((n, f) => n + f.size, extra) > 16 * MB)
      fail("Session full");
  }
  private tree(
    q: Extract<Request, { t: "add" | "rename" | "delete" }>,
    readers?: string[],
  ) {
    const files = [...this.files.values()];
    const free = (path: string, skip?: Entry) => {
      const dest = path.toLowerCase();
      if (
        !safePath(path) ||
        path.length > 512 ||
        files.some(
          (f) =>
            f !== skip &&
            (f.path.toLowerCase() === dest ||
              (!f.dir && dest.startsWith(f.path.toLowerCase() + "/")) ||
              f.path.toLowerCase().startsWith(dest + "/")),
        )
      )
        fail("Path unavailable");
    };
    if (q.t === "add") {
      free(q.path);
      const text = q.text.replace(/\r\n?/g, "\n");
      if (
        files.length >= 256 ||
        text.includes("\0") ||
        Buffer.byteLength(text) > this.maxBytes ||
        (q.dir && text)
      )
        fail("File unsupported or too large");
      const id = random(),
        doc = new Y.Doc();
      doc.getText("text").insert(0, text);
      const size = Y.encodeStateAsUpdate(doc).length;
      this.capacity(size);
      this.files.set(id, {
        id,
        doc,
        readers,
        path: q.path,
        dir: q.dir,
        rev: 0,
        size,
      });
      return;
    }
    const f = this.files.get(q.id) || fail("File unavailable");
    if (f.rev !== q.rev) fail("File changed. Refresh and retry");
    const children = files.filter((c) => c.path.startsWith(f.path + "/"));
    if (q.t === "delete") {
      if (children.length) fail("Directory must be empty");
      f.doc.destroy();
      f.shadow?.destroy();
      this.files.delete(f.id);
      for (const [id, c] of this.cursors)
        if (c.doc === f.id) this.cursors.delete(id);
      for (const s of this.subscriptions.values()) s.delete(f.id);
      return;
    }
    free(q.path, f);
    if (
      q.path.startsWith(f.path + "/") ||
      children.some((c) => q.path.length + c.path.length - f.path.length > 512)
    )
      fail("Invalid move");
    for (const c of children) {
      c.path = q.path + c.path.slice(f.path.length);
      c.rev++;
    }
    f.path = q.path;
    f.rev++;
  }
}
