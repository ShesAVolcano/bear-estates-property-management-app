// Mirrors worker/src/types.ts. Keep the two in step.
export interface Unit { name: string; tenant: string; currency: string }
export interface Property { name: string; alsoCalled: string; country: string; currency: string; units: Unit[]
  /** Family members who look after this house (Properties tab, "Looked after by"). */
  people?: string[];
  /** Money Log rows each family member has logged for this house. */
  loggedBy?: Record<string, number>;
}
export interface Category { name: string; group: string; side: "in" | "out" | "both" }
export interface Project { name: string; property: string; unit: string; status: string }
export interface AppConfig {
  properties: Property[];
  categories: Category[];
  categoryGroups: string[];
  projects: Project[];
  currencies: string[];
  paymentMethods: string[];
  familyNames: string[];
  sharedUnitLabel: string;
  fetchedAt: string;
}
export type Direction = "In" | "Out";

/** One entry as the phone keeps it. `photoUri` is local; `receiptLink` is filled after upload. */
export interface Entry {
  id: string;
  date: string;
  direction: Direction;
  property: string;
  unit: string;
  category: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  person: string;
  whose: "own" | "property" | "";
  whatFor: string;
  project: string;
  fee: number | null;
  receiptLink: string;
  onBehalfOf: string;
  photoUri?: string;
}

export type EntryStatus = "waiting" | "sent" | "problem";

export interface OutboxItem {
  entry: Entry;
  status: EntryStatus;
  /** Not sent before this time (ms): the 10-second Undo window. */
  sendAfter: number;
  createdAt: number;
  row?: number;
  problem?: string;
  tries: number;
  /** When the last failed try happened (ms), for backing off while offline. */
  lastTryAt?: number;
  /** Who was signed in when it was saved, so a later sign-in by someone else can't take it over. */
  by?: string;
  /** Also add this entry to the sheet every month from now on. */
  monthly?: boolean;
}

/** What a saved document is for. */
export type DocKind = "document" | "receipt" | "unitPhoto";

/**
 * A document, receipt or unit photo. The phone keeps its own copy (`localUri`) for good, so it
 * can be looked at without signal; `link` is the Drive copy once it has been sent.
 */
export interface DocItem {
  id: string;
  kind: DocKind;
  property: string;
  unit: string;
  /** Lease, Bill, Tax… ("Receipt" and "Unit photo" for those kinds). */
  type: string;
  title: string;
  date: string;
  category: string;
  direction: Direction | "";
  localUri: string;
  mime: string;
  status: EntryStatus;
  link?: string;
  row?: number;
  problem?: string;
  tries: number;
  lastTryAt?: number;
  createdAt: number;
}

/** A row from the sheet's Files tab. */
export interface SheetFile {
  row: number;
  title: string;
  property: string;
  unit: string;
  type: string;
  link: string;
  about: string;
}

export interface Report {
  property: string;
  project: string;
  year: number;
  month: number;
  totals: { currency: string; moneyIn: number; moneyOut: number; fees?: number; net: number }[];
  byCategory: { category: string; direction: string; currency: string; amount: number; count: number }[];
  byUnit: { unit: string; currency: string; moneyIn: number; moneyOut: number }[];
  lines: { date: string; unit: string; direction: string; category: string; amount: number; currency: string; whatFor: string; receiptLink: string; fee?: number }[];
  /** Rows with no clear In or Out: listed, but not in the totals. */
  unclear?: number;
}
