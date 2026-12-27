import { Drafts } from "../../../packages/client/drafts";
import { importArchive } from "../../../packages/protocol/archive";
import * as v from "vscode";
import { serve } from "../../server/src/server";
import { endpoint } from "../../../packages/client";
import { Room } from "../../../packages/client/room";
import {
  id,
  request,
  type Response,
  type Request,
  type State,
} from "../../../packages/protocol";
import { Files, collect, config, scheme, uri } from "./files";
import { Editors } from "./editor";
import { Sidebar, Row, type Chat } from "./views";
import { Timeline } from "./history";
const w = v.window,
  ws = v.workspace;
let bundled: Awaited<ReturnType<typeof serve>> | undefined;
let room: Room | undefined;
let drafts: Drafts | undefined;
const secretKey = (url: string, room: string) =>
  "resume." + encodeURIComponent(url) + "." + room;
type Recent = { room: string; url: string; title: string };
const info = (message: string) => w.showInformationMessage(message);
const setting = (key: string, value: unknown) =>
  ws
    .getConfiguration("coderelay")
    .update(key, value, v.ConfigurationTarget.Global);
async function ask(prompt: string, value = "", password = false) {
  const s = await w.showInputBox({
    prompt,
    value,
    password,
    ignoreFocusOut: true,
  });
  if (s === undefined) throw new v.CancellationError();
  return s.trim();
}
async function confirm(message: string) {
  return (
    (await w.showWarningMessage(message, { modal: true }, "Continue")) ===
    "Continue"
  );
}
function report(e: unknown) {
  if (!(e instanceof v.CancellationError))
    void w.showErrorMessage(
      e instanceof Error ? e.message : "CodeRelay operation failed",
    );
}
export function activate(ctx: v.ExtensionContext) {
  drafts = new Drafts(
    v.Uri.joinPath(ctx.globalStorageUri, "drafts").fsPath,
    ctx.secrets,
    () => {
      void w.showErrorMessage(
        "CodeRelay could not store a recovery draft. Export unsaved work now.",
      );
    },
  );
  const output = w.createOutputChannel("CodeRelay");
  const status = w.createStatusBarItem(v.StatusBarAlignment.Left, 10);
  const provider = new Files(() => room),
    history = new Timeline();
  const editor = new Editors(() => room, refresh);
  const sidebar = new Sidebar(
    () => room,
    () => editor.following,
  );
  let previous: State | undefined;
  let testInvite = "";
  const recent = () => ctx.globalState.get<Recent[]>("recent", []);
  const identity = async () =>
    config<string>("displayName") || (await ask("Display name", "Developer"));
  const url = () =>
    endpoint(config("serverUrl"), config("serverMode") === "lan");
  const log = (s: string) => {
    if (config("logLevel") !== "off")
      output.appendLine(new Date().toISOString() + " " + s);
  };
  function refresh() {
    const r = room,
      s = r?.state;
    for (const [k, value] of Object.entries({
      active: !!s,
      host: r?.me?.role === "host",
      editable: !!r?.editable,
    }))
      void v.commands.executeCommand("setContext", "coderelay." + k, value);
    status.text =
      "$(radio-tower) " +
      (r?.status || "CodeRelay") +
      (s
        ? " · " + s.members.filter((m) => m.online).length + " · " + r?.me?.role
        : "") +
      (editor.following
        ? " · Following " +
          s?.members.find((m) => m.id === editor.following)?.name
        : "");
    status.command = editor.following
      ? "coderelay.unfollow"
      : s
        ? "coderelay.info"
        : "workbench.view.extension.coderelay";
    status.tooltip = "CodeRelay · " + (s?.title || "Open sidebar");
    status.show();
    sidebar.refresh();
  }
  async function showChat(m: Chat) {
    const f = room?.state?.files.find((f) => f.id === m.location?.doc);
    if (f && room && m.location) {
      const line = m.location.line;
      await w.showTextDocument(uri(room, f.path), {
        selection: new v.Range(line, 0, line, 0),
      });
      return;
    }
    await w.showTextDocument(
      await ws.openTextDocument({
        language: "plaintext",
        content:
          m.name + " · " + new Date(m.at).toLocaleString() + "\n\n" + m.body,
      }),
      { preview: true },
    );
  }
  function changed(m?: Response) {
    const r = room;
    if (!r) return;
    if (config("logLevel") === "debug" && m) log("Received " + m.t);
    if (m?.t === "welcome") {
      void ctx.secrets.store(secretKey(r.url, m.room), m.token);
      return;
    }
    if (m?.t === "sync" || m?.t === "update") {
      for (const doc of ws.textDocuments)
        if (editor.binding(doc)?.id === m.id)
          void editor.render(doc).catch(report);
      return;
    }
    if (m?.t === "ack") {
      if (!ws.textDocuments.some((doc) => editor.binding(doc)?.id === m.id))
        r.release(m.id);
      return;
    }
    if (m?.t === "presence") {
      editor.draw();
      if (editor.following === m.id && m.cursor)
        void editor.follow().catch(report);
      sidebar.refresh();
      return;
    }
    if (m?.t === "invite") {
      const link =
        "coderelay://join/" +
        m.room +
        "?server=" +
        encodeURIComponent(r.url) +
        "#" +
        m.token;
      if (
        ctx.extensionMode === v.ExtensionMode.Test &&
        process.env.RELAY_TEST_CLIPBOARD !== "1"
      ) {
        testInvite = link;
        return;
      }
      void v.env.clipboard
        .writeText(link)
        .then(() =>
          info(
            "Invitation copied. Expires in 15 minutes. Earlier links are revoked.",
          ),
        );
      return;
    }
    if (m?.t === "history") {
      void history.show(m.events).catch(report);
      return;
    }
    if (m?.t === "error") void w.showErrorMessage(m.body);
    if (m?.t === "chat") {
      sidebar.chat.push(m);
      if (sidebar.chat.length > 200) sidebar.chat.shift();
      if (!sidebar.views[3].visible) sidebar.unread++;
      if (
        m.system
          ? config("showJoinNotifications")
          : config("enableChatNotifications")
      )
        void info(m.name + " · " + m.body.slice(0, 160));
      sidebar.refresh();
      return;
    }
    if (m?.t === "state") {
      if (previous) {
        for (const old of previous.files) {
          const next = m.files.find((f) => f.id === old.id);
          if (
            next &&
            next.path !== old.path &&
            w.visibleTextEditors.some(
              (e) => e.document.uri.toString() === uri(r, old.path).toString(),
            )
          )
            void w
              .showTextDocument(uri(r, next.path), { preview: false })
              .then(undefined, report);
        }
      }
      if (!previous) {
        const others = recent().filter(
          (x) => x.room !== r.key || x.url !== r.url,
        );
        for (const old of others.slice(9))
          void ctx.secrets.delete(secretKey(old.url, old.room));
        void ctx.globalState.update(
          "recent",
          [{ room: r.key, url: r.url, title: m.title }, ...others].slice(0, 10),
        );
        void v.commands.executeCommand("workbench.view.extension.coderelay");
      }
      if (m.recording && !previous?.recording)
        void w.showWarningMessage(
          "Recording active. Shared files, edits and participant events are being recorded.",
        );
      const changes: v.FileChangeEvent[] = [];
      for (const f of previous?.files || [])
        if (!m.files.some((x) => x.path === f.path))
          changes.push({ uri: uri(r, f.path), type: v.FileChangeType.Deleted });
      for (const f of m.files)
        if (!previous?.files.some((x) => x.path === f.path))
          changes.push({ uri: uri(r, f.path), type: v.FileChangeType.Created });
        else if (
          previous.members.find((x) => x.id === r.id)?.role !== r.me?.role
        )
          changes.push({ uri: uri(r, f.path), type: v.FileChangeType.Changed });
      if (changes.length) provider.events.fire(changes);
      previous = m;
      if (!m.members.find((x) => x.id === editor.following)?.online)
        editor.following = "";
      editor.selection();
    } else if (!r.state) {
      if (
        r.key &&
        ["Session ended", "Access revoked", "Session expired"].includes(
          r.status,
        )
      ) {
        void ctx.secrets.delete(secretKey(r.url, r.key));
        void ctx.globalState.update(
          "recent",
          recent().filter((x) => x.room !== r.key || x.url !== r.url),
        );
      }
      previous = undefined;
      sidebar.chat = [];
      sidebar.unread = 0;
      editor.dispose();
      if (r.status !== "Connecting") void info(r.status);
    }
    editor.draw();
    refresh();
    log(r.status);
  }
  async function recover(path: string, text: string) {
    void w.showWarningMessage(
      "Unsynchronized changes to " +
        path +
        " opened separately. Use Save As to keep them.",
    );
    await w.showTextDocument(
      await ws.openTextDocument({ content: text, language: "plaintext" }),
      { preview: false },
    );
  }
  function begin(address: string, q: Request) {
    if (room?.state) throw Error("Leave the current session first");
    const parsed = request.safeParse(q);
    if (!parsed.success)
      throw Error("Check display name, title, limits or invitation format");
    room?.stop("Disconnected");
    room = new Room(
      endpoint(address, config("serverMode") === "lan"),
      changed,
      (p, t) => void recover(p, t).catch(report),
      config("autoReconnect"),
      config("connectionTimeout"),
      config("saveDrafts") ? drafts : undefined,
    );
    room.start(parsed.data);
    refresh();
  }
  async function run(k: string, item?: Row | v.Uri, selected?: v.Uri[]) {
    const r = room,
      s = r?.state,
      ed = w.activeTextEditor;
    const value = item instanceof Row ? item.value : "";
    const send = (q: Request) => {
      if (!request.safeParse(q).success)
        throw Error("Invalid input. Check lengths, path and limits.");
      if (!r?.send(q)) throw Error("Connect to a session first");
    };
    const limits = async () => ({
      limit: Number(
        await ask(
          "Participant limit including host (1–64)",
          String(s?.limit || 10),
        ),
      ),
      minutes: Number(await ask("Minutes until expiry (1–10080)", "120")),
    });
    switch (k) {
      case "archive": {
        const file = (
          await w.showOpenDialog({
            canSelectMany: false,
            filters: { "CodeRelay recording": ["relay"] },
          })
        )?.[0];
        if (!file) return;
        if (
          file.scheme !== "file" ||
          (await ws.fs.stat(file)).size > 16 * 1024 * 1024
        )
          throw Error("Choose a local recording up to 16 MiB");
        if (
          !(await confirm(
            "Only open recordings from a trusted source. Continue?",
          ))
        )
          return;
        return history.show(importArchive(await ws.fs.readFile(file)));
      }
      case "drafts": {
        if (!drafts) return;
        const list = await drafts.list();
        if (!list.length) return info("No recovery drafts in this profile.");
        const pick = await w.showQuickPick(
          list.map((d) => ({
            label: new Date(d.at).toLocaleString(),
            description: d.id.slice(0, 8),
            id: d.id,
          })),
          { title: "Local recovery drafts · open in a separate editor" },
        );
        if (!pick) return;
        const choice = await w.showQuickPick(["Open copy", "Delete draft"]);
        if (choice === "Delete draft") {
          if (await confirm("Permanently delete this recovery draft?"))
            await drafts.remove(pick.id);
          return;
        }
        if (choice === "Open copy") {
          const d = await drafts.read(pick.id);
          return recover(d.path, d.text);
        }
        return;
      }
      case "creationKey": {
        const address = url();
        if (
          !address.startsWith("wss:") &&
          !address.startsWith("ws://127.0.0.1:") &&
          !address.startsWith("ws://localhost:")
        )
          throw Error("Use TLS or loopback for a creation key");
        const key = await ask(
          "Creation key for " + address + " (blank to clear)",
          "",
          true,
        );
        if (!key) return ctx.secrets.delete("create." + address);
        if (key.length < 32 || key.length > 256)
          throw Error("Key must contain 32–256 characters");
        await ctx.secrets.store("create." + address, key);
        return info("Creation key stored for " + address);
      }
      case "local":
      case "lan": {
        const lan = k === "lan";
        if (bundled) throw Error("Stop the bundled server first");
        if (
          lan &&
          !(await confirm(
            "Listen on all network interfaces without TLS? Use only on a trusted LAN.",
          ))
        )
          return;
        bundled = await serve({ host: lan ? "0.0.0.0" : "127.0.0.1" });
        await setting("serverMode", lan ? "lan" : "local");
        await setting("serverUrl", "ws://127.0.0.1:7331/v1");
        return info(
          lan
            ? "LAN server on port 7331. Configure Server with your private IPv4 address before inviting peers."
            : "Local server running on 127.0.0.1:7331",
        );
      }
      case "stopServer":
        if (
          bundled &&
          (await confirm("Stop the bundled server and end its sessions?"))
        ) {
          await bundled.close();
          bundled = undefined;
        }
        return;
      case "server":
        return v.commands.executeCommand(
          "workbench.action.openSettings",
          "@ext:" + ctx.extension.id + " coderelay.server",
        );
      case "start": {
        const address = url();
        return begin(address, {
          accessKey: await ctx.secrets.get("create." + address),
          t: "create",
          name: await identity(),
          title: await ask("Session name", "Pair programming"),
          color: config("cursorColor"),
          ...(await limits()),
        });
      }
      case "join": {
        const raw = await ask("Paste invitation link or room.token", "", true);
        let address = url(),
          [key, token] = raw.split(".");
        if (raw.startsWith("coderelay://join/")) {
          const link = new URL(raw);
          key = link.pathname.slice(1);
          token = link.hash.slice(1);
          address = endpoint(
            link.searchParams.get("server") || "",
            config("serverMode") === "lan",
          );
        }
        if (!id.safeParse(key).success || !/^[a-f0-9]{64}$/.test(token))
          throw Error("Invalid invitation");
        if (
          !(await confirm(
            "Join " + address + "? The server can read collaboration content.",
          ))
        )
          return;
        return begin(address, {
          t: "join",
          room: key,
          token,
          name: await identity(),
          color: config("cursorColor"),
        });
      }
      case "recent":
      case "retry": {
        if (k === "recent" && !recent().length)
          return info("No recent sessions yet.");
        const x =
          k === "retry"
            ? recent()[0]
            : (
                await w.showQuickPick(
                  recent().map((x) => ({
                    label: x.title,
                    description: x.url,
                    x,
                  })),
                )
              )?.x;
        if (!x) return info("No session selected.");
        const token = await ctx.secrets.get(secretKey(x.url, x.room));
        if (!token) throw Error("Ask the host for a new invitation");
        if (r?.state && !r.online && r.key === x.room)
          return r.start({ t: "resume", room: x.room, token });
        return begin(x.url, { t: "resume", room: x.room, token });
      }
      case "name": {
        const name = await ask("Display name", config("displayName"));
        if (r?.online) send({ t: "name", name });
        return setting("displayName", name);
      }
      case "help":
        return v.commands.executeCommand(
          "markdown.showPreview",
          v.Uri.joinPath(
            ctx.extensionUri,
            ctx.extensionMode === v.ExtensionMode.Production
              ? "readme.md"
              : "README.md",
          ),
        );
      case "logs":
        return output.show();
      case "diagnostics": {
        const u = new URL(url());
        u.protocol = u.protocol === "wss:" ? "https:" : "http:";
        u.pathname = "/health";
        const res = await fetch(u, {
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        return info(
          "Health check HTTP " +
            res.status +
            " · " +
            (r?.status || "Disconnected") +
            " · VS Code " +
            v.version,
        );
      }
      case "info":
        return info(
          (r?.url || url()) +
            " · " +
            (r?.status || "Disconnected") +
            (s
              ? " · " +
                s.title +
                " · " +
                s.members.length +
                "/" +
                s.limit +
                " · expires " +
                new Date(s.expires).toLocaleString()
              : ""),
        );
    }
    if (!s || !r) throw Error("Start or join a session first");
    const active = s.files.find(
      (f) => ed?.document.uri.toString() === uri(r, f.path).toString(),
    );
    const choose = async () =>
      value ||
      active?.path ||
      (await w.showQuickPick(s.files.map((f) => f.path)));
    const role = async () =>
      (await w.showQuickPick(["editor", "viewer"] as const)) as
        "editor" | "viewer" | undefined;
    switch (k) {
      case "access": {
        const path =
            value ||
            (await w.showQuickPick(
              s.files.filter((f) => !f.dir).map((f) => f.path),
            )),
          file = s.files.find((f) => f.path === path);
        if (!file || file.dir) throw Error("Choose an individual shared file");
        const mode = await w.showQuickPick(
          ["Everyone including future members", "Selected members only"],
          {
            title:
              "Who can access " +
              path +
              "? Previously shared copies cannot be recalled.",
          },
        );
        if (!mode) return;
        let readers: string[] | null = null;
        if (mode.startsWith("Selected")) {
          const picked = await w.showQuickPick(
            s.members
              .filter((m) => m.role !== "host")
              .map((m) => ({
                label: m.name,
                description: m.role + " · " + m.id.slice(0, 8),
                id: m.id,
                picked: file.readers?.includes(m.id) ?? false,
              })),
            {
              canPickMany: true,
              title: "Choose members · empty selection means host only",
            },
          );
          if (!picked) return;
          readers = picked.map((m) => m.id);
        }
        return send({ t: "access", id: file.id, readers });
      }
      case "leave":
      case "end":
        if (
          r.me?.role === "host" &&
          !(await confirm(
            "End the session for everyone? Export files and recording first.",
          ))
        )
          return;
        send({ t: k });
        r.stop();
        return ctx.secrets.delete(secretKey(r.url, r.key));
      case "invite": {
        const choice = await role();
        if (choice) send({ t: "invite", role: choice });
        return;
      }
      case "lock":
      case "unlock":
        return send({ t: "lock", value: k === "lock" });
      case "revoke":
        return send({ t: "revoke" });
      case "settings":
        return send({ t: "settings", ...(await limits()) });
      case "people":
        return v.commands.executeCommand("coderelay.participants.focus");
      case "kick":
      case "role":
      case "follow": {
        const target =
          value ||
          (
            await w.showQuickPick(
              s.members
                .filter((m) => m.id !== r.id)
                .map((m) => ({
                  label: m.name,
                  description: m.role + " · " + m.id.slice(0, 8),
                  id: m.id,
                })),
            )
          )?.id;
        if (!target) return;
        if (k === "follow") {
          editor.following = target;
          editor.selection();
          refresh();
          return editor.follow();
        }
        if (k === "kick") {
          if (await confirm("Remove this participant?"))
            send({ t: "kick", id: target });
          return;
        }
        const choice = await role();
        if (choice) send({ t: "role", id: target, role: choice });
        return;
      }
      case "unfollow":
        editor.following = "";
        refresh();
        editor.selection();
        return;
      case "record":
      case "stopRecord":
        if (
          k === "record" &&
          (!config("enableSessionHistory") ||
            !(await confirm(
              "Record all shared files, edits and participant events?",
            )))
        )
          return;
        return send({ t: "record", value: k === "record" });
      case "history":
        return send({ t: "history" });
      case "erase":
        if (await confirm("Delete session recording?")) send({ t: "erase" });
        return;
      case "chat":
        if (value) return showChat(sidebar.chat[Number(value)]);
        return v.commands.executeCommand("coderelay.chat.focus");
      case "message":
      case "location":
      case "snippet": {
        if (k !== "message" && (!ed || !active))
          throw Error("Open a shared file first");
        const body =
          k === "snippet"
            ? ed!.document.getText(ed!.selection)
            : k === "location"
              ? active!.path + " · line " + (ed!.selection.active.line + 1)
              : await ask("Message");
        return send({
          t: "chat",
          body,
          location:
            k === "location"
              ? { doc: active!.id, line: ed!.selection.active.line }
              : undefined,
        });
      }
      case "undo":
      case "redo":
        if (ed && r.editable) {
          const d = editor.binding(ed.document);
          if (d?.ready) {
            d.replica.undo[k]();
            await editor.render(ed.document);
          }
        }
        return;
      case "open":
      case "rename":
      case "remove":
      case "export": {
        const p = await choose();
        if (!p) return;
        const u = uri(r, p);
        if (k === "rename")
          return provider.rename(u, uri(r, await ask("New shared path", p)));
        if (k === "remove") return provider.delete(u);
        if (k === "export") {
          const content = Buffer.from(await provider.readFile(u)).toString();
          return w.showTextDocument(await ws.openTextDocument({ content }), {
            preview: false,
          });
        }
        return w.showTextDocument(u, { preview: false });
      }
      case "newFile":
      case "mkdir": {
        const path = await ask("Relative shared path");
        await provider.create(uri(r, path), k === "mkdir", "");
        if (k === "newFile")
          await w.showTextDocument(uri(r, path), { preview: false });
        return;
      }
      case "files":
      case "folder":
      case "share": {
        if (!ws.isTrusted || r.me?.role !== "host")
          throw Error("Only hosts in trusted workspaces can import files");
        const folder = k === "folder";
        const roots = selected?.length
          ? selected
          : item instanceof v.Uri
            ? [item]
            : k === "share" && ed
              ? [ed.document.uri]
              : await w.showOpenDialog({
                  canSelectFiles: !folder,
                  canSelectFolders: folder,
                  canSelectMany: !folder,
                });
        if (!roots) return;
        const all: { label: string; picked: boolean; text: string }[] = [];
        let skipped = 0;
        for (const root of roots) {
          if (root.scheme !== "file")
            throw Error("Select saved local UTF-8 files");
          const result = await collect(
            root.fsPath,
            config("ignorePatterns"),
            config("maxFileSize"),
          );
          skipped += result.skipped.length;
          for (const f of result.files)
            all.push({ label: f.path, picked: true, text: f.text });
        }
        if (!all.length)
          return info(
            "No supported files. Ignored, binary, linked or oversized entries skipped: " +
              skipped,
          );
        const choice = await w.showQuickPick(all, {
          canPickMany: true,
          title:
            "Review saved copies · " + skipped + " skipped · Enter to approve",
        });
        if (!choice?.length) return;
        const audience = await w.showQuickPick(
          ["Everyone including future members", "Selected members only"],
          { title: "Share " + choice.length + " files with" },
        );
        if (!audience) return;
        let readers: string[] | undefined;
        if (audience.startsWith("Selected")) {
          const picked = await w.showQuickPick(
            s.members
              .filter((m) => m.role !== "host")
              .map((m) => ({
                label: m.name,
                description: m.role + " · " + m.id.slice(0, 8),
                id: m.id,
              })),
            {
              canPickMany: true,
              title: "Choose members · empty selection means host only",
            },
          );
          if (!picked) return;
          readers = picked.map((m) => m.id);
        }
        if (room !== r || !r.online)
          throw Error("Session changed. Review the import again.");
        for (const f of choice)
          await provider.create(uri(r, f.label), false, f.text, readers);
        return w.showTextDocument(uri(r, choice[0].label), { preview: false });
      }
    }
  }
  ctx.subscriptions.push(
    output,
    status,
    provider.events,
    editor,
    sidebar,
    history,
    ws.registerFileSystemProvider(scheme, provider, { isCaseSensitive: true }),
    ws.registerTextDocumentContentProvider("coderelay-history", history),
    ws.onDidCloseTextDocument((doc) => {
      const d = editor.binding(doc);
      if (d) room?.release(d.id);
    }),
    ws.onDidChangeTextDocument((e) => editor.change(e)),
    w.onDidChangeTextEditorSelection((e) => editor.selection(e)),
    w.onDidChangeActiveTextEditor(() => editor.selection()),
    w.onDidChangeActiveColorTheme(() => editor.themeChanged()),
    w.onDidChangeVisibleTextEditors(() => editor.draw()),
    ws.onDidChangeConfiguration(() => editor.draw()),
  );
  for (const { command } of ctx.extension.packageJSON.contributes.commands as {
    command: string;
  }[])
    ctx.subscriptions.push(
      v.commands.registerCommand(command, (item, selected) =>
        run(command.split(".")[1], item, selected).catch(report),
      ),
    );
  refresh();
  if (ctx.extensionMode === v.ExtensionMode.Test)
    return {
      get invite() {
        return testInvite;
      },
      begin,
      drafts,
      provider,
      editor,
      sidebar,
      history,
      get room() {
        return room;
      },
    };
}
export async function deactivate() {
  room?.stop("Disconnected");
  room = undefined;
  await drafts?.flush();
  drafts = undefined;
  await bundled?.close();
  bundled = undefined;
}
