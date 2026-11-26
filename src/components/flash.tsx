import { Notice } from "@/components/ui";

export function Flash({ msg }: { msg?: string | string[] }) {
  const m = Array.isArray(msg) ? msg[0] : msg;
  if (!m) return null;
  return (
    <Notice tone="green" className="mb-5">
      {m}
    </Notice>
  );
}
