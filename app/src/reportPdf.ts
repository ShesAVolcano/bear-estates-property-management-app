// Turns a report into a PDF that can be shared (email, messages, AirDrop), saved, or printed.
// The PDF is drawn with jsPDF on the phone itself, so it works the same on the web app and in the native app.
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { jsPDF } from "jspdf";
import { Platform } from "react-native";
import { money } from "./format";
import type { Report } from "./types";

export interface PdfLabels {
  appName: string;
  title: string; // e.g. "Report"
  subtitle: string; // house · project · period
  made: string; // "Made Dec 9, 2026 by Sam"
  totalIn: string;
  totalOut: string;
  fees: string;
  leftOver: string;
  unclear: string;
  byCategory: string;
  byUnit: string;
  everyEntry: string;
  cols: { date: string; unit: string; category: string; whatFor: string; amount: string };
  page: (n: number, of: number) => string;
  nothing: string;
}

const NAVY: [number, number, number] = [20, 33, 61];
const GOLD: [number, number, number] = [197, 162, 83];
const GREEN: [number, number, number] = [30, 90, 58];
const RED: [number, number, number] = [122, 31, 43];
const GREY: [number, number, number] = [90, 90, 90];

/** jsPDF's built-in font covers Western European letters (á, ñ, ü) but not symbols like ₡ or emoji. */
export function pdfText(s: string): string {
  return s
    .replace(/₡/g, "CRC ")
    .replace(/[−–—]/g, "-")
    .replace(/[   ]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E¡-ÿ]/g, "")
    .trim();
}

export function pdfDate(iso: string, lang: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  try {
    return new Intl.DateTimeFormat(lang === "es" ? "es-CR" : "en-US", { year: "numeric", month: "short", day: "numeric" }).format(new Date(y, m - 1, d));
  } catch {
    return iso;
  }
}

export function buildReportPdf(report: Report, L: PdfLabels, lang: string, logo?: string): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  let y = 0;
  const m = (n: number, cur: string) => pdfText(money(n, cur, lang));
  const T = (s: string) => pdfText(s);

  const header = () => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, W, 64, "F");
    if (logo) {
      try {
        doc.addImage(logo, "PNG", M - 6, 8, 46, 48);
      } catch {
        /* the logo is a nice-to-have */
      }
    }
    doc.setTextColor(...GOLD);
    doc.setFont("times", "bold");
    doc.setFontSize(22);
    doc.text(T(L.appName), logo ? M + 50 : M, 40);
    y = 92;
  };
  const ensure = (need: number) => {
    if (y + need > H - 48) {
      doc.addPage();
      header();
    }
  };
  const heading = (s: string) => {
    ensure(40);
    y += 8;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...NAVY);
    doc.text(T(s), M, y);
    y += 6;
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(1.5);
    doc.line(M, y, W - M, y);
    y += 16;
  };
  const row = (left: string, right: string, color: [number, number, number] = NAVY, bold = false) => {
    ensure(18);
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(11);
    doc.setTextColor(...NAVY);
    const lines = doc.splitTextToSize(T(left), W - 2 * M - 140) as string[];
    doc.text(lines, M, y);
    doc.setTextColor(...color);
    doc.setFont("helvetica", "bold");
    doc.text(right, W - M, y, { align: "right" });
    y += 15 * lines.length + 2;
  };

  header();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...NAVY);
  doc.text(T(L.title), M, y);
  y += 20;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);
  doc.text(doc.splitTextToSize(T(L.subtitle), W - 2 * M) as string[], M, y);
  y += 16;
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  doc.text(T(L.made), M, y);
  y += 18;

  if (!report.lines.length) {
    doc.setFontSize(12);
    doc.setTextColor(...NAVY);
    doc.text(T(L.nothing), M, y + 10);
  } else {
    for (const tot of report.totals) {
      heading(report.totals.length > 1 ? tot.currency : L.leftOver);
      row(L.totalIn, m(tot.moneyIn, tot.currency), GREEN);
      row(L.totalOut, m(tot.moneyOut, tot.currency), RED);
      if (tot.fees) row(L.fees, m(tot.fees, tot.currency), RED);
      row(L.leftOver, m(tot.net, tot.currency), NAVY, true);
    }

    if (L.unclear) {
      ensure(30);
      doc.setFont("helvetica", "italic");
      doc.setFontSize(10);
      doc.setTextColor(...GREY);
      const note = doc.splitTextToSize(T(L.unclear), W - 2 * M) as string[];
      doc.text(note, M, y);
      y += 13 * note.length + 4;
    }

    heading(L.byCategory);
    for (const x of report.byCategory) {
      row(`${x.direction === "In" ? "+" : "-"} ${x.category} (${x.count})`, m(x.amount, x.currency), x.direction === "In" ? GREEN : RED);
    }

    if (report.byUnit.length > 1) {
      heading(L.byUnit);
      for (const u of report.byUnit) {
        row(u.unit, `+${m(u.moneyIn, u.currency)}   -${m(u.moneyOut, u.currency)}`);
      }
    }

    heading(L.everyEntry);
    const col = { date: M, unit: M + 82, cat: M + 170, what: M + 290, amt: W - M };
    const cols = () => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...GREY);
      doc.text(T(L.cols.date), col.date, y);
      doc.text(T(L.cols.unit), col.unit, y);
      doc.text(T(L.cols.category), col.cat, y);
      doc.text(T(L.cols.whatFor), col.what, y);
      doc.text(T(L.cols.amount), col.amt, y, { align: "right" });
      y += 14;
    };
    cols();
    report.lines.forEach((l, i) => {
      doc.setFontSize(9);
      const what = doc.splitTextToSize(T(l.whatFor || ""), col.amt - col.what - 80) as string[];
      const cat = doc.splitTextToSize(T(l.category), col.what - col.cat - 8) as string[];
      const unit = doc.splitTextToSize(T(l.unit || ""), col.cat - col.unit - 8) as string[];
      const h = 12 * Math.max(1, what.length, cat.length, unit.length) + 4;
      if (y + h > H - 48) {
        doc.addPage();
        header();
        cols();
      }
      if (i % 2 === 0) {
        doc.setFillColor(247, 243, 234);
        doc.rect(M - 4, y - 10, W - 2 * M + 8, h, "F");
      }
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...NAVY);
      doc.text(T(pdfDate(l.date, lang)), col.date, y);
      doc.text(unit, col.unit, y);
      doc.text(cat, col.cat, y);
      doc.text(what, col.what, y);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...(l.direction === "In" ? GREEN : RED));
      doc.text(`${l.direction === "In" ? "+" : "-"}${m(l.amount, l.currency)}`, col.amt, y, { align: "right" });
      y += h;
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    doc.text(T(L.page(p, pages)), W / 2, H - 24, { align: "center" });
  }
  return doc;
}

/** A file-name-safe version of the report's title. */
export function pdfFileName(parts: string[]): string {
  const base = pdfText(parts.filter(Boolean).join(" "))
    .replace(/[^A-Za-z0-9À-ÿ -]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return `${base || "Report"}.pdf`;
}

export type PdfAction = "share" | "save" | "print";

/** Returns false when the phone can't do that action (for example, no share sheet in a desktop browser). */
export async function deliverPdf(doc: jsPDF, name: string, action: PdfAction, title: string): Promise<boolean> {
  if (Platform.OS === "web") {
    const blob = doc.output("blob");
    if (action === "share") {
      const file = new globalThis.File([blob], name, { type: "application/pdf" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        try {
          await nav.share({ files: [file], title });
          return true;
        } catch (e) {
          if ((e as Error)?.name === "AbortError") return true; // they closed the share sheet
        }
      }
      return false;
    }
    const url = URL.createObjectURL(blob);
    if (action === "save") {
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else {
      // Print: open the PDF in the browser's viewer, which has Print (and Save as PDF).
      const w = window.open(url, "_blank");
      if (!w) location.href = url;
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  }
  // Native: save to the cache and open the share sheet, which also has Print, Mail and Save to Files.
  const b64 = doc.output("datauristring").split(",")[1] ?? "";
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  f.write(b64, { encoding: "base64" });
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(f.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: title });
  return true;
}
