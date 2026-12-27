import { expect, test } from "vitest";
import * as fc from "fast-check";
import * as Y from "yjs";
import {
  Replica,
  patch,
  offset,
  lf,
  step2,
  readStep,
} from "../packages/sync-engine";
test("UTF-16 and CRLF, remote race, anchored selection and selective undo", () => {
  const a = new Replica((d) => b.remote(d)),
    b = new Replica((d) => a.remote(d));
  a.edit([patch("", "😀\r\ncode")]);
  b.stage().accept();
  expect(offset(lf("😀\r\ncode"), 1, 1)).toBe(4);
  const anchor = b.anchor(4);
  a.undo.stopCapturing();
  a.edit([{ start: 0, end: 0, text: "A" }]);
  const pending = b.stage();
  b.edit([{ start: 0, end: 0, text: "B" }]);
  expect(pending.target).not.toBe(b.visible.toString());
  b.stage().accept();
  a.stage().accept();
  expect(b.resolve(anchor)).toBe(6);
  a.undo.undo();
  expect(b.text.toString()).toBe("B😀\ncode");
  a.undo.redo();
  expect(a.text.toString()).toBe(b.text.toString());
  a.destroy();
  b.destroy();
});
test("three replicas converge under shuffled duplicate inserts and overlapping deletes", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.tuple(
          fc.nat(2),
          fc.nat(100),
          fc.nat(4),
          fc.constantFrom("", "x", "\nabc", "漢"),
        ),
        { minLength: 4, maxLength: 50 },
      ),
      (ops) => {
        const queue: Uint8Array[] = [];
        const replicas = [0, 1, 2].map(() => new Replica((d) => queue.push(d)));
        const base = new Y.Doc();
        base.getText("text").insert(0, "abc\ndef");
        for (const r of replicas) {
          r.remote(readStep(step2(base, Y.encodeStateVector(r.doc))));
          r.stage().accept();
        }
        for (const [i, n, len, text] of ops) {
          const r = replicas[i],
            start = n % (r.visible.length + 1);
          r.edit([
            { start, end: Math.min(start + len, r.visible.length), text },
          ]);
        }
        for (const [i, r] of replicas.entries()) {
          for (const d of [
            ...queue.slice(i),
            ...queue.slice(0, i),
            ...queue.reverse(),
          ])
            r.remote(d);
          r.stage().accept();
        }
        expect(new Set(replicas.map((r) => r.visible.toString())).size).toBe(1);
        replicas.forEach((r) => r.destroy());
        base.destroy();
      },
    ),
    { numRuns: 75 },
  );
});
test("separated remote cursor edits keep the middle span unchanged", () => {
  const b = new Replica(() => {}),
    a = new Replica((update) => b.remote(update));
  a.edit([patch("", "a middle z")]);
  b.stage().accept();
  a.edit([
    { start: 0, end: 1, text: "A" },
    { start: 9, end: 10, text: "Z" },
  ]);
  const stage = b.stage();
  expect(stage.target).toBe("A middle Z");
  expect(b.replacements("a middle z", stage.target)).toEqual([
    { start: 0, end: 1, text: "A" },
    { start: 9, end: 10, text: "Z" },
  ]);
  expect(b.replacements("unrelated", stage.target)).toEqual([
    patch("unrelated", stage.target),
  ]);
  stage.accept();
  expect(b.visible.toString()).toBe(a.visible.toString());
  a.destroy();
  b.destroy();
});
