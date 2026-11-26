import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { Check } from "lucide-react";
import { db } from "@/db";
import { areas, dealers, orderItems, orders } from "@/db/schema";
import { Logo } from "@/components/logo";
import { dateOnly, dateTime, money } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Track order", robots: { index: false } };

export default async function Track({ params }: { params: Promise<{ publicToken: string }> }) {
  const { publicToken } = await params;
  const [o] = await db.select().from(orders).where(eq(orders.publicToken, publicToken)).limit(1);
  if (!o || o.status === "draft") notFound();
  const [d] = await db.select().from(dealers).where(eq(dealers.id, o.dealerId)).limit(1);
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
  const area = o.areaId ? (await db.select().from(areas).where(eq(areas.id, o.areaId)).limit(1))[0] : null;
  const steps = [
    { label: "Confirmed", ur: "Confirm", at: o.confirmedAt },
    { label: "Dispatched", ur: "Rawana", at: o.dispatchedAt },
    { label: "Delivered", ur: "Deliver", at: o.deliveredAt },
  ];
  return (
    <div className="mx-auto min-h-screen max-w-md px-5 py-8">
      <Logo />
      <div className="mt-6 rounded-2xl border border-line bg-white p-6">
        <div className="text-sm text-ink-600">{d?.name}</div>
        <h1 className="mt-1 text-2xl font-semibold">Order {o.code}</h1>
        {o.status === "cancelled" ? (
          <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This order was cancelled. (Order cancel ho gaya.)</div>
        ) : (
          <ol className="mt-6 space-y-4">
            {steps.map((s, i) => {
              const done = !!s.at;
              return (
                <li key={s.label} className="flex items-start gap-3">
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? "bg-brand text-white" : "border-2 border-line bg-white"}`}>{done ? <Check size={14} /> : <span className="text-xs text-ink-400">{i + 1}</span>}</span>
                  <div>
                    <div className={`font-medium ${done ? "text-ink" : "text-ink-400"}`}>
                      {s.label} <span className="text-sm font-normal text-ink-400">· {s.ur}</span>
                    </div>
                    <div className="text-xs text-ink-400">{done ? dateTime(s.at) : i === 2 && o.deliveryDate ? `Expected ${dateOnly(o.deliveryDate)}` : ""}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <div className="mt-6 border-t border-line pt-4 text-sm">
          {items.map((i) => (
            <div key={i.id} className="flex justify-between py-1">
              <span>
                {i.qtyBags} × {i.productName}
              </span>
              <span className="tabular">{money(i.lineTotal)}</span>
            </div>
          ))}
          {o.deliveryFee > 0 && (
            <div className="flex justify-between py-1 text-ink-600">
              <span>Delivery {area ? `(${area.name})` : ""}</span>
              <span className="tabular">{money(o.deliveryFee)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-line pt-2 font-semibold">
            <span>Total · {o.paymentMethod}</span>
            <span className="tabular">{money(o.total)}</span>
          </div>
          <div className="mt-1 text-xs text-ink-400">Payment: {o.paymentStatus}</div>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-ink-400">Questions? Reply on WhatsApp.</p>
    </div>
  );
}
