import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { signKey } from "../src/auth";
import { cleanGuess, scanSchema, type ScanInput } from "../src/scan";
import { parseConfig } from "../src/sheet";
import type { AppConfig, Env } from "../src/types";
import { lists, moneyLogWithProjects, properties, todo, units } from "./fixtures";

class MemoryKV {
  m = new Map<string, string>();
  async get(k: string, type?: string) {
    const v = this.m.get(k);
    if (v === undefined) return null;
    return type === "json" ? JSON.parse(v) : v;
  }
  async put(k: string, v: string) {
    this.m.set(k, v);
  }
}

const config: AppConfig = parseConfig(properties, units, lists, ["Alex", "Sam"], todo, moneyLogWithProjects);

function makeEnv(withKey = true): Env {
  const kv = new MemoryKV();
  kv.m.set("config", JSON.stringify(config));
  return {
    SHEET_ID: "sheet123",
    RECEIPTS_FOLDER_ID: "folder123",
    FAMILY_NAMES: "Alex,Sam",
    TOKEN_VERSION: "1",
    FAMILY_CODE: "4321",
    TOKEN_SECRET: "test-secret",
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_REFRESH_TOKEN: "refresh",
    ANTHROPIC_API_KEY: withKey ? "sk-test" : undefined,
    BAIR_KV: kv as unknown as KVNamespace,
  };
}

const input: ScanInput = { image: "", mime: "image/jpeg", direction: "", lang: "en", today: "2026-12-11", person: "Alex", usualHouses: [] };
const PHOTO = btoa("pretend jpeg bytes");

/** A pretend Claude answer. */
function claudeSays(answer: unknown, extra: Record<string, unknown> = {}) {
  return vi.fn(async (req: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(req instanceof Request ? req.url : String(req));
    if (url.hostname !== "api.anthropic.com") return new Response("unexpected " + url, { status: 500 });
    const body = JSON.parse(String(req instanceof Request ? await req.text() : init?.body));
    sent.push(body);
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: body.model,
      content: [{ type: "text", text: JSON.stringify(answer) }],
      stop_reason: "end_turn",
      stop_details: null,
      usage: { input_tokens: 10, output_tokens: 10 },
      ...extra,
    });
  });
}
let sent: Record<string, unknown>[] = [];

const read = (key: string, body: unknown) =>
  new Request("https://helper.test/v1/receipts/read", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });

describe("receipt reading", () => {
  beforeEach(() => {
    sent = [];
  });

  it("only lets Bear pick the sheet's own houses, categories and payment methods", () => {
    const s = scanSchema(config) as { properties: Record<string, { enum?: string[] }> };
    expect(s.properties.property.enum).toEqual([...config.properties.map((p) => p.name), ""]);
    expect(s.properties.category.enum).toContain("Repairs / maintenance");
    expect(s.properties.category.enum?.at(-1)).toBe("");
    expect(s.properties.unit.enum).toContain(config.sharedUnitLabel);
  });

  it("drops anything that doesn't fit the sheet", () => {
    const g = cleanGuess(
      {
        readable: true,
        direction: "Out",
        property: "Not A House",
        unit: "Unit B",
        amount: 42.456,
        currency: "usd",
        date: "2027-01-01",
        category: "Rent",
        paymentMethod: "Bitcoin",
        project: "",
        merchant: "Hardware",
        whatFor: "Paint",
        why: "A hardware receipt.",
      },
      config,
      input,
    );
    expect(g.property).toBe("");
    expect(g.unit).toBe("");
    expect(g.amount).toBe(42.46);
    expect(g.currency).toBe("USD");
    expect(g.date).toBe(""); // in the future
    expect(g.category).toBe(""); // Rent is money in, this is money out
    expect(g.paymentMethod).toBe("");
  });

  it("keeps a good guess, fills a one-unit house's unit, and the person's own In/Out wins", () => {
    const g = cleanGuess(
      { readable: true, direction: "In", property: "Pine Duplex", unit: "Unit C", amount: 80, currency: "USD", date: "2026-12-09", category: "Repairs / maintenance", paymentMethod: "", project: "", merchant: "", whatFor: "Paint", why: "" },
      config,
      { ...input, direction: "Out" },
    );
    expect(g).toMatchObject({ direction: "Out", property: "Pine Duplex", unit: "Unit C", date: "2026-12-09", category: "Repairs / maintenance" });
    const one = cleanGuess({ property: "Lake Cottage", unit: "" }, config, input);
    expect(one.unit).toBe("Main House");
  });

  it("reads a receipt through Claude and answers with the checked guess", async () => {
    const env = makeEnv();
    vi.stubGlobal(
      "fetch",
      claudeSays({ readable: true, direction: "Out", property: "Lake Cottage", unit: "Main House", amount: 63.2, currency: "USD", date: "2026-12-10", category: "Repairs / maintenance", paymentMethod: "", project: "", merchant: "Ace Hardware", whatFor: "Porch light bulbs", why: "A hardware receipt, so I put it under Repairs for Lake Cottage." }),
    );
    const k = await signKey(env, "Alex");
    const r = await worker.fetch(read(k, { image: PHOTO, mime: "image/jpeg", today: "2026-12-11", lang: "en", usualHouses: ["Lake Cottage", "Nowhere"] }), env);
    expect(r.status).toBe(200);
    const j = (await r.json()) as { guess: Record<string, unknown> };
    expect(j.guess).toMatchObject({ property: "Lake Cottage", amount: 63.2, category: "Repairs / maintenance", whatFor: "Porch light bulbs" });
    expect(sent[0].model).toBe("claude-opus-5-5");
    expect(JSON.stringify(sent[0].messages)).toContain("They most often record for: Lake Cottage.");
    expect(JSON.stringify(sent[0].messages)).not.toContain("Nowhere");
  });

  it("says so plainly when reading isn't set up, the photo type is wrong, or Claude declines", async () => {
    let env = makeEnv(false);
    let k = await signKey(env, "Alex");
    expect((await worker.fetch(read(k, { image: PHOTO, mime: "image/jpeg" }), env)).status).toBe(503);

    env = makeEnv();
    k = await signKey(env, "Alex");
    expect((await worker.fetch(read(k, { image: PHOTO, mime: "image/heic" }), env)).status).toBe(415);

    vi.stubGlobal("fetch", claudeSays({}, { content: [], stop_reason: "refusal" }));
    const r = await worker.fetch(read(k, { image: PHOTO, mime: "image/png" }), env);
    expect(r.status).toBe(422);
    expect(((await r.json()) as { code: string }).code).toBe("refused");
  });

  it("limits how many receipts one person can have read in a day", async () => {
    const env = makeEnv();
    vi.stubGlobal("fetch", claudeSays({ readable: true }));
    const k = await signKey(env, "Sam");
    (env.BAIR_KV as unknown as MemoryKV).m.set("scans:Sam:2026-12-11", "60");
    const r = await worker.fetch(read(k, { image: PHOTO, mime: "image/jpeg", today: "2026-12-11" }), env);
    expect(r.status).toBe(429);
  });
});
