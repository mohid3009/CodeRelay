const v = require("vscode"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const dir = process.env.RELAY_TEST,
  host = process.env.RELAY_ROLE === "host";
const file = (k) => path.join(dir, k);
const signal = (k, value = "yes") => fs.writeFileSync(file(k), value);
async function wait(label, check) {
  console.log(process.env.RELAY_ROLE, "waiting for", label);
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 75));
  }
  throw Error("Timed out: " + label);
}
const seen = (k) => wait(k, () => fs.existsSync(file(k)));
exports.run = async () => {
  const extension = v.extensions.all.find(
    (e) => e.packageJSON.name === "coderelay",
  );
  assert.ok(extension);
  const api = await extension.activate();
  if (!host && !process.env.RELAY_DEMO) {
    await v.workspace
      .getConfiguration("workbench")
      .update(
        "colorTheme",
        "Default High Contrast",
        v.ConfigurationTarget.Global,
      );
    await wait(
      "high contrast",
      () => v.window.activeColorTheme.kind === v.ColorThemeKind.HighContrast,
    );
  }
  assert.ok((await v.commands.getCommands()).includes("coderelay.start"));
  const url = "ws://127.0.0.1:" + process.env.RELAY_PORT + "/v1";
  if (host)
    api.begin(url, {
      t: "create",
      name: "Host",
      title: "Pair programming",
      minutes: 2,
      limit: 4,
    });
  else {
    await seen("invite");
    const link = new URL(
      process.env.RELAY_TEST_CLIPBOARD === "1"
        ? await v.env.clipboard.readText()
        : fs.readFileSync(file("invite"), "utf8"),
    );
    api.begin(url, {
      t: "join",
      name: "Guest",
      room: link.pathname.slice(1),
      token: link.hash.slice(1),
    });
  }
  const r = api.room;
  await wait("connected", () => r.online);
  const u = (name) => v.Uri.parse("coderelay://" + r.key + "/" + name);
  if (host) {
    await api.provider.createDirectory(u("src"));
    await api.provider.create(u("src/a.txt"), false, "base");
    await api.provider.rename(u("src/a.txt"), u("demo.txt"));
    assert.equal(api.provider.readDirectory(u("src")).length, 0);
    r.send({ t: "invite", role: "editor" });
    let link;
    for (let i = 0; i < 100; i++) {
      await new Promise((t) => setTimeout(t, 100));
      link =
        process.env.RELAY_TEST_CLIPBOARD === "1"
          ? await v.env.clipboard.readText()
          : api.invite;
      if (link.includes(r.key)) break;
    }
    assert.ok(link.includes(r.key));
    signal("invite", process.env.RELAY_TEST_CLIPBOARD === "1" ? "ready" : link);
  }
  await wait("file", () => r.state.files.some((f) => f.path === "demo.txt"));
  const ed = await v.window.showTextDocument(u("demo.txt"));
  assert.equal(ed.document.getText(), "base");
  signal("ready" + host);
  await seen("ready" + !host);
  assert.ok(
    await ed.edit((b) =>
      b.insert(new v.Position(0, host ? 0 : 4), host ? "A" : "B"),
    ),
  );
  await wait("convergence", () => ed.document.getText() === "AbaseB");
  ed.selection = new v.Selection(0, 1, 0, 3);
  api.editor.selection();
  await wait("decorations", () => api.editor.styles.size === 1);
  assert.ok(
    api.sidebar
      .rows("participants")
      .every(
        (row) =>
          row.accessibilityInformation.label.includes("host") ||
          row.accessibilityInformation.label.includes("editor"),
      ),
  );
  r.send({ t: "chat", body: host ? "alpha" : "beta" });
  await wait(
    "chat",
    () => api.sidebar.chat.filter((m) => !m.system).length === 2,
  );
  if (process.env.RELAY_DEMO) {
    if (host) {
      await api.provider.create(
        u("src/participants.ts"),
        false,
        `type Participant = {
  id: string
  name: string
  online: boolean
}

export function activeNames(people: Participant[]): string[] {
  return people
    .filter(person => person.online)
    .map(person => person.name)
    .sort()
}
`,
      );
      await v.window.showTextDocument(u("src/participants.ts"));
      r.send({ t: "chat", body: "Can we sort the active names?" });
    } else {
      await wait("participants", () =>
        r.state.files.some((f) => f.path === "src/participants.ts"),
      );
      const guest = await v.window.showTextDocument(u("src/participants.ts"));
      guest.selection = new v.Selection(7, 4, 7, 36);
      api.editor.selection();
      r.send({ t: "chat", body: "Yes, I added sort()" });
      await v.commands.executeCommand(
        "workbench.action.toggleSidebarVisibility",
      );
    }
    await new Promise((done) => setTimeout(done, 55000));
    return;
  }
  if (host) {
    await wait("guest offline edit", () => ed.document.getText() === "AbaseB!");
    await api.provider.create(u("private.txt"), false, "host only", []);
    r.send({ t: "chat", body: "file created" });
    await seen("filtered");
    const f = r.state.files.find((f) => f.path === "private.txt");
    r.send({
      t: "access",
      id: f.id,
      readers: [r.state.members.find((m) => m.role === "editor").id],
    });
    await seen("allowed");
    r.send({ t: "access", id: f.id, readers: [] });
    await seen("revoked");
    r.send({ t: "record", value: true });
    r.send({
      t: "role",
      id: r.state.members.find((m) => m.role === "editor").id,
      role: "viewer",
    });
    await seen("viewer");
    assert.ok(await ed.edit((b) => b.insert(new v.Position(0, 0), "H")));
    await seen("received");
    await api.provider.create(u("next.txt"), false, "second");
    await v.window.showTextDocument(u("next.txt"));
    api.editor.selection();
    await seen("follow");
    r.send({ t: "record", value: false });
    r.send({ t: "history" });
    await wait("playback", () => api.history.text.includes("base"));
    r.send({ t: "end" });
  } else {
    r.socket.ws.terminate();
    await wait("offline edit", () => !r.online);
    assert.ok(await ed.edit((b) => b.insert(new v.Position(0, 6), "!")));
    await wait(
      "rejoined after offline edit",
      () => r.online && api.editor.binding(ed.document)?.ack > 0,
    );
    await wait("creation barrier", () =>
      api.sidebar.chat.some((m) => m.body === "file created"),
    );
    assert.equal(
      r.state.files.some((f) => f.path === "private.txt"),
      false,
    );
    signal("filtered");
    await wait("file grant", () =>
      r.state.files.some((f) => f.path === "private.txt"),
    );
    const secret = await api.provider.readFile(u("private.txt"));
    assert.equal(Buffer.from(secret).toString(), "host only");
    signal("allowed");
    await wait(
      "file revoked",
      () => !r.state.files.some((f) => f.path === "private.txt"),
    );
    await assert.rejects(api.provider.readFile(u("private.txt")));
    signal("revoked");
    await wait("viewer", () => !r.editable);
    assert.equal(
      api.provider.stat(u("demo.txt")).permissions,
      v.FilePermission.Readonly,
    );
    await assert.rejects(
      api.provider.create(u("forbidden.txt"), false, "test"),
    );
    r.socket.ws.terminate();
    await wait("offline", () => !r.online);
    await wait("resumed", () => r.online);
    api.editor.following = r.state.members.find((m) => m.role === "host").id;
    signal("viewer");
    await wait(
      "read-only live updates",
      () => ed.document.getText() === "HAbaseB!",
    );
    signal("received");
    await wait(
      "follow",
      () => v.window.activeTextEditor?.document.getText() === "second",
    );
    signal("follow");
  }
  await wait("end", () => !r.state);
  assert.equal(r.docs.size, 0);
  console.log("CodeRelay E2E passed", process.env.RELAY_ROLE);
};
