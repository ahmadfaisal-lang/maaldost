"use client";
import { Button, Notice } from "@/components/ui";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-16">
      <Notice tone="red" title="Something went wrong on this page">
        {error.message || "Unexpected error."} {error.digest && <span className="text-xs">({error.digest})</span>}
      </Notice>
      <Button className="mt-4" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
