// Pure helpers for documents (the Files tab) and reports (from the Money Log).
// Nothing here talks to the network, so it is easy to test.
import { findHeaderRow, headerIndex, safeText, type Grid, type MoneyLogField } from "./sheet";

export const FILES_TAB = "Files";
export const FILES_HEADERS = ["File", "Property", "Type", "Open"];

/** Kinds of upload the app sends. */
export type UploadKind = "document" | "receipt" | "unitPhoto";

/** Types offered in the app. Matches the words already used on the Files tab. */
export const DOC_TYPES = ["Lease", "Bill", "Tax", "Notice", "Record", "Form", "Photo", "Insurance", "Other"];

export const UPLOAD_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/heif": "heic",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export interface UploadInfo {
  id: string;
  kind: UploadKind;
  property: string;
  unit: string;
  type: string;
  title: string;
  date: string;
  /** Receipts only: the Money In / Money Out category it belongs to. */
  category: string;
  direction: "In" | "Out" | "";
}

const clean = (v: string | null, max: number) =>
  (v ?? "").replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Reads and checks the upload details sent as query parameters. */
export function readUploadInfo(id: string, q: URLSearchParams): { info?: UploadInfo; problems: string[] } {
  const p: string[] = [];
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) p.push("id is missing or invalid");
  const kind = q.get("kind") as UploadKind;
  if (!["document", "receipt", "unitPhoto"].includes(kind)) p.push("kind must be document, receipt or unitPhoto");
  const property = clean(q.get("property"), 120);
  if (!property) p.push("property is missing");
  const date = q.get("date") ?? "";
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date));
  const direction = q.get("direction") === "In" ? "In" : q.get("direction") === "Out" ? "Out" : "";
  const category = clean(q.get("category"), 60);
  if (kind === "receipt" && (!category || !direction)) p.push("a receipt needs a category and money in or out");
  let type = clean(q.get("type"), 30);
  if (kind === "receipt") type = "Receipt";
  if (kind === "unitPhoto") type = "Unit photo";
  if (!type) type = "Other";
  const unit = clean(q.get("unit"), 80);
  let title = clean(q.get("title"), 120);
  if (!title) {
    if (kind === "receipt") title = `${category} receipt`;
    else if (kind === "unitPhoto") title = `${unit || property} photo`;
    else title = type;
  }
  if (p.length) return { problems: p };
  return {
    problems: [],
    info: {
      id,
      kind,
      property,
      unit,
      type,
      title,
      date: okDate ? date : new Date().toISOString().slice(0, 10),
      category: kind === "receipt" ? category : "",
      direction: kind === "receipt" ? direction : "",
    },
  };
}

/** File name in Drive: date, house, unit, title and a short id, so it sorts and reads well. */
export function driveFileName(info: UploadInfo, ext: string): string {
  const bit = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "");
  const parts = [info.date, bit(info.property), bit(info.unit), bit(info.title).slice(0, 40), info.id.slice(0, 6)].filter(Boolean);
  return `${parts.join("_")}.${ext}`;
}

/** A Sheets HYPERLINK formula. Quotes in the URL or label are doubled. */
export function hyperlink(url: string, label: string): string {
  const q = (s: string) => s.replace(/"/g, '""');
  return `=HYPERLINK("${q(url)}","${q(label)}")`;
}

/** The "About this file" sentence for a new Files row. */
export function aboutLine(info: UploadInfo, loggedBy: string): string {
  const parts: string[] = [];
  if (info.unit) parts.push(`Unit: ${info.unit}`);
  if (info.kind === "receipt") parts.push(`Receipt for ${info.category} (${info.direction === "In" ? "money in" : "money out"})`);
  if (info.kind === "unitPhoto") parts.push("Photo of the unit");
  parts.push(`Added by ${loggedBy} in the Bair Bear app on ${info.date}`);
  return parts.join(". ") + ".";
}

/** Values for the Files row, keyed by header. */
export function filesRowValues(info: UploadInfo, link: string, loggedBy: string): Record<string, string> {
  return {
    File: safeText(info.title),
    Property: safeText(info.property),
    Type: info.type,
    Open: hyperlink(link, "Open →"),
    "About this file": safeText(aboutLine(info, loggedBy)),
  };
}

export interface FileItem {
  row: number;
  title: string;
  property: string;
  unit: string;
  type: string;
  link: string;
  about: string;
}

/** Pulls the URL out of a HYPERLINK formula, or returns a plain URL. */
export function linkFrom(cell: unknown): string {
  const s = String(cell ?? "").trim();
  const m = /^=HYPERLINK\(\s*"((?:[^"]|"")*)"/i.exec(s);
  if (m) return m[1].replace(/""/g, '"');
  return /^https?:\/\//.test(s) ? s : "";
}

/** Reads the Files tab (fetched with FORMULA rendering so links survive). */
export function parseFiles(grid: Grid, firstRow = 1): FileItem[] {
  const h = findHeaderRow(grid, FILES_HEADERS);
  if (h < 0) return [];
  const head = grid[h] ?? [];
  const col = (name: string) => headerIndex(head, name);
  const c = { title: col("File"), property: col("Property"), type: col("Type"), open: col("Open") };
  const aboutCol = head.findIndex((x) => String(x ?? "").toLowerCase().startsWith("about"));
  const out: FileItem[] = [];
  for (let r = h + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const title = String(row[c.title] ?? "").trim();
    if (!title) continue;
    const about = aboutCol >= 0 ? String(row[aboutCol] ?? "").trim() : "";
    const unit = /^Unit: ([^.]+)\./.exec(about)?.[1] ?? "";
    out.push({
      row: r + firstRow,
      title,
      property: String(row[c.property] ?? "").trim(),
      unit,
      type: String(row[c.type] ?? "").trim(),
      link: linkFrom(row[c.open]),
      about,
    });
  }
  return out;
}

// ---------- reports ----------

export interface ReportLine {
  date: string;
  unit: string;
  direction: string;
  category: string;
  amount: number;
  currency: string;
  whatFor: string;
  receiptLink: string;
  /** Bank or transfer fee on this payment, 0 when none. */
  fee: number;
}

export interface ReportTotals {
  currency: string;
  moneyIn: number;
  moneyOut: number;
  /** Fees paid on top, in and out together. */
  fees: number;
  /** Money in, less money out and fees. */
  net: number;
}

export interface Report {
  property: string;
  /** "" for every project. */
  project: string;
  /** 0 for every year. */
  year: number;
  /** 1–12, or 0 for the whole year. */
  month: number;
  totals: ReportTotals[];
  byCategory: { category: string; direction: string; currency: string; amount: number; count: number }[];
  byUnit: { unit: string; currency: string; moneyIn: number; moneyOut: number }[];
  lines: ReportLine[];
  /** Rows with an amount but no clear In or Out: listed, but left out of the totals. */
  unclear: number;
}

/** Google Sheets date serial or text to YYYY-MM-DD. */
export function toIsoDate(v: unknown): string {
  if (typeof v === "number" && Number.isFinite(v)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400000)).toISOString().slice(0, 10);
  }
  const s = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // 28/11/2026 or 11/28/2026 typed as text: a first number over 12 can only be the day.
  const dm = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dm) {
    const [a, b, y] = [Number(dm[1]), Number(dm[2]), Number(dm[3])];
    const [day, month] = a > 12 ? [a, b] : [b, a];
    if (month < 1 || month > 12 || day < 1 || day > 31) return "";
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A number from the sheet, or text typed the way people write money: "1,000" and "1.000" are a
 * thousand, "12,50" is twelve and a half, "$1,000.50" and "1.000,50" both work.
 */
export function readAmount(v: unknown): number {
  if (typeof v === "number") return v;
  const raw = String(v ?? "").trim();
  const neg = /^-|^\(.*\)$/.test(raw);
  const s = raw.replace(/[^0-9.,]/g, "");
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let clean: string;
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? "," : ".";
    clean = s.replace(dec === "," ? /\./g : /,/g, "").replace(dec, ".");
  } else if (lastComma >= 0 || lastDot >= 0) {
    const parts = s.split(lastComma >= 0 ? "," : ".");
    clean = parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2 ? `${parts[0]}.${parts[1]}` : parts.join("");
  } else clean = s;
  const n = Number(clean);
  return neg ? -n : n;
}

/**
 * Builds a report for one house (or "" for every house), one project (or "" for any) and one
 * month (or the whole year, or every year when year is 0) from Money Log rows read with UNFORMATTED_VALUE.
 */
export function buildReport(
  rows: Grid,
  cols: Record<MoneyLogField, number>,
  property: string,
  year: number,
  month: number,
  project = "",
): Report {
  const pick = (r: Grid[number], f: MoneyLogField) => r?.[cols[f]];
  const prefix = !year ? "" : month ? `${year}-${String(month).padStart(2, "0")}` : `${year}`;
  const wantProject = project.trim().toLowerCase();
  const lines: ReportLine[] = [];
  for (const r of rows) {
    const date = toIsoDate(pick(r, "date"));
    if (!date || !date.startsWith(prefix)) continue;
    if (wantProject && String(pick(r, "project") ?? "").trim().toLowerCase() !== wantProject) continue;
    const prop = String(pick(r, "property") ?? "").trim();
    if (property && prop !== property) continue;
    const amount = readAmount(pick(r, "amount"));
    if (!Number.isFinite(amount) || amount === 0) continue;
    const fee = readAmount(pick(r, "fee"));
    lines.push({
      date,
      unit: String(pick(r, "unit") ?? "").trim(),
      direction: String(pick(r, "direction") ?? "").trim(),
      category: String(pick(r, "category") ?? "").trim(),
      amount: round2(amount),
      currency: String(pick(r, "currency") ?? "").trim() || "USD",
      whatFor: String(pick(r, "whatFor") ?? "").trim(),
      receiptLink: String(pick(r, "receiptLink") ?? "").trim(),
      fee: Number.isFinite(fee) && fee > 0 ? round2(fee) : 0,
    });
  }
  lines.sort((a, b) => a.date.localeCompare(b.date));

  const totals = new Map<string, ReportTotals>();
  const cats = new Map<string, Report["byCategory"][number]>();
  const units = new Map<string, Report["byUnit"][number]>();
  let unclear = 0;
  for (const l of lines) {
    const dir = l.direction.toLowerCase();
    const isIn = dir === "in";
    // A blank or misspelled In/Out is not guessed: the row is listed and counted as unclear.
    if (!isIn && dir !== "out") {
      unclear++;
      continue;
    }
    const t = totals.get(l.currency) ?? { currency: l.currency, moneyIn: 0, moneyOut: 0, fees: 0, net: 0 };
    if (isIn) t.moneyIn += l.amount;
    else t.moneyOut += l.amount;
    t.fees += l.fee;
    totals.set(l.currency, t);
    const ck = `${l.direction}|${l.category}|${l.currency}`;
    const c = cats.get(ck) ?? { category: l.category, direction: isIn ? "In" : "Out", currency: l.currency, amount: 0, count: 0 };
    c.amount += l.amount;
    c.count += 1;
    cats.set(ck, c);
    const uk = `${l.unit}|${l.currency}`;
    const u = units.get(uk) ?? { unit: l.unit || "Whole property", currency: l.currency, moneyIn: 0, moneyOut: 0 };
    if (isIn) u.moneyIn += l.amount;
    else u.moneyOut += l.amount;
    units.set(uk, u);
  }
  return {
    property,
    project,
    year,
    month,
    totals: [...totals.values()].map((t) => ({
      ...t,
      moneyIn: round2(t.moneyIn),
      moneyOut: round2(t.moneyOut),
      fees: round2(t.fees),
      net: round2(t.moneyIn - t.moneyOut - t.fees),
    })),
    byCategory: [...cats.values()]
      .map((c) => ({ ...c, amount: round2(c.amount) }))
      .sort((a, b) => (a.direction === b.direction ? b.amount - a.amount : a.direction === "In" ? -1 : 1)),
    byUnit: [...units.values()].map((u) => ({ ...u, moneyIn: round2(u.moneyIn), moneyOut: round2(u.moneyOut) })),
    lines,
    unclear,
  };
}

