import WebSocket from "ws";
import {
  pack,
  unpack,
  response,
  MB,
  type Request,
  type Response,
} from "../protocol";
export function endpoint(input: string, lan = false) {
  const u = new URL(input);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/v1" ||
    !(
      u.protocol === "wss:" ||
      (u.protocol === "ws:" &&
        (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
          (lan &&
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)\d+(\.\d+){1,2}$/.test(
              u.hostname,
            ) &&
            /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))))
    )
  )
    throw Error("Use wss://host/v1 or an approved local endpoint");
  return u.href;
}
export function connect(
  url: string,
  hello: Request,
  onMessage: (m: Response) => void,
  closed: () => void,
  timeout = 10000,
) {
  const ws = new WebSocket(url, {
    handshakeTimeout: timeout,
    maxPayload: 16 * MB,
    perMessageDeflate: false,
  });
  let timer = setTimeout(() => ws.terminate(), timeout);
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ws.terminate(), 40000);
  };
  ws.on("ping", reset);
  ws.on("open", () => ws.send(pack(hello)));
  ws.on("message", (data) => {
    try {
      if (!Buffer.isBuffer(data)) throw Error();
      const m = unpack(data, response);
      reset();
      onMessage(m);
    } catch {
      ws.terminate();
    }
  });
  ws.on("error", () => ws.terminate());
  ws.on("close", () => {
    clearTimeout(timer);
    closed();
  });
  return {
    ws,
    send(m: Request) {
      if (ws.readyState !== 1) return false;
      if (ws.bufferedAmount > 8 * MB) {
        ws.terminate();
        return false;
      }
      ws.send(pack(m));
      return true;
    },
    close() {
      ws.close();
    },
  };
}
export const delay = (attempt: number) =>
  Math.min(30000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
