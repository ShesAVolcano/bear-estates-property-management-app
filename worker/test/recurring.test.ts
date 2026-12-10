import { describe, expect, it } from "vitest";
import { dueDate, parseRules, RECURRING_HEADERS, ruleEntry } from "../src/recurring";

const head = [...RECURRING_HEADERS];
const line = (o: Partial<Record<(typeof RECURRING_HEADERS)[number], string | number>>) => head.map((h) => o[h] ?? "");

describe("monthly entries", () => {
  const grid = [
    ["Monthly entries"],
    ["..."],
    [],
    head,
    line({ Active: "Yes", Day: 31, Property: "Maple House", "In / Out": "Out", Category: "Utilities", Amount: "1,250.50", Currency: "usd", "Last added": "2026-01", Id: "abc12345" }),
    line({ Active: "No", Day: 5, Property: "Pine Duplex", "In / Out": "In", Category: "Rent", Amount: 900, Id: "def67890" }),
    line({}),
  ];
  it("reads the rules from the tab", () => {
    const { rules } = parseRules(grid);
    expect(rules).toHaveLength(2);
    expect(rules[0]).toMatchObject({ row: 5, active: true, day: 31, amount: 1250.5, currency: "USD", lastAdded: "2026-01" });
    expect(rules[1].active).toBe(false);
  });
  it("is due once a month, on its day or the month's last day", () => {
    const r = parseRules(grid).rules[0];
    expect(dueDate(r, "2026-01-31")).toBe(""); // already added in January
    expect(dueDate(r, "2026-02-27")).toBe("");
    expect(dueDate(r, "2026-02-28")).toBe("2026-02-28");
    expect(dueDate({ ...r, lastAdded: "2026-02" }, "2026-03-15")).toBe("");
    expect(dueDate({ ...r, lastAdded: "2026-02" }, "2026-04-30")).toBe("2026-04-30");
    expect(dueDate(parseRules(grid).rules[1], "2026-03-20")).toBe("");
  });
  it("makes one entry id per rule and month", () => {
    const r = parseRules(grid).rules[0];
    expect(ruleEntry(r, "2026-02-28")).toMatchObject({ id: "m-abc12345-202602", date: "2026-02-28", amount: 1250.5, whatFor: "(monthly)" });
  });
});
