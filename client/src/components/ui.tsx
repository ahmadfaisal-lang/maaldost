/** Small shadcn-style primitives (hand-written; see docs/DECISIONS.md). */
import { Link } from "@/components/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "wheat";
const variants: Record<Variant, string> = {
  primary: "bg-brand text-white hover:bg-brand-600 shadow-sm",
  secondary: "bg-white text-ink border border-line hover:bg-paper",
  ghost: "text-ink-600 hover:bg-brand-50 hover:text-brand",
  danger: "bg-red-700 text-white hover:bg-red-800",
  wheat: "bg-wheat text-ink hover:bg-wheat-200",
};
const base =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";

export function Button({ variant = "primary", className, ...p }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={cn(base, variants[variant], className)} {...p} />;
}

export function LinkButton({ variant = "primary", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cn(base, variants[variant], className)} {...p} />;
}

export function Input({ className, ...p }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm placeholder:text-ink-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15",
        className,
      )}
      {...p}
    />
  );
}

export function Textarea({ className, ...p }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm placeholder:text-ink-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15",
        className,
      )}
      {...p}
    />
  );
}

export function Select({ className, ...p }: ComponentProps<"select">) {
  return (
    <select
      className={cn("w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15", className)}
      {...p}
    />
  );
}

export function Label({ className, children, hint, ...p }: ComponentProps<"label"> & { hint?: string }) {
  return (
    <label className={cn("block text-sm font-medium text-ink", className)} {...p}>
      {children}
      {hint && <span className="ml-1 font-normal text-ink-400">{hint}</span>}
    </label>
  );
}

/** The <label> wraps its control, so the input is labelled for screen readers and getByLabel(). */
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="block text-sm font-medium text-ink">
        {label}
        {hint && <span className="ml-1 font-normal text-ink-400">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("rounded-xl border border-line bg-white shadow-[0_1px_0_rgba(28,36,33,0.04)]", className)} {...p} />;
}

export function CardHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4", className)}>
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-ink-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...p} />;
}

type Tone = "neutral" | "green" | "wheat" | "red" | "blue" | "gray";
const tones: Record<Tone, string> = {
  neutral: "bg-paper text-ink-600 border-line",
  green: "bg-brand-50 text-brand border-brand-100",
  wheat: "bg-wheat-50 text-wheat-700 border-wheat-200",
  red: "bg-red-50 text-red-800 border-red-200",
  blue: "bg-sky-50 text-sky-800 border-sky-200",
  gray: "bg-zinc-100 text-zinc-600 border-zinc-200",
};

export function Badge({ tone = "neutral", className, ...p }: ComponentProps<"span"> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", tones[tone], className)} {...p} />;
}

export function SampleBadge() {
  return (
    <Badge tone="wheat" title="Sample seed data: replace with your own">
      SAMPLE
    </Badge>
  );
}

export function Table({ className, ...p }: ComponentProps<"table">) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full text-left text-sm", className)} {...p} />
    </div>
  );
}
export function Th({ className, ...p }: ComponentProps<"th">) {
  return <th className={cn("border-b border-line bg-paper/60 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-600", className)} {...p} />;
}
export function Td({ className, ...p }: ComponentProps<"td">) {
  return <td className={cn("border-b border-line/70 px-4 py-3 align-top", className)} {...p} />;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="text-sm font-semibold text-ink">{title}</div>
      {children && <div className="max-w-md text-sm text-ink-600">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "wheat", title, children, className }: { tone?: "wheat" | "red" | "green" | "blue"; title?: string; children: ReactNode; className?: string }) {
  const t = {
    wheat: "border-wheat-200 bg-wheat-50 text-wheat-700",
    red: "border-red-200 bg-red-50 text-red-800",
    green: "border-brand-100 bg-brand-50 text-brand",
    blue: "border-sky-200 bg-sky-50 text-sky-800",
  }[tone];
  return (
    <div className={cn("rounded-xl border px-4 py-3 text-sm", t, className)}>
      {title && <div className="font-semibold">{title}</div>}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "brand" | "wheat" }) {
  return (
    <Card className={cn("p-4", tone === "brand" && "border-brand bg-brand text-white", tone === "wheat" && "border-wheat-200 bg-wheat-50")}>
      <div className={cn("text-xs font-medium uppercase tracking-wide", tone === "brand" ? "text-white/70" : "text-ink-600")}>{label}</div>
      <div className="tabular mt-1.5 text-2xl font-semibold">{value}</div>
      {sub && <div className={cn("mt-1 text-xs", tone === "brand" ? "text-white/70" : "text-ink-400")}>{sub}</div>}
    </Card>
  );
}

export function UrduText({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null;
  return <span className={cn("urdu text-[0.95em] text-ink-600", className)}>{children}</span>;
}
