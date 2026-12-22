/** Central, lazily-read configuration. Never throws for a missing optional key (graceful degradation). */

import { dropCommentValues } from "@shared/env";
import { isLocalUrl } from "@shared/links";

dropCommentValues(process.env);

const bool = (v: string | undefined, d = false) => (v === undefined || v === "" ? d : /^(1|true|yes|on)$/i.test(v));
const num = (v: string | undefined, d: number) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));

export const config = {
  get appUrl() {
    return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  },
  /** false while APP_URL is localhost: links to it open on this computer only */
  get appUrlIsPublic() {
    return !isLocalUrl(this.appUrl);
  },
  get port() {
    return num(process.env.PORT || process.env.WEB_PORT, 3000);
  },
  get mongoUri() {
    return process.env.MONGODB_URI || "mongodb://localhost:27017/maaldost";
  },
  /** Signs the dashboard session cookie (JWT). */
  get authSecret() {
    return process.env.AUTH_SECRET || "dev-only-insecure-secret-change-me";
  },
  get isProd() {
    return process.env.NODE_ENV === "production";
  },
  get internalApiKey() {
    return process.env.INTERNAL_API_KEY || "";
  },
  get dryRun() {
    return bool(process.env.DRY_RUN);
  },
  /** answer farmers inside WhatsApp groups too (each member is their own farmer) */
  get groupReplies() {
    return bool(process.env.GROUP_REPLIES, true);
  },
  get tz() {
    return process.env.TZ || "Asia/Karachi";
  },
  ai: {
    get provider(): "google" | "openai" {
      return process.env.LLM_PROVIDER === "openai" ? "openai" : "google";
    },
    get googleKey() {
      return process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
    },
    get openaiKey() {
      return process.env.OPENAI_API_KEY || "";
    },
    get llmModel() {
      return process.env.LLM_MODEL || (this.provider === "openai" ? "gpt-5.4-mini" : "gemini-flash-latest");
    },
    get visionModel() {
      return process.env.VISION_MODEL || this.llmModel;
    },
    get transcribeModel() {
      return process.env.TRANSCRIBE_MODEL || (this.provider === "openai" ? "gpt-4o-mini-transcribe" : "gemini-flash-latest");
    },
    get llmAvailable() {
      return this.provider === "openai" ? !!this.openaiKey : !!this.googleKey;
    },
    /** Requested provider if its key exists, else whichever key exists, else offline. */
    get embeddingProvider(): "openai" | "google" | "local" {
      const p = process.env.EMBEDDING_PROVIDER;
      if (p === "local") return "local";
      if (p === "google" && this.googleKey) return "google";
      if ((p === "openai" || !p) && this.openaiKey) return "openai";
      if (this.openaiKey) return "openai";
      if (this.googleKey) return "google";
      return "local";
    },
    get embeddingModel() {
      const p = this.embeddingProvider;
      if (p === "local") return "local-hash-v1";
      const m = process.env.EMBEDDING_MODEL || "";
      if (p === "google") return m && !m.startsWith("text-embedding") ? m : "gemini-embedding-001";
      return m && m.startsWith("text-embedding") ? m : "text-embedding-3-small";
    },
    get embeddingDimensions() {
      return num(process.env.EMBEDDING_DIMENSIONS, 1536);
    },
  },
  chatwoot: {
    get url() {
      return (process.env.CHATWOOT_URL || "http://localhost:3001").replace(/\/$/, "");
    },
    get publicUrl() {
      return (process.env.CHATWOOT_PUBLIC_URL || "http://localhost:3001").replace(/\/$/, "");
    },
    get accountId() {
      return num(process.env.CHATWOOT_ACCOUNT_ID, 1);
    },
    get apiToken() {
      return process.env.CHATWOOT_API_TOKEN || "";
    },
    get botToken() {
      return process.env.CHATWOOT_BOT_TOKEN || "";
    },
    get inboxId() {
      return process.env.CHATWOOT_INBOX_ID ? Number(process.env.CHATWOOT_INBOX_ID) : null;
    },
    get configured() {
      return !!this.apiToken;
    },
  },
  waha: {
    get url() {
      return (process.env.WAHA_URL || "http://localhost:3002").replace(/\/$/, "");
    },
    get apiKey() {
      return process.env.WAHA_API_KEY || "";
    },
    get session() {
      return process.env.WAHA_SESSION || "default";
    },
  },
  n8n: {
    get url() {
      return (process.env.N8N_URL || "http://localhost:5678").replace(/\/$/, "");
    },
    webhook(path: string) {
      return `${this.url}/webhook/${path.replace(/^\/+/, "")}`;
    },
  },
  outbound: {
    get dailyLimit() {
      return num(process.env.OUTBOUND_DAILY_LIMIT, 30);
    },
    get minGap() {
      return num(process.env.OUTBOUND_MIN_GAP_SECONDS, 20);
    },
    get maxGap() {
      return num(process.env.OUTBOUND_MAX_GAP_SECONDS, 60);
    },
    get staffNumbers() {
      return (process.env.STAFF_WHATSAPP_NUMBERS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    },
    get ownerNumber() {
      return process.env.OWNER_WHATSAPP_NUMBER || "";
    },
  },
  storage: {
    get driver(): "local" | "cloudinary" {
      return process.env.STORAGE_DRIVER === "cloudinary" && process.env.CLOUDINARY_URL ? "cloudinary" : "local";
    },
    get localDir() {
      return process.env.STORAGE_LOCAL_DIR || "./storage-data";
    },
  },
};
