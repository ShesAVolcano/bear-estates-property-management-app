// Made-up sample data in the sheet's layout (title, description, blank, headers on row 4).
import type { Grid } from "../src/sheet";

export const moneyLogTop: Grid = [
  ["Money Log"],
  ["One row per payment..."],
  [],
  ["Date", "Property", "Unit", "In / Out", "Category", "Amount", "Currency", "Paid by / how", "What it was for", "Project (optional)", "Group (auto)", "Check (auto)", "Logged by", "Payment method", "Fee", "Receipt link"],
  ["1/15/2026", "Pine Duplex", "Unit B", "In", "Rent", "500", "USD", "Venmo received by Alex", "Sample rent", "New Renter Move-In", "Rental income", "Ready"],
];

export const properties: Grid = [
  ["Properties"],
  ["One row per property..."],
  [],
  ["Property", "Also called", "Location", "Country", "Address", "Currency", "Units", "Expected rent per month"],
  ["Casa Ejemplo", "", "Casa Ejemplo", "Costa Rica", "", "CRC", "4"],
  ["Maple House", "", "Maple Grove, Sample State", "USA", "", "USD", "3"],
  ["Pine Duplex", "The Duplex", "Pine Hill, Sample State", "USA", "", "USD", "3"],
  ["Lake Cottage", "Lakeside", "Lakeview, Sample State", "USA", "", "USD", "3"],
];

export const units: Grid = [
  ["Units & Rent"],
  ["One row per unit..."],
  [],
  ["Property", "Unit", "Tenant", "Expected rent per month", "Currency"],
  ["Casa Ejemplo", "Main House", "", "", "CRC"],
  ["Casa Ejemplo", "Back House", "Sample Tenant A", "150000", "CRC"],
  ["Pine Duplex", "Unit B", "Sample Tenant B", "1000", "USD"],
  ["Pine Duplex", "Unit C", "Sample Tenant C", "800", "USD"],
  ["Lake Cottage", "Main House", "", "", "USD"],
];

export const lists: Grid = [
  ["Lists"],
  ["The choices behind every dropdown..."],
  [],
  ["Properties", "", "Units", "", "In / Out", "", "Category", "Group (for Money Summary)", "", "Currency"],
  ["Casa Ejemplo", "", "Main House", "", "In", "", "Rent", "Rental income", "", "USD"],
  ["Maple House", "", "Back House", "", "Out", "", "Other rental income", "Rental income", "", "CRC"],
  ["", "", "Shared / property-wide", "", "", "", "Security deposit", "Cash only"],
  ["", "", "", "", "", "", "Repairs / maintenance", "Repairs"],
  ["", "", "", "", "", "", "Deposit refund", "Cash only"],
  ["", "", "", "", "", "", "Loan or owner money in", "Cash only"],
  ["", "", "", "", "", "", "Loan or owner money out", "Cash only"],
];

export const todo: Grid = [
  ["To-Do & Repairs"],
  ["One list for every property..."],
  [],
  ["Property", "Unit / area", "What needs doing", "Type", "Status", "Cost note", "Notes / source"],
  ["Lake Cottage", "Property-wide", "Replace the porch light.", "Maintenance", "Open"],
  ["Lake Cottage", "Main House", "Kitchen remodel", "Project", "Planned"],
];

export const history: Grid = [
  ["History"],
  ["A dated timeline..."],
  [],
  ["Date / period", "Property", "Unit", "Record", "What the record shows", "Source", "Related source"],
  ["2026-01-05", "Lake Cottage", "Back Unit", "Sample record", "...", "Sample source"],
];

export const moneyLogWithProjects: Grid = [
  ...moneyLogTop,
  ["1/20/2026", "Pine Duplex", "Unit B", "Out", "Repairs / maintenance", "123.45", "USD", "", "", "Rent Ready"],
];
