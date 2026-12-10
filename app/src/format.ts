// Money and date formatting. Every amount always shows its currency.
const SYMBOL: Record<string, string> = { USD: "$", CRC: "₡", EUR: "€", GBP: "£", MXN: "MX$", CAD: "CA$" };

export function money(amount: number, currency: string, lang: string = "en"): string {
  const locale = lang === "es" ? "es-CR" : "en-US";
  const digits = currency === "CRC" ? 0 : 2;
  try {
    const n = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(amount);
    const sym = SYMBOL[currency];
    return sym ? `${sym}${n}` : `${n} ${currency}`;
  } catch {
    return `${amount.toFixed(digits)} ${currency}`;
  }
}

/** Local calendar date as YYYY-MM-DD (not UTC, so late-evening entries keep today's date). */
export function isoDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
}

export function niceDate(iso: string, lang: string = "en"): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  try {
    return new Intl.DateTimeFormat(lang === "es" ? "es-CR" : "en-US", { weekday: "short", month: "short", day: "numeric" }).format(
      new Date(y, m - 1, d),
    );
  } catch {
    return iso;
  }
}

/** Parses the keypad string ("1250.5") into a number, or null if empty. */
export function parseAmount(s: string): number | null {
  if (!s || s === ".") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Reads a typed amount the way people write it: "1,000" and "1.000" are a thousand,
 * "12,50" and "12.50" are twelve and a half, "1.000,50" and "1,000.50" both work.
 */
export function readAmountText(raw: string): number | null {
  const s = String(raw ?? "").replace(/[^0-9.,]/g, "");
  if (!s) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let clean: string;
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? "," : ".";
    const other = dec === "," ? /\./g : /,/g;
    clean = s.replace(other, "").replace(dec, ".");
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? "," : ".";
    const parts = s.split(sep);
    // One separator with 1 or 2 digits after it is a decimal point; otherwise it groups thousands.
    clean = parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2 ? `${parts[0]}.${parts[1]}` : parts.join("");
  } else clean = s;
  const n = Number(clean);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** Keypad input rules: one decimal point, at most 2 decimals, at most 10 digits. */
export function pressKey(current: string, key: string): string {
  if (key === "del") return current.slice(0, -1);
  if (key === ".") return current.includes(".") ? current : (current || "0") + ".";
  const [whole, frac] = current.split(".");
  if (frac !== undefined && frac.length >= 2) return current;
  if (frac === undefined && whole.replace(/^0+/, "").length >= 10) return current;
  if (current === "0") return key;
  return current + key;
}
