import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Logo } from "@/components/logo";
import { Button, Card, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { useTitle } from "@/lib/title";

export default function LoginPage() {
  useTitle("Sign in");
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const next = sp.get("next") || "/dashboard";
  const [error, setError] = useState<string | null>(sp.get("error") ? "Wrong email or password." : null);
  const [pending, setPending] = useState(false);

  // already signed in -> straight to the dashboard
  useEffect(() => {
    api("/api/auth/me")
      .then(() => navigate(next, { replace: true }))
      .catch(() => {});
  }, [navigate, next]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", body: { email: String(fd.get("email") ?? "").toLowerCase(), password: String(fd.get("password") ?? "") } });
      navigate(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard", { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_#eaf2ee,_#f7f4ec_60%)] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Logo className="text-xl" />
        </div>
        <Card className="p-6">
          <h1 className="text-lg font-semibold">Dealer sign in</h1>
          <p className="mt-1 text-sm text-ink-600">Owner, staff and riders sign in here.</p>
          {error && (
            <Notice tone="red" className="mt-4">
              {error}
            </Notice>
          )}
          <form onSubmit={onSubmit} className="mt-5 space-y-4">
            <Field label="Email">
              <Input name="email" type="email" autoComplete="username" required defaultValue={import.meta.env.DEV ? "owner@demo.local" : ""} />
            </Field>
            <Field label="Password">
              <Input name="password" type="password" autoComplete="current-password" required />
            </Field>
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Signing in…" : "Sign in"}
            </Button>
          </form>
          <p className="mt-4 text-xs text-ink-400">Demo: owner@demo.local / the SEED_PASSWORD from .env (default demo1234).</p>
        </Card>
      </div>
    </main>
  );
}
