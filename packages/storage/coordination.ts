import { createClient } from "redis";
import { randomUUID } from "node:crypto";
// A shared database has one active writer. Standbys wait without opening a port.
export async function coordinate(url: string, onLost: () => void) {
  const client = createClient({
    url,
    socket: { connectTimeout: 5000, reconnectStrategy: false },
  });
  client.on("error", () => console.error("Redis connection error"));
  await client.connect();
  const key = "coderelay:writer",
    id = randomUUID();
  while (!(await client.set(key, id, { NX: true, PX: 15000 })))
    await new Promise((done) => setTimeout(done, 2000));
  let closed = false;
  const watchdog = setTimeout(onLost, 11000);
  const timer = setInterval(async () => {
    if (closed) return;
    try {
      if (
        (await client.eval(
          "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],15000) end return 0",
          { keys: [key], arguments: [id] },
        )) === 1
      ) {
        if (!closed) watchdog.refresh();
        return;
      }
    } catch {
      console.error("Lease renewal failed");
    }
    if (!closed) onLost();
  }, 4000);
  return async () => {
    closed = true;
    clearInterval(timer);
    clearTimeout(watchdog);
    try {
      await client.eval(
        "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0",
        { keys: [key], arguments: [id] },
      );
    } finally {
      if (client.isOpen) client.destroy();
    }
  };
}
