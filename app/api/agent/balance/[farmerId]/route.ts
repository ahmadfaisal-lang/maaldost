import { farmerBalance, lastPayment } from "@/server/ledger";
import { getFarmer } from "@/server/farmers";
import { HttpError, withInternal } from "@/server/http";
import { rs } from "@/lib/labels";

export const GET = withInternal(async (_req, ctx, params) => {
  const f = await getFarmer(ctx.dealerId, params.farmerId);
  if (!f) throw new HttpError(404, "Farmer not found");
  const balance = await farmerBalance(ctx.dealerId, f.id);
  const lp = await lastPayment(ctx.dealerId, f.id);
  return {
    balance,
    creditLimit: f.creditLimit,
    availableCredit: Math.max(0, f.creditLimit - Math.max(0, balance)),
    lastPayment: lp ? { amount: lp.amount, method: lp.method, at: lp.verifiedAt } : null,
    say: balance > 0 ? `Aapka baqaya ${rs(balance)} hai.` : "Aapka koi baqaya nahi hai. Shukriya!",
  };
});
