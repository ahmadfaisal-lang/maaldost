import { Link } from "react-router";
import { useTitle } from "@/lib/title";

export default function NotFound() {
  useTitle("Not found");
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="text-5xl font-semibold text-brand">404</div>
      <p className="text-ink-600">This page does not exist. (Ye page mojood nahi.)</p>
      <Link to="/" className="text-sm font-medium text-brand underline">
        Home
      </Link>
    </main>
  );
}
