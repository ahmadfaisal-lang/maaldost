/**
 * AI helpers for the web app (Vercel AI SDK): embeddings, query rewrite, transcription, image reading.
 * Every function degrades gracefully: no key -> local embeddings / null results, never a crash.
 */
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { embedMany, generateText, Output, type EmbeddingModel, type LanguageModel } from "ai";
import { z } from "zod";
import { config } from "./config";
import { localEmbedding } from "./local-embeddings";
import { hashString } from "@shared/text";
import { expandWithGlossary, type GlossaryEntry } from "@shared/search-core";

let _google: ReturnType<typeof createGoogleGenerativeAI> | null = null;
let _openai: ReturnType<typeof createOpenAI> | null = null;
const google = () => (_google ??= createGoogleGenerativeAI({ apiKey: config.ai.googleKey }));
const openai = () => (_openai ??= createOpenAI({ apiKey: config.ai.openaiKey }));

export function aiStatus() {
  return {
    provider: config.ai.provider,
    llmAvailable: config.ai.llmAvailable,
    llmModel: config.ai.llmAvailable ? config.ai.llmModel : null,
    embeddingProvider: config.ai.embeddingProvider,
    embeddingModel: config.ai.embeddingModel,
  };
}

export function languageModel(kind: "chat" | "vision" | "transcribe" = "chat"): LanguageModel | null {
  if (!config.ai.llmAvailable) return null;
  const id = kind === "vision" ? config.ai.visionModel : kind === "transcribe" ? config.ai.transcribeModel : config.ai.llmModel;
  return config.ai.provider === "openai" ? openai()(id) : google()(id);
}

const MEDIA_TIMEOUT_MS = 12_000; // per model; n8n waits 60 s for the whole message
/** Fixed versions: they keep answering when the busier "-latest" models are overloaded. */
const GOOGLE_MEDIA_BACKUPS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

/** Read a photo or voice note with the configured model; if it is overloaded or too slow, try the next one. */
async function readMedia<T>(kind: "vision" | "transcribe", read: (model: LanguageModel, abortSignal: AbortSignal) => Promise<T>): Promise<T> {
  const provider = config.ai.provider === "openai" ? openai() : google();
  const ids = [kind === "vision" ? config.ai.visionModel : config.ai.transcribeModel, config.ai.llmModel];
  if (config.ai.provider === "google") ids.push(...GOOGLE_MEDIA_BACKUPS);
  let last: unknown;
  for (const id of new Set(ids)) {
    try {
      return await read(provider(id), AbortSignal.timeout(MEDIA_TIMEOUT_MS));
    } catch (err) {
      last = err;
      console.warn(`[ai] ${kind} with ${id} failed: ${(err as Error).message}`);
    }
  }
  throw last;
}

function embeddingModel(): EmbeddingModel | null {
  const p = config.ai.embeddingProvider;
  if (p === "openai") return openai().embedding(config.ai.embeddingModel);
  if (p === "google") return google().embedding(config.ai.embeddingModel);
  return null;
}

export interface EmbedResult {
  vectors: number[][];
  model: string;
}

/**
 * Embed texts. `glossary` is used only by the local fallback, where both documents and queries are
 * glossary-expanded so Roman Urdu words land near their English meaning.
 */
export async function embedTexts(
  texts: string[],
  purpose: "document" | "query",
  glossary: GlossaryEntry[] = [],
): Promise<EmbedResult> {
  const dims = config.ai.embeddingDimensions;
  const model = embeddingModel();
  if (!model || texts.length === 0) {
    return {
      vectors: texts.map((t) => localEmbedding(glossary.length ? expandWithGlossary(t, glossary).expanded : t, dims)),
      model: "local-hash-v1",
    };
  }
  try {
    const { embeddings } = await embedMany({
      model,
      values: texts.map((t) => t.slice(0, 8000)),
      dimensions: dims,
      maxRetries: 2,
      providerOptions: {
        google: {
          outputDimensionality: dims,
          taskType: purpose === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
        },
        openai: { dimensions: dims },
      },
    });
    return { vectors: embeddings.map((e) => normalise(Array.from(e))), model: config.ai.embeddingModel };
  } catch (err) {
    console.error("[ai] embedding failed, using local fallback:", (err as Error).message);
    return {
      vectors: texts.map((t) => localEmbedding(glossary.length ? expandWithGlossary(t, glossary).expanded : t, dims)),
      model: "local-hash-v1",
    };
  }
}

function normalise(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

// ---------- query rewrite (cached 24h)
const rewriteSchema = z.object({
  english: z.string().describe("the query rewritten as a short English product/feeding search phrase"),
  urdu: z.string().describe("the same query as a short Urdu-script search phrase"),
  animal: z.enum(["buffalo", "cow", "goat", "sheep", "calf", "none"]).describe("animal mentioned, or none"),
  purpose: z.enum(["milk", "fattening", "growth", "maintenance", "none"]),
  category: z.enum(["wanda", "khal", "binola", "chokar", "mineral_mix", "silage", "fodder", "other", "none"]),
});
export type QueryRewrite = z.infer<typeof rewriteSchema>;

const rewriteCache = new Map<string, { at: number; value: QueryRewrite | null }>();
const DAY_MS = 86_400_000;

export async function rewriteQuery(query: string): Promise<QueryRewrite | null> {
  const model = languageModel("chat");
  if (!model) return null;
  const key = hashString(query.trim().toLowerCase());
  const hit = rewriteCache.get(key);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.value;
  try {
    const { output } = await generateText({
      model,
      output: Output.object({ schema: rewriteSchema }),
      system:
        "You rewrite Pakistani dairy farmers' feed questions (Roman Urdu, Urdu, Punjabi or English) into search phrases for an animal-feed catalog. " +
        "wanda = concentrate feed, khal = oil cake, binola = cottonseed, chokar = wheat bran, bhains = buffalo, gaye = cow, doodh = milk.",
      prompt: query.slice(0, 500),
      maxRetries: 1,
      timeout: 8000,
    } as Parameters<typeof generateText>[0]);
    const value = (output as QueryRewrite) ?? null;
    rewriteCache.set(key, { at: Date.now(), value });
    if (rewriteCache.size > 2000) rewriteCache.delete(rewriteCache.keys().next().value as string);
    return value;
  } catch (err) {
    console.error("[ai] query rewrite failed:", (err as Error).message);
    rewriteCache.set(key, { at: Date.now(), value: null });
    return null;
  }
}

// ---------- transcription
export async function transcribeAudio(
  data: Uint8Array,
  mimeType: string,
): Promise<{ text: string; language: string } | null> {
  if (!config.ai.llmAvailable) return null;
  try {
    if (config.ai.provider === "openai") {
      const { transcribe } = await import("ai");
      const r = await transcribe({ model: openai().transcription(config.ai.transcribeModel), audio: data });
      return { text: r.text.trim(), language: r.language ?? "ur" };
    }
    const { output } = await readMedia("transcribe", (model, abortSignal) => generateText({
      model,
      abortSignal,
      output: Output.object({
        schema: z.object({
          text: z.string().describe("verbatim transcript in the script the speaker would write (Roman Urdu for Urdu/Punjabi speech)"),
          language: z.enum(["roman_ur", "ur", "pa", "en"]),
        }),
      }),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Transcribe this WhatsApp voice note from a Pakistani dairy farmer. Speech may be Urdu, Punjabi or Saraiki. Write it in Roman Urdu (Latin letters). Do not translate to English and do not add anything.",
            },
            { type: "file", data, mediaType: mimeType.split(";")[0] || "audio/ogg" },
          ],
        },
      ],
      maxRetries: 0,
    } as Parameters<typeof generateText>[0]));
    const o = output as { text: string; language: string };
    return { text: o.text.trim(), language: o.language };
  } catch (err) {
    console.error("[ai] transcription failed:", (err as Error).message);
    return null;
  }
}

// ---------- image reading
export const imageSchema = z.object({
  kind: z.enum(["payment_proof", "animal", "product", "other"]),
  description: z.string().describe("one short sentence describing the image"),
  payment: z
    .object({
      amount: z.number().nullable().describe("amount in PKR as a number, null if unreadable"),
      txnId: z.string().nullable(),
      date: z.string().nullable().describe("ISO date if visible"),
      method: z.enum(["jazzcash", "easypaisa", "bank", "other"]).nullable(),
      senderName: z.string().nullable(),
      receiverName: z.string().nullable(),
    })
    .nullable(),
  animal: z
    .object({
      species: z.enum(["buffalo", "cow", "goat", "sheep", "calf", "other"]).nullable(),
      healthConcern: z
        .boolean()
        .describe("true if anything suggests illness, injury, wound, swelling, bloating, discharge, weakness, lying down unusually or death"),
    })
    .nullable(),
});
export type ImageReading = z.infer<typeof imageSchema>;

export async function readImage(data: Uint8Array, mimeType: string): Promise<ImageReading | null> {
  if (!config.ai.llmAvailable) return null;
  try {
    const { output } = await readMedia("vision", (model, abortSignal) => generateText({
      model,
      abortSignal,
      output: Output.object({ schema: imageSchema }),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                "A farmer sent this image to an animal-feed shop on WhatsApp. Classify it. " +
                "payment_proof = a JazzCash/Easypaisa/bank transfer receipt or screenshot (read amount in PKR, transaction id, date). " +
                "animal = a photo of livestock (set healthConcern if there is any sign the animal may be unwell; do NOT diagnose). " +
                "product = a feed bag or product. other = anything else.",
            },
            { type: "file", data, mediaType: mimeType.split(";")[0] || "image/jpeg" },
          ],
        },
      ],
      maxRetries: 0,
    } as Parameters<typeof generateText>[0]));
    return output as ImageReading;
  } catch (err) {
    console.error("[ai] image reading failed:", (err as Error).message);
    return null;
  }
}

export async function describeImageForText(data: Uint8Array, mimeType: string): Promise<string | null> {
  const model = languageModel("vision");
  if (!model) return null;
  try {
    const { text } = await generateText({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Extract all readable text from this document image. Keep headings. Output plain text only." },
            { type: "file", data, mediaType: mimeType },
          ],
        },
      ],
    } as Parameters<typeof generateText>[0]);
    return text;
  } catch (err) {
    console.error("[ai] OCR failed:", (err as Error).message);
    return null;
  }
}
