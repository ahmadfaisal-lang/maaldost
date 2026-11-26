/** Read/update keys in ./.env without touching the rest of the file. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const FILE = path.resolve(process.cwd(), ".env");

export function setEnvValues(values: Record<string, string | number>) {
  let text = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v}`;
    const re = new RegExp(`^${k}=.*$`, "m");
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\n?$/, "\n")}${line}\n`;
    process.env[k] = String(v);
  }
  writeFileSync(FILE, text);
}
