import { Check } from "lucide-react";
import { useEffect } from "react";
import { useParams } from "react-router";
import { Logo } from "@/components/logo";
import { Loaded, useApi } from "@/lib/data";
import { useTitle } from "@/lib/title";
import { dateOnly, dateTime, money } from "@shared/format";

interface View {
  dealerName: string | null;
  areaName: string | null;
  order: {
    code: string;
    status: string;
    confirmedAt: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    deliveryDate: string | null;
    deliveryFee: number;
    total: number;
    paymentMethod: string;
    paymentStatus: string;
    items: { id: string; qtyBags: number; productName: string; lineTotal: number }[];
  };
}

export default function Track() {
  const { publicToken } = useParams();
  useTitle("Track order");
  // tracking links are private: keep them out of search engines
  useEffect(() => {
    const m = document.createElement("meta");
    m.name = "robots";
    m.content = "noindex";
    document.head.appendChild(m);
    return () => m.remove();
  }, []);
  const view = useApi<View>(`/api/public/track/${publicToken}`);
  return (
    <Loaded view={view}>
      {({ dealerName, areaName, order: o }) => {
        const steps = [
          { label: "Confirmed", ur: "Confirm", at: o.confirmedAt },
          { label: "Dispatched", ur: "Rawana", at: o.dispatchedAt },
          { label: "Delivered", ur: "Deliver", at: o.deliveredAt },
        ];
        return (
          <div className="mx-auto min-h-screen max-w-md px-5 py-8">
            <Logo />
            <div className="mt-6 rounded-2xl border border-line bg-white p-6">
              <div className="text-sm text-ink-600">{dealerName}</div>
              <h1 className="mt-1 text-2xl font-semibold">Order {o.code}</h1>
              {o.status === "cancelled" ? (
                <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This order was cancelled. (Order cancel ho gaya.)</div>
              ) : (
                <ol className="mt-6 space-y-4">
                  {steps.map((s, i) => {
                    const done = !!s.at;
                    return (
                      <li key={s.label} className="flex items-start gap-3">
                        <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? "bg-brand text-white" : "border-2 border-line bg-white"}`}>
                          {done ? <Check size={14} /> : <span className="text-xs text-ink-400">{i + 1}</span>}
                        </span>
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
                {o.items.map((i) => (
                  <div key={i.id} className="flex justify-between py-1">
                    <span>
                      {i.qtyBags} × {i.productName}
                    </span>
                    <span className="tabular">{money(i.lineTotal)}</span>
                  </div>
                ))}
                {o.deliveryFee > 0 && (
                  <div className="flex justify-between py-1 text-ink-600">
                    <span>Delivery {areaName ? `(${areaName})` : ""}</span>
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
      }}
    </Loaded>
  );
}
