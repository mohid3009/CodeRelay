import { readFileSync } from "node:fs";
import { serve } from "./server";
import { storage } from "../../../packages/storage";
import { coordinate } from "../../../packages/storage/coordination";
import { z } from "zod";
async function main() {
  const int = z.coerce.number().int().positive();
  const env = z
    .object({
      CREATE_KEY: z.preprocess(
        (x) => (x === "" ? undefined : x),
        z.string().min(32).max(256).optional(),
      ),
      TLS_KEY: z.string().optional(),
      TLS_CERT: z.string().optional(),
      HOST: z.string().default("127.0.0.1"),
      PORT: int.max(65535).default(7331),
      MAX_CONNECTIONS: int.max(10000).default(128),
      MAX_ROOMS: int.max(1000).default(32),
      MAX_BYTES: int.max(1048576).default(1048576),
      DATABASE_URL: z.string().optional(),
      REDIS_URL: z.string().optional(),
    })
    .parse(process.env);
  if (env.REDIS_URL && !env.DATABASE_URL?.startsWith("postgres"))
    throw Error("Redis requires PostgreSQL");
  const release = env.REDIS_URL
    ? await coordinate(env.REDIS_URL, () => process.exit(1))
    : undefined;
  const store = env.DATABASE_URL
    ? await storage(env.DATABASE_URL, env.MAX_BYTES)
    : undefined;
  if (Boolean(env.TLS_KEY) !== Boolean(env.TLS_CERT))
    throw Error("Incomplete TLS settings");
  const server = await serve({
    accessKey: env.CREATE_KEY,
    tls:
      env.TLS_CERT && env.TLS_KEY
        ? { cert: readFileSync(env.TLS_CERT), key: readFileSync(env.TLS_KEY) }
        : undefined,
    onFailure: () => process.exit(1),
    host: env.HOST,
    port: env.PORT,
    logger: true,
    maxBytes: env.MAX_BYTES,
    maxConnections: env.MAX_CONNECTIONS,
    maxRooms: env.MAX_ROOMS,
    store,
  });
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    await server.close();
    await release?.();
  }
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => void close());
}
main().catch(() => {
  console.error("CodeRelay failed to start. Check port and storage settings.");
  process.exit(1);
});
