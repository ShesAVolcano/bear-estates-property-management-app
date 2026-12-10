// One-at-a-time writes to the Google Sheet.
// Two phones saving at the same moment would otherwise both read "row 42 is the next empty row"
// and one entry would overwrite the other. Every request that writes to the sheet goes through
// this single Durable Object, which runs them strictly one after another.
import type { Env } from "./types";

/** Small strongly-consistent memory the write handlers can use (Durable Object storage, or KV in tests). */
export interface Memo {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown, ttlSeconds: number): Promise<void>;
}

export function kvMemo(env: Env): Memo {
  return {
    get: (k) => env.BAIR_KV.get(k, "json"),
    put: (k, v, ttl) => env.BAIR_KV.put(k, JSON.stringify(v), { expirationTtl: ttl }),
  };
}

type Handler = (req: Request, env: Env, memo: Memo) => Promise<Response>;
let handler: Handler | null = null;
/** index.ts registers the router here (avoids an import loop). */
export function setLockedHandler(h: Handler) {
  handler = h;
}

export class SheetLock {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private state: DurableObjectState,
    private env: Env,
  ) {}

  async fetch(req: Request): Promise<Response> {
    const storage = this.state.storage;
    const memo: Memo = {
      async get<T>(k: string) {
        const v = await storage.get<{ v: T; until: number }>(k);
        if (!v || v.until < Date.now()) return null;
        return v.v;
      },
      async put(k, v, ttl) {
        await storage.put(k, { v, until: Date.now() + ttl * 1000 });
      },
    };
    if (!(await storage.getAlarm())) await storage.setAlarm(Date.now() + 86_400_000);
    const run = this.chain.then(() => handler!(req, this.env, memo));
    // The next request waits for this one, whether it worked or not.
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Once a day, forget remembered ids that have expired so storage stays small. */
  async alarm() {
    const now = Date.now();
    const all = await this.state.storage.list<{ until: number }>();
    const old = [...all].filter(([, v]) => v && typeof v.until === "number" && v.until < now).map(([k]) => k);
    for (let i = 0; i < old.length; i += 128) await this.state.storage.delete(old.slice(i, i + 128));
    await this.state.storage.setAlarm(now + 86_400_000);
  }
}
