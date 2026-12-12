// Bair Bear cloud helper: the only thing that holds the Google keys.
// Phones talk to this Worker; this Worker talks to the Google Sheet and Drive.
import { countWrongTry, familyNames, isKnownNetwork, rememberNetwork, sameText, signKey, tooManyTries, verifyKey, type PhoneKey } from "./auth";
import { addTab, batchGet, batchUpdate, ensureFolder, GoogleError, quoteTab, uploadFile } from "./google";
import { dueDate, parseRules, RECURRING_INTRO, RECURRING_TAB, ruleEntry, ruleRowValues, type Rule } from "./recurring";
import {
  buildRowValues,
  cleanName,
  colLetter,
  HISTORY_TAB,
  historyLineForEntry,
  LISTS_TAB,
  MONEY_LOG,
  PROJECT_TYPE,
  PROPERTY_WIDE,
  rowByHeaders,
  TODO_TAB,
  moneyLogColumns,
  nextEmptyOffset,
  parseConfig,
  safeText,
  shiftFormula,
  validateEntry,
  type Grid,
  type MoneyLogField,
} from "./sheet";
import type { AppConfig, EntryInput, Env } from "./types";
import { buildReport, driveFileName, FILES_HEADERS, FILES_TAB, filesRowValues, parseFiles, readUploadInfo, UPLOAD_MIME } from "./files";
import { headerIndex } from "./sheet";
import { kvMemo, setLockedHandler, type Memo } from "./lock";
import { listProjects, projectCellWrites } from "./projects";
import { MAX_SCAN_BYTES, SCAN_MIME, scanReceipt, ScanError, type ScanInput } from "./scan";

export { SheetLock } from "./lock";

const CONFIG_TTL_SECONDS = 300;
/** How long an entry or file id is remembered, so a late retry is still recognised. */
const SEEN_TTL = 60 * 60 * 24 * 90;
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    },
  });

/** Friendly error the app can show as-is. `code` lets the app pick its own wording and language. */
const oops = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  json({ ok: false, code, message, ...extra }, status);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,OPTIONS",
          "access-control-allow-headers": "authorization,content-type,x-entry-id",
          "access-control-max-age": "86400",
        },
      });
    }
    if (!env.SHEET_ID) {
      return oops(500, "setup", "The helper is missing its sheet id. Run `npx wrangler secret put SHEET_ID`.");
    }
    // Anything that writes to the sheet waits its turn, so two saves never land on the same row.
    if (env.SHEET_LOCK && req.method === "POST" && WRITE_PATHS.has(new URL(req.url).pathname.replace(/\/+$/, ""))) {
      return env.SHEET_LOCK.get(env.SHEET_LOCK.idFromName("sheet")).fetch(req);
    }
    return safeRoute(req, env, kvMemo(env));
  },
  scheduled: (event: ScheduledController, env: Env, ctx: ExecutionContext) => scheduled(event, env, ctx),
};

const WRITE_PATHS = new Set([
  "/v1/entries",
  "/v1/entries/update",
  "/v1/entries/delete",
  "/v1/categories",
  "/v1/projects",
  "/v1/projects/update",
  "/v1/files",
  "/v1/recurring",
  "/v1/recurring/stop",
]);

/** Once a day (the cron in wrangler.toml): add this month's monthly entries that have come due. */
async function scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
  const run = env.SHEET_LOCK
    ? env.SHEET_LOCK.get(env.SHEET_LOCK.idFromName("sheet")).fetch(new Request(`https://lock${CRON_PATH}`, { method: "POST" }))
    : runMonthly(env, kvMemo(env));
  ctx.waitUntil(Promise.resolve(run).then(() => undefined));
}
const CRON_PATH = "/internal/monthly";

async function safeRoute(req: Request, env: Env, memo: Memo): Promise<Response> {
  try {
    return await route(req, env, memo);
  } catch (err) {
    console.error(err);
    if (err instanceof GoogleError) return oops(502, "google", "The Google Sheet did not answer. Try again soon.");
    return oops(500, "server", "Something went wrong on our side.");
  }
}
// Inside the lock: the daily run (only ever sent by `scheduled` above; this path is never
// forwarded from the internet), or a phone's write.
setLockedHandler(async (req, env, memo) => {
  if (new URL(req.url).pathname === CRON_PATH) {
    try {
      return json({ ok: true, added: await runMonthly(env, memo) });
    } catch (err) {
      console.error("Monthly entries run failed", err);
      return oops(500, "server", "Monthly run failed.");
    }
  }
  return safeRoute(req, env, memo);
});

async function route(req: Request, env: Env, memo: Memo): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/health") return json({ ok: true });
  // The family's names are only shown to someone who already knows the family code.
  if (path === "/v1/family" && req.method === "POST") return family(req, env);
  if (path === "/v1/join" && req.method === "POST") return join(req, env);

  const me = await verifyKey(env, (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "") || null);
  if (!me) return oops(401, "signed_out", "Please type the family code again.");

  if (path === "/v1/config" && req.method === "GET") return json({ ok: true, config: await getConfig(env, url.searchParams.has("fresh")) });
  if (path === "/v1/entries" && req.method === "POST") return addEntry(req, env, me, memo);
  if (path === "/v1/entries/mine" && req.method === "GET") return myEntries(env, me);
  if (path === "/v1/entries/update" && req.method === "POST") return changeEntry(req, env, me, "update");
  if (path === "/v1/entries/delete" && req.method === "POST") return changeEntry(req, env, me, "delete");
  if (path === "/v1/categories" && req.method === "POST") return addCategory(req, env, me);
  if (path === "/v1/projects" && req.method === "POST") return addProject(req, env, me);
  if (path === "/v1/projects" && req.method === "GET") return projectsOverview(env);
  if (path === "/v1/projects/update" && req.method === "POST") return changeProject(req, env, me);
  if (path === "/v1/receipts" && req.method === "POST") return addReceipt(req, env, url);
  if (path === "/v1/receipts/read" && req.method === "POST") return readReceipt(req, env, me);
  if (path === "/v1/rate" && req.method === "GET") return rate(env, url);
  if (path === "/v1/files" && req.method === "POST") return addFile(req, env, url, me, memo);
  if (path === "/v1/files" && req.method === "GET") return listFiles(env, url);
  if (path === "/v1/report" && req.method === "GET") return report(env, url);
  if (path === "/v1/recurring" && req.method === "GET") return listMonthly(env);
  if (path === "/v1/recurring" && req.method === "POST") return addMonthly(req, env, me);
  if (path === "/v1/recurring/stop" && req.method === "POST") return stopMonthly(req, env, me);
  return oops(404, "not_found", "Not found");
}

/** Checks the family code, with limits per network address and for everyone together. */
async function checkCode(req: Request, env: Env, code: string): Promise<Response | null> {
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  const right = !!env.FAMILY_CODE && sameText(code, env.FAMILY_CODE);
  // A network the family has signed in from before (home Wi-Fi) is never shut out by someone's
  // wrong guesses: the right code always works there.
  if (right && (await isKnownNetwork(env, ip))) return null;
  if (await tooManyTries(env, ip)) return oops(429, "too_many_tries", "Too many tries. Please wait an hour and try again.");
  if (!right) {
    await countWrongTry(env, ip);
    return oops(403, "wrong_code", "That family code doesn't match.");
  }
  await rememberNetwork(env, ip);
  return null;
}

async function family(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown };
  const bad = await checkCode(req, env, typeof body.code === "string" ? body.code.trim() : "");
  return bad ?? json({ ok: true, names: familyNames(env) });
}

async function join(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; name?: unknown };
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const bad = await checkCode(req, env, code);
  if (bad) return bad;
  if (!familyNames(env).includes(name)) return oops(400, "unknown_name", "Pick your name from the list.");
  return json({ ok: true, name, key: await signKey(env, name) });
}

async function getConfig(env: Env, fresh = false): Promise<AppConfig> {
  if (!fresh) {
    const hit = await env.BAIR_KV.get<AppConfig>("config", "json");
    if (hit) return hit;
  }
  const [props, units, lists, todo, log] = await batchGet(env, [
    `${quoteTab("Properties")}!A1:Z60`,
    `${quoteTab("Units & Rent")}!A1:Z200`,
    `${quoteTab(LISTS_TAB)}!A1:AH200`,
    `${quoteTab(TODO_TAB)}!A1:H1000`,
    `${quoteTab(MONEY_LOG)}!A1:P5000`,
  ]);
  const config = parseConfig(props, units, lists, familyNames(env), todo, log);
  await env.BAIR_KV.put("config", JSON.stringify(config), { expirationTtl: CONFIG_TTL_SECONDS });
  return config;
}

async function addEntry(req: Request, env: Env, me: PhoneKey, memo: Memo): Promise<Response> {
  const raw = await req.json().catch(() => null);
  let config = await getConfig(env);
  let { entry, problems } = validateEntry(raw, config);
  if (problems.length) {
    // A house or category may have just been added to the sheet: try once more with fresh lists.
    config = await getConfig(env, true);
    ({ entry, problems } = validateEntry(raw, config));
  }
  if (!entry) return oops(400, "invalid", "Some answers need another look.", { problems });
  const done = await writeEntry(env, entry, me.n, memo);
  return json(done.duplicate ? { ok: true, row: done.row, duplicate: true } : { ok: true, row: done.row });
}

/** Writes one checked entry to the next empty Money Log row, exactly once per entry id. */
async function writeEntry(env: Env, entry: EntryInput, loggedByName: string, memo: Memo): Promise<{ row: number; duplicate?: boolean }> {
  // Phones retry when the signal drops; the id makes sure a retry never adds a second row.
  const seenKey = `entry:${entry.id}`;
  const tab = quoteTab(MONEY_LOG);
  const [top] = await batchGet(env, [`${tab}!A1:Z10`]);
  const { headerRow, cols } = moneyLogColumns(top);
  // (Ids saved before the one-at-a-time writes started are still in KV.)
  const seen = (await memo.get<{ row: number; pending?: boolean }>(seenKey)) ?? (await env.BAIR_KV.get<{ row: number; pending?: boolean }>(seenKey, "json"));
  if (seen && !seen.pending) return { row: seen.row, duplicate: true };
  if (seen?.pending) {
    // The last try was cut off mid-write (the phone gave up waiting). If the row it was
    // writing holds this entry, it made it: don't write it twice.
    const lastCol = colLetter(Math.max(...Object.values(cols)));
    const [got] = await batchGet(env, [`${tab}!A${seen.row}:${lastCol}${seen.row}`], "UNFORMATTED_VALUE");
    const r = got?.[0] ?? [];
    const pick = (f: MoneyLogField) => r[cols[f]] ?? "";
    if (
      sheetDate(pick("date")) === entry.date &&
      Number(pick("amount")) === entry.amount &&
      String(pick("property")) === entry.property &&
      String(pick("whatFor")) === safeText(entry.whatFor)
    ) {
      await memo.put(seenKey, { row: seen.row }, SEEN_TTL);
      return { row: seen.row, duplicate: true };
    }
  }
  const firstDataRow = headerRow + 2; // 1-based sheet row just under the headers
  const dateCol = colLetter(cols.date);
  const [dates] = await batchGet(env, [`${tab}!${dateCol}${firstDataRow}:${dateCol}`]);
  const row = firstDataRow + nextEmptyOffset(dates);

  const values = buildRowValues(entry, loggedByName);
  const data: { range: string; values: Grid }[] = (Object.keys(values) as MoneyLogField[]).map((f) => ({
    range: `${tab}!${colLetter(cols[f])}${row}`,
    values: [[values[f]]],
  }));

  // The two grey auto columns (Group, Check) are pre-filled with formulas down the sheet.
  // If this row is past the end of them, copy the formulas from the first data row.
  const auto = (top[headerRow] ?? [])
    .map((h, i) => ({ h: String(h ?? ""), i }))
    .filter((x) => /\(auto\)\s*$/i.test(x.h));
  if (auto.length) {
    const ranges = auto.flatMap((a) => [`${tab}!${colLetter(a.i)}${row}`, `${tab}!${colLetter(a.i)}${firstDataRow}`]);
    const got = await batchGet(env, ranges, "FORMULA");
    auto.forEach((a, k) => {
      const here = String(got[k * 2]?.[0]?.[0] ?? "");
      const template = String(got[k * 2 + 1]?.[0]?.[0] ?? "");
      if (!here && template.startsWith("=")) {
        data.push({ range: `${tab}!${colLetter(a.i)}${row}`, values: [[shiftFormula(template, firstDataRow, row)]] });
      }
    });
  }

  await memo.put(seenKey, { row, pending: true }, SEEN_TTL);
  await batchUpdate(env, data);
  await memo.put(seenKey, { row }, SEEN_TTL);

  // Money tied to a project also goes on the house's History timeline. If this step fails the
  // Money Log row is already safe, so it is logged rather than reported to the phone.
  if (entry.project) {
    try {
      await addHistoryForEntry(env, entry, values.loggedBy as string, row);
    } catch (err) {
      console.error("History row failed", err);
    }
  }
  return { row };
}

const historyUnit = (unit: string, sharedLabel: string) => (!unit || unit === sharedLabel ? PROPERTY_WIDE : unit);

/** Writes one row to a tab, after its last filled row (judged by the first column of the header). */
async function appendByHeaders(env: Env, tab: string, required: string[], values: Record<string, string | number>): Promise<number> {
  const q = quoteTab(tab);
  const [grid] = await batchGet(env, [`${q}!A1:Z2000`]);
  const { headerRow, cells } = rowByHeaders(grid, required, values);
  const firstCol = cells.reduce((m, c) => Math.min(m, c.col), Number.MAX_SAFE_INTEGER);
  let last = headerRow;
  for (let r = headerRow + 1; r < grid.length; r++) {
    if (String(grid[r]?.[firstCol] ?? "").trim()) last = r;
  }
  const row = last + 2; // 0-based "last" to the 1-based row after it
  await batchUpdate(
    env,
    cells.map((c) => ({ range: `${q}!${colLetter(c.col)}${row}`, values: [[c.value]] })),
  );
  return row;
}

/**
 * Finds the History line written for a Money Log row ("… (Money Log row 42).") and clears it
 * (`next` null) or rewrites its date and text after an edit.
 */
async function syncHistoryLine(
  env: Env,
  rowNum: number,
  next: (Pick<EntryInput, "date" | "amount" | "currency" | "direction" | "category" | "whatFor" | "paymentMethod"> & { loggedBy: string }) | null,
) {
  const q = quoteTab(HISTORY_TAB);
  const [grid] = await batchGet(env, [`${q}!A1:Z2000`]);
  const marker = `(Money Log row ${rowNum})`;
  let at = -1;
  grid.forEach((r, i) => {
    if ((r ?? []).some((v) => String(v ?? "").includes(marker))) at = i;
  });
  if (at < 0) return;
  const { headerRow } = rowByHeaders(grid, ["Date / period", "Property", "Record"], {});
  if (at <= headerRow) return;
  const head = grid[headerRow] ?? [];
  const sheetRow = at + 1;
  const col = (name: string) => {
    const i = headerIndex(head, name);
    return i >= 0 ? i : head.findIndex((h) => String(h ?? "").trim().toLowerCase().startsWith(name.toLowerCase()));
  };
  if (!next) {
    const names = ["Date / period", "Property", "Unit", "Record", "What the record shows", "Source"];
    const cells = names.map(col).filter((i) => i >= 0);
    await batchUpdate(env, cells.map((i) => ({ range: `${q}!${colLetter(i)}${sheetRow}`, values: [[""]] })));
    return;
  }
  const shows = col("What the record shows");
  const when = col("Date / period");
  const data: { range: string; values: Grid }[] = [];
  if (shows >= 0) {
    data.push({ range: `${q}!${colLetter(shows)}${sheetRow}`, values: [[safeText(historyLineForEntry(next as unknown as EntryInput, next.loggedBy, rowNum))]] });
  }
  if (when >= 0) data.push({ range: `${q}!${colLetter(when)}${sheetRow}`, values: [[next.date]] });
  if (data.length) await batchUpdate(env, data);
}

async function addHistoryForEntry(env: Env, e: EntryInput, loggedBy: string, row: number) {
  const config = await getConfig(env);
  await appendByHeaders(env, HISTORY_TAB, ["Date / period", "Property", "Record"], {
    "Date / period": e.date,
    Property: e.property,
    Unit: historyUnit(e.unit, config.sharedUnitLabel),
    Record: `${e.project}: ${e.direction === "In" ? "money in" : "expense"}`,
    "What the record shows": historyLineForEntry(e, loggedBy, row),
    Source: e.receiptLink || "Bair Bear app",
  });
}

/** A new category at the bottom of the Lists tab's Category list, with its Money Summary group. */
async function addCategory(req: Request, env: Env, me: PhoneKey): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; group?: unknown };
  const name = cleanName(body.name, 50);
  if (name.length < 2) return oops(400, "invalid", "Please type a name for the new category.");
  const config = await getConfig(env, true);
  const existing = config.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (existing) return json({ ok: true, category: existing, existed: true });
  const group = cleanName(body.group, 50);
  if (!config.categoryGroups.includes(group)) return oops(400, "invalid", "Pick which group it belongs to.");

  const q = quoteTab(LISTS_TAB);
  const [grid] = await batchGet(env, [`${q}!A1:AH200`]);
  const { headerRow, cells } = rowByHeaders(grid, ["Category"], { Category: name, Group: group });
  const catCol = cells[0].col;
  // The list ends at its first blank cell; the new name goes there so dropdowns pick it up.
  let r = headerRow + 1;
  while (r < grid.length && String(grid[r]?.[catCol] ?? "").trim()) r++;
  const row = r + 1;
  await batchUpdate(env, cells.map((c) => ({ range: `${q}!${colLetter(c.col)}${row}`, values: [[c.value]] })));
  console.log(`Category "${name}" (${group}) added by ${me.n} on Lists row ${row}`);
  const fresh = await getConfig(env, true);
  return json({ ok: true, category: fresh.categories.find((c) => c.name === name) ?? { name, group, side: "out" }, config: fresh });
}

/** A new repair project: a "Project" row on To-Do & Repairs and a "Project started" line on History. */
async function addProject(req: Request, env: Env, me: PhoneKey): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; property?: unknown; unit?: unknown; details?: unknown; date?: unknown };
  const name = cleanName(body.name, 80);
  if (name.length < 2) return oops(400, "invalid", "Please type a name for the project.");
  const config = await getConfig(env, true);
  const existing = config.projects.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) return json({ ok: true, project: existing, existed: true, config });
  const property = config.properties.find((p) => p.name === body.property);
  if (!property) return oops(400, "invalid", "Pick which house the project is for.");
  const unitIn = cleanName(body.unit, 80);
  if (unitIn && unitIn !== config.sharedUnitLabel && !property.units.some((u) => u.name === unitIn)) {
    return oops(400, "invalid", "Pick a unit from the list.");
  }
  const unit = historyUnit(unitIn, config.sharedUnitLabel);
  const details = cleanName(body.details, 300);
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : new Date().toISOString().slice(0, 10);

  await appendByHeaders(env, TODO_TAB, ["Property", "Type", "Status"], {
    Property: property.name,
    "Unit / area": unit,
    "What needs doing": name,
    Type: PROJECT_TYPE,
    Status: "In progress",
    "Notes / source": [details, `Started in the Bair Bear app by ${me.n} on ${date}`].filter(Boolean).join(". "),
  });
  await appendByHeaders(env, HISTORY_TAB, ["Date / period", "Property", "Record"], {
    "Date / period": date,
    Property: property.name,
    Unit: unit,
    Record: `Project started: ${name}`,
    "What the record shows": details || `Repair project started by ${me.n}.`,
    Source: "Bair Bear app",
  });
  const fresh = await getConfig(env, true);
  return json({ ok: true, project: fresh.projects.find((p) => p.name === name) ?? { name, property: property.name, unit, status: "In progress" }, config: fresh });
}

/** Every project with its house, status, notes and money so far. */
async function projectsOverview(env: Env): Promise<Response> {
  const [todo, log] = await batchGet(env, [`${quoteTab(TODO_TAB)}!A1:H1000`, `${quoteTab(MONEY_LOG)}!A1:P5000`]);
  return json({ ok: true, projects: listProjects(todo, log) });
}

/** Renames a project (everywhere its name is used), or changes its status or notes on To-Do & Repairs. */
async function changeProject(req: Request, env: Env, me: PhoneKey): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; newName?: unknown; status?: unknown; notes?: unknown };
  const name = cleanName(body.name, 120);
  const newName = body.newName === undefined ? undefined : cleanName(body.newName, 80);
  const status = body.status === undefined ? undefined : cleanName(body.status, 40);
  const notes = body.notes === undefined ? undefined : cleanName(body.notes, 500);
  if (!name) return oops(400, "invalid", "Pick a project.");
  if (newName !== undefined && newName.length < 2) return oops(400, "invalid", "Please type a name for the project.");
  const [todo, log] = await batchGet(env, [`${quoteTab(TODO_TAB)}!A1:H1000`, `${quoteTab(MONEY_LOG)}!A1:P5000`]);
  const all = listProjects(todo, log);
  const project = all.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (!project) return oops(404, "not_found", "That project isn't in the sheet any more.");
  if (newName && newName.toLowerCase() !== name.toLowerCase() && all.some((p) => p.name.toLowerCase() === newName.toLowerCase())) {
    return oops(409, "exists", "Another project already has that name.");
  }
  const monthly = newName && newName !== project.name ? await readMonthly(env) : null;
  const writes = projectCellWrites(todo, log, monthly, { name: project.name, newName, status, notes });
  if (writes.length) await batchUpdate(env, writes);
  console.log(`Project "${project.name}" changed by ${me.n}: ${writes.length} cells`);
  const fresh = await getConfig(env, true);
  const [todo2, log2] = writes.length ? await batchGet(env, [`${quoteTab(TODO_TAB)}!A1:H1000`, `${quoteTab(MONEY_LOG)}!A1:P5000`]) : [todo, log];
  return json({ ok: true, projects: listProjects(todo2, log2), config: fresh });
}

async function myEntries(env: Env, me: PhoneKey): Promise<Response> {
  const tab = quoteTab(MONEY_LOG);
  const [top] = await batchGet(env, [`${tab}!A1:Z10`]);
  const { headerRow, cols } = moneyLogColumns(top);
  const first = headerRow + 2;
  const lastCol = colLetter(Math.max(...Object.values(cols)));
  const [rows] = await batchGet(env, [`${tab}!A${first}:${lastCol}`], "UNFORMATTED_VALUE");
  const pick = (r: Grid[number], f: MoneyLogField) => r?.[cols[f]] ?? "";
  const mine = rows
    .map((r, i) => ({ r, row: first + i }))
    .filter(({ r }) => {
      const by = String(pick(r, "loggedBy"));
      return by === me.n || by.startsWith(`${me.n} for `);
    })
    .slice(-20)
    .reverse()
    .map(({ r, row }) => ({
      row,
      date: sheetDate(pick(r, "date")),
      property: pick(r, "property"),
      unit: pick(r, "unit"),
      direction: pick(r, "direction"),
      category: pick(r, "category"),
      amount: pick(r, "amount"),
      currency: pick(r, "currency"),
      paymentMethod: pick(r, "paymentMethod"),
      receiptLink: pick(r, "receiptLink"),
      whatFor: pick(r, "whatFor"),
      project: pick(r, "project"),
    }));
  return json({ ok: true, entries: mine });
}

const isMine = (by: string, me: PhoneKey) => by === me.n || by.startsWith(`${me.n} for `);

/**
 * Edits or clears one of the caller's own Money Log rows. The phone sends what it showed
 * (date, amount, property, In/Out) so a row that moved or changed in the sheet is never touched.
 * Only the app's own columns are written; the grey auto formulas stay in place.
 */
async function changeEntry(req: Request, env: Env, me: PhoneKey, action: "update" | "delete"): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { row?: unknown; expect?: Record<string, unknown>; changes?: Record<string, unknown> };
  const rowNum = body.row;
  if (typeof rowNum !== "number" || !Number.isInteger(rowNum) || rowNum < 2 || rowNum > 100000) return oops(400, "invalid", "Missing row.");
  const tab = quoteTab(MONEY_LOG);
  const [top] = await batchGet(env, [`${tab}!A1:Z10`]);
  const { headerRow, cols } = moneyLogColumns(top);
  if (rowNum < headerRow + 2) return oops(400, "invalid", "Missing row.");
  const lastCol = colLetter(Math.max(...Object.values(cols)));
  const [got] = await batchGet(env, [`${tab}!A${rowNum}:${lastCol}${rowNum}`], "UNFORMATTED_VALUE");
  const r = got?.[0] ?? [];
  const pick = (f: MoneyLogField) => r[cols[f]] ?? "";
  if (!isMine(String(pick("loggedBy")), me)) return oops(403, "not_yours", "Only the person who logged an entry can change it.");
  const ex = body.expect ?? {};
  const same =
    sheetDate(pick("date")) === String(ex.date ?? "") &&
    Number(pick("amount")) === Number(ex.amount) &&
    String(pick("property")) === String(ex.property ?? "") &&
    String(pick("direction")) === String(ex.direction ?? "");
  if (!same) return oops(409, "changed", "This entry changed in the sheet. Please refresh the list and try again.");

  const cell = (f: MoneyLogField, v: string | number) => ({ range: `${tab}!${colLetter(cols[f])}${rowNum}`, values: [[v]] });

  if (action === "delete") {
    await batchUpdate(env, (Object.keys(cols) as MoneyLogField[]).map((f) => cell(f, "")));
    console.log(`Money Log row ${rowNum} cleared by ${me.n}`);
    // Its line on the History timeline goes too, so the house's story matches the money.
    if (String(pick("project")).trim()) {
      try {
        await syncHistoryLine(env, rowNum, null);
      } catch (err) {
        console.error("History line not removed", err);
      }
    }
    return json({ ok: true, row: rowNum, deleted: true });
  }

  const c = body.changes ?? {};
  let config = await getConfig(env);
  const problems: string[] = [];
  const data: { range: string; values: Grid }[] = [];
  const check = () => {
    problems.length = 0;
    data.length = 0;
    if (c.amount !== undefined) {
      const a = c.amount;
      if (typeof a !== "number" || !Number.isFinite(a) || a <= 0 || a >= 1e10) problems.push("amount must be a positive number");
      else data.push(cell("amount", Math.round(a * 100) / 100));
    }
    if (c.date !== undefined) {
      const d = String(c.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) problems.push("date must look like 2026-11-28");
      else data.push(cell("date", d));
    }
    if (c.category !== undefined) {
      const name = String(c.category);
      if (!config.categories.some((x) => x.name === name)) problems.push(`unknown category "${name}"`);
      else data.push(cell("category", safeText(name)));
    }
    if (c.unit !== undefined) {
      const u = String(c.unit);
      const prop = config.properties.find((x) => x.name === String(pick("property")));
      if (u && u !== config.sharedUnitLabel && !prop?.units.some((x) => x.name === u)) problems.push(`unknown unit "${u}"`);
      else data.push(cell("unit", safeText(u)));
    }
    if (c.whatFor !== undefined) {
      const w = String(c.whatFor).trim();
      if (w.length > 500) problems.push("whatFor is too long");
      else data.push(cell("whatFor", safeText(w)));
    }
  };
  check();
  if (problems.length) {
    config = await getConfig(env, true);
    check();
  }
  if (problems.length) return oops(400, "invalid", "Some answers need another look.", { problems });
  if (!data.length) return json({ ok: true, row: rowNum, unchanged: true });
  await batchUpdate(env, data);
  console.log(`Money Log row ${rowNum} edited by ${me.n}`);
  if (String(pick("project")).trim()) {
    const now = (f: MoneyLogField) => (c[f] !== undefined ? c[f] : pick(f));
    try {
      await syncHistoryLine(env, rowNum, {
        date: String(c.date ?? sheetDate(pick("date"))),
        amount: Number(now("amount")),
        currency: String(pick("currency")),
        direction: String(pick("direction")) as EntryInput["direction"],
        category: String(now("category")),
        whatFor: String(now("whatFor")),
        paymentMethod: String(pick("paymentMethod")),
        loggedBy: String(pick("loggedBy")),
      });
    } catch (err) {
      console.error("History line not updated", err);
    }
  }
  return json({ ok: true, row: rowNum });
}

async function addReceipt(req: Request, env: Env, url: URL): Promise<Response> {
  const id = req.headers.get("x-entry-id") ?? "";
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return oops(400, "invalid", "Missing entry id.");
  const seen = await env.BAIR_KV.get(`receipt:${id}`);
  if (seen) return json({ ok: true, link: seen, duplicate: true });

  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!["image/jpeg", "image/png", "image/heic", "image/heif", "image/webp", "application/pdf"].includes(mime)) {
    return oops(415, "bad_type", "Receipts must be a photo or a PDF.");
  }
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_RECEIPT_BYTES) return oops(413, "too_big", "That file is too big.");

  const config = await getConfig(env);
  const property = url.searchParams.get("property") ?? "";
  const house = config.properties.find((p) => p.name === property)?.name ?? "Other";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") ?? "") ? url.searchParams.get("date")! : new Date().toISOString().slice(0, 10);
  const amount = (url.searchParams.get("amount") ?? "").replace(/[^0-9.]/g, "").slice(0, 14);
  const currency = (url.searchParams.get("currency") ?? "").replace(/[^A-Z]/g, "").slice(0, 3);
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heic", "image/webp": "webp", "application/pdf": "pdf" }[mime];
  const safeHouse = house.replace(/[^\p{L}\p{N}]+/gu, "");
  const name = `${date}_${safeHouse}${amount ? `_${amount}${currency}` : ""}_${id.slice(0, 6)}.${ext}`;

  const root = /^[A-Za-z0-9_-]{10,}$/.test(env.RECEIPTS_FOLDER_ID ?? "")
    ? env.RECEIPTS_FOLDER_ID
    : await ensureFolder(env, "root", "Bair Bear Receipts");
  const yearFolder = await ensureFolder(env, root, date.slice(0, 4));
  const houseFolder = await ensureFolder(env, yearFolder, house);
  const file = await uploadFile(env, houseFolder, name, mime, bytes);
  await env.BAIR_KV.put(`receipt:${id}`, file.webViewLink, { expirationTtl: 60 * 60 * 24 * 90 });
  return json({ ok: true, link: file.webViewLink });
}

/** How many receipts one person can have Bear read in a day (keeps the AI bill small). */
const SCANS_PER_DAY = 60;

/**
 * Bear reads a receipt photo and suggests the entry. Nothing is saved: the phone shows the guess
 * for the person to check, and the photo goes to Drive later with the entry, as usual.
 */
async function readReceipt(req: Request, env: Env, me: PhoneKey): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) return oops(503, "no_ai", "Receipt reading is not set up yet.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const image = typeof body?.image === "string" ? body.image.replace(/^data:[^,]*,/, "").replace(/\s+/g, "") : "";
  const mime = typeof body?.mime === "string" ? body.mime : "";
  if (!(SCAN_MIME as readonly string[]).includes(mime)) return oops(415, "bad_type", "Bear can read JPEG, PNG or WebP photos.");
  if (!image || !/^[A-Za-z0-9+/]+=*$/.test(image)) return oops(400, "invalid", "Missing photo.");
  if ((image.length * 3) / 4 > MAX_SCAN_BYTES) return oops(413, "too_big", "That photo is too big.");

  const today = typeof body?.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
  const countKey = `scans:${me.n}:${today}`;
  const used = Number((await env.BAIR_KV.get(countKey)) ?? 0);
  if (used >= SCANS_PER_DAY) return oops(429, "too_many_scans", "That's a lot of receipts for one day. Please type the rest in.");
  await env.BAIR_KV.put(countKey, String(used + 1), { expirationTtl: 60 * 60 * 48 });

  const config = await getConfig(env);
  const names = familyNames(env);
  const person = typeof body?.person === "string" && names.includes(body.person) ? body.person : me.n;
  const input: ScanInput = {
    image,
    mime,
    direction: body?.direction === "In" || body?.direction === "Out" ? body.direction : "",
    lang: body?.lang === "es" ? "es" : "en",
    today,
    person,
    usualHouses: Array.isArray(body?.usualHouses)
      ? body.usualHouses.filter((h): h is string => typeof h === "string" && config.properties.some((p) => p.name === h)).slice(0, 3)
      : [],
  };
  try {
    return json({ ok: true, guess: await scanReceipt(env.ANTHROPIC_API_KEY, config, input) });
  } catch (err) {
    if (err instanceof ScanError) return oops(err.code === "busy" ? 503 : err.code === "no_ai" ? 503 : 422, err.code, err.message);
    throw err;
  }
}

/**
 * A document, receipt or unit photo for a house. The file goes to Drive under
 * "Bair Bear Files/<house>" and a row with its link goes on the Files tab.
 */
async function addFile(req: Request, env: Env, url: URL, me: PhoneKey, memo: Memo): Promise<Response> {
  const id = req.headers.get("x-entry-id") ?? "";
  const { info, problems } = readUploadInfo(id, url.searchParams);
  if (!info) return oops(400, "invalid", "Some answers need another look.", { problems });
  type Seen = { link: string; row: number; fileId?: string; pending?: boolean };
  const seen = (await memo.get<Seen>(`file:${id}`)) ?? (await env.BAIR_KV.get<Seen>(`file:${id}`, "json"));
  if (seen && !seen.pending) return json({ ok: true, link: seen.link, row: seen.row, duplicate: true });

  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  const ext = UPLOAD_MIME[mime];
  if (!ext) return oops(415, "bad_type", "Documents must be a photo or a PDF.");
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_RECEIPT_BYTES) return oops(413, "too_big", "That file is too big.");

  let config = await getConfig(env);
  if (!config.properties.some((p) => p.name === info.property)) config = await getConfig(env, true);
  const house = config.properties.find((p) => p.name === info.property);
  if (!house) return oops(400, "invalid", "Pick a house from the list.", { problems: [`unknown property "${info.property}"`] });

  // Receipts sit with the other receipts; everything else in a Files folder per house.
  const rootName = info.kind === "receipt" ? "Bair Bear Receipts" : "Bair Bear Files";
  const root =
    info.kind === "receipt" && /^[A-Za-z0-9_-]{10,}$/.test(env.RECEIPTS_FOLDER_ID ?? "")
      ? env.RECEIPTS_FOLDER_ID
      : await ensureFolder(env, "root", rootName);
  // A retry after a cut-off try reuses the Drive copy it already made.
  let file: { id: string; webViewLink: string };
  if (seen?.pending && seen.fileId) file = { id: seen.fileId, webViewLink: seen.link };
  else {
    const parent = info.kind === "receipt" ? await ensureFolder(env, root, info.date.slice(0, 4)) : root;
    const houseFolder = await ensureFolder(env, parent, house.name);
    file = await uploadFile(env, houseFolder, driveFileName(info, ext), mime, bytes);
  }

  // The Files row. The Open cell is a formula, so it is written as-is (not escaped like text).
  const values = filesRowValues(info, file.webViewLink, me.n);
  const { Open, ...textValues } = values;
  const q = quoteTab(FILES_TAB);
  // Read as formulas so the Open links (and the Drive file ids in them) can be seen.
  const [grid] = await batchGet(env, [`${q}!A1:Z2000`], "FORMULA");
  const { headerRow, cells } = rowByHeaders(grid, FILES_HEADERS, textValues);
  const openCol = headerIndex(grid[headerRow] ?? [], "Open");
  const firstCol = cells.reduce((m, c) => Math.min(m, c.col), Number.MAX_SAFE_INTEGER);
  let last = headerRow;
  for (let r = headerRow + 1; r < grid.length; r++) {
    if (String(grid[r]?.[firstCol] ?? "").trim()) last = r;
  }
  // That cut-off try may also have written its row already.
  const written = seen?.pending ? grid.findIndex((r) => (r ?? []).some((v) => String(v ?? "").includes(file.id))) : -1;
  if (written > headerRow) {
    await memo.put(`file:${id}`, { link: file.webViewLink, row: written + 1 }, SEEN_TTL);
    return json({ ok: true, link: file.webViewLink, row: written + 1, duplicate: true });
  }
  const row = last + 2;
  await memo.put(`file:${id}`, { link: file.webViewLink, row, fileId: file.id, pending: true }, SEEN_TTL);
  await batchUpdate(env, [
    ...cells.map((c) => ({ range: `${q}!${colLetter(c.col)}${row}`, values: [[c.value]] })),
    { range: `${q}!${colLetter(openCol)}${row}`, values: [[Open]] },
  ]);
  await memo.put(`file:${id}`, { link: file.webViewLink, row }, SEEN_TTL);
  return json({ ok: true, link: file.webViewLink, row });
}

/** Every row of the Files tab, optionally for one house, newest first. */
async function listFiles(env: Env, url: URL): Promise<Response> {
  const property = url.searchParams.get("property") ?? "";
  const [grid] = await batchGet(env, [`${quoteTab(FILES_TAB)}!A1:Z2000`], "FORMULA");
  const files = parseFiles(grid)
    .filter((f) => !property || f.property === property || f.property === "All properties")
    .reverse();
  return json({ ok: true, files });
}

/** Money in and out for a house (or all houses), optionally one project, for a month, a year or all time. */
async function report(env: Env, url: URL): Promise<Response> {
  const property = url.searchParams.get("property") ?? "";
  const project = (url.searchParams.get("project") ?? "").slice(0, 120);
  const year = Number(url.searchParams.get("year") ?? 0);
  const month = Number(url.searchParams.get("month") ?? 0);
  if (!Number.isInteger(year) || (year !== 0 && (year < 2000 || year > 2100))) return oops(400, "invalid", "Pick a year.");
  if (!Number.isInteger(month) || month < 0 || month > 12) return oops(400, "invalid", "Pick a month.");
  const tab = quoteTab(MONEY_LOG);
  const [top] = await batchGet(env, [`${tab}!A1:Z10`]);
  const { headerRow, cols } = moneyLogColumns(top);
  const lastCol = colLetter(Math.max(...Object.values(cols)));
  const [rows] = await batchGet(env, [`${tab}!A${headerRow + 2}:${lastCol}`], "UNFORMATTED_VALUE");
  return json({ ok: true, report: buildReport(rows, cols, property, year, month, project) });
}

// ---------- monthly entries ----------

/** The Monthly entries tab, or null when nobody has started one yet. */
async function readMonthly(env: Env): Promise<Grid | null> {
  try {
    const [grid] = await batchGet(env, [`${quoteTab(RECURRING_TAB)}!A1:Z500`]);
    return grid;
  } catch (err) {
    if (err instanceof GoogleError && err.status === 400) return null; // no such tab
    throw err;
  }
}

const publicRule = (x: Rule) => ({
  id: x.id,
  day: x.day,
  property: x.property,
  unit: x.unit,
  direction: x.direction,
  category: x.category,
  amount: x.amount,
  currency: x.currency,
  whatFor: x.whatFor,
  project: x.project,
  startedBy: x.startedBy,
  lastAdded: x.lastAdded,
});

async function listMonthly(env: Env): Promise<Response> {
  const grid = await readMonthly(env);
  const rules = grid ? parseRules(grid).rules.filter((x) => x.active && x.id) : [];
  return json({ ok: true, rules: rules.map(publicRule) });
}

/** Starts a monthly entry from one just recorded (same fields; its day of the month is the entry's). */
async function addMonthly(req: Request, env: Env, me: PhoneKey): Promise<Response> {
  const raw = await req.json().catch(() => null);
  let config = await getConfig(env);
  let { entry, problems } = validateEntry(raw, config);
  if (problems.length) {
    config = await getConfig(env, true);
    ({ entry, problems } = validateEntry(raw, config));
  }
  if (!entry) return oops(400, "invalid", "Some answers need another look.", { problems });
  let grid = await readMonthly(env);
  if (!grid) {
    await addTab(env, RECURRING_TAB, RECURRING_INTRO);
    grid = RECURRING_INTRO;
  } else if (!grid.length) {
    // The tab is there but empty: give it its headings.
    await batchUpdate(env, [{ range: `${quoteTab(RECURRING_TAB)}!A1`, values: RECURRING_INTRO }]);
    grid = RECURRING_INTRO;
  }
  const { rules } = parseRules(grid);
  const existing = rules.find((x) => x.id === entry.id);
  if (existing) return json({ ok: true, rule: publicRule(existing), duplicate: true });
  const row = await appendByHeaders(env, RECURRING_TAB, ["Active", "Day", "Property", "Amount"], { ...ruleRowValues(entry, me.n) });
  console.log(`Monthly entry started by ${me.n} on ${RECURRING_TAB} row ${row}`);
  return json({ ok: true, row });
}

async function stopMonthly(req: Request, env: Env, me: PhoneKey): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  const grid = await readMonthly(env);
  const parsed = grid ? parseRules(grid) : null;
  const rule = parsed?.rules.find((x) => x.id && x.id === id);
  if (!parsed || !rule) return oops(404, "not_found", "That monthly entry is no longer in the sheet.");
  const q = quoteTab(RECURRING_TAB);
  const today = new Date().toISOString().slice(0, 10);
  const data = [{ range: `${q}!${colLetter(parsed.col("Active"))}${rule.row}`, values: [["No"]] }];
  if (parsed.col("Note") >= 0) data.push({ range: `${q}!${colLetter(parsed.col("Note"))}${rule.row}`, values: [[`Stopped by ${me.n} on ${today}`]] });
  await batchUpdate(env, data);
  return json({ ok: true });
}

/** Adds every monthly entry that has come due this month. Safe to run any number of times. */
export async function runMonthly(env: Env, memo: Memo, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  const grid = await readMonthly(env);
  if (!grid) return 0;
  const { col, rules } = parseRules(grid);
  const q = quoteTab(RECURRING_TAB);
  const config = await getConfig(env, true);
  let added = 0;
  for (const rule of rules) {
    // A row typed into the tab by hand gets an id the first time round.
    if (!rule.id && col("Id") >= 0) {
      rule.id = crypto.randomUUID();
      await batchUpdate(env, [{ range: `${q}!${colLetter(col("Id"))}${rule.row}`, values: [[rule.id]] }]);
    }
    const date = dueDate(rule, today);
    if (!date || !rule.id) continue;
    const { entry, problems } = validateEntry(ruleEntry(rule, date), config);
    const cells: { range: string; values: Grid }[] = [];
    if (!entry) {
      if (col("Note") >= 0) cells.push({ range: `${q}!${colLetter(col("Note"))}${rule.row}`, values: [[safeText(`Not added for ${date.slice(0, 7)}: ${problems.join("; ")}`)]] });
    } else {
      try {
        const w = await writeEntry(env, entry, rule.startedBy || "Monthly", memo);
        if (!w.duplicate) added++;
      } catch (err) {
        console.error(`Monthly entry ${rule.id} failed`, err);
        continue; // try again tomorrow
      }
      cells.push({ range: `${q}!${colLetter(col("Last added"))}${rule.row}`, values: [[`'${date.slice(0, 7)}`]] });
      if (col("Note") >= 0) cells.push({ range: `${q}!${colLetter(col("Note"))}${rule.row}`, values: [[""]] });
    }
    if (cells.length) await batchUpdate(env, cells);
  }
  return added;
}

/** Approximate exchange rate, shown as "about $X" only. The sheet keeps the original currency. */
async function rate(env: Env, url: URL): Promise<Response> {
  const from = (url.searchParams.get("from") ?? "").toUpperCase();
  const to = (url.searchParams.get("to") ?? "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return oops(400, "invalid", "Bad currency.");
  if (from === to) return json({ ok: true, rate: 1 });
  const k = `rates:${from}`;
  let rates = await env.BAIR_KV.get<Record<string, number>>(k, "json");
  if (!rates) {
    // open.er-api.com: free, no key, includes CRC (the ECB feed used by Frankfurter does not).
    const res = await fetch(`https://open.er-api.com/v6/latest/${from}`);
    if (!res.ok) return oops(502, "rates", "Exchange rates are not available right now.");
    const j = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (j.result !== "success" || !j.rates) return oops(502, "rates", "Exchange rates are not available right now.");
    rates = j.rates;
    await env.BAIR_KV.put(k, JSON.stringify(rates), { expirationTtl: 60 * 60 * 6 });
  }
  const r = rates[to];
  if (!r) return oops(404, "rates", "No rate for that currency.");
  return json({ ok: true, rate: r, source: "open.er-api.com" });
}

/** Google Sheets date serial (days since 1899-12-30) to YYYY-MM-DD. Text dates pass through. */
export function sheetDate(v: unknown): string {
  if (typeof v === "number" && Number.isFinite(v)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400000)).toISOString().slice(0, 10);
  }
  return String(v ?? "");
}
