import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { RECURRING_HEADERS } from "../src/recurring";
import { history, lists, moneyLogTop, moneyLogWithProjects, properties, todo, units } from "./fixtures";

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

function makeEnv(): Env {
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
    BAIR_KV: new MemoryKV() as unknown as KVNamespace,
  };
}

let writes: { range: string; values: unknown[][] }[][] = [];
/** Per-test answers for particular ranges, checked first. */
let extra: Record<string, unknown[][]> = {};
// Column A already holds 5 entries (rows 5-9), so the next one belongs on row 10.
const dateColumn = [["1/15/2026"], ["1/15/2026"], ["1/20/2026"], [""], ["1/28/2026"]];

function fakeGoogle() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "tok", expires_in: 3600 });
    if (url.pathname.endsWith("values:batchGet")) {
      const ranges = url.searchParams.getAll("ranges");
      const valueRanges = ranges.map((r) => {
        if (extra[r]) return { values: extra[r] };
        if (r.startsWith("'Properties'")) return { values: properties };
        if (r.startsWith("'Units & Rent'")) return { values: units };
        if (r.startsWith("'Lists'")) return { values: lists };
        if (r.startsWith("'To-Do & Repairs'")) return { values: todo };
        if (r.startsWith("'History'")) return { values: history };
        if (r === "'Money Log'!A1:P5000") return { values: moneyLogWithProjects };
        if (r === "'Money Log'!A1:Z10") return { values: moneyLogTop };
        if (r === "'Money Log'!A5:A") return { values: dateColumn };
        if (r === "'Money Log'!A9:P9") return { values: [[46050, "Pine Duplex", "Unit B", "Out", "Repairs / maintenance", 80, "USD", "", "Paint", "", "Upkeep", "Ready", "Sam for Alex"]] };
        if (r === "'Money Log'!K5") return { values: [['=IF(E5="","",1)']] };
        if (r === "'Money Log'!L5") return { values: [["=COUNTA(A5:E5)"]] };
        return {}; // K10 / L10: empty, so formulas must be copied
      });
      return Response.json({ valueRanges });
    }
    if (url.pathname.endsWith("values:batchUpdate")) {
      writes.push(JSON.parse(String(init?.body)).data);
      return Response.json({});
    }
    return new Response("unexpected " + url, { status: 500 });
  });
}

const post = (path: string, body: unknown, key?: string) =>
  new Request(`https://helper.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });

describe("worker", () => {
  let env: Env;
  beforeEach(() => {
    env = makeEnv();
    writes = [];
    extra = {};
    vi.stubGlobal("fetch", fakeGoogle());
  });

  it("refuses a wrong family code and locks out after 10 tries", async () => {
    for (let i = 0; i < 10; i++) {
      const r = await worker.fetch(post("/v1/join", { code: "0000", name: "Alex" }), env);
      expect(r.status).toBe(403);
    }
    const r = await worker.fetch(post("/v1/join", { code: "4321", name: "Alex" }), env);
    expect(r.status).toBe(429);
  });

  it("shows the family's names only with the right code, and limits wrong tries for everyone together", async () => {
    expect((await worker.fetch(new Request("https://helper.test/v1/family"), env)).status).toBe(401);
    expect((await worker.fetch(post("/v1/family", { code: "0000" }), env)).status).toBe(403);
    const ok = await worker.fetch(post("/v1/family", { code: "4321" }), env);
    expect(await ok.json()).toEqual({ ok: true, names: ["Alex", "Sam"] });
    // 100 wrong tries a day from many addresses shuts the door, even for a new address with the right code.
    for (let i = 0; i < 100; i++) {
      const r = new Request("https://helper.test/v1/join", { method: "POST", headers: { "cf-connecting-ip": `10.0.${i >> 8}.${i & 255}` }, body: JSON.stringify({ code: "0000", name: "Alex" }) });
      await worker.fetch(r, env);
    }
    const late = new Request("https://helper.test/v1/join", { method: "POST", headers: { "cf-connecting-ip": "10.9.9.9" }, body: JSON.stringify({ code: "4321", name: "Alex" }) });
    expect((await worker.fetch(late, env)).status).toBe(429);
  });

  it("lets the right code in on a network the family has used before, even after someone's wrong tries", async () => {
    const at = (code: string) =>
      new Request("https://helper.test/v1/join", { method: "POST", headers: { "cf-connecting-ip": "192.0.2.7" }, body: JSON.stringify({ code, name: "Alex" }) });
    expect((await worker.fetch(at("4321"), env)).status).toBe(200);
    for (let i = 0; i < 10; i++) expect((await worker.fetch(at("0000"), env)).status).toBe(403);
    expect((await worker.fetch(at("0000"), env)).status).toBe(429);
    expect((await worker.fetch(at("4321"), env)).status).toBe(200);
  });

  it("signs out one person's phones with SIGNED_OUT, and old keys expire", async () => {
    const k = await key("Sam");
    const cfg = () => worker.fetch(new Request("https://helper.test/v1/config", { headers: { authorization: `Bearer ${k}` } }), env);
    expect((await cfg()).status).toBe(200);
    env.SIGNED_OUT = `Alex:2020-01-01, Sam:${new Date(Date.now() + 60000).toISOString()}`;
    expect((await cfg()).status).toBe(401);
    env.SIGNED_OUT = "";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 366 * 86400000);
    expect((await cfg()).status).toBe(401);
    vi.useRealTimers();
  });

  it("rejects calls without a phone key", async () => {
    const r = await worker.fetch(new Request("https://helper.test/v1/config"), env);
    expect(r.status).toBe(401);
  });

  it("joins, then writes one Money Log row exactly once", async () => {
    const j = (await (await worker.fetch(post("/v1/join", { code: "4321", name: "Alex" }), env)).json()) as { key: string };
    expect(j.key).toContain(".");

    const entry = {
      id: "0f5c2a1e-8b9d-4c3e-9a7b-123456789abc",
      date: "2026-11-28",
      direction: "In",
      property: "Casa Ejemplo",
      unit: "Back House",
      category: "Rent",
      amount: 150000,
      currency: "CRC",
      paymentMethod: "Wise",
      person: "Alex",
      whose: "",
      whatFor: "December rent",
      project: "",
      fee: 1.5,
      receiptLink: "",
      onBehalfOf: "Sam",
    };
    const r1 = await worker.fetch(post("/v1/entries", entry, j.key), env);
    expect(await r1.json()).toEqual({ ok: true, row: 10 });
    expect(writes).toHaveLength(1);
    const byRange = Object.fromEntries(writes[0].map((w) => [w.range, w.values[0][0]]));
    expect(byRange).toMatchObject({
      "'Money Log'!A10": "2026-11-28",
      "'Money Log'!B10": "Casa Ejemplo",
      "'Money Log'!C10": "Back House",
      "'Money Log'!D10": "In",
      "'Money Log'!E10": "Rent",
      "'Money Log'!F10": 150000,
      "'Money Log'!G10": "CRC",
      "'Money Log'!H10": "Wise received by Alex",
      "'Money Log'!M10": "Alex for Sam",
      "'Money Log'!N10": "Wise",
      "'Money Log'!O10": 1.5,
      "'Money Log'!K10": '=IF(E10="","",1)',
      "'Money Log'!L10": "=COUNTA(A10:E10)",
    });

    const r2 = await worker.fetch(post("/v1/entries", entry, j.key), env);
    expect(await r2.json()).toEqual({ ok: true, row: 10, duplicate: true });
    expect(writes).toHaveLength(1);
  });

  it("says what is wrong with a bad entry", async () => {
    const j = (await (await worker.fetch(post("/v1/join", { code: "4321", name: "Sam" }), env)).json()) as { key: string };
    const r = await worker.fetch(post("/v1/entries", { id: "short" }, j.key), env);
    expect(r.status).toBe(400);
    const body = (await r.json()) as { problems: string[] };
    expect(body.problems.length).toBeGreaterThan(3);
    expect(writes).toHaveLength(0);
  });

  async function key(name = "Alex") {
    const j = (await (await worker.fetch(post("/v1/join", { code: "4321", name }), env)).json()) as { key: string };
    return j.key;
  }
  const cellsOf = (batch: { range: string; values: unknown[][] }[]) => Object.fromEntries(batch.map((w) => [w.range, w.values[0][0]]));

  it("lists projects from To-Do & Repairs and from Money Log", async () => {
    const r = await worker.fetch(new Request("https://helper.test/v1/config", { headers: { authorization: `Bearer ${await key()}` } }), env);
    const { config } = (await r.json()) as { config: { projects: { name: string; property: string }[]; categoryGroups: string[] } };
    expect(config.projects.map((p) => p.name)).toEqual(["Kitchen remodel", "New Renter Move-In", "Rent Ready"]);
    expect(config.projects[0].property).toBe("Lake Cottage");
    expect(config.categoryGroups).toContain("Repairs");
  });

  it("shows every project with its money so far", async () => {
    const r = await worker.fetch(new Request("https://helper.test/v1/projects", { headers: { authorization: `Bearer ${await key()}` } }), env);
    const { projects } = (await r.json()) as { projects: { name: string; listed: boolean; status: string; totals: unknown[]; entries: number }[] };
    expect(projects.map((p) => [p.name, p.listed, p.status])).toEqual([
      ["Kitchen remodel", true, "Planned"],
      ["New Renter Move-In", false, ""],
      ["Rent Ready", false, ""],
    ]);
    expect(projects[1].totals).toEqual([{ currency: "USD", in: 500, out: 0 }]);
    expect(projects[2]).toMatchObject({ entries: 1, totals: [{ currency: "USD", in: 0, out: 123.45 }] });
  });

  it("changes a project's status and notes on To-Do & Repairs", async () => {
    const r = await worker.fetch(post("/v1/projects/update", { name: "kitchen remodel", status: "Done", notes: "Finished early" }, await key()), env);
    expect(r.status).toBe(200);
    expect(cellsOf(writes[0])).toEqual({ "'To-Do & Repairs'!E6": "Done", "'To-Do & Repairs'!G6": "Finished early" });
  });

  it("renames a project everywhere its money is logged", async () => {
    const k = await key();
    const r = await worker.fetch(post("/v1/projects/update", { name: "Rent Ready", newName: "Make ready" }, k), env);
    expect(r.status).toBe(200);
    expect(cellsOf(writes[0])).toEqual({ "'Money Log'!J6": "Make ready" });
    const clash = await worker.fetch(post("/v1/projects/update", { name: "Rent Ready", newName: "kitchen remodel" }, k), env);
    expect(clash.status).toBe(409);
  });

  it("adds a new category at the end of the Lists category list", async () => {
    const r = await worker.fetch(post("/v1/categories", { name: "  Pest   control ", group: "Repairs" }, await key()), env);
    expect(r.status).toBe(200);
    expect(cellsOf(writes[0])).toEqual({ "'Lists'!G12": "Pest control", "'Lists'!H12": "Repairs" });
  });

  it("does not add a category twice, and needs a real group", async () => {
    const k = await key();
    const dup = (await (await worker.fetch(post("/v1/categories", { name: "rent", group: "Repairs" }, k), env)).json()) as { existed: boolean };
    expect(dup.existed).toBe(true);
    const bad = await worker.fetch(post("/v1/categories", { name: "Snacks", group: "Made up" }, k), env);
    expect(bad.status).toBe(400);
    expect(writes).toHaveLength(0);
  });

  it("starts a repair project on To-Do & Repairs and History", async () => {
    const r = await worker.fetch(
      post("/v1/projects", { name: "Fix the back fence", property: "Pine Duplex", unit: "Unit C", details: "Wind knocked it down", date: "2026-11-30" }, await key()),
      env,
    );
    expect(r.status).toBe(200);
    expect(cellsOf(writes[0])).toEqual({
      "'To-Do & Repairs'!A7": "Pine Duplex",
      "'To-Do & Repairs'!B7": "Unit C",
      "'To-Do & Repairs'!C7": "Fix the back fence",
      "'To-Do & Repairs'!D7": "Project",
      "'To-Do & Repairs'!E7": "In progress",
      "'To-Do & Repairs'!G7": "Wind knocked it down. Started in the Bair Bear app by Alex on 2026-11-30",
    });
    expect(cellsOf(writes[1])).toMatchObject({
      "'History'!A6": "2026-11-30",
      "'History'!B6": "Pine Duplex",
      "'History'!C6": "Unit C",
      "'History'!D6": "Project started: Fix the back fence",
    });
  });

  it("puts project spending on the History timeline too", async () => {
    const entry = {
      id: "1a2b3c4d-0000-4000-8000-000000000001",
      date: "2026-11-30",
      direction: "Out",
      property: "Lake Cottage",
      unit: "Main House",
      category: "Repairs / maintenance",
      amount: 412.5,
      currency: "USD",
      paymentMethod: "Card",
      person: "Alex",
      whose: "own",
      whatFor: "Cabinets",
      project: "Kitchen remodel",
      fee: null,
      receiptLink: "",
      onBehalfOf: "",
    };
    const r = await worker.fetch(post("/v1/entries", entry, await key()), env);
    expect(await r.json()).toEqual({ ok: true, row: 10 });
    expect(cellsOf(writes[0])["'Money Log'!J10"]).toBe("Kitchen remodel");
    expect(cellsOf(writes[1])).toEqual({
      "'History'!A6": "2026-11-30",
      "'History'!B6": "Lake Cottage",
      "'History'!C6": "Main House",
      "'History'!D6": "Kitchen remodel: expense",
      "'History'!E6": "412.5 USD paid for Repairs / maintenance. Cabinets. Card, logged by Alex (Money Log row 10).",
      "'History'!F6": "Bair Bear app",
    });
  });

  const sams = { row: 9, expect: { date: "2026-01-28", amount: 80, property: "Pine Duplex", direction: "Out" } };

  it("edits only the changed cells of the caller's own entry", async () => {
    const r = await worker.fetch(post("/v1/entries/update", { ...sams, changes: { amount: 85.5, whatFor: "Paint and brushes", category: "Rent" } }, await key("Sam")), env);
    expect(await r.json()).toEqual({ ok: true, row: 9 });
    expect(cellsOf(writes[0])).toEqual({ "'Money Log'!F9": 85.5, "'Money Log'!E9": "Rent", "'Money Log'!I9": "Paint and brushes" });
  });

  it("deletes an entry by clearing the app's columns but keeping the auto formulas", async () => {
    const r = await worker.fetch(post("/v1/entries/delete", sams, await key("Sam")), env);
    expect(await r.json()).toEqual({ ok: true, row: 9, deleted: true });
    const cells = cellsOf(writes[0]);
    expect(Object.keys(cells)).toHaveLength(14);
    expect(Object.values(cells).every((v) => v === "")).toBe(true);
    expect(cells["'Money Log'!K9"]).toBeUndefined();
    expect(cells["'Money Log'!L9"]).toBeUndefined();
  });

  it("refuses to change someone else's entry, or one that changed in the sheet", async () => {
    const r1 = await worker.fetch(post("/v1/entries/delete", sams, await key("Alex")), env);
    expect(r1.status).toBe(403);
    const r2 = await worker.fetch(post("/v1/entries/delete", { ...sams, expect: { ...sams.expect, amount: 81 } }, await key("Sam")), env);
    expect(r2.status).toBe(409);
    const r3 = await worker.fetch(post("/v1/entries/update", { ...sams, changes: { category: "Nope" } }, await key("Sam")), env);
    expect(r3.status).toBe(400);
    expect(writes).toHaveLength(0);
  });

  const fresh = {
    id: "2b3c4d5e-0000-4000-8000-000000000002",
    date: "2026-12-02",
    direction: "Out",
    property: "Maple House",
    unit: "",
    category: "Repairs / maintenance",
    amount: 75,
    currency: "USD",
    paymentMethod: "Card",
    person: "Alex",
    whose: "",
    whatFor: "Faucet",
    project: "",
    fee: null,
    receiptLink: "",
    onBehalfOf: "",
  };

  it("after a cut-off try, doesn't write the entry again if it already reached its row", async () => {
    await env.BAIR_KV.put(`entry:${fresh.id}`, JSON.stringify({ row: 10, pending: true }));
    extra["'Money Log'!A10:P10"] = [["2026-12-02", "Maple House", "", "Out", "Repairs / maintenance", 75, "USD", "", "Faucet"]];
    const r = await worker.fetch(post("/v1/entries", fresh, await key()), env);
    expect(await r.json()).toEqual({ ok: true, row: 10, duplicate: true });
    expect(writes).toHaveLength(0);
  });

  it("after a cut-off try that never reached the sheet, writes the entry", async () => {
    await env.BAIR_KV.put(`entry:${fresh.id}`, JSON.stringify({ row: 10, pending: true }));
    const r = await worker.fetch(post("/v1/entries", fresh, await key()), env);
    expect(await r.json()).toEqual({ ok: true, row: 10 });
    expect(writes).toHaveLength(1);
  });

  it("removes a deleted project payment's line from History, and rewrites it after an edit", async () => {
    extra["'Money Log'!A9:P9"] = [[46050, "Pine Duplex", "Unit B", "Out", "Repairs / maintenance", 80, "USD", "", "Paint", "Porch", "Upkeep", "Ready", "Sam", "Card"]];
    extra["'History'!A1:Z2000"] = [
      ...history,
      ["2026-01-28", "Pine Duplex", "Unit B", "Porch: expense", "80 USD paid for Repairs / maintenance. Paint. Card, logged by Sam (Money Log row 9).", "Bair Bear app"],
    ];
    const ed = await worker.fetch(post("/v1/entries/update", { ...sams, changes: { amount: 95 } }, await key("Sam")), env);
    expect(ed.status).toBe(200);
    expect(cellsOf(writes[1])).toEqual({
      "'History'!E6": "95 USD paid for Repairs / maintenance. Paint. Card, logged by Sam (Money Log row 9).",
      "'History'!A6": "2026-01-28",
    });
    writes = [];
    const del = await worker.fetch(post("/v1/entries/delete", sams, await key("Sam")), env);
    expect(del.status).toBe(200);
    expect(cellsOf(writes[1])).toEqual({
      "'History'!A6": "",
      "'History'!B6": "",
      "'History'!C6": "",
      "'History'!D6": "",
      "'History'!E6": "",
      "'History'!F6": "",
    });
  });

  it("sends every sheet write through the one-at-a-time lock, and reads straight through", async () => {
    const seen: string[] = [];
    env.SHEET_LOCK = {
      idFromName: () => "id",
      get: () => ({ fetch: async (req: Request) => (seen.push(new URL(req.url).pathname), Response.json({ ok: true, locked: true })) }),
    } as unknown as DurableObjectNamespace;
    const k = await key();
    expect(await (await worker.fetch(post("/v1/entries", fresh, k), env)).json()).toEqual({ ok: true, locked: true });
    await worker.fetch(post("/v1/entries/delete", sams, k), env);
    await worker.fetch(post("/v1/projects", { name: "Roof" }, k), env);
    const cfg = await worker.fetch(new Request("https://helper.test/v1/config", { headers: { authorization: `Bearer ${k}` } }), env);
    expect(cfg.status).toBe(200);
    expect(seen).toEqual(["/v1/entries", "/v1/entries/delete", "/v1/projects"]);
  });

  describe("monthly entries", () => {
    const intro = [["Monthly entries"], ["..."], [], [...RECURRING_HEADERS]];
    const tab = "'Monthly entries'!A1:Z500";
    it("starts one from an entry, once", async () => {
      extra[tab] = intro;
      extra["'Monthly entries'!A1:Z2000"] = intro;
      const k = await key();
      const r = await worker.fetch(post("/v1/recurring", { ...fresh, date: "2026-11-15" }, k), env);
      expect(await r.json()).toEqual({ ok: true, row: 5 });
      const cells = cellsOf(writes[0]);
      expect(cells).toMatchObject({ "'Monthly entries'!A5": "Yes", "'Monthly entries'!B5": 15, "'Monthly entries'!G5": 75, "'Monthly entries'!Q5": "'2026-11", "'Monthly entries'!R5": fresh.id, "'Monthly entries'!O5": "Alex" });
    });
    it("adds this month's row when its day comes, then remembers the month", async () => {
      extra[tab] = [...intro, RECURRING_HEADERS.map((h) => ({ Active: "Yes", Day: 1, Property: "Maple House", "In / Out": "Out", Category: "Repairs / maintenance", Amount: 40, Currency: "USD", "Started by": "Sam", "Last added": "2026-11", Id: "rule1234" } as Record<string, unknown>)[h] ?? "")];
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-02T14:00:00Z"));
      const waits: Promise<unknown>[] = [];
      await worker.scheduled({} as ScheduledController, env, { waitUntil: (p: Promise<unknown>) => waits.push(p) } as unknown as ExecutionContext);
      await Promise.all(waits);
      vi.useRealTimers();
      expect(cellsOf(writes[0])).toMatchObject({ "'Money Log'!A10": "2026-12-01", "'Money Log'!F10": 40, "'Money Log'!M10": "Sam", "'Money Log'!I10": "(monthly)" });
      expect(cellsOf(writes[1])).toEqual({ "'Monthly entries'!Q5": "'2026-12", "'Monthly entries'!S5": "" });
    });
    it("stops one", async () => {
      extra[tab] = [...intro, RECURRING_HEADERS.map((h) => ({ Active: "Yes", Day: 1, Property: "Maple House", Amount: 40, Id: "rule1234" } as Record<string, unknown>)[h] ?? "")];
      const r = await worker.fetch(post("/v1/recurring/stop", { id: "rule1234" }, await key()), env);
      expect(r.status).toBe(200);
      expect(cellsOf(writes[0])["'Monthly entries'!A5"]).toBe("No");
    });
  });
});
