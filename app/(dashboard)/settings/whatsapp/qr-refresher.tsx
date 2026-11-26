"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function QrRefresher({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [active, router]);
  return active ? <span className="text-xs text-ink-400">Auto-refreshing…</span> : null;
}
