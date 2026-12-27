import * as v from "vscode";
import { lf, offset, patch } from "../../../packages/sync-engine";
import type { Binding, Room } from "../../../packages/client/room";
import { config, scheme, uri } from "./files";
type Doc = v.TextDocument;
export function position(doc: Doc, n: number) {
  if (doc.eol === v.EndOfLine.LF) return doc.positionAt(n);
  const parts = lf(doc.getText()).slice(0, n).split("\n");
  return new v.Position(parts.length - 1, parts.at(-1)!.length);
}
export class Editors {
  private expected = new Map<Doc, ReturnType<Binding["replica"]["stage"]>>();
  private running = new Set<Doc>();
  private styles = new Map<string, v.TextEditorDecorationType>();
  private timer?: NodeJS.Timeout;
  following = "";
  constructor(
    private room: () => Room | undefined,
    private refresh: () => void,
  ) {}
  binding(doc: Doc) {
    const r = this.room(),
      u = doc.uri;
    if (!r || u.scheme !== scheme || u.authority !== r.key) return;
    const f = r.state?.files.find((f) => "/" + f.path === u.path);
    if (f) return r.docs.get(f.id);
  }
  change(e: v.TextDocumentChangeEvent) {
    const doc = e.document,
      d = this.binding(doc),
      r = this.room();
    if (!d || !r || !e.contentChanges.length) return;
    const actual = lf(doc.getText()),
      stage = this.expected.get(doc);
    if (stage && actual === stage.target) {
      stage.accept();
      this.expected.delete(doc);
      this.draw();
      return;
    }
    this.expected.delete(doc);
    if (!d.ready && r.online && r.editable) {
      void v.window.showWarningMessage(
        "Reconnecting permissions. Your edit is in a separate buffer.",
      );
      void v.workspace
        .openTextDocument({ content: actual })
        .then((doc) => v.window.showTextDocument(doc, { preview: false }));
    }
    if ((d.ready || !r.online) && r.editable) {
      const rep = d.replica,
        before = rep.visible.toString();
      if (e.reason === v.TextDocumentChangeReason.Undo) rep.undo.undo();
      else if (e.reason === v.TextDocumentChangeReason.Redo) rep.undo.redo();
      else {
        const index = (p: v.Position) => offset(before, p.line, p.character);
        rep.edit(
          e.contentChanges.map((c) => ({
            start: index(c.range.start),
            end: index(c.range.end),
            text: c.text,
          })),
        );
        if (rep.visible.toString() !== actual)
          rep.edit([patch(rep.visible.toString(), actual)]);
      }
    }
    this.interact();
    void this.render(doc).catch(() =>
      v.window.showErrorMessage(
        "Could not reconcile shared file. Export before closing.",
      ),
    );
  }
  async render(doc: Doc) {
    const d = this.binding(doc);
    if (!d?.ready || doc.isClosed || this.running.has(doc)) return;
    this.running.add(doc);
    try {
      for (let i = 0; i < 5 && this.binding(doc) === d && !doc.isClosed; i++) {
        const stage = d.replica.stage(),
          before = lf(doc.getText());
        if (stage.target === before) {
          stage.accept();
          break;
        }
        const replacements = d.replica.replacements(before, stage.target);
        const edit = new v.WorkspaceEdit();
        for (const p of replacements)
          edit.replace(
            doc.uri,
            new v.Range(position(doc, p.start), position(doc, p.end)),
            p.text,
          );
        this.expected.set(doc, stage);
        const ok = await v.workspace.applyEdit(edit);
        if (
          ok &&
          this.expected.get(doc) === stage &&
          lf(doc.getText()) === stage.target
        )
          stage.accept();
        this.expected.delete(doc);
      }
      if (
        !doc.isClosed &&
        this.binding(doc) === d &&
        lf(doc.getText()) !== d.replica.text.toString()
      )
        void v.window.showWarningMessage(
          "The shared editor could not catch up. Export this document and reopen it.",
        );
    } finally {
      this.expected.delete(doc);
      this.running.delete(doc);
      this.draw();
    }
  }
  interact() {
    if (this.following && config("followMode") === "untilInput") {
      this.following = "";
      this.refresh();
    }
  }
  selection(e?: v.TextEditorSelectionChangeEvent) {
    if (
      e?.kind === v.TextEditorSelectionChangeKind.Keyboard ||
      e?.kind === v.TextEditorSelectionChangeKind.Mouse
    )
      this.interact();
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const r = this.room(),
        ed = v.window.activeTextEditor,
        d = ed && this.binding(ed.document);
      if (!r?.online) return;
      let cursor = null;
      if (!this.following && ed && d?.ready) {
        const at = (p: v.Position) =>
          d.replica.anchor(
            offset(d.replica.visible.toString(), p.line, p.character),
          );
        cursor = {
          doc: d.id,
          a: at(ed.selection.anchor),
          b: at(ed.selection.active),
        };
      }
      r.awareness.setLocalStateField("cursor", cursor);
    }, 60);
  }
  draw() {
    const r = this.room();
    for (const [id, s] of this.styles)
      if (!r?.cursors.has(id) || !config("showRemoteCursors")) {
        s.dispose();
        this.styles.delete(id);
      }
    if (!r || !config("showRemoteCursors")) return;
    const highContrast = [
      v.ColorThemeKind.HighContrast,
      v.ColorThemeKind.HighContrastLight,
    ].includes(v.window.activeColorTheme.kind);
    for (const [id, c] of r.cursors) {
      const m = r.state?.members.find((u) => u.id === id);
      if (!m) continue;
      let style = this.styles.get(id);
      if (!style) {
        style = v.window.createTextEditorDecorationType({
          backgroundColor: m.color + "38",
          border: highContrast ? "1px solid" : undefined,
          borderColor: highContrast
            ? new v.ThemeColor("contrastActiveBorder")
            : undefined,
          rangeBehavior: v.DecorationRangeBehavior.ClosedClosed,
        });
        this.styles.set(id, style);
      }
      for (const ed of v.window.visibleTextEditors) {
        const d = this.binding(ed.document),
          a = d?.replica.resolve(c.a),
          b = d?.replica.resolve(c.b);
        if (!d || d.id !== c.doc || a === undefined || b === undefined) {
          ed.setDecorations(style, []);
          continue;
        }
        const start = position(ed.document, a),
          end = position(ed.document, b);
        ed.setDecorations(style, [
          { range: new v.Range(start, end) },
          {
            range: new v.Range(end, end),
            renderOptions: {
              before: {
                contentText:
                  "▏" + (config("showParticipantNames") ? m.name + " " : ""),
                color: highContrast
                  ? new v.ThemeColor("editor.foreground")
                  : m.color,
                fontWeight: "bold",
              },
            },
          },
        ]);
      }
    }
  }
  async follow() {
    const r = this.room(),
      id = this.following,
      c = r?.cursors.get(id),
      f = r?.state?.files.find((f) => f.id === c?.doc);
    if (!r || !c || !f) return;
    const ed = await v.window.showTextDocument(uri(r, f.path), {
      preserveFocus: false,
      preview: true,
    });
    if (id !== this.following || r.cursors.get(id) !== c) return;
    const d = this.binding(ed.document),
      a = d?.replica.resolve(c.a),
      b = d?.replica.resolve(c.b);
    if (a !== undefined && b !== undefined) {
      ed.selection = new v.Selection(
        position(ed.document, a),
        position(ed.document, b),
      );
      ed.revealRange(
        ed.selection,
        v.TextEditorRevealType.InCenterIfOutsideViewport,
      );
    }
  }
  themeChanged() {
    for (const style of this.styles.values()) style.dispose();
    this.styles.clear();
    this.draw();
  }
  dispose() {
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const s of this.styles.values()) s.dispose();
    this.styles.clear();
    this.following = "";
    this.expected.clear();
  }
}
