import { runTests, downloadAndUnzipVSCode } from "@vscode/test-electron";
import { join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
const temp = await mkdtemp(join(tmpdir(), "relay-code-"));
const installed = join(
  process.env.LOCALAPPDATA || ".",
  "Programs",
  "Microsoft VS Code",
  "Code.exe",
);
const vscodeExecutablePath =
  process.env.VSCODE_PATH ||
  (existsSync(installed) ? installed : await downloadAndUnzipVSCode());
const socket = createServer();
await new Promise((done) => socket.listen(0, "127.0.0.1", done));
const port = String(socket.address().port);
await new Promise((done) => socket.close(done));
const server = spawn(process.execPath, ["apps/server/dist/index.cjs"], {
  stdio: "inherit",
  windowsHide: true,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: port,
    DATABASE_URL: "",
    REDIS_URL: "",
    CREATE_KEY: undefined,
    TLS_CERT: undefined,
    TLS_KEY: undefined,
  },
});
try {
  const results = await Promise.allSettled(
    ["host", "guest"].map((role) =>
      runTests({
        vscodeExecutablePath,
        extensionDevelopmentPath: resolve(
          process.env.RELAY_EXTENSION || "apps/extension",
        ),
        extensionTestsPath: resolve("apps/extension/test/run.cjs"),
        extensionTestsEnv: {
          RELAY_TEST: temp,
          RELAY_DEMO: process.env.RELAY_DEMO,
          RELAY_TEST_CLIPBOARD:
            process.env.RELAY_CONTAINER === "1" && process.platform === "linux"
              ? "1"
              : "",
          RELAY_ROLE: role,
          RELAY_PORT: port,
        },
        launchArgs: [
          "--user-data-dir=" + join(temp, role),
          "--extensions-dir=" + join(temp, role + "-extensions"),
          "--disable-extensions",
          "--disable-workspace-trust",
          "--skip-welcome",
          "--skip-release-notes",
          "--disable-updates",
          "--disable-telemetry",
          "--disable-gpu",
          "--new-window",
        ],
      }),
    ),
  );
  for (const r of results) if (r.status === "rejected") throw r.reason;
} finally {
  server.kill();
  await rm(temp, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 500,
  });
}
