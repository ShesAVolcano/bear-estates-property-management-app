export interface Env {
  SHEET_ID: string;
  RECEIPTS_FOLDER_ID: string;
  FAMILY_NAMES: string;
  TOKEN_VERSION: string;
  /** Optional: "Name:YYYY-MM-DD, ..." signs out that person's phones signed in before that date. */
  SIGNED_OUT?: string;
  FAMILY_CODE: string;
  TOKEN_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  GOOGLE_REFRESH_TOKEN: string;
  /** Optional: lets Bair Bear read receipt photos (Claude). Without it, the receipt button still saves the photo. */
  ANTHROPIC_API_KEY?: string;
  BAIR_KV: KVNamespace;
  /** Runs sheet writes one at a time (optional so tests can run without it). */
  SHEET_LOCK?: DurableObjectNamespace;
}

export type Direction = "In" | "Out";

export interface Unit {
  name: string;
  tenant: string;
  currency: string;
}

export interface Property {
  name: string;
  alsoCalled: string;
  country: string;
  currency: string;
  units: Unit[];
  /** Family members who look after this house, from an optional "Looked after by" column on Properties. */
  people?: string[];
  /** How many Money Log rows each family member has logged for this house. */
  loggedBy?: Record<string, number>;
}

export interface Category {
  name: string;
  group: string;
  /** Which home button the category is offered under first. */
  side: "in" | "out" | "both";
}

export interface Project {
  name: string;
  /** "" when the project is used across houses (like "Maintenance"). */
  property: string;
  unit: string;
  status: string;
}

export interface AppConfig {
  properties: Property[];
  categories: Category[];
  /** The Money Summary groups a new category can belong to (from the Lists tab). */
  categoryGroups: string[];
  projects: Project[];
  currencies: string[];
  paymentMethods: string[];
  familyNames: string[];
  sharedUnitLabel: string;
  fetchedAt: string;
}

/** What the phone sends for one Money Log row. */
export interface EntryInput {
  id: string;
  date: string;
  direction: Direction;
  property: string;
  unit: string;
  category: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  /** Family member who paid or received the money (defaults to the logged-in person). */
  person: string;
  /** "own" = paid out of their own pocket (needs paying back). */
  whose: "own" | "property" | "";
  whatFor: string;
  project: string;
  fee: number | null;
  receiptLink: string;
  /** Helper mode: logging on behalf of another family member. */
  onBehalfOf: string;
}
