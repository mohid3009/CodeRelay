import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
const folder = "apps/extension";
for (const file of ["LICENSE", "CHANGELOG.md"])
  await copyFile(file, folder + "/" + file);
await mkdir("dist", { recursive: true });
const result = spawnSync(
  process.execPath,
  [
    resolve("node_modules/@vscode/vsce/vsce"),
    "package",
    "--no-dependencies",
    "--allow-missing-repository",
    "--out",
    resolve("dist/coderelay.vsix"),
  ],
  { cwd: folder, stdio: "inherit" },
);
if (result.status !== 0) process.exit(1);
await copyFile("apps/server/dist/index.cjs", "dist/coderelay-server.cjs");
await copyFile("apps/server/dist/THIRD_PARTY.txt", "dist/THIRD_PARTY.txt");
await copyFile("LICENSE", "dist/LICENSE");
