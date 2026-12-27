import { decode, encode } from "@msgpack/msgpack";
import { response, MB, type HistoryEvent } from "./index";
export function exportArchive(events: HistoryEvent[]) {
  return encode({ v: 1, t: "history", events }, { ignoreUndefined: true });
}
export function importArchive(raw: Uint8Array) {
  if (raw.byteLength > 16 * MB) throw Error("Recording exceeds 16 MiB");
  const data = decode(raw, {
    maxArrayLength: 20000,
    maxMapLength: 16,
    maxBinLength: 3 * MB,
    maxStrLength: 8192,
  });
  // The first local preview exported a bare array.
  if (
    !Array.isArray(data) &&
    (!data || typeof data !== "object" || !("v" in data) || data.v !== 1)
  )
    throw Error("Unsupported recording format");
  const m = response.safeParse(
    Array.isArray(data) ? { t: "history", events: data } : data,
  );
  if (!m.success || m.data.t !== "history" || !m.data.events[0]?.files)
    throw Error("Invalid recording");
  let ids = new Set<string>();
  for (const e of m.data.events) {
    if (e.files) ids = new Set(e.files.filter((f) => !f.dir).map((f) => f.id));
    if (e.data && (!e.id || !ids.has(e.id)))
      throw Error("Missing recorded file");
  }
  return m.data.events;
}
