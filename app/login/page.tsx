import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { getSessionCtx } from "@/server/http";
import { Button, Card, Field, Input, Notice } from "@/components/ui";
import { Logo } from "@/components/logo";

export const metadata = { title: "Sign in" };

async function login(formData: FormData) {
  "use server";
  try {
    await signIn("credentials", {
      email: String(formData.get("email") ?? "").toLowerCase(),
      password: String(formData.get("password") ?? ""),
      redirectTo: String(formData.get("next") || "/dashboard"),
    });
  } catch (err) {
    if (err instanceof AuthError) redirect("/login?error=1");
    throw err;
  }
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  if (await getSessionCtx()) redirect("/dashboard");
  const sp = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_#eaf2ee,_#f7f4ec_60%)] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Logo className="text-xl" />
        </div>
        <Card className="p-6">
          <h1 className="text-lg font-semibold">Dealer sign in</h1>
          <p className="mt-1 text-sm text-ink-600">Owner, staff and riders sign in here.</p>
          {sp.error && (
            <Notice tone="red" className="mt-4">
              Wrong email or password.
            </Notice>
          )}
          <form action={login} className="mt-5 space-y-4">
            <input type="hidden" name="next" value={sp.next ?? "/dashboard"} />
            <Field label="Email">
              <Input name="email" type="email" autoComplete="username" required defaultValue={process.env.NODE_ENV !== "production" ? "owner@demo.local" : ""} />
            </Field>
            <Field label="Password">
              <Input name="password" type="password" autoComplete="current-password" required />
            </Field>
            <Button type="submit" className="w-full">
              Sign in
            </Button>
          </form>
          <p className="mt-4 text-xs text-ink-400">Demo: owner@demo.local / the SEED_PASSWORD from .env (default demo1234).</p>
        </Card>
      </div>
    </main>
  );
}
