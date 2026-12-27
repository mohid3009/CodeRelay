import * as Y from "yjs";
import { writeSyncStep2, messageYjsSyncStep2 } from "y-protocols/sync";
import * as enc from "lib0/encoding";
import * as dec from "lib0/decoding";
export function step2(doc: Y.Doc, vector: Uint8Array) {
  const e = enc.createEncoder();
  writeSyncStep2(e, doc, vector);
  return enc.toUint8Array(e);
}
export function readStep(data: Uint8Array) {
  const d = dec.createDecoder(data);
  if (dec.readVarUint(d) !== messageYjsSyncStep2)
    throw Error("Expected sync reply");
  return dec.readVarUint8Array(d);
}
export const lf = (s: string) => s.replace(/\r\n?/g, "\n");
export function offset(s: string, line: number, column: number) {
  let i = 0;
  for (let n = 0; n < line; n++) {
    const j = s.indexOf("\n", i);
    if (j < 0) return s.length;
    i = j + 1;
  }
  const end = s.indexOf("\n", i);
  return Math.min(end < 0 ? s.length : end, i + column);
}
export function patch(before: string, after: string) {
  let i = 0,
    j = 0;
  while (i < before.length && before[i] === after[i]) i++;
  if (i && /[\uD800-\uDBFF]/.test(before[i - 1])) i--;
  while (
    j < Math.min(before.length, after.length) - i &&
    before[before.length - 1 - j] === after[after.length - 1 - j]
  )
    j++;
  if (j && /[\uDC00-\uDFFF]/.test(before[before.length - j])) j--;
  return {
    start: i,
    end: before.length - j,
    text: after.slice(i, after.length - j),
  };
}
export type Edit = ReturnType<typeof patch>;
const local = Symbol("local");
// mirror follows the editor, while doc can receive updates during asynchronous edits.
export class Replica {
  doc = new Y.Doc();
  mirror = new Y.Doc();
  text = this.doc.getText("text");
  visible = this.mirror.getText("text");
  undo = new Y.UndoManager(this.visible, { trackedOrigins: new Set([local]) });
  constructor(send: (data: Uint8Array) => void) {
    this.mirror.on("update", (data: Uint8Array, origin: unknown) => {
      if (origin === local || origin === this.undo) {
        Y.applyUpdate(this.doc, data);
        send(data);
      }
    });
  }
  edit(changes: Edit[]) {
    this.mirror.transact(() => {
      for (const c of changes.sort((a, b) => b.start - a.start)) {
        if (c.end > c.start) this.visible.delete(c.start, c.end - c.start);
        if (c.text) this.visible.insert(c.start, lf(c.text));
      }
    }, local);
  }
  private recent?: { before: string; after: string; edits: Edit[] };
  remote(data: Uint8Array) {
    // Y.Text delta offsets refer to the pre-transaction document. Reuse them
    // only when that version is still exactly what the editor displays.
    const before = this.text.toString();
    this.recent = undefined;
    const observe = (event: Y.YTextEvent) => {
      let pos = 0;
      const edits: Edit[] = [];
      for (const part of event.delta) {
        if (part.retain) {
          pos += part.retain;
          continue;
        }
        if (part.insert !== undefined && typeof part.insert !== "string")
          throw Error("Invalid text");
        const prior = edits.at(-1);
        const current =
          prior?.end === pos ? prior : { start: pos, end: pos, text: "" };
        if (current !== prior) edits.push(current);
        current.text += part.insert ?? "";
        pos += part.delete ?? 0;
        current.end = pos;
      }
      this.recent = { before, after: this.text.toString(), edits };
    };
    this.text.observe(observe);
    try {
      Y.applyUpdate(this.doc, data);
    } finally {
      this.text.unobserve(observe);
    }
  }
  replacements(before: string, after: string) {
    const change = this.recent;
    if (
      change &&
      change.before === before &&
      change.after === after &&
      change.edits.length
    )
      return change.edits;
    return [patch(before, after)];
  }
  stage() {
    const target = this.text.toString(),
      data = Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(this.mirror));
    return { target, accept: () => Y.applyUpdate(this.mirror, data) };
  }
  anchor(i: number) {
    return Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(this.visible, i),
    );
  }
  resolve(b: Uint8Array) {
    try {
      const p = Y.createAbsolutePositionFromRelativePosition(
        Y.decodeRelativePosition(b),
        this.mirror,
      );
      if (p?.type === this.visible) return p.index;
    } catch {
      return;
    }
  }
  destroy() {
    this.undo.destroy();
    this.doc.destroy();
    this.mirror.destroy();
  }
}
