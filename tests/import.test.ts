import { test, expect } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  symlink,
  rm,
  realpath,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collect } from "../apps/extension/src/import";
test("only in-scope UTF-8 files survive preview filters and directory links", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "relay-import-")));
  try {
    const root = join(dir, "src");
    await mkdir(root);
    await mkdir(join(dir, "outside"));
    await writeFile(join(dir, "outside", "private.txt"), "private");
    await symlink(join(dir, "outside"), join(root, "link"), "junction");
    await writeFile(join(dir, ".gitignore"), "*.log");
    await writeFile(join(root, ".coderelayignore"), "skip.txt");
    for (const name of [
      "ok.ts",
      "skip.txt",
      "x.log",
      ".env.local",
      "a.pem",
      "custom.bin",
    ])
      await writeFile(join(root, name), "hello");
    await writeFile(join(root, "bad"), Buffer.from([255]));
    await writeFile(join(root, "large"), "x".repeat(100));
    const result = await collect(root, ["*.bin"], 50);
    expect(result.files).toEqual([
      { path: "src/.coderelayignore", text: "skip.txt" },
      { path: "src/ok.ts", text: "hello" },
    ]);
    expect(result.skipped).toContain("src/link");
    await expect(
      collect(join(root, "link", "private.txt"), [], 50),
    ).rejects.toThrow("real path");
  } finally {
    await rm(dir, { recursive: true });
  }
});
