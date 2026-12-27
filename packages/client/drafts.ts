import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  mkdir,
  writeFile,
  readFile,
  rename,
  unlink,
  readdir,
  stat,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
export interface Vault {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
}
const draft = z.object({ path: z.string(), text: z.string(), at: z.number() });
type Draft = z.infer<typeof draft>;
export class Drafts {
  private queue = Promise.resolve();
  private ids = new Map<string, string>();
  constructor(
    private dir: string,
    private vault: Vault,
    private failure: () => void,
  ) {}
  private file(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Invalid draft ID");
    return join(this.dir, id + ".draft");
  }
  private async key(id: string, create = false) {
    const name = "draft." + id;
    const found = await this.vault.get(name);
    if (found) return Buffer.from(found, "base64");
    if (!create) throw Error("Draft key unavailable in this profile");
    const key = randomBytes(32);
    await this.vault.store(name, key.toString("base64"));
    return key;
  }
  // Serialize atomic replacements and deletes so a late write cannot resurrect an acknowledged draft.
  save(binding: string, value: Draft | undefined) {
    const existing = this.ids.get(binding);
    if (!existing && !value) return;
    const id = existing || randomUUID();
    if (value) this.ids.set(binding, id);
    else this.ids.delete(binding);
    this.queue = this.queue
      .then(async () => {
        if (!value) return this.erase(id);
        await mkdir(this.dir, { recursive: true, mode: 0o700 });
        const file = this.file(id),
          iv = randomBytes(12);
        const cipher = createCipheriv(
          "aes-256-gcm",
          await this.key(id, !existing),
          iv,
        );
        const ciphertext = Buffer.concat([
          cipher.update(JSON.stringify(value), "utf8"),
          cipher.final(),
        ]);
        await writeFile(
          file + ".tmp",
          Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
          { mode: 0o600, flush: true },
        );
        await rename(file + ".tmp", file);
      })
      .catch(this.failure);
  }
  flush() {
    return this.queue;
  }
  async remove(id: string) {
    for (const [key, current] of this.ids)
      if (current === id) this.ids.delete(key);
    const pending = this.queue.then(() => this.erase(id));
    this.queue = pending.catch(this.failure);
    return pending;
  }
  private async erase(id: string) {
    await unlink(this.file(id)).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
    await this.vault.delete("draft." + id);
  }
  async list() {
    await this.queue;
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const ids = (await readdir(this.dir))
      .filter((n) => /^[a-f0-9-]{36}\.draft$/.test(n))
      .map((n) => n.slice(0, -6));
    return Promise.all(
      ids.map(async (id) => ({ id, at: (await stat(this.file(id))).mtimeMs })),
    );
  }
  async read(id: string) {
    const raw = await readFile(this.file(id));
    const cipher = createDecipheriv(
      "aes-256-gcm",
      await this.key(id),
      raw.subarray(0, 12),
    );
    cipher.setAuthTag(raw.subarray(12, 28));
    return draft.parse(
      JSON.parse(
        Buffer.concat([
          cipher.update(raw.subarray(28)),
          cipher.final(),
        ]).toString("utf8"),
      ),
    );
  }
}
