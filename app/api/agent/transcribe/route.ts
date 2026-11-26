import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { transcribeAudio } from "@/lib/ai";
import { fetchRemoteFile } from "@/lib/storage";
import { HttpError } from "@/server/http";

const schema = z.object({ attachmentUrl: z.string().url(), mimeType: z.string().optional() });

export const POST = withInternal(async (req) => {
  const b = await body(req, schema);
  const file = await fetchRemoteFile(b.attachmentUrl);
  if (!file) throw new HttpError(422, "Could not download the attachment");
  const t = await transcribeAudio(file.data, b.mimeType ?? file.mimeType);
  if (!t) throw new HttpError(503, "Transcription unavailable (LLM key missing or audio unreadable)");
  return t;
});
