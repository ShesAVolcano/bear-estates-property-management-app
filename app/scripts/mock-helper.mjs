// A pretend cloud helper with sample data, for trying the app without Google.
// Run: node scripts/mock-helper.mjs   then start the app with
//   EXPO_PUBLIC_HELPER_URL=http://<your computer's IP>:8787 npx expo start
// Family code is 1234. Nothing is written anywhere; rows are kept in memory.
import http from "node:http";

const config = {
  properties: [
    { name: "Casa Ejemplo", alsoCalled: "", country: "Costa Rica", currency: "CRC", units: [
      { name: "Main House", tenant: "", currency: "CRC" },
      { name: "Back House", tenant: "Sample tenant", currency: "CRC" },
      { name: "Upstairs Apartment", tenant: "", currency: "CRC" },
    ] },
    { name: "Maple House", alsoCalled: "", country: "USA", currency: "USD", units: [
      { name: "Main House", tenant: "", currency: "USD" },
      { name: "Unit C", tenant: "", currency: "USD" },
    ] },
    { name: "Pine Duplex", people: ["Sam"], alsoCalled: "The Duplex", country: "USA", currency: "USD", units: [
      { name: "Unit A", tenant: "", currency: "USD" },
      { name: "Unit B", tenant: "Sample tenant", currency: "USD" },
    ] },
    { name: "Lake Cottage", alsoCalled: "Lakeside", country: "USA", currency: "USD", units: [] },
    { name: "Hilltop Cabin", alsoCalled: "", country: "USA", currency: "USD", units: [] },
  ],
  categories: [
    ["Rent", "Rental income", "in"], ["Other rental income", "Rental income", "in"], ["Security deposit", "Cash only", "in"],
    ["Loan or owner money in", "Cash only", "in"], ["Property taxes", "Property taxes", "out"], ["Utilities", "Utilities", "out"],
    ["Repairs / maintenance", "Repairs", "out"], ["Renovation project", "Projects", "out"], ["New appliance", "Other costs", "out"],
    ["Insurance", "Other costs", "out"], ["Fees", "Other costs", "out"], ["Deposit refund", "Cash only", "out"],
  ].map(([name, group, side]) => ({ name, group, side })),
  categoryGroups: ["Rental income", "Cash only", "Property taxes", "Utilities", "Repairs", "Projects", "Other costs"],
  projects: [
    { name: "Kitchen remodel", property: "Lake Cottage", unit: "Main House", status: "Planned" },
    { name: "Maintenance", property: "", unit: "", status: "" },
    { name: "Rent Ready", property: "", unit: "", status: "" },
    { name: "New Renter Move-In", property: "", unit: "", status: "" },
  ],
  currencies: ["USD", "CRC"],
  paymentMethods: ["Venmo", "Zelle", "Cash App", "Wise", "PayPal", "Bank transfer", "Cash", "Check", "Card", "Other"],
  familyNames: ["Sam", "Jordan", "Casey", "Robin", "Alex"],
  sharedUnitLabel: "Shared / property-wide",
  fetchedAt: new Date().toISOString(),
};
const monthly = [];
const rows = [
  // A few sample payments so Reports has something to show.
  ...[["2026-11-01", "Maple House", "Main House", "In", "Rent", 1500], ["2026-11-03", "Maple House", "Unit C", "In", "Rent", 700],
    ["2026-11-08", "Maple House", "Main House", "Out", "Repairs / maintenance", 240], ["2026-11-15", "Maple House", "Shared / property-wide", "Out", "Utilities", 132.4],
    ["2026-11-20", "Pine Duplex", "Unit B", "In", "Rent", 950], ["2026-10-02", "Maple House", "Main House", "In", "Rent", 1500],
    ["2025-09-14", "Lake Cottage", "", "Out", "Renovation project", 3200, "Kitchen remodel"], ["2026-02-03", "Lake Cottage", "", "Out", "New appliance", 899, "Kitchen remodel"]]
    .map(([date, property, unit, direction, category, amount, project = ""], i) => ({ id: `seed${i}`, row: 5 + i, date, property, unit, direction, category, amount, project, currency: "USD", whatFor: "", receiptLink: "", loggedBy: "Sam" })),
];
const files = [
  { row: 5, title: "Water bill", property: "Maple House", unit: "", type: "Bill", link: "https://drive.google.com/file/d/mock1/view", about: "Sample bill." },
  { row: 6, title: "Unit B lease", property: "Pine Duplex", unit: "Unit B", type: "Lease", link: "https://drive.google.com/file/d/mock2/view", about: "Unit: Unit B. Sample lease." },
];

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type,x-entry-id" });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });

function projectList() {
  return config.projects.map((p) => {
    const mine = rows.filter((r) => r.project === p.name);
    const totals = [];
    for (const r of mine) {
      let t = totals.find((x) => x.currency === (r.currency || "USD"));
      if (!t) totals.push((t = { currency: r.currency || "USD", in: 0, out: 0 }));
      t[r.direction === "In" ? "in" : "out"] += Number(r.amount) || 0;
    }
    return { name: p.name, property: p.property, unit: p.unit, status: p.status, notes: p.notes ?? "", listed: !!p.property, entries: mine.length, totals };
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (url.pathname === "/v1/family") {
    const { code } = JSON.parse((await readBody(req)) || "{}");
    if (code !== "1234") return send(res, 403, { ok: false, code: "wrong_code", message: "Wrong code" });
    return send(res, 200, { ok: true, names: config.familyNames });
  }
  if (url.pathname === "/v1/join") {
    const { code, name } = JSON.parse((await readBody(req)) || "{}");
    if (code !== "1234") return send(res, 403, { ok: false, code: "wrong_code", message: "Wrong code" });
    return send(res, 200, { ok: true, name, key: `mock.${name}` });
  }
  const who = (req.headers.authorization ?? "").replace("Bearer mock.", "");
  if (!who) return send(res, 401, { ok: false, code: "signed_out", message: "Signed out" });
  if (url.pathname === "/v1/config") return send(res, 200, { ok: true, config });
  if (url.pathname === "/v1/rate") return send(res, 200, { ok: true, rate: url.searchParams.get("from") === "CRC" ? 0.00198 : 1 });
  if (url.pathname === "/v1/entries/mine") return send(res, 200, { ok: true, entries: rows.filter((r) => r.loggedBy === who).slice(-20).reverse() });
  if (url.pathname === "/v1/entries/update" || url.pathname === "/v1/entries/delete") {
    const b = JSON.parse(await readBody(req));
    const i = rows.findIndex((r) => r.row === b.row && r.loggedBy === who);
    if (i < 0) return send(res, 403, { ok: false, code: "not_yours", message: "Not yours" });
    const r = rows[i];
    if (r.date !== b.expect.date || Number(r.amount) !== Number(b.expect.amount)) return send(res, 409, { ok: false, code: "changed", message: "Changed" });
    if (url.pathname.endsWith("delete")) rows.splice(i, 1);
    else Object.assign(r, b.changes);
    console.log(url.pathname.endsWith("delete") ? "Deleted" : "Edited", b.row, JSON.stringify(b.changes ?? {}));
    return send(res, 200, { ok: true, row: b.row });
  }
  if (url.pathname === "/v1/recurring" && req.method === "GET") return send(res, 200, { ok: true, rules: monthly.filter((m) => m.active) });
  if (url.pathname === "/v1/recurring/stop") {
    const b = JSON.parse(await readBody(req));
    const m = monthly.find((x) => x.id === b.id);
    if (m) m.active = false;
    console.log("Monthly stopped", b.id);
    return send(res, 200, { ok: true });
  }
  if (url.pathname === "/v1/recurring") {
    const e = JSON.parse(await readBody(req));
    if (!monthly.some((m) => m.id === e.id)) {
      monthly.push({ ...e, day: Number(e.date.slice(8, 10)), startedBy: who, lastAdded: e.date.slice(0, 7), active: true });
      console.log("Monthly started", e.id, e.amount, e.property, e.category);
    }
    return send(res, 200, { ok: true });
  }
  if (url.pathname === "/v1/entries") {
    const e = JSON.parse(await readBody(req));
    const dup = rows.find((r) => r.id === e.id);
    if (dup) return send(res, 200, { ok: true, row: dup.row, duplicate: true });
    const row = 10 + rows.length;
    rows.push({ ...e, row, loggedBy: who });
    console.log("Row", row, e.direction, e.amount, e.currency, e.property, e.unit, e.category, e.paymentMethod, "project:", e.project || "-");
    return send(res, 200, { ok: true, row });
  }
  if (url.pathname === "/v1/categories") {
    const { name, group } = JSON.parse(await readBody(req));
    const category = { name: String(name).trim(), group, side: "out" };
    config.categories.push(category);
    console.log("Category", category.name, "in", group);
    return send(res, 200, { ok: true, category, config });
  }
  if (url.pathname === "/v1/projects" && req.method === "GET") return send(res, 200, { ok: true, projects: projectList() });
  if (url.pathname === "/v1/projects/update") {
    const b = JSON.parse(await readBody(req));
    const p = config.projects.find((x) => x.name === b.name);
    if (!p) return send(res, 404, { ok: false, message: "That project isn't in the sheet any more." });
    if (b.newName && config.projects.some((x) => x !== p && x.name.toLowerCase() === b.newName.toLowerCase())) return send(res, 409, { ok: false, message: "Another project already has that name." });
    if (b.newName) {
      for (const r of rows) if (r.project === p.name) r.project = b.newName;
      p.name = b.newName;
    }
    if (b.status !== undefined) p.status = b.status;
    if (b.notes !== undefined) p.notes = b.notes;
    console.log("Project changed", b);
    return send(res, 200, { ok: true, projects: projectList(), config });
  }
  if (url.pathname === "/v1/projects") {
    const p = JSON.parse(await readBody(req));
    const project = { name: String(p.name).trim(), property: p.property, unit: p.unit, status: "In progress" };
    config.projects.unshift(project);
    console.log("Project", project.name, "at", p.property, p.unit, "-", p.details);
    return send(res, 200, { ok: true, project, config });
  }
  if (url.pathname === "/v1/receipts/read") {
    // A pretend reading: a hardware-store receipt for Lake Cottage. Set MOCK_SCAN=fail to try the "couldn't read" path.
    const body = JSON.parse((await readBody(req)) || "{}");
    console.log("Read receipt", `${Math.round(((body.image ?? "").length * 3) / 4 / 1024)} KB`, body.mime, "usual:", body.usualHouses);
    await new Promise((r) => setTimeout(r, 1500));
    if (process.env.MOCK_SCAN === "fail") return send(res, 422, { ok: false, code: "unreadable", message: "That photo can't be read." });
    return send(res, 200, {
      ok: true,
      guess: {
        readable: true, direction: process.env.MOCK_SCAN === "ask" ? "" : "Out", property: "Lake Cottage", unit: "", amount: 63.2, currency: "USD",
        date: new Date(Date.now() - 86400000).toISOString().slice(0, 10), category: "Repairs / maintenance", paymentMethod: "Card", project: "",
        merchant: "Ace Hardware", whatFor: "Porch light bulbs and outdoor fixture, Ace Hardware",
        why: "A hardware store receipt, so I put it under Repairs for Lake Cottage.",
      },
    });
  }
  if (url.pathname === "/v1/receipts") {
    await readBody(req);
    return send(res, 200, { ok: true, link: "https://drive.google.com/file/d/mock/view" });
  }
  if (url.pathname === "/v1/files" && req.method === "POST") {
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    const q = url.searchParams;
    const kind = q.get("kind");
    const type = kind === "receipt" ? "Receipt" : kind === "unitPhoto" ? "Unit photo" : q.get("type") || "Other";
    const title = q.get("title") || (kind === "receipt" ? `${q.get("category")} receipt` : type);
    const row = 5 + files.length;
    const link = `https://drive.google.com/file/d/mock-${row}/view`;
    files.push({ row, title, property: q.get("property"), unit: q.get("unit") || "", type, link, about: `Added by ${who}.` });
    console.log("File", row, kind, type, title, q.get("property"), q.get("unit"), `${Buffer.concat(chunks).length} bytes`);
    return send(res, 200, { ok: true, link, row });
  }
  if (url.pathname === "/v1/files") {
    const p = url.searchParams.get("property") || "";
    return send(res, 200, { ok: true, files: files.filter((f) => !p || f.property === p).reverse() });
  }
  if (url.pathname === "/v1/report") {
    const p = url.searchParams.get("property") || "";
    const year = url.searchParams.get("year");
    const month = Number(url.searchParams.get("month") || 0);
    const project = url.searchParams.get("project") || "";
    const prefix = year === "0" ? "" : month ? `${year}-${String(month).padStart(2, "0")}` : `${year}`;
    const lines = rows.filter((r) => String(r.date).startsWith(prefix) && (!p || r.property === p) && (!project || r.project === project));
    const sum = (f) => lines.filter(f).reduce((a, r) => a + r.amount, 0);
    const cats = {};
    for (const r of lines) {
      const k = `${r.direction}|${r.category}`;
      cats[k] ??= { category: r.category, direction: r.direction, currency: r.currency, amount: 0, count: 0 };
      cats[k].amount += r.amount;
      cats[k].count++;
    }
    const units = {};
    for (const r of lines) {
      units[r.unit] ??= { unit: r.unit || "Whole property", currency: r.currency, moneyIn: 0, moneyOut: 0 };
      units[r.unit][r.direction === "In" ? "moneyIn" : "moneyOut"] += r.amount;
    }
    const mIn = sum((r) => r.direction === "In"), mOut = sum((r) => r.direction === "Out");
    return send(res, 200, { ok: true, report: {
      property: p, project, year: Number(year), month,
      totals: lines.length ? [{ currency: "USD", moneyIn: mIn, moneyOut: mOut, net: mIn - mOut }] : [],
      byCategory: Object.values(cats), byUnit: Object.values(units),
      lines: lines.map(({ date, unit, direction, category, amount, currency, whatFor, receiptLink }) => ({ date, unit, direction, category, amount, currency, whatFor, receiptLink })),
    } });
  }
  send(res, 404, { ok: false, code: "not_found", message: "Not found" });
}).listen(8787, "0.0.0.0", () => console.log("Mock helper on http://localhost:8787 (family code 1234)"));
