import { LedgerEntryModel, PaymentModel, type LedgerEntry, type Payment } from "../db/models";

const signedAmount = { $cond: [{ $eq: ["$type", "debit"] }, "$amount", { $multiply: ["$amount", -1] }] };

/** Amount the farmer owes: Σ debits − Σ credits. Debits = confirmed orders, credits = verified payments. */
export async function farmerBalance(dealerId: string, farmerId: string): Promise<number> {
  const [r] = await LedgerEntryModel.aggregate<{ bal: number }>([{ $match: { dealerId, farmerId } }, { $group: { _id: null, bal: { $sum: signedAmount } } }]);
  return Math.round(r?.bal ?? 0);
}

export async function balancesByFarmer(dealerId: string): Promise<Map<string, number>> {
  const rows = await LedgerEntryModel.aggregate<{ _id: string; bal: number }>([{ $match: { dealerId } }, { $group: { _id: "$farmerId", bal: { $sum: signedAmount } } }]);
  return new Map(rows.map((r) => [r._id, Math.round(r.bal)]));
}

/** Balance plus last debit/credit dates per farmer (credit ledger page). */
export async function ledgerSummaryByFarmer(dealerId: string) {
  const rows = await LedgerEntryModel.aggregate<{ _id: string; balance: number; lastDebit: Date | null; lastCredit: Date | null }>([
    { $match: { dealerId } },
    {
      $group: {
        _id: "$farmerId",
        balance: { $sum: signedAmount },
        lastDebit: { $max: { $cond: [{ $eq: ["$type", "debit"] }, "$at", null] } },
        lastCredit: { $max: { $cond: [{ $eq: ["$type", "credit"] }, "$at", null] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, r]));
}

export async function lastPayment(dealerId: string, farmerId: string) {
  return PaymentModel.findOne({ dealerId, farmerId, status: "verified" }).sort({ verifiedAt: -1 }).lean<Payment>();
}

export async function addLedgerEntry(e: Partial<LedgerEntry> & Pick<LedgerEntry, "dealerId" | "farmerId" | "type" | "amount">) {
  const row = await LedgerEntryModel.create(e);
  return row.toJSON() as unknown as LedgerEntry;
}

export async function ledgerFor(dealerId: string, farmerId: string) {
  return LedgerEntryModel.find({ dealerId, farmerId }).sort({ at: -1 }).lean<LedgerEntry[]>();
}
