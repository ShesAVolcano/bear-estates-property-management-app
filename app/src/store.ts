// App state that lives on the phone: who is signed in, the sheet's lists, settings and the outbox.
// Everything is saved to AsyncStorage so nothing is lost if the app closes.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { deviceLang, type Lang } from "./i18n";
import type { AppConfig, DocItem, OutboxItem } from "./types";

export interface Session {
  name: string;
  key: string;
}

export interface Settings {
  sound: boolean;
  lang: Lang;
  calm: boolean;
  /** Play the app's sounds even when the phone's silent switch is on. */
  onSilent: boolean;
  /** The soft marimba click on every button (on by default; off gives a light buzz where the phone allows). */
  tapClick: boolean;
  /** Helper mode: the family member this phone is logging for ("" = myself). */
  onBehalfOf: string;
}

export interface State {
  ready: boolean;
  session: Session | null;
  config: AppConfig | null;
  settings: Settings;
  outbox: OutboxItem[];
  /** Documents, receipts and unit photos, newest first. Each keeps a copy on the phone. */
  docs: DocItem[];
  usage: Usage;
  syncing: boolean;
  lastSyncError: string | null;
}

const KEYS = {
  session: "bair.session.v1",
  config: "bair.config.v1",
  settings: "bair.settings.v1",
  outbox: "bair.outbox.v1",
  docs: "bair.docs.v1",
  usage: "bair.usage.v1",
};

/** How often each person picks each choice, so their usual ones come first. */
export type UsageKind = "property" | "unit" | "category" | "method" | "person" | "currency";
export type Usage = Record<string, Partial<Record<UsageKind, Record<string, number>>>>;

const HISTORY_LIMIT = 50;

let state: State = {
  ready: false,
  session: null,
  config: null,
  settings: { sound: true, lang: deviceLang(), calm: false, onSilent: true, tapClick: true, onBehalfOf: "" },
  outbox: [],
  docs: [],
  usage: {},
  syncing: false,
  lastSyncError: null,
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  emit();
  if (patch.session !== undefined) save(KEYS.session, state.session);
  if (patch.config !== undefined) save(KEYS.config, state.config);
  if (patch.settings !== undefined) save(KEYS.settings, state.settings);
  if (patch.outbox !== undefined) save(KEYS.outbox, state.outbox);
  if (patch.docs !== undefined) save(KEYS.docs, state.docs);
  if (patch.usage !== undefined) save(KEYS.usage, state.usage);
}

function save(key: string, value: unknown) {
  const p = value === null ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(value));
  p.catch((e) => console.warn("Could not save", key, e));
}

export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pick(state),
  );
}

export async function loadState() {
  const [s, c, st, o, d, u] = await Promise.all([
    AsyncStorage.getItem(KEYS.session),
    AsyncStorage.getItem(KEYS.config),
    AsyncStorage.getItem(KEYS.settings),
    AsyncStorage.getItem(KEYS.outbox),
    AsyncStorage.getItem(KEYS.docs),
    AsyncStorage.getItem(KEYS.usage),
  ]);
  const parse = <T,>(v: string | null): T | null => {
    try {
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  };
  state = {
    ...state,
    ready: true,
    session: parse<Session>(s),
    config: parse<AppConfig>(c),
    settings: { ...state.settings, ...(parse<Partial<Settings>>(st) ?? {}) },
    outbox: parse<OutboxItem[]>(o) ?? [],
    docs: parse<DocItem[]>(d) ?? [],
    usage: parse<Usage>(u) ?? {},
  };
  // First time: learn from the entries already on this phone.
  if (!u && state.outbox.length) {
    const who = state.session?.name ?? "";
    for (const x of state.outbox) countEntry(who, x.entry, false);
    save(KEYS.usage, state.usage);
  }
  emit();
}

/** Whose habits count: the person this phone is logging for, else the signed-in person. */
export const usageWho = () => state.settings.onBehalfOf || state.session?.name || "";

function countEntry(who: string, e: { direction: string; property: string; unit: string; category: string; paymentMethod: string; person: string; currency: string }, persist = true) {
  const mine = { ...(state.usage[who] ?? {}) };
  const bump = (kind: UsageKind, value: string) => {
    if (!value) return;
    const counts = { ...(mine[kind] ?? {}) };
    counts[value] = (counts[value] ?? 0) + 1;
    mine[kind] = counts;
  };
  bump("property", e.property);
  bump("unit", e.unit ? `${e.property}|${e.unit}` : "");
  bump("category", e.category ? `${e.direction}|${e.category}` : "");
  bump("method", e.paymentMethod);
  bump("person", e.person);
  bump("currency", e.currency);
  if (persist) setState({ usage: { ...state.usage, [who]: mine } });
  else state = { ...state, usage: { ...state.usage, [who]: mine } };
}

/** Remembers the choices of an entry that was just recorded. */
export function noteUse(e: Parameters<typeof countEntry>[1]) {
  countEntry(usageWho(), e);
}

/** The list with this person's most-used choices first; ties keep the sheet's order. */
export function byUse<T>(list: T[], kind: UsageKind, key: (x: T) => string): T[] {
  const who = usageWho();
  const counts = state.usage[who]?.[kind] ?? {};
  // Houses also count what this person has logged in the Money Log. The sheet's "Looked after by"
  // column gives a gentle head start (worth a few picks), so a new person sees their usual houses
  // first, and what they actually choose takes over from there. Every house is always offered.
  const extra = (x: T) => {
    if (kind !== "property") return 0;
    const p = x as { people?: string[]; loggedBy?: Record<string, number> };
    return (p.people?.includes(who) ? 3 : 0) + (p.loggedBy?.[who] ?? 0);
  };
  return list
    .map((x, i) => ({ x, i, n: (counts[key(x)] ?? 0) + extra(x) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((v) => v.x);
}

/** How many times this person has picked a choice. */
export function useCount(kind: UsageKind, value: string): number {
  return state.usage[usageWho()]?.[kind]?.[value] ?? 0;
}

export function updateSettings(patch: Partial<Settings>) {
  setState({ settings: { ...state.settings, ...patch } });
}

export function upsertOutbox(item: OutboxItem) {
  const others = state.outbox.filter((x) => x.entry.id !== item.entry.id);
  // Newest first. Keep every unsent item, and only the latest sent ones as history.
  const all = [item, ...others].sort((a, b) => b.createdAt - a.createdAt);
  let sentKept = 0;
  const trimmed = all.filter((x) => x.status !== "sent" || ++sentKept <= HISTORY_LIMIT);
  setState({ outbox: trimmed });
}

export function upsertDoc(doc: DocItem) {
  const others = state.docs.filter((x) => x.id !== doc.id);
  setState({ docs: [doc, ...others].sort((a, b) => b.createdAt - a.createdAt) });
}

export function removeDoc(id: string) {
  setState({ docs: state.docs.filter((x) => x.id !== id) });
}

export function removeOutbox(id: string) {
  setState({ outbox: state.outbox.filter((x) => x.entry.id !== id) });
}

export function signOut() {
  setState({ session: null, config: null });
}
