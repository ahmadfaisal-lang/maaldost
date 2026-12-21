/** Data loading for pages: one GET per page view, refetched on navigation and after every write. */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Button, Notice } from "@/components/ui";
import { api, ApiError } from "./api";
import { useRefreshCount } from "./store";

export function useApi<T>(path: string | null) {
  const refreshCount = useRefreshCount();
  const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean; version: number }>({ data: null, error: null, loading: true, version: 0 });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    // mark the refetch as loading; the old data stays on screen until the new data arrives
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState((s) => ({ ...s, loading: true }));
    api<T>(path)
      .then((data) => live && setState((s) => ({ data, error: null, loading: false, version: s.version + 1 })))
      .catch((error: ApiError) => live && setState((s) => ({ ...s, error, loading: false })));
    return () => {
      live = false;
    };
  }, [path, refreshCount, retry]);
  const reload = useCallback(() => setRetry((n) => n + 1), []);
  return { ...state, reload };
}

/** `/api/views/<name>` with the page's own query string. */
export function useView<T>(name: string) {
  const { search } = useLocation();
  return useApi<T>(`/api/views/${name}${search}`);
}

/**
 * Renders a page once its data is loaded. Children are re-mounted after each reload so uncontrolled form
 * fields pick up the fresh defaultValues (like the full page render after a server action redirect).
 */
export function Loaded<T>({ view, children }: { view: ReturnType<typeof useApi<T>>; children: (data: T) => ReactNode }) {
  if (view.error && !view.data) {
    if (view.error.status === 404) return <NotFoundInline />;
    return (
      <div className="mx-auto max-w-xl py-16">
        <Notice tone="red" title="Something went wrong on this page">
          {view.error.message || "Unexpected error."}
        </Notice>
        <Button className="mt-4" onClick={view.reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (!view.data) return <PageSkeleton />;
  return <Fragment key={view.version}>{children(view.data)}</Fragment>;
}

export function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-8 w-56 rounded-lg bg-line/70" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-white" />
        ))}
      </div>
      <div className="h-72 rounded-xl bg-white" />
    </div>
  );
}

function NotFoundInline() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="text-5xl font-semibold text-brand">404</div>
      <p className="text-ink-600">This page does not exist. (Ye page mojood nahi.)</p>
    </div>
  );
}
