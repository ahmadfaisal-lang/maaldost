import { MessageCircle } from "lucide-react";
import { useParams } from "react-router";
import { Logo } from "@/components/logo";
import { Loaded, useApi } from "@/lib/data";
import { useTitle } from "@/lib/title";
import { money } from "@shared/format";
import { waMeLink } from "@shared/phone";

interface View {
  dealer: { name: string; city: string; number: string | null };
  products: { id: string; name: string; nameUr: string | null; category: string; description: string; pricePerBag: number; bagKg: number; proteinPct: number | null; stockBags: number; isSample: boolean }[];
}

export default function Catalog() {
  const { dealerSlug } = useParams();
  const view = useApi<View>(`/api/public/catalog/${dealerSlug}`);
  useTitle(view.data ? `${view.data.dealer.name} catalog` : "Catalog");
  return (
    <Loaded view={view}>
      {({ dealer: d, products: list }) => (
        <div className="min-h-screen">
          <header className="bg-brand text-white">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-6">
              <div>
                <Logo light />
                <h1 className="mt-3 text-2xl font-semibold">{d.name}</h1>
                <p className="text-sm text-white/70">{d.city} · rates per bag · order on WhatsApp</p>
              </div>
              {d.number && (
                <a href={waMeLink(d.number, "Assalam o alaikum, mujhe order karna hai")} className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 font-semibold text-white">
                  <MessageCircle size={18} /> WhatsApp
                </a>
              )}
            </div>
          </header>
          <main className="mx-auto grid max-w-5xl gap-4 px-5 py-8 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => (
              <article key={p.id} className="flex flex-col rounded-2xl border border-line bg-white p-5">
                <div className="text-xs font-medium uppercase tracking-wide text-wheat-700">{p.category.replace("_", " ")}</div>
                <h2 className="mt-1 font-semibold">{p.name}</h2>
                {p.nameUr && <div className="urdu text-sm text-ink-600">{p.nameUr}</div>}
                <p className="mt-2 flex-1 text-sm text-ink-600">{p.description}</p>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <div className="tabular text-xl font-semibold text-brand">{money(p.pricePerBag)}</div>
                    <div className="text-xs text-ink-400">
                      per {p.bagKg} kg bag{p.proteinPct ? ` · ${p.proteinPct}% protein` : ""}
                      {p.stockBags <= 0 ? " · out of stock" : ""}
                    </div>
                  </div>
                  {d.number && (
                    <a
                      href={waMeLink(d.number, `Assalam o alaikum, mujhe ${p.name.replace(" (sample)", "")} ki ___ bori chahiye`)}
                      className="rounded-lg border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand hover:text-white"
                    >
                      Order
                    </a>
                  )}
                </div>
                {p.isSample && <div className="mt-3 text-[11px] text-wheat-700">SAMPLE product and price</div>}
              </article>
            ))}
          </main>
        </div>
      )}
    </Loaded>
  );
}
