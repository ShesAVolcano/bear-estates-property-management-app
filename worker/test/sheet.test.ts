import { describe, expect, it } from "vitest";
import {
  buildRowValues,
  colLetter,
  moneyLogColumns,
  nextEmptyOffset,
  paidByHow,
  parseConfig,
  safeText,
  shiftFormula,
  validateEntry,
} from "../src/sheet";
import type { EntryInput } from "../src/types";
import { lists, moneyLogTop, properties, units } from "./fixtures";

const config = parseConfig(properties, units, lists, ["Alex", "Sam"]);

const good = {
  id: "0f5c2a1e-8b9d-4c3e-9a7b-123456789abc",
  date: "2026-11-28",
  direction: "Out",
  property: "Pine Duplex",
  unit: "Unit C",
  category: "Repairs / maintenance",
  amount: 85.555,
  currency: "usd",
  paymentMethod: "Cash App",
  person: "Alex",
  whose: "own",
  whatFor: "Plumber",
  project: "",
  fee: null,
  receiptLink: "",
  onBehalfOf: "",
};

describe("parseConfig", () => {
  it("reads houses, units, currencies and categories from the sheet", () => {
    expect(config.properties.map((p) => p.name)).toEqual(["Casa Ejemplo", "Maple House", "Pine Duplex", "Lake Cottage"]);
    expect(config.properties[0].currency).toBe("CRC");
    expect(config.properties[2].units.map((u) => u.name)).toEqual(["Unit B", "Unit C"]);
    expect(config.currencies).toEqual(["USD", "CRC"]);
    expect(config.sharedUnitLabel).toBe("Shared / property-wide");
  });
  it("guesses which button each category belongs to", () => {
    const side = Object.fromEntries(config.categories.map((c) => [c.name, c.side]));
    expect(side).toMatchObject({
      Rent: "in",
      "Other rental income": "in",
      "Security deposit": "in",
      "Repairs / maintenance": "out",
      "Deposit refund": "out",
      "Loan or owner money in": "in",
      "Loan or owner money out": "out",
    });
  });
});

describe("Money Log layout", () => {
  it("finds columns by header text", () => {
    const { headerRow, cols } = moneyLogColumns(moneyLogTop);
    expect(headerRow).toBe(3);
    expect(colLetter(cols.date)).toBe("A");
    expect(colLetter(cols.loggedBy)).toBe("M");
    expect(colLetter(cols.receiptLink)).toBe("P");
  });
  it("appends after the last filled row", () => {
    expect(nextEmptyOffset([])).toBe(0);
    expect(nextEmptyOffset([["a"], ["b"], [], ["c"]])).toBe(4);
    expect(nextEmptyOffset([["a"], [""], []])).toBe(1);
  });
  it("moves only the row's own references when copying formulas", () => {
    const f = '=IF(E5="","",IFERROR(VLOOKUP(E5,Lists!$G$5:$H$40,2,FALSE),"Not in Lists"))';
    expect(shiftFormula(f, 5, 401)).toBe('=IF(E401="","",IFERROR(VLOOKUP(E401,Lists!$G$5:$H$40,2,FALSE),"Not in Lists"))');
    expect(shiftFormula("=COUNTA(A5:E5)", 5, 9)).toBe("=COUNTA(A9:E9)");
  });
  it("letters columns past Z", () => {
    expect(colLetter(26)).toBe("AA");
    expect(colLetter(31)).toBe("AF");
  });
});

describe("validateEntry", () => {
  it("accepts a good entry and tidies it", () => {
    const { entry, problems } = validateEntry(good, config);
    expect(problems).toEqual([]);
    expect(entry?.amount).toBe(85.56);
    expect(entry?.currency).toBe("USD");
  });
  it("accepts the shared unit and a blank unit", () => {
    expect(validateEntry({ ...good, unit: "Shared / property-wide" }, config).problems).toEqual([]);
    expect(validateEntry({ ...good, unit: "" }, config).problems).toEqual([]);
  });
  it("rejects things that are not in the sheet's lists", () => {
    const { problems } = validateEntry({ ...good, property: "Atlantis", category: "Snacks", amount: -3 }, config);
    expect(problems.join(" ")).toMatch(/Atlantis/);
    expect(problems.join(" ")).toMatch(/Snacks/);
    expect(problems.join(" ")).toMatch(/amount/);
  });
  it("rejects receipt links that are not Google Drive", () => {
    expect(validateEntry({ ...good, receiptLink: "https://evil.example/x" }, config).problems.length).toBe(1);
  });
});

describe("row values", () => {
  it("writes text the way the family already writes it", () => {
    const e = validateEntry(good, config).entry as EntryInput;
    expect(paidByHow(e)).toBe("Out of pocket, Alex (Cash App)");
    expect(paidByHow({ ...e, direction: "In", paymentMethod: "Venmo" })).toBe("Venmo received by Alex");
    expect(paidByHow({ ...e, whose: "property", paymentMethod: "Zelle" })).toBe("Zelle from property money, by Alex");
  });
  it("records helper mode in Logged by", () => {
    const e = validateEntry({ ...good, onBehalfOf: "Sam" }, config).entry as EntryInput;
    expect(buildRowValues(e, "Alex").loggedBy).toBe("Alex for Sam");
  });
  it("never lets typed text become a formula", () => {
    expect(safeText("=IMPORTXML(1)")).toBe("'=IMPORTXML(1)");
    expect(safeText("+1 555")).toBe("'+1 555");
    expect(safeText("Plumber")).toBe("Plumber");
  });
});

import { sheetDate } from "../src/index";
describe("sheetDate", () => {
  it("turns a sheet serial into a date", () => {
    expect(sheetDate(46037)).toBe("2026-01-15");
    expect(sheetDate("Oct 2025")).toBe("Oct 2025");
  });
});

describe("who looks after each house", () => {
  it("reads an optional Looked after by column and counts Logged by from the Money Log", () => {
    const pad = (r: unknown[]) => [...r, ...Array(8 - r.length).fill("")];
    const props = properties.map((r, i) => (i === 3 ? [...pad(r), "Looked after by"] : i === 4 ? [...pad(r), "Alex and sam bair"] : i === 5 ? [...pad(r), "Robin"] : r));
    const log = [...moneyLogTop, ["1/20/2026", "Maple House", "", "Out", "Repairs / maintenance", "10", "USD", "", "", "", "", "", "Alex for Sam"], ["1/21/2026", "Maple House", "", "Out", "Repairs / maintenance", "10", "USD", "", "", "", "", "", "Sam"]];
    const cfg = parseConfig(props, units, lists, ["Alex", "Sam Bair"], [], log);
    expect(cfg.properties[0].people).toEqual(["Alex", "Sam Bair"]);
    expect(cfg.properties[1].people).toEqual([]);
    expect(cfg.properties[1].loggedBy).toEqual({ Sam: 2 });
  });
});
