import * as v from "vscode";
import * as Y from "yjs";
import type { HistoryEvent } from "../../../packages/protocol";
import { exportArchive } from "../../../packages/protocol/archive";
export function replay(events: HistoryEvent[], index: number) {
  let start = index;
  while (start > 0 && !events[start].files) start--;
  const files = new Map<string, { path: string; doc: Y.Doc }>();
  for (const f of events[start].files || [])
    if (!f.dir) {
      const doc = new Y.Doc();
      doc.getText("text");
      Y.applyUpdate(doc, f.data);
      files.set(f.id, { path: f.path, doc });
    }
  for (let i = start + 1; i <= index; i++) {
    const { id, data } = events[i],
      f = id && files.get(id);
    if (f && data) Y.applyUpdate(f.doc, data);
  }
  return [...files.values()].map(({ path, doc }) => {
    const text = doc.getText("text").toString();
    doc.destroy();
    return { path, text };
  });
}
export class Timeline implements v.TextDocumentContentProvider {
  events = new v.EventEmitter<v.Uri>();
  onDidChange = this.events.event;
  current = v.Uri.parse("coderelay-history:/Playback.txt");
  text = "";
  timer?: NodeJS.Timeout;
  picker?: v.QuickPick<v.QuickPickItem>;
  provideTextDocumentContent() {
    return this.text;
  }
  async show(list: HistoryEvent[]) {
    this.disposePicker();
    if (!list.length)
      return v.window.showInformationMessage("No recorded events.");
    const p = (this.picker = v.window.createQuickPick());
    let i = 0,
      speed = 1,
      playing = false;
    const draw = () => {
      const e = list[i];
      p.title =
        "Playback · " +
        new Date(e.at).toLocaleTimeString() +
        " · " +
        e.by +
        " " +
        e.what;
      p.items = [
        { label: playing ? "Pause" : "Play" },
        { label: "Speed " + speed + "×" },
        { label: "Export recording" },
        ...list.map((e, n) => ({
          label: new Date(e.at).toLocaleTimeString() + " · " + e.what,
          description: e.by,
          detail: String(n),
        })),
      ];
      this.text = replay(list, i)
        .map((f) => "── " + f.path + " ──\n" + f.text)
        .join("\n\n");
      this.events.fire(this.current);
      clearTimeout(this.timer);
      if (playing && i + 1 < list.length)
        this.timer = setTimeout(
          () => {
            i++;
            if (i === list.length - 1) playing = false;
            try {
              draw();
            } catch {
              this.disposePicker();
              void v.window.showErrorMessage("Invalid recording update");
            }
          },
          Math.max(25, (list[i + 1].at - e.at) / speed),
        );
    };
    p.placeholder = "Select a timestamp to jump";
    p.onDidAccept(async () => {
      const item = p.selectedItems[0];
      if (!item) return;
      if (item.detail !== undefined) i = Number(item.detail);
      else if (item.label.startsWith("Speed"))
        speed = speed === 4 ? 0.5 : speed * 2;
      else if (item.label.startsWith("Export")) {
        const data = exportArchive(list);
        const target = await v.window.showSaveDialog({
          filters: { "CodeRelay MessagePack": ["relay"] },
        });
        if (target && target.scheme === "file") {
          try {
            await v.workspace.fs.writeFile(target, data);
          } catch {
            void v.window.showErrorMessage(
              "Could not export recording. Check destination permissions.",
            );
          }
        }
        return;
      } else {
        playing = !playing;
        if (i === list.length - 1) i = 0;
      }
      try {
        draw();
      } catch {
        this.disposePicker();
        void v.window.showErrorMessage("Invalid recording update");
      }
    });
    p.onDidHide(() => this.disposePicker());
    try {
      draw();
    } catch {
      this.disposePicker();
      throw Error("Invalid recording data");
    }
    await v.window.showTextDocument(this.current, {
      preview: true,
      viewColumn: v.ViewColumn.Beside,
    });
    p.show();
  }
  disposePicker() {
    clearTimeout(this.timer);
    const p = this.picker;
    this.picker = undefined;
    p?.dispose();
  }
  dispose() {
    this.disposePicker();
    this.events.dispose();
  }
}
