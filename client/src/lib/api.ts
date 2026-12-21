/** Thin fetch wrapper for the Express API (same origin; the session is an httpOnly cookie). */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  let body: BodyInit | undefined;
  if (init.form) body = init.form;
  else if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  const res = await fetch(path, { method: init.method ?? (body ? "POST" : "GET"), headers, body, credentials: "same-origin" });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const d = data as { error?: string; issues?: unknown } | null;
    let msg = d?.error ?? `Request failed (${res.status})`;
    if (d?.issues) msg += `: ${firstIssue(d.issues)}`;
    if (res.status === 401 && !path.startsWith("/api/auth/") && !location.pathname.startsWith("/login")) {
      location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    }
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}

/** First readable message from a zod treeifyError() result. */
function firstIssue(tree: unknown, path = ""): string {
  const t = tree as { errors?: string[]; properties?: Record<string, unknown>; items?: unknown[] };
  if (t?.errors?.length) return path ? `${path}: ${t.errors[0]}` : t.errors[0];
  for (const [k, v] of Object.entries(t?.properties ?? {})) {
    const m = firstIssue(v, path ? `${path}.${k}` : k);
    if (m) return m;
  }
  for (const [i, v] of (t?.items ?? []).entries()) {
    const m = v ? firstIssue(v, `${path}[${i}]`) : "";
    if (m) return m;
  }
  return "";
}
