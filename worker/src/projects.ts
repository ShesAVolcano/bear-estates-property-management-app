// The Projects screen: every project at a glance (with its money so far), and changing one.
import { readAmount } from "./files";
import { parseRules, RECURRING_TAB } from "./recurring";
import { colLetter, findHeaderRow, headerIndex, moneyLogColumns, MONEY_LOG, PROJECT_TYPE, TODO_TAB, type Grid } from "./sheet";
import { quoteTab } from "./google";

const norm = (v: unknown) => String(v ?? "").trim();
const key = (v: unknown) => norm(v).toLowerCase();

export interface ProjectTotal {
  currency: string;
  in: number;
  out: number;
}
export interface ProjectInfo {
  name: string;
  /** "" for a name only used on Money Log (like "Maintenance"). */
  property: string;
  unit: string;
  status: string;
  notes: string;
  /** True when the project has its own row on To-Do & Repairs (so status and notes can change). */
  listed: boolean;
  entries: number;
  totals: ProjectTotal[];
}

function todoColumns(todo: Grid) {
  const headerRow = findHeaderRow(todo, ["Property", "Type"]);
  const head = (todo[headerRow] ?? []).map(key);
  return {
    headerRow,
    property: headerIndex(todo[headerRow] ?? [], "Property"),
    unit: head.findIndex((h) => h.startsWith("unit")),
    what: head.findIndex((h) => h.startsWith("what")),
    type: headerIndex(todo[headerRow] ?? [], "Type"),
    status: headerIndex(todo[headerRow] ?? [], "Status"),
    notes: head.findIndex((h) => h.startsWith("notes")),
  };
}

/** To-Do & Repairs rows (1-based sheet rows) holding a project, by lower-case name. */
function todoProjectRows(todo: Grid): Map<string, number> {
  const col = todoColumns(todo);
  const out = new Map<string, number>();
  if (col.headerRow < 0) return out;
  for (let r = col.headerRow + 1; r < todo.length; r++) {
    const row = todo[r] ?? [];
    if (key(row[col.type]) !== PROJECT_TYPE.toLowerCase()) continue;
    const name = key(row[col.what]);
    if (name && !out.has(name)) out.set(name, r + 1);
  }
  return out;
}

/** Every project, newest To-Do projects first, then names only used on Money Log; each with its money so far. */
export function listProjects(todo: Grid, log: Grid): ProjectInfo[] {
  const out: ProjectInfo[] = [];
  const byName = new Map<string, ProjectInfo>();
  const col = todoColumns(todo);
  if (col.headerRow >= 0) {
    const listed: ProjectInfo[] = [];
    for (const [name, row] of todoProjectRows(todo)) {
      const line = todo[row - 1] ?? [];
      const p: ProjectInfo = {
        name: norm(line[col.what]),
        property: norm(line[col.property]),
        unit: col.unit >= 0 ? norm(line[col.unit]) : "",
        status: col.status >= 0 ? norm(line[col.status]) : "",
        notes: col.notes >= 0 ? norm(line[col.notes]) : "",
        listed: true,
        entries: 0,
        totals: [],
      };
      listed.push(p);
      byName.set(name, p);
    }
    out.push(...listed.reverse());
  }
  if (log.length) {
    try {
      const { headerRow, cols } = moneyLogColumns(log);
      for (let r = headerRow + 1; r < log.length; r++) {
        const line = log[r] ?? [];
        const name = norm(line[cols.project]);
        if (!name) continue;
        let p = byName.get(name.toLowerCase());
        if (!p) {
          p = { name, property: "", unit: "", status: "", notes: "", listed: false, entries: 0, totals: [] };
          byName.set(name.toLowerCase(), p);
          out.push(p);
        }
        const amount = readAmount(line[cols.amount]);
        const dir = key(line[cols.direction]);
        if (!Number.isFinite(amount) || (dir !== "in" && dir !== "out")) continue;
        const currency = norm(line[cols.currency]).toUpperCase() || "USD";
        let t = p.totals.find((x) => x.currency === currency);
        if (!t) p.totals.push((t = { currency, in: 0, out: 0 }));
        t[dir] = Math.round((t[dir] + Math.abs(amount)) * 100) / 100;
        p.entries++;
      }
    } catch {
      // A Money Log layout problem just means no totals.
    }
  }
  return out;
}

export interface ProjectChange {
  name: string;
  newName?: string;
  status?: string;
  notes?: string;
}

/**
 * The cells to write for a change. A new name is carried everywhere the old one is used (To-Do &
 * Repairs, every Money Log row and Monthly entries) so the project's money stays together.
 */
export function projectCellWrites(
  todo: Grid,
  log: Grid,
  monthly: Grid | null,
  change: ProjectChange,
): { range: string; values: Grid }[] {
  const writes: { range: string; values: Grid }[] = [];
  const old = key(change.name);
  const col = todoColumns(todo);
  const row = todoProjectRows(todo).get(old);
  const renamed = !!change.newName && change.newName !== change.name;
  if (row) {
    const cell = (c: number, v: string) => c >= 0 && writes.push({ range: `${quoteTab(TODO_TAB)}!${colLetter(c)}${row}`, values: [[v]] });
    if (renamed) cell(col.what, change.newName!);
    const line = todo[row - 1] ?? [];
    if (change.status && change.status !== norm(line[col.status])) cell(col.status, change.status);
    if (change.notes !== undefined && col.notes >= 0 && change.notes !== norm(line[col.notes])) cell(col.notes, change.notes);
  }
  if (renamed) {
    try {
      const { headerRow, cols } = moneyLogColumns(log);
      for (let r = headerRow + 1; r < log.length; r++) {
        if (key(log[r]?.[cols.project]) === old) writes.push({ range: `${quoteTab(MONEY_LOG)}!${colLetter(cols.project)}${r + 1}`, values: [[change.newName!]] });
      }
    } catch {
      // No Money Log layout: nothing to rename there.
    }
    if (monthly) {
      const { col: mcol, rules } = parseRules(monthly);
      const pc = mcol("Project");
      for (const rule of rules) {
        if (pc >= 0 && key(rule.project) === old) writes.push({ range: `${quoteTab(RECURRING_TAB)}!${colLetter(pc)}${rule.row}`, values: [[change.newName!]] });
      }
    }
  }
  return writes;
}
