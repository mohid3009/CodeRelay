import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
export async function until(
  test: () => boolean | Promise<boolean>,
  label: string,
  timeout = 20000,
  interval = 5,
) {
  const start = performance.now();
  while (!(await test())) {
    if (performance.now() - start > timeout)
      throw Error("Timeout waiting for " + label);
    await sleep(interval);
  }
}
export async function service(type: "postgres" | "redis") {
  const password = randomBytes(24).toString("hex");
  function docker(...args: string[]) {
    return execFileSync("docker", args, {
      env: { ...process.env, POSTGRES_PASSWORD: password },
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  }
  const pg = type === "postgres",
    port = pg ? 5432 : 6379;
  const id = docker(
    "run",
    "--rm",
    "-d",
    "-p",
    "127.0.0.1::" + port,
    ...(pg
      ? ["-e", "POSTGRES_PASSWORD", "postgres:16-alpine"]
      : ["redis:8-alpine"]),
  );
  const close = () => docker("rm", "-f", id);
  try {
    const target = Number(docker("port", id, String(port)).split(":").at(-1));
    await until(
      () => {
        try {
          return pg
            ? docker(
                "exec",
                id,
                "pg_isready",
                "-h",
                "127.0.0.1",
                "-U",
                "postgres",
              ).includes("accepting")
            : docker("exec", id, "redis-cli", "ping") === "PONG";
        } catch {
          return false;
        }
      },
      type,
      30000,
      250,
    );
    return {
      port: target,
      url: (p = target) =>
        pg
          ? "postgresql://postgres:" +
            password +
            "@127.0.0.1:" +
            p +
            "/postgres"
          : "redis://127.0.0.1:" + p,
      close,
    };
  } catch (e) {
    close();
    throw e;
  }
}
