import * as v from "vscode";
export { collect } from "./import";
import type { Room } from "../../../packages/client/room";
import {
  safePath,
  type FileInfo,
  type Request,
} from "../../../packages/protocol";
export const scheme = "coderelay";
export const uri = (room: Room, path: string) =>
  v.Uri.from({ scheme, authority: room.key, path: "/" + path });
export const config = <T>(key: string) =>
  v.workspace.getConfiguration("coderelay").get<T>(key)!;
export class Files implements v.FileSystemProvider {
  events = new v.EventEmitter<v.FileChangeEvent[]>();
  onDidChangeFile = this.events.event;
  constructor(private current: () => Room | undefined) {}
  watch() {
    return new v.Disposable(() => {});
  }
  room(u: v.Uri) {
    const r = this.current();
    if (!r?.state || u.authority !== r.key || u.scheme !== scheme)
      throw v.FileSystemError.Unavailable(u);
    return r;
  }
  find(u: v.Uri) {
    return this.room(u).state!.files.find((f) => "/" + f.path === u.path);
  }
  entry(u: v.Uri) {
    const f = this.find(u);
    if (!f) throw v.FileSystemError.FileNotFound(u);
    return f;
  }
  stat(u: v.Uri): v.FileStat {
    const r = this.room(u),
      f = this.find(u);
    if (!f && u.path !== "/" && !this.readDirectory(u).length)
      throw v.FileSystemError.FileNotFound(u);
    return {
      type: !f || f.dir ? v.FileType.Directory : v.FileType.File,
      ctime: 0,
      mtime: f?.rev || 0,
      size: f ? r.docs.get(f.id)?.replica.text.length || 0 : 0,
      permissions: r.editable ? undefined : v.FilePermission.Readonly,
    };
  }
  readDirectory(u: v.Uri): [string, v.FileType][] {
    const prefix = u.path.replace(/\/?$/, "/"),
      map = new Map<string, v.FileType>();
    for (const f of this.room(u).state!.files) {
      const p = "/" + f.path;
      if (p.startsWith(prefix)) {
        const [name, child] = p.slice(prefix.length).split("/");
        map.set(name, child || f.dir ? v.FileType.Directory : v.FileType.File);
      }
    }
    return [...map];
  }
  async readFile(u: v.Uri) {
    const f = this.entry(u),
      r = this.room(u);
    if (f.dir) throw v.FileSystemError.FileIsADirectory(u);
    const d = r.open(f.id);
    await until(() => d.ready || r.docs.get(f.id) !== d);
    if (!d.ready) throw v.FileSystemError.Unavailable(u);
    if (
      !v.workspace.textDocuments.some(
        (doc) => doc.uri.toString() === u.toString(),
      )
    )
      d.replica.stage().accept();
    return Buffer.from(d.replica.visible.toString());
  }
  async change(r: Room, q: Request, ok: (files: FileInfo[]) => boolean) {
    if (!r.editable || !r.send(q)) throw v.FileSystemError.NoPermissions();
    await until(() => !!r.state && ok(r.state.files));
  }
  async writeFile(
    u: v.Uri,
    data: Uint8Array,
    o: { create: boolean; overwrite: boolean },
  ) {
    const r = this.room(u),
      f = this.find(u),
      text = new TextDecoder("utf8", { fatal: true }).decode(data);
    if (!r.editable) throw v.FileSystemError.NoPermissions(u);
    if (f) {
      if (!o.overwrite) throw v.FileSystemError.FileExists(u);
      const d = r.docs.get(f.id);
      if (!d || d.replica.visible.toString() !== text.replace(/\r\n?/g, "\n"))
        throw v.FileSystemError.Unavailable(
          "Save from the synchronized editor or use Save As",
        );
      d.flush();
      await until(() => d.ack === d.seq);
      return;
    }
    if (!o.create) throw v.FileSystemError.FileNotFound(u);
    return this.create(u, false, text);
  }
  create(u: v.Uri, dir: boolean, text: string, readers?: string[]) {
    const path = u.path.slice(1);
    if (!safePath(path) || this.find(u))
      throw v.FileSystemError.NoPermissions(u);
    return this.change(
      this.room(u),
      readers
        ? { t: "privateAdd", path, text, readers }
        : { t: "add", path, dir, text },
      (fs) => fs.some((f) => f.path === path),
    );
  }
  createDirectory(u: v.Uri) {
    return this.create(u, true, "");
  }
  rename(a: v.Uri, b: v.Uri) {
    const f = this.entry(a),
      path = b.path.slice(1);
    if (this.find(b) || !safePath(path))
      throw v.FileSystemError.NoPermissions(b);
    return this.change(
      this.room(a),
      { t: "rename", id: f.id, rev: f.rev, path },
      (fs) => fs.some((n) => n.id === f.id && n.path === path),
    );
  }
  async delete(u: v.Uri) {
    const f = this.entry(u),
      r = this.room(u);
    if (
      r.me?.role !== "host" ||
      (await v.window.showWarningMessage(
        "Remove " + f.path + " from this session?",
        { modal: true },
        "Remove",
      )) !== "Remove"
    )
      throw v.FileSystemError.NoPermissions();
    return this.change(
      r,
      { t: "delete", id: f.id, rev: f.rev },
      (fs) => !fs.some((n) => n.id === f.id),
    );
  }
}
async function until(check: () => boolean) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw v.FileSystemError.Unavailable("Server did not confirm the operation");
}
