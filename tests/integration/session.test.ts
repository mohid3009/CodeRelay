import { test, expect } from "vitest";
import { serve } from "../../apps/server/src/server";
import { connect } from "../../packages/client";
import type { Request, Response } from "../../packages/protocol";
export const create = {
  t: "create",
  title: "Pair",
  name: "Ana",
  minutes: 60,
  limit: 10,
} as const;
test("distinct identities and a host-controlled invite over real sockets", async () => {
  const server = await serve({ port: 0 });
  const open = (q: Request) => {
    const inbox: Response[] = [];
    const c = connect(
      "ws://127.0.0.1:" + server.port + "/v1",
      q,
      (m) => inbox.push(m),
      () => {},
    );
    return {
      ...c,
      async read<T extends Response["t"]>(t: T) {
        await expect.poll(() => inbox.some((m) => m.t === t)).toBe(true);
        return inbox.splice(
          inbox.findIndex((m) => m.t === t),
          1,
        )[0] as Extract<Response, { t: T }>;
      },
    };
  };
  try {
    const a = open(create),
      host = await a.read("welcome");
    a.send({ t: "invite", role: "viewer" });
    const b = open({ ...(await a.read("invite")), t: "join", name: "Ana" });
    expect((await b.read("welcome")).id).not.toBe(host.id);
    expect((await b.read("state")).members.map((m) => m.role)).toEqual([
      "host",
      "viewer",
    ]);
    b.send({ t: "end" });
    expect((await b.read("error")).body).toBe("Host only");
    a.send({ t: "end" });
    expect((await b.read("error")).fatal).toBe(true);
  } finally {
    await server.close();
  }
});
