// Monthly entries: rules kept on a "Monthly entries" tab of the sheet, where anyone can read them,
// change an amount, or set Active to No. Once a day the helper adds each rule's Money Log row for
// the month when its day comes round, exactly once per rule and month.
import { readAmount } from "./files";
import { findHeaderRow, headerIndex, type Grid } from "./sheet";
import type { EntryInput } from "./types";

export const RECURRING_TAB = "Monthly entries";
export const RECURRING_HEADERS = [
  "Active",
  "Day",
  "Property",
  "Unit",
  "In / Out",
  "Category",
  "Amount",
  "Currency",
  "Payment method",
  "Whose",
  "Person",
  "What it was for",
  "Project",
  "Fee",
  "Started by",
  "On behalf of",
  "Last added",
  "Id",
  "Note",
] as const;
export type RecurringHeader = (typeof RECURRING_HEADERS)[number];

export const RECURRING_INTRO: Grid = [
  ["Monthly entries"],
  ["The Bair Bear app adds each active row to the Money Log once a month, on its day. Change the amount here, or set Active to No to stop it."],
  [],
  [...RECURRING_HEADERS],
];

export interface Rule {
  /** 1-based sheet row. */
  row: number;
  id: string;
  active: boolean;
  day: number;
  property: string;
  unit: string;
  direction: string;
  category: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  whose: string;
  person: string;
  whatFor: string;
  project: string;
  fee: number | null;
  startedBy: string;
  onBehalfOf: string;
  /** YYYY-MM of the last month it was added. */
  lastAdded: string;
}

const yes = (v: unknown) => !/^(no|n|false|0|stop|stopped|off)$/i.test(String(v ?? "").trim());

export function parseRules(grid: Grid): { headerRow: number; col: (h: RecurringHeader) => number; rules: Rule[] } {
  const headerRow = findHeaderRow(grid, ["Active", "Day", "Property", "Amount"]);
  if (headerRow < 0) return { headerRow: -1, col: () => -1, rules: [] };
  const head = grid[headerRow] ?? [];
  const idx = Object.fromEntries(RECURRING_HEADERS.map((h) => [h, headerIndex(head, h)])) as Record<RecurringHeader, number>;
  const col = (h: RecurringHeader) => idx[h];
  const rules: Rule[] = [];
  for (let r = headerRow + 1; r < grid.length; r++) {
    const line = grid[r] ?? [];
    const get = (h: RecurringHeader) => (idx[h] >= 0 ? String(line[idx[h]] ?? "").trim() : "");
    if (!get("Property") && !get("Amount")) continue;
    const fee = readAmount(get("Fee"));
    rules.push({
      row: r + 1,
      id: get("Id"),
      active: yes(get("Active")),
      day: Math.min(31, Math.max(1, Math.round(Number(get("Day")) || 1))),
      property: get("Property"),
      unit: get("Unit"),
      direction: get("In / Out"),
      category: get("Category"),
      amount: readAmount(get("Amount")),
      currency: get("Currency").toUpperCase() || "USD",
      paymentMethod: get("Payment method"),
      whose: get("Whose"),
      person: get("Person"),
      whatFor: get("What it was for"),
      project: get("Project"),
      fee: Number.isFinite(fee) && fee > 0 ? fee : null,
      startedBy: get("Started by"),
      onBehalfOf: get("On behalf of"),
      lastAdded: /^\d{4}-\d{2}/.test(get("Last added")) ? get("Last added").slice(0, 7) : "",
    });
  }
  return { headerRow, col, rules };
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The date this month's row is due ("2026-02-28" for day 31 in February), or "" when not due yet / already added. */
export function dueDate(rule: Pick<Rule, "active" | "day" | "lastAdded">, today: string): string {
  if (!rule.active) return "";
  const month = today.slice(0, 7);
  if (rule.lastAdded && rule.lastAdded >= month) return "";
  const [y, m, d] = today.split("-").map(Number);
  const day = Math.min(rule.day, daysIn(y, m));
  if (d < day) return "";
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** The Money Log entry for one rule's month. Its id is fixed per rule and month, so it is only ever written once. */
export function ruleEntry(rule: Rule, date: string): Record<string, unknown> {
  return {
    id: `m-${rule.id}-${date.slice(0, 7).replace("-", "")}`.slice(0, 64),
    date,
    direction: rule.direction,
    property: rule.property,
    unit: rule.unit,
    category: rule.category,
    amount: rule.amount,
    currency: rule.currency,
    paymentMethod: rule.paymentMethod,
    person: rule.person,
    whose: rule.whose,
    whatFor: [rule.whatFor, "(monthly)"].filter(Boolean).join(" "),
    project: rule.project,
    fee: rule.fee,
    receiptLink: "",
    onBehalfOf: rule.onBehalfOf,
  };
}

/** The tab row for a new rule, started from an entry someone just recorded. */
export function ruleRowValues(e: EntryInput, startedBy: string): Record<RecurringHeader, string | number> {
  return {
    Active: "Yes",
    Day: Number(e.date.slice(8, 10)),
    Property: e.property,
    Unit: e.unit,
    "In / Out": e.direction,
    Category: e.category,
    Amount: e.amount,
    Currency: e.currency,
    "Payment method": e.paymentMethod,
    Whose: e.whose,
    Person: e.person,
    "What it was for": e.whatFor,
    Project: e.project,
    Fee: e.fee ?? "",
    "Started by": startedBy,
    "On behalf of": e.onBehalfOf,
    // The entry it was started from is this month's row.
    // (The apostrophe keeps Google Sheets from turning "2026-12" into a date.)
    "Last added": `'${e.date.slice(0, 7)}`,
    Id: e.id,
    Note: "",
  };
}
