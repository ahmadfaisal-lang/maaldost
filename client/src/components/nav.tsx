import { Link, useLocation } from "react-router";
import {
  BarChart3,
  BookOpen,
  Calculator,
  CreditCard,
  LayoutDashboard,
  Map,
  Megaphone,
  Package,
  Search,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
  BellRing,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { canOpen } from "@/lib/session";
import type { Role } from "@shared/types";

const groups = [
  { title: "", items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    title: "Sales",
    items: [
      { href: "/orders", label: "Orders", icon: ShoppingCart },
      { href: "/payments", label: "Payments", icon: CreditCard },
      { href: "/ledger", label: "Credit ledger", icon: Wallet },
      { href: "/farmers", label: "Farmers", icon: Users },
    ],
  },
  {
    title: "Catalog & AI",
    items: [
      { href: "/products", label: "Products", icon: Package },
      { href: "/knowledge", label: "Knowledge base", icon: BookOpen },
      { href: "/search-tester", label: "Search tester", icon: Search },
      { href: "/ration-rules", label: "Ration rules", icon: Calculator },
    ],
  },
  {
    title: "Outreach",
    items: [
      { href: "/reminders", label: "Reminders", icon: BellRing },
      { href: "/broadcasts", label: "Broadcasts", icon: Megaphone },
      { href: "/areas", label: "Areas", icon: Map },
    ],
  },
  {
    title: "",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function Nav({ role }: { role: Role }) {
  const path = useLocation().pathname;
  const visible = groups.map((g) => ({ ...g, items: g.items.filter((i) => canOpen(role, i.href)) })).filter((g) => g.items.length > 0);
  return (
    <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:gap-0 lg:overflow-visible lg:pb-0">
      {visible.map((g, gi) => (
        <div key={gi} className="flex gap-1 lg:mb-4 lg:flex-col lg:gap-0.5">
          {g.title && <div className="hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-white/40 lg:block">{g.title}</div>}
          {g.items.map((i) => {
            const active = path === i.href || path.startsWith(`${i.href}/`);
            const Icon = i.icon;
            return (
              <Link
                key={i.href}
                to={i.href}
                className={cn(
                  "flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition",
                  active ? "bg-white/12 font-medium text-white" : "text-white/70 hover:bg-white/8 hover:text-white",
                )}
              >
                <Icon size={16} className={active ? "text-wheat" : ""} />
                {i.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
