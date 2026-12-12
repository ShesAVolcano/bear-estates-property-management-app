import { HELPER_URL } from "./config";
import type { AppConfig, Category, Direction, Entry, Project, Report, SheetFile } from "./types";

/** A project with its money so far, for the Projects screen. */
export interface ProjectInfo {
  name: string;
  property: string;
  unit: string;
  status: string;
  notes: string;
  listed: boolean;
  entries: number;
  totals: { currency: string; in: number; out: number }[];
}

/** A monthly entry from the sheet's "Monthly entries" tab. */
export interface MonthlyRule {
  id: string;
  day: number;
  property: string;
  unit: string;
  direction: string;
  category: string;
  amount: number;
  currency: string;
  whatFor: string;
  project: string;
  startedBy: string;
  lastAdded: string;
}

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly status: number, readonly problems: string[] = []) {
    super(message);
  }
}

/** True for errors worth retrying later (no signal, server hiccup). */
export const isTemporary = (e: unknown) =>
  !(e instanceof ApiError) || e.status >= 500 || e.status === 429 || e.code === "network";

async function call<T>(path: string, init: RequestInit & { key?: string; timeoutMs?: number } = {}): Promise<T> {
  if (!HELPER_URL) throw new ApiError("setup", "The helper address is not set in the app.", 0);
  const headers = new Headers(init.headers);
  if (init.key) headers.set("authorization", `Bearer ${init.key}`);
  if (init.body && typeof init.body === "string") headers.set("content-type", "application/json");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
  let res: Response;
  try {
    res = await fetch(`${HELPER_URL}${path}`, { ...init, headers, signal: ctrl.signal });
  } catch {
    throw new ApiError("network", "No connection", 0);
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; message?: string; problems?: string[] };
  if (!res.ok || body.ok === false) {
    throw new ApiError(body.code ?? "server", body.message ?? `Error ${res.status}`, res.status, body.problems ?? []);
  }
  return body as T;
}

/** Opens only web links (https), never javascript: or other schemes that could sit in a sheet cell. */
export function safeLink(url: string | undefined | null): string | null {
  return url && /^https:\/\//i.test(url.trim()) ? url.trim() : null;
}

export const api = {
  /** The family's names, shown only after the right family code. */
  family: (code: string) => call<{ names: string[] }>("/v1/family", { method: "POST", body: JSON.stringify({ code }) }),
  join: (code: string, name: string) =>
    call<{ name: string; key: string }>("/v1/join", { method: "POST", body: JSON.stringify({ code, name }) }),
  config: (key: string, fresh = false) => call<{ config: AppConfig }>(`/v1/config${fresh ? "?fresh=1" : ""}`, { key }),
  addEntry: (key: string, entry: Omit<Entry, "photoUri">) =>
    call<{ row: number; duplicate?: boolean }>("/v1/entries", { method: "POST", key, body: JSON.stringify(entry) }),
  addCategory: (key: string, name: string, group: string) =>
    call<{ category: Category; config?: AppConfig; existed?: boolean }>("/v1/categories", {
      method: "POST",
      key,
      body: JSON.stringify({ name, group }),
    }),
  addProject: (key: string, p: { name: string; property: string; unit: string; details: string; date: string }) =>
    call<{ project: Project; config?: AppConfig; existed?: boolean }>("/v1/projects", { method: "POST", key, body: JSON.stringify(p) }),
  projects: (key: string) => call<{ projects: ProjectInfo[] }>("/v1/projects", { key }),
  changeProject: (key: string, p: { name: string; newName?: string; status?: string; notes?: string }) =>
    call<{ projects: ProjectInfo[]; config?: AppConfig }>("/v1/projects/update", { method: "POST", key, body: JSON.stringify(p) }),
  monthly: (key: string) => call<{ rules: MonthlyRule[] }>("/v1/recurring", { key }),
  startMonthly: (key: string, entry: Omit<Entry, "photoUri">) =>
    call<{ row?: number; duplicate?: boolean }>("/v1/recurring", { method: "POST", key, body: JSON.stringify(entry) }),
  stopMonthly: (key: string, id: string) => call<object>("/v1/recurring/stop", { method: "POST", key, body: JSON.stringify({ id }) }),
  mine: (key: string) => call<{ entries: SheetEntry[] }>("/v1/entries/mine", { key }),
  updateEntry: (key: string, row: number, expect: EntryCheck, changes: EntryChanges) =>
    call<{ row: number }>("/v1/entries/update", { method: "POST", key, body: JSON.stringify({ row, expect, changes }) }),
  deleteEntry: (key: string, row: number, expect: EntryCheck) =>
    call<{ row: number }>("/v1/entries/delete", { method: "POST", key, body: JSON.stringify({ row, expect }) }),
  files: (key: string, property = "") =>
    call<{ files: SheetFile[] }>(`/v1/files?${new URLSearchParams({ property })}`, { key }),
  report: (key: string, property: string, year: number, month: number, project = "") =>
    call<{ report: Report }>(`/v1/report?${new URLSearchParams({ property, project, year: String(year), month: String(month) })}`, { key }),
  /** Bair Bear reads a receipt photo and suggests the entry. Nothing is saved. */
  readReceipt: (key: string, body: ScanRequest) =>
    call<{ guess: ScanGuess }>("/v1/receipts/read", { method: "POST", key, body: JSON.stringify(body), timeoutMs: 75_000 }),
  rate: (key: string, from: string, to: string) => call<{ rate: number }>(`/v1/rate?from=${from}&to=${to}`, { key }),
  receiptUrl: (e: Entry) =>
    `${HELPER_URL}/v1/receipts?${new URLSearchParams({
      property: e.property,
      date: e.date,
      amount: String(e.amount),
      currency: e.currency,
    })}`,
};

/** What the phone sends to have a receipt read. `image` is base64 without a data: prefix. */
export interface ScanRequest {
  image: string;
  mime: string;
  direction: Direction | "";
  lang: string;
  today: string;
  person: string;
  usualHouses: string[];
}

/** Bair Bear's suggestion: each field is one of the sheet's own choices, or "" when unsure. */
export interface ScanGuess {
  readable: boolean;
  direction: Direction | "";
  property: string;
  unit: string;
  amount: number;
  currency: string;
  date: string;
  category: string;
  paymentMethod: string;
  project: string;
  merchant: string;
  whatFor: string;
  why: string;
}

export interface SheetEntry {
  row: number;
  date: string | number;
  property: string;
  unit: string;
  direction: string;
  category: string;
  amount: number | string;
  currency: string;
  paymentMethod: string;
  receiptLink: string;
  whatFor?: string;
  project?: string;
}

/** What the phone showed, so the helper never changes a row that moved or changed in the sheet. */
export interface EntryCheck { date: string; amount: number; property: string; direction: string }
export interface EntryChanges { amount?: number; date?: string; category?: string; unit?: string; whatFor?: string }
