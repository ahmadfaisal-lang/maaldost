/** File storage behind one interface: local volume (default) or Cloudinary. */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config";

export interface StoredFile {
  key: string;
  url: string; // URL the dashboard can open (local: /api/files/<key>, auth required)
}

export interface Storage {
  put(data: Uint8Array, opts: { mimeType: string; prefix?: string; filename?: string }): Promise<StoredFile>;
  get(key: string): Promise<{ data: Uint8Array; mimeType: string } | null>;
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "text/markdown": "md",
  "text/plain": "txt",
};
const MIME_BY_EXT = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));

function safeKey(prefix: string, mimeType: string) {
  const ext = EXT[mimeType.split(";")[0]] ?? "bin";
  const day = new Date().toISOString().slice(0, 10);
  return `${prefix.replace(/[^a-z0-9_-]/gi, "")}/${day}/${randomUUID()}.${ext}`;
}

const localStorage: Storage = {
  async put(data, { mimeType, prefix = "files" }) {
    const key = safeKey(prefix, mimeType);
    const full = path.join(config.storage.localDir, key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
    return { key, url: `/api/files/${key}` };
  },
  async get(key) {
    if (key.includes("..")) return null;
    try {
      const data = await readFile(path.join(config.storage.localDir, key));
      const ext = key.split(".").pop() ?? "";
      return { data: new Uint8Array(data), mimeType: MIME_BY_EXT[ext] ?? "application/octet-stream" };
    } catch {
      return null;
    }
  },
};

function cloudinaryCreds() {
  const u = new URL(process.env.CLOUDINARY_URL!);
  return { key: decodeURIComponent(u.username), secret: decodeURIComponent(u.password), cloud: u.hostname };
}

const cloudinaryStorage: Storage = {
  async put(data, { mimeType, prefix = "files" }) {
    const { key, secret, cloud } = cloudinaryCreds();
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `maaldost/${prefix}`;
    const signature = createHash("sha1").update(`folder=${folder}&timestamp=${timestamp}${secret}`).digest("hex");
    const form = new FormData();
    form.append("file", new Blob([data as BlobPart], { type: mimeType }));
    form.append("api_key", key);
    form.append("timestamp", String(timestamp));
    form.append("folder", folder);
    form.append("signature", signature);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/auto/upload`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`cloudinary upload failed: ${res.status}`);
    const json = (await res.json()) as { public_id: string; secure_url: string };
    return { key: json.public_id, url: json.secure_url };
  },
  async get() {
    return null; // files are served by Cloudinary directly
  },
};

export function storage(): Storage {
  return config.storage.driver === "cloudinary" ? cloudinaryStorage : localStorage;
}

/**
 * Download a Chatwoot attachment. Chatwoot builds attachment URLs from FRONTEND_URL (the public URL),
 * which a container cannot reach, so the public prefix is rewritten to the internal CHATWOOT_URL.
 */
export async function fetchRemoteFile(url: string): Promise<{ data: Uint8Array; mimeType: string } | null> {
  let target = url;
  const pub = config.chatwoot.publicUrl;
  if (pub && target.startsWith(pub)) target = config.chatwoot.url + target.slice(pub.length);
  try {
    const res = await fetch(target, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > 20 * 1024 * 1024) return null;
    return { data: buf, mimeType: (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0] };
  } catch {
    return null;
  }
}
