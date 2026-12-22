/**
 * docker compose reads `KEY=   # note` as the value "# note" (Node's own .env parser reads it as empty), so a
 * commented line in .env could become a model name or a phone number. Such values count as not set.
 */
export function dropCommentValues(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) if (v !== undefined && /^\s*#(\s|$)/.test(v)) env[k] = "";
}
