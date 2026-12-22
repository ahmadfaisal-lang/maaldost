/** Links to this computer (localhost) never open on a farmer's phone, so they must never reach WhatsApp. */
const HOST = String.raw`(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])`;
const LOCAL_LINK = new RegExp(String.raw`https?://${HOST}(?![\w-]|\.\w)|(?<![\w./-])${HOST}(?::\d|/)`, "i");

export function isLocalUrl(url: string) {
  return LOCAL_LINK.test(url);
}

/** Remove every sentence that carries a localhost link; the rest of the message stays as it is. */
export function dropLocalLinks(text: string) {
  if (!LOCAL_LINK.test(text)) return text;
  return text
    .split("\n")
    .map((line) => (LOCAL_LINK.test(line) ? line.split(/(?<=[.!?])\s+/).filter((s) => !LOCAL_LINK.test(s)).join(" ") : line))
    .filter((line, i, all) => line.trim() !== "" || (i > 0 && all[i - 1].trim() !== ""))
    .join("\n")
    .trim();
}
