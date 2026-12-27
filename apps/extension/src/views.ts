import * as v from "vscode";
import type { Room } from "../../../packages/client/room";
import type { Response } from "../../../packages/protocol";
import { uri } from "./files";
export type Chat = Extract<Response, { t: "chat" }>;
function dot(color: string) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="5" fill="' +
    color +
    '" stroke="#888" stroke-width="0.6"/></svg>';
  return v.Uri.parse(
    "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
  );
}
export class Row extends v.TreeItem {
  constructor(
    label: string,
    icon: string,
    cmd?: string,
    public value = "",
    ctx?: string,
    public children?: Row[],
  ) {
    super(
      label,
      children
        ? v.TreeItemCollapsibleState.Expanded
        : v.TreeItemCollapsibleState.None,
    );
    this.accessibilityInformation = {
      label,
      role: children ? "treeitem" : cmd ? "button" : "treeitem",
    };
    this.contextValue = ctx;
    this.iconPath = new v.ThemeIcon(icon);
    if (cmd)
      this.command = {
        command: "coderelay." + cmd,
        title: label,
        arguments: [this],
      };
  }
}
export class Sidebar {
  events = new v.EventEmitter<void>();
  chat: Chat[] = [];
  unread = 0;
  views: v.TreeView<Row>[] = [];
  constructor(
    private current: () => Room | undefined,
    private following: () => string,
  ) {
    for (const id of ["session", "participants", "files", "chat", "controls"]) {
      const view = v.window.createTreeView<Row>("coderelay." + id, {
        treeDataProvider: {
          onDidChangeTreeData: this.events.event,
          getTreeItem: (e) => e,
          getChildren: (e) => e?.children || this.rows(id),
        },
      });
      this.views.push(view);
    }
    this.views[3].onDidChangeVisibility((e) => {
      if (e.visible) {
        this.unread = 0;
        this.refresh();
      }
    });
  }
  refresh() {
    this.views[3].badge = this.unread
      ? { value: this.unread, tooltip: "Unread messages" }
      : undefined;
    this.events.fire();
  }
  rows(view: string) {
    const r = this.current(),
      s = r?.state;
    if (!s || !r) return [];
    const host = r.me?.role === "host";
    switch (view) {
      case "session":
        return [
          new Row(s.title, "radio-tower", "info"),
          new Row(r.status + " · " + r.me?.role, "pulse", "info"),
          ...(s.recording ? [new Row("Recording active", "record")] : []),
          ...(host ? [new Row("Copy invitation link", "link", "invite")] : []),
          new Row(
            host ? "End session" : "Leave session",
            "sign-out",
            host ? "end" : "leave",
          ),
        ];
      case "participants":
        return s.members.map((m) => {
          const f = s.files.find((f) => f.id === r.cursors.get(m.id)?.doc);
          const row = new Row(
            m.name + (m.id === r.id ? " (you)" : ""),
            m.online ? "circle-filled" : "circle-outline",
            m.id === r.id ? "name" : "follow",
            m.id,
            m.id === r.id ? "self" : "member",
          );
          if (m.online) row.iconPath = dot(m.color);
          row.description =
            m.role + " · " + (m.online ? f?.path || "online" : "offline");
          row.accessibilityInformation = {
            label: m.name + ", " + row.description,
            role: "treeitem",
          };
          row.tooltip = m.name + " · " + m.color + " · " + m.id.slice(0, 8);
          return row;
        });
      case "files": {
        const root: Row[] = [];
        for (const f of [...s.files].sort((a, b) =>
          a.path.localeCompare(b.path),
        )) {
          let list = root,
            path = "";
          for (const segment of f.path.split("/")) {
            path += (path ? "/" : "") + segment;
            let item = list.find((x) => x.value === path);
            if (!item) {
              const dir = f.dir || path !== f.path;
              item = new Row(
                segment,
                dir ? "folder" : "file",
                dir ? undefined : "open",
                path,
                "shared",
                dir ? [] : undefined,
              );
              item.resourceUri = uri(r, path);
              list.push(item);
            }
            list = item.children || [];
          }
        }
        return root;
      }
      case "chat":
        return [...this.chat].reverse().map((m, i) => {
          const row = new Row(
            m.name + " · " + m.body.split("\n")[0],
            m.location ? "link" : m.system ? "info" : "comment",
            "chat",
            String(this.chat.length - i - 1),
          );
          if (!m.location) row.iconPath = dot(m.color);
          row.description = new Date(m.at).toLocaleTimeString();
          row.accessibilityInformation = {
            label: m.name + ", " + row.description + ", " + m.body,
            role: "treeitem",
          };
          row.tooltip = m.name + " " + m.color + "\n" + m.body;
          return row;
        });
      default:
        return [
          ...(this.following()
            ? [new Row("Stop following", "debug-stop", "unfollow")]
            : []),
          ...(host
            ? [
                new Row("Share file", "file-add", "share"),
                new Row("Share folder", "new-folder", "folder"),
                new Row("Manage permissions", "shield", "role"),
                new Row("Manage file access", "lock", "access"),
                new Row("Session settings", "settings-gear", "settings"),
                new Row(
                  s.locked ? "Unlock session" : "Lock session",
                  s.locked ? "unlock" : "lock",
                  s.locked ? "unlock" : "lock",
                ),
                new Row(
                  s.recording ? "Stop recording" : "Start recording",
                  "record",
                  s.recording ? "stopRecord" : "record",
                ),
                new Row("View history", "history", "history"),
              ]
            : []),
          ...(r.editable
            ? [
                new Row("New shared file", "new-file", "newFile"),
                new Row("New directory", "new-folder", "mkdir"),
              ]
            : []),
          new Row("Send message", "comment", "message"),
        ];
    }
  }
  dispose() {
    this.views.forEach((v) => v.dispose());
    this.events.dispose();
  }
}
