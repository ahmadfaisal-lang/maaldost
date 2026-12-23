/** A farmer's ledger sheet (khaata): every debit and credit in order, with the balance after each one. */
import { money } from "./format";

export interface SheetEntry {
  at: Date | string;
  type: "debit" | "credit";
  amount: number;
  detail: string;
}
export interface SheetRow extends SheetEntry {
  /** What the farmer owes after this entry (negative = the farmer paid in advance). */
  balance: number;
}
export interface LedgerSheet {
  rows: SheetRow[];
  totalDebit: number;
  totalCredit: number;
  balance: number;
}

/** WhatsApp text stays readable up to about this many entries; the PDF always has all of them. */
export const TEXT_ROWS = 15;

export function buildLedgerSheet(entriesOldestFirst: SheetEntry[]): LedgerSheet {
  let totalDebit = 0;
  let totalCredit = 0;
  const rows = entriesOldestFirst.map((e) => {
    if (e.type === "debit") totalDebit += e.amount;
    else totalCredit += e.amount;
    return { ...e, balance: Math.round(totalDebit - totalCredit) };
  });
  return { rows, totalDebit: Math.round(totalDebit), totalCredit: Math.round(totalCredit), balance: Math.round(totalDebit - totalCredit) };
}

export function sheetDate(d: Date | string): string {
  return new Date(d).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric" });
}

export function balanceText(balance: number): string {
  if (balance > 0) return `Baqaya: ${money(balance)}`;
  return balance < 0 ? `Advance jama: ${money(-balance)}` : "Baqaya: Rs 0 (hisaab saaf)";
}

export function sheetTotals(s: LedgerSheet): string {
  return `Total debit (udhaar): ${money(s.totalDebit)}\nTotal credit (jama): ${money(s.totalCredit)}\n${balanceText(s.balance)}`;
}

/** The sheet as a WhatsApp message, for when the PDF cannot be delivered. */
export function ledgerSheetText(s: LedgerSheet, who: { farmer: string; dealer: string }): string {
  const shown = s.rows.slice(-TEXT_ROWS);
  const older = s.rows.length - shown.length;
  const lines = shown.map((r) => `${sheetDate(r.at)} · ${r.detail}\n${r.type === "debit" ? "Debit" : "Credit"} ${money(r.amount)} · baqaya ${money(r.balance)}`);
  return [`*Ledger sheet: ${who.farmer}*\n${who.dealer}`, ...(older ? [`(${older} purani entries upar ke hisaab mein shamil hain)`] : []), ...lines, sheetTotals(s)].join("\n\n");
}
