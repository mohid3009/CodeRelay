import { z } from "zod";
import { encode, decode } from "@msgpack/msgpack";
export const MB = 1024 * 1024;
export const id = z.string().regex(/^[a-f0-9]{32}$/);
const token = z.string().regex(/^[a-f0-9]{64}$/);
const name = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[\p{L}\p{N}\p{M} ._'-]+$/u);
const color = z.string().regex(/^#[\da-f]{6}$/i);
export function safePath(p: string) {
  return (
    p === p.normalize("NFC") &&
    p
      .split("/")
      .every(
        (s) =>
          s.length > 0 &&
          s.length <= 128 &&
          !/[. ]$|[<>:"\\|?*\p{C}]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(
            s,
          ) &&
          !/^(\.git|\.hg|\.svn|\.vscode|\.idea|\.ssh|\.aws|\.cache|\.pnpm-store|\.next|\.npmrc|\.netrc|\.env.*|node_modules|dist|out|target|build|coverage|vendor|__pycache__|.*credentials.*|.*secret.*|id_(rsa|dsa|ecdsa|ed25519).*|.*\.(key|pem|pfx|p12|jks|code-workspace))$/i.test(
            s,
          ),
      )
  );
}
export const path = z.string().min(1).max(512).refine(safePath);
const bytes = z
  .custom<Uint8Array>((v) => v instanceof Uint8Array)
  .refine((b) => b.length <= 3 * MB);
const num = z.number().int().nonnegative();
const settings = { limit: num.min(1).max(64), minutes: num.min(1).max(10080) };
const profile = { name, color: color.optional() };
const guest = z.enum(["editor", "viewer"]);
const member = z.object({
  ...profile,
  id,
  color,
  role: z.enum(["host", "editor", "viewer"]),
  online: z.boolean(),
  epoch: num,
});
export type Member = z.infer<typeof member>;
const file = z.object({
  readers: z.array(id).max(64).optional(),
  id,
  path,
  dir: z.boolean(),
  rev: num,
});
export type FileInfo = z.infer<typeof file>;
const cursor = z.object({
  doc: id,
  a: z
    .custom<Uint8Array>((v) => v instanceof Uint8Array)
    .refine((b) => b.length <= 256),
  b: z
    .custom<Uint8Array>((v) => v instanceof Uint8Array)
    .refine((b) => b.length <= 256),
});
export type Cursor = z.infer<typeof cursor>;
const location = z.object({ doc: id, line: num.max(10000000) }).optional();
const body = z.string().min(1).max(8192);
const kind = <K extends string, T extends z.ZodRawShape>(t: K, s: T) =>
  z.object({ t: z.literal(t), ...s });
export const request = z.discriminatedUnion("t", [
  kind("create", {
    accessKey: z.string().min(32).max(256).optional(),
    ...profile,
    ...settings,
    title: name,
  }),
  kind("join", { ...profile, room: id, token }),
  kind("resume", { room: id, token }),
  kind("invite", { role: guest }),
  kind("revoke", {}),
  kind("end", {}),
  kind("leave", {}),
  kind("lock", { value: z.boolean() }),
  kind("settings", settings),
  kind("name", { name }),
  kind("kick", { id }),
  kind("access", { id, readers: z.array(id).max(64).nullable() }),
  kind("role", { id, role: guest }),
  kind("record", { value: z.boolean() }),
  kind("erase", {}),
  kind("history", {}),
  kind("privateAdd", {
    path,
    text: z.string().max(MB),
    readers: z.array(id).max(64),
  }),
  kind("add", { path, dir: z.boolean(), text: z.string().max(MB) }),
  kind("rename", { id, rev: num, path }),
  kind("delete", { id, rev: num }),
  kind("unsubscribe", { id }),
  kind("sync", { id, vector: bytes }),
  kind("update", { id, data: bytes, epoch: num, seq: num }),
  kind("presence", { cursor: cursor.nullable() }),
  kind("chat", { body, location }),
]);
export type Request = z.infer<typeof request>;
const snapshot = file.extend({ data: bytes });
const event = z.object({
  at: num,
  by: name,
  what: z.string().max(1100),
  files: z.array(snapshot).max(256).optional(),
  id: id.optional(),
  data: bytes.optional(),
});
export type HistoryEvent = z.infer<typeof event>;
const state = kind("state", {
  title: name,
  locked: z.boolean(),
  recording: z.boolean(),
  limit: settings.limit,
  expires: num,
  members: z.array(member).max(64),
  files: z.array(file).max(256),
});
export type State = z.infer<typeof state>;
export const response = z.discriminatedUnion("t", [
  state,
  kind("welcome", { room: id, id, token }),
  kind("invite", { room: id, token }),
  kind("error", { body, fatal: z.boolean(), id: id.optional() }),
  kind("sync", { id, data: bytes, vector: bytes }),
  kind("update", { id, data: bytes }),
  kind("ack", { id, seq: num }),
  kind("presence", { id, cursor: cursor.nullable() }),
  kind("chat", { body, name, color, at: num, location, system: z.boolean() }),
  kind("history", { events: z.array(event).max(20000) }),
]);
export type Response = z.infer<typeof response>;
export function pack(m: Request | Response) {
  return encode({ v: 1, ...m }, { ignoreUndefined: true });
}
export function unpack<T>(data: Uint8Array, schema: z.ZodType<T>): T {
  const m = decode(data, {
    maxArrayLength: 20000,
    maxMapLength: 32,
    maxStrLength: 4 * MB,
    maxBinLength: 4 * MB,
  });
  if (!m || typeof m !== "object" || !("v" in m) || m.v !== 1)
    throw Error("Unsupported protocol");
  return schema.parse(m);
}
