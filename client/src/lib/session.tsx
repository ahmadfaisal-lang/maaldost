import { createContext, useContext } from "react";
import type { Role } from "@shared/types";

export interface LayoutData {
  user: { id: string; name: string; email: string; role: Role };
  dealer: { id: string; name: string; slug: string };
  dryRun: boolean;
  llm: { available: boolean; provider: string; model: string | null };
}

export const SessionContext = createContext<LayoutData | null>(null);

/** The signed-in user and dealer (only inside the dashboard layout). */
export function useSession(): LayoutData {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside the dashboard layout");
  return s;
}
