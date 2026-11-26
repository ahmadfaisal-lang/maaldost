import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signOut } from "@/auth";
import { Logo } from "@/components/logo";
import { Nav } from "@/components/nav";
import { DryRunBadge, LlmBadge, WhatsAppBadge } from "@/components/status-badge";
import { getSessionCtx } from "@/server/http";
import { getDealer } from "@/server/dealers";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getSessionCtx();
  if (!ctx) redirect("/login");
  const dealer = await getDealer(ctx.dealerId).catch(() => null);
  if (!dealer) redirect("/login?error=1");

  async function logout() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="min-h-screen lg:flex">
      <aside className="bg-brand-700 px-3 py-3 text-white lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:overflow-y-auto lg:px-3 lg:py-5">
        <div className="mb-3 flex items-center justify-between px-2 lg:mb-6 lg:block">
          <Logo light className="text-lg" />
          <div className="text-xs text-white/50 lg:mt-1">{dealer.name}</div>
        </div>
        <Nav role={ctx.role} />
        <form action={logout} className="mt-2 hidden px-1 lg:block">
          <div className="mb-2 px-2 text-xs text-white/50">
            {ctx.name} · {ctx.role}
          </div>
          <button className="w-full rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/8 hover:text-white">Sign out</button>
        </form>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-end gap-2 border-b border-line bg-paper/90 px-4 py-2.5 backdrop-blur lg:px-8">
          <DryRunBadge />
          <LlmBadge />
          <Suspense fallback={<span className="text-xs text-ink-400">checking WhatsApp…</span>}>
            <WhatsAppBadge />
          </Suspense>
          <form action={logout} className="lg:hidden">
            <button className="rounded-full border border-line px-3 py-1 text-xs">Sign out</button>
          </form>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
