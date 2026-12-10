import { describe, expect, it } from "vitest";
import { aboutLine, buildReport, driveFileName, filesRowValues, hyperlink, linkFrom, parseFiles, readUploadInfo } from "../src/files";

const q = (o: Record<string, string>) => new URLSearchParams(o);

describe("readUploadInfo", () => {
  it("accepts a document and fills a title", () => {
    const { info, problems } = readUploadInfo("abcd1234", q({ kind: "document", property: "Maple House", unit: "Upstairs", type: "Lease", date: "2026-12-01" }));
    expect(problems).toEqual([]);
    expect(info).toMatchObject({ kind: "document", type: "Lease", title: "Lease", unit: "Upstairs", date: "2026-12-01" });
  });
  it("needs a category and direction for a receipt", () => {
    expect(readUploadInfo("abcd1234", q({ kind: "receipt", property: "Maple House" })).problems.length).toBe(1);
    const { info } = readUploadInfo("abcd1234", q({ kind: "receipt", property: "Maple House", category: "Repairs", direction: "Out" }));
    expect(info).toMatchObject({ type: "Receipt", title: "Repairs receipt", direction: "Out" });
  });
  it("names unit photos and rejects bad ids", () => {
    expect(readUploadInfo("abcd1234", q({ kind: "unitPhoto", property: "Pine Duplex", unit: "Side" })).info?.title).toBe("Side photo");
    expect(readUploadInfo("x", q({ kind: "document", property: "P" })).problems).toContain("id is missing or invalid");
  });
});

describe("Files rows", () => {
  const info = readUploadInfo("abcd1234ef", q({ kind: "receipt", property: "Maple House", unit: "Front", category: "Repairs", direction: "Out", date: "2026-12-01", title: "=evil" })).info!;
  it("builds a safe row with a link formula", () => {
    const v = filesRowValues(info, "https://drive.google.com/file/d/x/view", "Sam");
    expect(v.File).toBe("'=evil");
    expect(v.Open).toBe('=HYPERLINK("https://drive.google.com/file/d/x/view","Open →")');
    expect(v["About this file"]).toBe("Unit: Front. Receipt for Repairs (money out). Added by Sam in the Bair Bear app on 2026-12-01.");
    expect(aboutLine({ ...info, unit: "" }, "Sam")).not.toContain("Unit:");
  });
  it("makes a readable Drive name", () => {
    expect(driveFileName(info, "pdf")).toBe("2026-12-01_MapleHouse_Front_evil_abcd12.pdf");
  });
  it("reads links back from the Files tab", () => {
    expect(linkFrom(hyperlink('https://x.test/a"b', "Open"))).toBe('https://x.test/a"b');
    expect(linkFrom("https://x.test/plain")).toBe("https://x.test/plain");
    expect(linkFrom("Paste the folder link here")).toBe("");
    const grid = [
      ["Files"],
      ["Every document"],
      ["File", "Property", "Type", "Open", "About this file"],
      ["Water bill", "Maple House", "Bill", '=HYPERLINK("https://d/1","View")', "City bill."],
      ["", "", "", "", ""],
      ["Lease", "Pine Duplex", "Lease", '=HYPERLINK("https://d/2","Open →")', "Unit: Side. Added by Sam."],
    ];
    const files = parseFiles(grid);
    expect(files).toHaveLength(2);
    expect(files[1]).toMatchObject({ row: 6, title: "Lease", unit: "Side", link: "https://d/2" });
  });
});

describe("buildReport", () => {
  const cols = { date: 0, property: 1, unit: 2, direction: 3, category: 4, amount: 5, currency: 6, paidByHow: 7, whatFor: 8, project: 9, loggedBy: 10, paymentMethod: 11, fee: 12, receiptLink: 13 };
  const row = (date: string | number, property: string, unit: string, dir: string, cat: string, amount: number, cur = "USD") => [date, property, unit, dir, cat, amount, cur, "", "", "", "", "", "", ""];
  const rows = [
    row("2026-11-01", "Maple House", "Front", "In", "Rent", 1500),
    row("2026-11-05", "Maple House", "Front", "Out", "Repairs", 200.5),
    row(46000, "Maple House", "Back", "In", "Rent", 700), // a date serial in Dec 2025
    row("2026-11-09", "Pine Duplex", "", "Out", "Repairs", 99),
    row("2026-12-01", "Maple House", "Front", "In", "Rent", 1500),
    row("2026-11-20", "Maple House", "Front", "In", "Rent", 100000, "CRC"),
  ];
  it("totals one month for one house by currency, category and unit", () => {
    const r = buildReport(rows, cols, "Maple House", 2026, 11);
    expect(r.lines).toHaveLength(3);
    expect(r.totals).toEqual([
      { currency: "USD", moneyIn: 1500, moneyOut: 200.5, fees: 0, net: 1299.5 },
      { currency: "CRC", moneyIn: 100000, moneyOut: 0, fees: 0, net: 100000 },
    ]);
    expect(r.byCategory[0]).toMatchObject({ category: "Rent", direction: "In" });
    expect(r.byUnit.find((u) => u.currency === "USD")).toMatchObject({ unit: "Front", moneyIn: 1500, moneyOut: 200.5 });
  });
  it("reads typed amounts and day-first dates, totals fees, and doesn't guess a missing In/Out", () => {
    const fee = (r: ReturnType<typeof row>, f: number) => { const c = [...r]; c[12] = f; return c; };
    const r = buildReport(
      [
        row("28/11/2026", "Maple House", "", "In", "Rent", "1,000" as unknown as number),
        fee(row("2026-11-02", "Maple House", "", "Out", "Repairs", "12,50" as unknown as number), 3),
        row("2026-11-03", "Maple House", "", "", "Repairs", 40),
        row("2026-11-04", "Maple House", "", "Ot", "Repairs", 60),
      ],
      cols,
      "Maple House",
      2026,
      11,
    );
    expect(r.lines.map((l) => l.date)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-28"]);
    expect(r.totals).toEqual([{ currency: "USD", moneyIn: 1000, moneyOut: 12.5, fees: 3, net: 984.5 }]);
    expect(r.unclear).toBe(2);
  });
  it("filters by project across every year", () => {
    const withProject = rows.map((r, i) => {
      const copy = [...r];
      copy[9] = i < 2 ? "Fix the fence" : "";
      return copy;
    });
    const r = buildReport(withProject, cols, "", 0, 0, "fix the fence");
    expect(r.lines).toHaveLength(2);
    expect(r.project).toBe("fix the fence");
  });
  it("covers a whole year and every house", () => {
    expect(buildReport(rows, cols, "", 2026, 0).lines).toHaveLength(5);
    expect(buildReport(rows, cols, "Maple House", 2025, 12).lines).toHaveLength(1);
  });
});
