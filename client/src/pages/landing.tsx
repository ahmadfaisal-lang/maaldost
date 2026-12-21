import type { ReactNode } from "react";
import { Calculator, MessageCircle, Mic, Search, ShieldCheck, Workflow } from "lucide-react";
import { Link } from "@/components/link";
import { Logo } from "@/components/logo";
import { useApi } from "@/lib/data";
import { useTitle } from "@/lib/title";
import { waMeLink } from "@shared/phone";

function Bubble({ from, children, time }: { from: "farmer" | "bot"; children: ReactNode; time: string }) {
  const farmer = from === "farmer";
  return (
    <div className={`flex ${farmer ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] rounded-xl px-3 py-2 text-[13px] leading-snug shadow-sm ${farmer ? "rounded-tr-sm bg-[#dcf8c6]" : "rounded-tl-sm bg-white"}`}>
        <div className="whitespace-pre-line text-ink">{children}</div>
        <div className="mt-0.5 text-right text-[10px] text-ink-400">{time}</div>
      </div>
    </div>
  );
}

export default function Landing() {
  useTitle(null);
  const { data } = useApi<{ dealer: { name: string; slug: string; whatsappNumber: string | null } | null }>("/api/public/landing");
  const dealer = data?.dealer;
  const wa = dealer?.whatsappNumber ? waMeLink(dealer.whatsappNumber, "Assalam o alaikum, wanda ka rate bata dein") : null;
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo className="text-lg" />
        <nav className="flex items-center gap-4 text-sm">
          {dealer && (
            <Link href={`/catalog/${dealer.slug}`} className="text-ink-600 hover:text-brand">
              Catalog
            </Link>
          )}
          <Link href="/login" className="rounded-lg bg-brand px-3.5 py-2 font-medium text-white hover:bg-brand-600">
            Dealer login
          </Link>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-6 lg:grid-cols-[1.1fr_0.9fr] lg:pt-12">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-wheat-200 bg-wheat-50 px-3 py-1 text-xs font-medium text-wheat-700">
            Maal ka dost · for wanda dealers & dairy farmers
          </span>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl">
            Your feed shop, answering farmers on WhatsApp. <span className="text-brand">Day and night.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-ink-600">
            Farmers ask in Urdu, Roman Urdu or Punjabi, by text or voice note. MaalDost answers from your own catalog and feeding guide, works out how much wanda they need, takes the order, reads the JazzCash screenshot, and hands the chat to your staff whenever a person is needed.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {wa ? (
              <a href={wa} className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-5 py-3 font-semibold text-white shadow-sm hover:brightness-95">
                <MessageCircle size={18} /> Message us on WhatsApp
              </a>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-xl bg-[#25D366]/60 px-5 py-3 font-semibold text-white" title="The dealer has not set a WhatsApp number yet">
                <MessageCircle size={18} /> Message us on WhatsApp
              </span>
            )}
            <Link href="/login" className="inline-flex items-center rounded-xl border border-line bg-white px-5 py-3 font-medium hover:border-brand">
              Open the dashboard
            </Link>
          </div>
          <p className="mt-4 text-xs text-ink-400">Feed amounts come only from the dealer&apos;s ration rules. The bot never diagnoses animals; illness goes straight to a vet.</p>
        </div>

        <div className="relative mx-auto w-full max-w-sm">
          <div className="absolute -inset-6 -z-10 rounded-[40px] bg-[radial-gradient(circle_at_30%_20%,#e8c77a55,transparent_60%),radial-gradient(circle_at_80%_80%,#1e4d3a33,transparent_60%)]" />
          <div className="overflow-hidden rounded-[28px] border-[6px] border-ink bg-[#ece5dd] shadow-2xl">
            <div className="flex items-center gap-3 bg-brand px-4 py-3 text-white">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-wheat text-sm font-bold text-brand">M</div>
              <div>
                <div className="text-sm font-semibold">{dealer?.name ?? "Demo Wanda Store"}</div>
                <div className="text-[11px] text-white/70">MaalDost assistant · online</div>
              </div>
            </div>
            <div className="space-y-2 p-3">
              <Bubble from="farmer" time="9:41">
                🎙️ 0:07 · &quot;meri 5 bhainsein 8 litre doodh deti hain, kitni wanda chahiye?&quot;
              </Bubble>
              <Bubble from="bot" time="9:41">
                {"5 bhainsein (8 litre doodh): 4.7 kg roz har ek.\nKul 23.5 kg roz. Milk Booster Wanda: 18 bori (40 kg) mahina, Rs 64,800.\nYe aam andaza hai, dealer se confirm kar lein."}
              </Bubble>
              <Bubble from="farmer" time="9:42">
                10 bori bhej do, Chak 12, JazzCash
              </Bubble>
              <Bubble from="bot" time="9:42">
                {"10 bori Milk Booster = Rs 36,000\nDelivery (Chak 12): Rs 300\nTotal: Rs 36,300 · jazzcash\nConfirm karein? (haan / nahi)"}
              </Bubble>
              <Bubble from="farmer" time="9:42">
                haan
              </Bubble>
              <Bubble from="bot" time="9:42">
                {"Shukriya! Aapka order MD-1042 confirm ho gaya. Delivery: Jumeraat."}
              </Bubble>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-line bg-white">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-14 md:grid-cols-3">
          {[
            { icon: Search, title: "AI semantic search", text: "Hybrid vector + keyword search over your products, feeding guide and FAQs, with a Roman Urdu / Urdu / Punjabi glossary. “doodh barhane wali wanda” finds your milk booster feed." },
            { icon: MessageCircle, title: "AI chatbot on WhatsApp", text: "WAHA → Chatwoot → n8n AI Agent. Understands text, voice notes and photos; quotes prices, calculates rations, takes orders and hands off to a human in Chatwoot." },
            { icon: Workflow, title: "AI workflow automation", text: "n8n runs voice transcription, payment-proof reading, order alerts, reorder and credit reminders, throttled price broadcasts, the human-reply timer and a daily owner summary." },
          ].map((f) => (
            <div key={f.title} className="rounded-2xl border border-line bg-paper/50 p-6">
              <f.icon className="text-brand" size={22} />
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-ink-600">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-8 px-5 py-14 md:grid-cols-3">
        {[
          { icon: Mic, title: "Voice notes first", text: "Most farmers speak, not type. Voice notes are transcribed and the transcript is shown to your staff." },
          { icon: Calculator, title: "Amounts from your rules", text: "Kg per day, bags per month and monthly cost are computed by deterministic code from your ration rules, never guessed by the AI." },
          { icon: ShieldCheck, title: "Safe by design", text: "No diagnosis or medicine advice. Outbound messages only to opted-in farmers, with a daily cap and an instant STOP." },
        ].map((f) => (
          <div key={f.title}>
            <f.icon className="text-wheat-700" size={22} />
            <h3 className="mt-3 font-semibold">{f.title}</h3>
            <p className="mt-1.5 text-sm text-ink-600">{f.text}</p>
          </div>
        ))}
      </section>

      <footer className="border-t border-line py-8 text-center text-xs text-ink-400">MaalDost · Chatwoot + WAHA + n8n · demo data is SAMPLE</footer>
    </div>
  );
}
