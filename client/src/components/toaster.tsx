import { useEffect, useState } from "react";
import { useToast } from "@/lib/store";

/** Success / error messages after an action (replaces the ?msg= flash of the server-rendered app). */
export function Toaster() {
  const t = useToast();
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => setHidden(t.id), t.tone === "red" ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [t]);
  if (!t || hidden === t.id) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 print:hidden">
      <button
        onClick={() => setHidden(t.id)}
        className={`max-w-lg rounded-xl border px-4 py-3 text-left text-sm shadow-lg ${t.tone === "red" ? "border-red-200 bg-red-50 text-red-800" : "border-brand-100 bg-brand-50 text-brand"}`}
      >
        {t.msg}
      </button>
    </div>
  );
}
