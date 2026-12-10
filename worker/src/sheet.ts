// Pure helpers that understand the layout of the property sheet.
// Nothing here talks to the network, so it is easy to test.
import type { AppConfig, Category, EntryInput, Project, Property, Unit } from "./types";

export type Grid = (string | number | boolean | null | undefined)[][];

export const MONEY_LOG = "Money Log";
export const SHARED_UNIT = "Shared / property-wide";

export const DEFAULT_PAYMENT_METHODS = [
  "Venmo",
  "Zelle",
  "Cash App",
  "Wise",
  "PayPal",
  "Bank transfer",
  "Cash",
  "Check",
  "Card",
  "Other",
];

/** Money Log headers we fill, by name. Columns are located by header text, never assumed. */
export const MONEY_LOG_FIELDS = {
  date: "Date",
  property: "Property",
  unit: "Unit",
  direction: "In / Out",
  category: "Category",
  amount: "Amount",
  currency: "Currency",
  paidByHow: "Paid by / how",
  whatFor: "What it was for",
  project: "Project (optional)",
  loggedBy: "Logged by",
  paymentMethod: "Payment method",
  fee: "Fee",
  receiptLink: "Receipt link",
} as const;
export type MoneyLogField = keyof typeof MONEY_LOG_FIELDS;

const norm = (v: unknown) => String(v ?? "").trim();
const key = (v: unknown) => norm(v).toLowerCase();

/** Finds the first row (0-based) in the top of a tab that contains every one of the given headers. */
export function findHeaderRow(grid: Grid, required: string[], scanRows = 12): number {
  const want = required.map((r) => r.toLowerCase());
  for (let r = 0; r < Math.min(grid.length, scanRows); r++) {
    const cells = (grid[r] ?? []).map(key);
    if (want.every((w) => cells.includes(w))) return r;
  }
  return -1;
}

export function headerIndex(headerRow: unknown[], name: string): number {
  return headerRow.map(key).indexOf(name.toLowerCase());
}

/** Turns a 0-based column index into a letter (0 -> A, 15 -> P, 26 -> AA). */
export function colLetter(index: number): string {
  let s = "";
  let n = index + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Reads one list column below its header until the first blank cell. */
function listBelow(grid: Grid, headerRowIdx: number, col: number): string[] {
  const out: string[] = [];
  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const v = norm(grid[r]?.[col]);
    if (!v) break;
    out.push(v);
  }
  return out;
}

export function guessSide(name: string, group: string): Category["side"] {
  const n = name.toLowerCase();
  const g = group.toLowerCase();
  if (n.includes("deposit refund") || n.endsWith("money out")) return "out";
  if (g.includes("income") || n.endsWith("money in") || n.includes("security deposit")) return "in";
  return "out";
}

export function parseConfig(
  propertiesGrid: Grid,
  unitsGrid: Grid,
  listsGrid: Grid,
  familyNames: string[],
  todoGrid: Grid = [],
  moneyLogGrid: Grid = [],
): AppConfig {
  // Lists tab: categories with their Money Summary group, currencies, unit names.
  const lh = findHeaderRow(listsGrid, ["Category"]);
  if (lh < 0) throw new Error("Could not find the Category list on the Lists tab");
  const lhead = listsGrid[lh] ?? [];
  const catCol = headerIndex(lhead, "Category");
  const groupCol = lhead.map(key).findIndex((h) => h.startsWith("group"));
  const categories: Category[] = [];
  for (let r = lh + 1; r < listsGrid.length; r++) {
    const name = norm(listsGrid[r]?.[catCol]);
    if (!name) break;
    const group = groupCol >= 0 ? norm(listsGrid[r]?.[groupCol]) : "";
    categories.push({ name, group, side: guessSide(name, group) });
  }
  const curCol = headerIndex(lhead, "Currency");
  const currencies = curCol >= 0 ? listBelow(listsGrid, lh, curCol) : ["USD"];
  const unitsCol = headerIndex(lhead, "Units");
  const unitNames = unitsCol >= 0 ? listBelow(listsGrid, lh, unitsCol) : [];
  const pmCol = lhead.map(key).findIndex((h) => h === "payment method" || h === "payment methods");
  const paymentMethods = pmCol >= 0 ? listBelow(listsGrid, lh, pmCol) : DEFAULT_PAYMENT_METHODS;

  // Properties tab.
  const ph = findHeaderRow(propertiesGrid, ["Property"]);
  if (ph < 0) throw new Error("Could not find the header row on the Properties tab");
  const phead = propertiesGrid[ph] ?? [];
  const pc = {
    name: headerIndex(phead, "Property"),
    also: headerIndex(phead, "Also called"),
    country: headerIndex(phead, "Country"),
    currency: headerIndex(phead, "Currency"),
    people: phead.map(key).findIndex((h) => /^(looked after by|managed by|handled by|family contacts?|who looks after it|point person)$/.test(h)),
  };
  // Matches what the sheet says ("Sam", "sam sample") to the names people sign in with.
  const familyMatch = (text: string) =>
    familyNames.filter((n) => {
      const first = n.split(/\s+/)[0].toLowerCase();
      return text
        .toLowerCase()
        .split(/\s*(?:,|&|\/|;|\band\b|\by\b)\s*/)
        .some((part) => part === n.toLowerCase() || part === first || part.startsWith(`${first} `));
    });
  const properties: Property[] = [];
  for (let r = ph + 1; r < propertiesGrid.length; r++) {
    const row = propertiesGrid[r] ?? [];
    const name = norm(row[pc.name]);
    if (!name) continue;
    properties.push({
      name,
      alsoCalled: pc.also >= 0 ? norm(row[pc.also]) : "",
      country: pc.country >= 0 ? norm(row[pc.country]) : "",
      currency: (pc.currency >= 0 ? norm(row[pc.currency]) : "") || "USD",
      units: [],
      people: pc.people >= 0 ? familyMatch(norm(row[pc.people])) : [],
      loggedBy: {},
    });
  }

  // Who usually logs money for each house, from the Money Log's "Logged by" column
  // ("Alex", or "Alex for Sam" which counts for Sam).
  try {
    const { headerRow, cols } = moneyLogColumns(moneyLogGrid);
    for (let r = headerRow + 1; r < moneyLogGrid.length; r++) {
      const row = moneyLogGrid[r] ?? [];
      const prop = properties.find((p) => p.name === norm(row[cols.property]));
      const by = norm(row[cols.loggedBy]);
      if (!prop || !by) continue;
      const who = by.includes(" for ") ? by.split(" for ").pop()!.trim() : by;
      prop.loggedBy![who] = (prop.loggedBy![who] ?? 0) + 1;
    }
  } catch {
    // An unusual Money Log layout only means no history-based order.
  }

  // Units & Rent tab.
  const uh = findHeaderRow(unitsGrid, ["Property", "Unit"]);
  if (uh >= 0) {
    const uhead = unitsGrid[uh] ?? [];
    const uc = {
      property: headerIndex(uhead, "Property"),
      unit: headerIndex(uhead, "Unit"),
      tenant: headerIndex(uhead, "Tenant"),
      currency: headerIndex(uhead, "Currency"),
    };
    for (let r = uh + 1; r < unitsGrid.length; r++) {
      const row = unitsGrid[r] ?? [];
      const pname = norm(row[uc.property]);
      const uname = norm(row[uc.unit]);
      if (!pname || !uname) continue;
      const prop = properties.find((p) => p.name === pname);
      if (!prop) continue;
      const unit: Unit = {
        name: uname,
        tenant: uc.tenant >= 0 ? norm(row[uc.tenant]) : "",
        currency: (uc.currency >= 0 ? norm(row[uc.currency]) : "") || prop.currency,
      };
      if (!prop.units.some((u) => u.name === unit.name)) prop.units.push(unit);
    }
  }

  const categoryGroups = Array.from(new Set(categories.map((c) => c.group).filter(Boolean)));

  return {
    properties,
    categories,
    categoryGroups,
    projects: parseProjects(todoGrid, moneyLogGrid),
    currencies: currencies.length ? currencies : ["USD"],
    paymentMethods,
    familyNames,
    sharedUnitLabel: unitNames.find((u) => u.toLowerCase().startsWith("shared")) ?? SHARED_UNIT,
    fetchedAt: new Date().toISOString(),
  };
}

/** Maps each Money Log field to its 0-based column, from the header row. */
export function moneyLogColumns(grid: Grid): { headerRow: number; cols: Record<MoneyLogField, number> } {
  const headerRow = findHeaderRow(grid, [MONEY_LOG_FIELDS.date, MONEY_LOG_FIELDS.property, MONEY_LOG_FIELDS.amount]);
  if (headerRow < 0) throw new Error("Could not find the header row on the Money Log tab");
  const head = grid[headerRow] ?? [];
  const cols = {} as Record<MoneyLogField, number>;
  for (const [field, title] of Object.entries(MONEY_LOG_FIELDS) as [MoneyLogField, string][]) {
    const idx = headerIndex(head, title);
    if (idx < 0) throw new Error(`Money Log is missing the "${title}" column`);
    cols[field] = idx;
  }
  return { headerRow, cols };
}

/**
 * Given column A values starting at the first data row, returns the 0-based offset of the
 * row to write: the row after the last filled one (so gaps left on purpose are never reused).
 */
export function nextEmptyOffset(dateColumn: Grid): number {
  let last = -1;
  dateColumn.forEach((row, i) => {
    if (norm(row?.[0])) last = i;
  });
  return last + 1;
}

/** Stops text that starts with = + - @ from being read as a formula by Google Sheets. */
export function safeText(v: string): string {
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

export function paidByHow(e: EntryInput): string {
  const method = e.paymentMethod.trim();
  const person = e.person.trim();
  if (e.direction === "In") {
    return [method || "Received", person ? `received by ${person}` : ""].filter(Boolean).join(" ");
  }
  if (e.whose === "own") {
    return `Out of pocket, ${person}${method ? ` (${method})` : ""}`;
  }
  if (e.whose === "property") {
    return `${method || "Paid"} from property money${person ? `, by ${person}` : ""}`;
  }
  return [method || "Paid", person ? `by ${person}` : ""].filter(Boolean).join(" ");
}

/** Builds the cell values for one entry, keyed by field. */
export function buildRowValues(e: EntryInput, loggedBy: string): Record<MoneyLogField, string | number> {
  const logged = e.onBehalfOf ? `${loggedBy} for ${e.onBehalfOf}` : loggedBy;
  return {
    date: e.date,
    property: safeText(e.property),
    unit: safeText(e.unit),
    direction: e.direction,
    category: safeText(e.category),
    amount: e.amount,
    currency: e.currency,
    paidByHow: safeText(paidByHow(e)),
    whatFor: safeText(e.whatFor),
    project: safeText(e.project),
    loggedBy: safeText(logged),
    paymentMethod: safeText(e.paymentMethod),
    fee: e.fee ?? "",
    receiptLink: e.receiptLink,
  };
}

/** Validates what the phone sent against the sheet's own lists. Returns a list of problems. */
export function validateEntry(raw: unknown, config: AppConfig): { entry?: EntryInput; problems: string[] } {
  const p: string[] = [];
  const o = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string, max = 300) => {
    const v = o[k];
    if (v === undefined || v === null) return "";
    if (typeof v !== "string") {
      p.push(`${k} must be text`);
      return "";
    }
    if (v.length > max) p.push(`${k} is too long`);
    return v.trim();
  };
  const id = str("id", 64);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) p.push("id is missing or invalid");
  const date = str("date", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) p.push("date must look like 2026-11-28");
  const direction = str("direction", 3);
  if (direction !== "In" && direction !== "Out") p.push("direction must be In or Out");
  const property = str("property");
  const prop = config.properties.find((x) => x.name === property);
  if (!prop) p.push(`unknown property "${property}"`);
  const unit = str("unit");
  if (prop && unit && unit !== config.sharedUnitLabel && !prop.units.some((u) => u.name === unit)) {
    p.push(`unknown unit "${unit}" for ${property}`);
  }
  const category = str("category");
  if (!config.categories.some((c) => c.name === category)) p.push(`unknown category "${category}"`);
  const amount = o.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount >= 1e10) {
    p.push("amount must be a positive number");
  }
  const currency = str("currency", 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) p.push("currency must be a 3-letter code like USD");
  const fee = o.fee;
  if (fee !== undefined && fee !== null && (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || fee >= 1e9)) {
    p.push("fee must be zero or a positive number");
  }
  const whose = str("whose", 10);
  if (whose && whose !== "own" && whose !== "property") p.push("whose must be own or property");
  const person = str("person", 80);
  const onBehalfOf = str("onBehalfOf", 80);
  if (onBehalfOf && !config.familyNames.includes(onBehalfOf)) p.push(`unknown family member "${onBehalfOf}"`);
  const receiptLink = str("receiptLink", 300);
  if (receiptLink && !/^https:\/\/(drive|docs)\.google\.com\//.test(receiptLink)) p.push("receiptLink must be a Google Drive link");

  if (p.length) return { problems: p };
  return {
    problems: [],
    entry: {
      id,
      date,
      direction: direction as EntryInput["direction"],
      property,
      unit,
      category,
      amount: Math.round((amount as number) * 100) / 100,
      currency,
      paymentMethod: str("paymentMethod", 60),
      person,
      whose: whose as EntryInput["whose"],
      whatFor: str("whatFor", 500),
      project: str("project", 120),
      fee: typeof fee === "number" ? Math.round(fee * 100) / 100 : null,
      receiptLink,
      onBehalfOf,
    },
  };
}

/** Copies the per-row formulas of the auto columns (Group, Check) from a template row to a new row. */
export function shiftFormula(formula: string, fromRow: number, toRow: number): string {
  // Only relative references on the template row move (e.g. E5 -> E401); $-anchored ranges stay put.
  return formula.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)\b/g, (m, c1, col, c2, row) => {
    if (c2 === "$" || Number(row) !== fromRow) return m;
    return `${c1}${col}${toRow}`;
  });
}

export const TODO_TAB = "To-Do & Repairs";
export const HISTORY_TAB = "History";
export const LISTS_TAB = "Lists";
export const PROJECT_TYPE = "Project";
/** To-Do & Repairs and History call the whole-property unit "Property-wide". */
export const PROPERTY_WIDE = "Property-wide";

/**
 * Projects come from two places: To-Do & Repairs rows whose Type is "Project", and every name already
 * used in Money Log's Project column (Maintenance, Rent Ready, ...). Newest To-Do projects first.
 */
export function parseProjects(todoGrid: Grid, moneyLogGrid: Grid): Project[] {
  const out: Project[] = [];
  const seen = new Set<string>();
  const th = findHeaderRow(todoGrid, ["Property", "Type"]);
  if (th >= 0) {
    const head = todoGrid[th] ?? [];
    const col = {
      property: headerIndex(head, "Property"),
      unit: head.map(key).findIndex((h) => h.startsWith("unit")),
      what: head.map(key).findIndex((h) => h.startsWith("what")),
      type: headerIndex(head, "Type"),
      status: headerIndex(head, "Status"),
    };
    const rows: Project[] = [];
    for (let r = th + 1; r < todoGrid.length; r++) {
      const row = todoGrid[r] ?? [];
      if (key(row[col.type]) !== PROJECT_TYPE.toLowerCase()) continue;
      const name = norm(row[col.what]);
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      rows.push({
        name,
        property: norm(row[col.property]),
        unit: col.unit >= 0 ? norm(row[col.unit]) : "",
        status: col.status >= 0 ? norm(row[col.status]) : "",
      });
    }
    out.push(...rows.reverse());
  }
  if (moneyLogGrid.length) {
    try {
      const { headerRow, cols } = moneyLogColumns(moneyLogGrid);
      for (let r = headerRow + 1; r < moneyLogGrid.length; r++) {
        const name = norm(moneyLogGrid[r]?.[cols.project]);
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        out.push({ name, property: "", unit: "", status: "" });
      }
    } catch {
      // Money Log layout problems are reported when writing; projects are optional here.
    }
  }
  return out;
}

/** Cleans a name typed in the app: single spaces, no control characters, sensible length. */
export function cleanName(v: unknown, max = 60): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Lays out one new row for a tab: finds each header's column and places the value there. */
export function rowByHeaders(grid: Grid, required: string[], values: Record<string, string | number>): {
  headerRow: number;
  cells: { col: number; value: string | number }[];
} {
  const headerRow = findHeaderRow(grid, required);
  if (headerRow < 0) throw new Error(`Could not find the header row (${required.join(", ")})`);
  const head = grid[headerRow] ?? [];
  const cells: { col: number; value: string | number }[] = [];
  for (const [title, value] of Object.entries(values)) {
    const lower = title.toLowerCase();
    let col = headerIndex(head, title);
    if (col < 0) col = head.map(key).findIndex((h) => h.startsWith(lower));
    if (col < 0) throw new Error(`Missing the "${title}" column`);
    cells.push({ col, value: typeof value === "string" ? safeText(value) : value });
  }
  return { headerRow, cells };
}

/** History "What the record shows" line for a payment tied to a project. */
export function historyLineForEntry(e: EntryInput, loggedBy: string, row: number): string {
  const amt = `${e.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${e.currency}`;
  const verb = e.direction === "In" ? "received" : "paid";
  const parts = [`${amt} ${verb} for ${e.category}`];
  if (e.whatFor) parts.push(e.whatFor);
  parts.push(`${e.paymentMethod || "payment"}, logged by ${loggedBy} (Money Log row ${row})`);
  return parts.join(". ") + ".";
}
