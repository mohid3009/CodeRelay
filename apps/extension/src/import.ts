import { promises as fs } from "node:fs";
import * as path from "node:path";
import ignore from "ignore";
import { safePath } from "../../../packages/protocol";
export async function collect(root: string, patterns: string[], max: number) {
  const files: { path: string; text: string }[] = [],
    skipped: string[] = [];
  const base = path.dirname(root);
  if (
    path
      .relative(path.parse(root).root, root)
      .split(path.sep)
      .some((s) => !safePath(s))
  )
    throw Error("This path contains a restricted directory or filename");
  let bytes = 0,
    visited = 0;
  async function walk(
    file: string,
    rules: { base: string; match: ReturnType<typeof ignore> }[],
  ) {
    if (++visited > 5000) throw Error("Select a smaller folder");
    const rel = path.relative(base, file).split(path.sep).join("/");
    const stat = await fs.lstat(file);
    if (
      stat.isSymbolicLink() ||
      !safePath(rel) ||
      rules.some((r) =>
        r.match.ignores(
          path.relative(r.base, file).split(path.sep).join("/") +
            (stat.isDirectory() ? "/" : ""),
        ),
      )
    ) {
      skipped.push(rel);
      return;
    }
    if (stat.isDirectory()) {
      const match = ignore();
      for (const n of [".gitignore", ".coderelayignore"]) {
        const p = path.join(file, n);
        try {
          const s = await fs.lstat(p);
          if (s.isFile() && s.size < 65536)
            match.add(await fs.readFile(p, "utf8"));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        }
      }
      for (const n of await fs.readdir(file))
        await walk(path.join(file, n), [...rules, { base: file, match }]);
    } else if (stat.isFile() && stat.size <= max) {
      if (path.relative(file, await fs.realpath(file)))
        throw Error("Path changed during import");
      const raw = await fs.readFile(file);
      if (raw.includes(0) || raw.length > max) {
        skipped.push(rel);
        return;
      }
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
      } catch {
        skipped.push(rel);
        return;
      }
      bytes += raw.length;
      if (bytes > 15 * 1024 * 1024 || files.length >= 256)
        throw Error("Select fewer files (256 files / 15 MiB)");
      files.push({ path: rel, text });
    } else skipped.push(rel);
  }
  if (path.relative(path.resolve(root), await fs.realpath(root)) !== "")
    throw Error("Choose a real path, without links");
  const rules = [{ base, match: ignore().add(patterns) }];
  for (
    let ancestor = base;
    ancestor !== path.dirname(ancestor);
    ancestor = path.dirname(ancestor)
  ) {
    const match = ignore();
    for (const n of [".gitignore", ".coderelayignore"]) {
      const p = path.join(ancestor, n);
      try {
        const s = await fs.lstat(p);
        if (s.isFile() && s.size < 65536)
          match.add(await fs.readFile(p, "utf8"));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    }
    rules.push({ base: ancestor, match });
    if (
      await fs.lstat(path.join(ancestor, ".git")).then(
        () => true,
        () => false,
      )
    )
      break;
  }
  await walk(root, rules);
  return { files, skipped };
}
