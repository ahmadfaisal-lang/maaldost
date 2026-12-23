import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { Logo } from "@/components/logo";
import { Nav } from "@/components/nav";
import { LinkButton, Notice } from "@/components/ui";
import { DryRunBadge, LlmBadge, WhatsAppBadge } from "@/components/status-badges";
import { logout } from "@/lib/actions";
import { PageSkeleton, useApi } from "@/lib/data";
import { canOpen, SessionContext, type LayoutData } from "@/lib/session";

export function DashboardLayout() {
  const loc = useLocation();
  const view = useApi<LayoutData>("/api/views/layout");
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  if (view.error?.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  const s = view.data;
  return (
    <div className="min-h-screen lg:flex">
      <aside className="bg-brand-700 px-3 py-3 text-white print:hidden lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:overflow-y-auto lg:px-3 lg:py-5">
        <div className="mb-3 flex items-center justify-between px-2 lg:mb-6 lg:block">
          <Logo light className="text-lg" />
          <div className="text-xs text-white/50 lg:mt-1">{s?.dealer.name}</div>
        </div>
        {s && <Nav role={s.user.role} />}
        <div className="mt-2 hidden px-1 lg:block">
          <div className="mb-2 px-2 text-xs text-white/50">
            {s?.user.name} · {s?.user.role}
          </div>
          <button onClick={logout} className="w-full rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/8 hover:text-white">
            Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-end gap-2 border-b border-line bg-paper/90 px-4 py-2.5 backdrop-blur print:hidden lg:px-8">
          {s && <DryRunBadge on={s.dryRun} />}
          {s && <LlmBadge available={s.llm.available} />}
          {s && <WhatsAppBadge link={canOpen(s.user.role, "/settings/whatsapp")} />}
          <button onClick={logout} className="rounded-full border border-line px-3 py-1 text-xs lg:hidden">
            Sign out
          </button>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
          {s ? (
            <SessionContext.Provider value={s}>
              {canOpen(s.user.role, loc.pathname) ? (
                <Outlet />
              ) : (
                <div className="mx-auto max-w-xl py-16">
                  <Notice title="This page is for the owner and staff">Your rider account can open the Dashboard and Orders.</Notice>
                  <LinkButton href="/orders" className="mt-4">
                    Go to Orders
                  </LinkButton>
                </div>
              )}
            </SessionContext.Provider>
          ) : (
            <PageSkeleton />
          )}
        </main>
      </div>
    </div>
  );
}
