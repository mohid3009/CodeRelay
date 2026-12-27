import { build, context } from "esbuild";
import sharp from "sharp";
import { dirname, join } from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
const svg = (await readFile("apps/extension/resources/relay.svg", "utf8"))
  .replace("0 0 24 24", "-4 -4 32 32")
  .replace(
    "<g ",
    '<rect x="-4" y="-4" width="32" height="32" rx="7" fill="#10283d"/><g ',
  )
  .replace("#c5c5c5", "#68ead5");
await sharp(Buffer.from(svg))
  .resize(256)
  .png()
  .toFile("apps/extension/resources/icon.png");
for (const name of ["extension", "server"]) {
  const options = {
    entryPoints: [
      "apps/" +
        name +
        "/src/" +
        (name === "server" ? "index" : "extension") +
        ".ts",
    ],
    outfile:
      "apps/" +
      name +
      "/dist/" +
      (name === "server" ? "index" : "extension") +
      ".cjs",
    bundle: true,
    metafile: true,
    platform: "node",
    target: "node22",
    external: ["vscode", "pg-native"],
    logLevel: "info",
  };
  if (process.argv.includes("--watch")) await (await context(options)).watch();
  else {
    const { metafile } = await build(options);
    const notices = new Map();
    for (const file of Object.keys(metafile.inputs)) {
      if (!file.includes("node_modules/")) continue;
      let dir = dirname(file);
      while (dir !== dirname(dir) && dir.includes("node_modules")) {
        if (notices.has(dir)) break;
        const entries = await readdir(dir);
        const license = entries.find((n) => /^licen[cs]e(\..+)?$/i.test(n));
        if (license && entries.includes("package.json")) {
          const pkg = JSON.parse(
            await readFile(join(dir, "package.json"), "utf8"),
          );
          notices.set(
            dir,
            pkg.name +
              " " +
              pkg.version +
              "\n" +
              (await readFile(join(dir, license), "utf8")),
          );
          break;
        }
        dir = dirname(dir);
      }
    }
    await writeFile(
      join(dirname(options.outfile), "THIRD_PARTY.txt"),
      [...new Set(notices.values())].sort().join("\n\n"),
    );
  }
}
