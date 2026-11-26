import { z } from "zod";
import { body, withSession, HttpError } from "@/server/http";
import { createDocFromUpload, listDocs } from "@/server/knowledge";

export const GET = withSession(async (_req, ctx) => ({ docs: (await listDocs(ctx.dealerId)).map(({ rawText: _r, ...d }) => d) }));

/** multipart/form-data: file + title + kind, or JSON {title, kind, text}. Upload -> extract -> chunk -> embed. */
export const POST = withSession(async (req, ctx) => {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const f = await req.formData();
    const file = f.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "file required");
    const id = await createDocFromUpload(ctx.dealerId, {
      title: String(f.get("title") || file.name),
      kind: (String(f.get("kind") || "feeding_guide") as "feeding_guide"),
      file: { data: new Uint8Array(await file.arrayBuffer()), mimeType: file.type || "text/plain", name: file.name },
    });
    return { id };
  }
  const b = await body(req, z.object({ title: z.string().min(1), kind: z.enum(["feeding_guide", "faq", "policy", "product_sheet"]).default("feeding_guide"), text: z.string().min(1) }));
  return { id: await createDocFromUpload(ctx.dealerId, b) };
}, { roles: ["owner", "staff"] });
