export interface HttpResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

/** fetch with a timeout that never throws. */
export async function httpJson<T = unknown>(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<HttpResult<T>> {
  const { timeoutMs = 10_000, ...rest } = init;
  try {
    const res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return res.ok
      ? { ok: true, status: res.status, data: data as T }
      : { ok: false, status: res.status, data: data as T, error: typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data)?.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: (err as Error).message };
  }
}
