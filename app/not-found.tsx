import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="text-5xl font-semibold text-brand">404</div>
      <p className="text-ink-600">This page does not exist. (Ye page mojood nahi.)</p>
      <Link href="/" className="text-sm font-medium text-brand underline">
        Home
      </Link>
    </main>
  );
}
