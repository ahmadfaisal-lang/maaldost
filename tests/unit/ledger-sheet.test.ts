import { describe, expect, it } from "vitest";
import { balanceText, buildLedgerSheet, ledgerSheetText, TEXT_ROWS, type SheetEntry } from "@shared/ledger-sheet";

const e = (type: "debit" | "credit", amount: number, day = 1): SheetEntry => ({ at: new Date(Date.UTC(2026, 11, day)), type, amount, detail: type === "debit" ? "Order MD-1" : "Payment cash" });

describe("ledger sheet", () => {
  it("keeps a running balance and totals", () => {
    const s = buildLedgerSheet([e("debit", 18_200), e("credit", 10_000, 2), e("debit", 5_000, 3)]);
    expect(s.rows.map((r) => r.balance)).toEqual([18_200, 8_200, 13_200]);
    expect(s).toMatchObject({ totalDebit: 23_200, totalCredit: 10_000, balance: 13_200 });
  });

  it("says when nothing is owed or the farmer paid in advance", () => {
    expect(balanceText(0)).toContain("Rs 0");
    expect(balanceText(-500)).toBe("Advance jama: Rs 500");
  });

  it("shortens the WhatsApp text but keeps the full totals", () => {
    const s = buildLedgerSheet(Array.from({ length: TEXT_ROWS + 5 }, (_, i) => e("debit", 100, i + 1)));
    const text = ledgerSheetText(s, { farmer: "Ali", dealer: "Demo" });
    expect(text.match(/Debit Rs 100/g)).toHaveLength(TEXT_ROWS);
    expect(text).toContain("5 purani entries");
    expect(text).toContain("Total debit (udhaar): Rs 2,000");
  });
});
