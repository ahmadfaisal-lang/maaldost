# Manual end-to-end tests (two phones)

Setup: stack running (`docker compose ps` all healthy), LLM key configured, `bash scripts/setup.sh` done. Phone A = shop's spare WhatsApp, phone B = "farmer". Optional: `SEED_DEMO_FARMER_PHONE=<phone B>` + `pnpm seed -- --reset`.

| # | Step | Expected |
|---|---|---|
| 1 | Dashboard → Settings → WhatsApp → scan QR with phone A | Badge turns green "WhatsApp connected"; `/api/health` → whatsapp ok |
| 2 | Phone B: "Assalam o alaikum" | Greeting reply within ~10 s; Chatwoot shows a new conversation in "WhatsApp (WAHA)", status pending, label `ai-handled`; farmer appears on `/farmers` |
| 3 | Phone B: **voice note** "meri 5 bhainsein 8 litre doodh deti hain, kitni wanda chahiye?" | Private note "🎙️ Transcript: …"; reply with kg/day, bags/month, monthly cost and "Ye aam andaza hai, dealer se confirm kar lein." |
| 4 | Phone B: "10 bori Milk Booster bhej do, Chak 12, JazzCash" | Summary with items, delivery fee, total, delivery day, "Confirm karein? (haan / nahi)" |
| 5 | Phone B: "haan" | Order code MD-xxxx + tracking link; order on `/orders` (Confirmed); label `order`; staff phone alert (if `STAFF_WHATSAPP_NUMBERS`) |
| 6 | Phone B: send a JazzCash/Easypaisa screenshot of the same amount | "Rs … ki payment mili, order MD-… se match hui. Staff confirm karega."; `/payments` shows it as claimed with the image; Verify → phone B gets "payment confirm ho gayi" |
| 7 | Phone B: "insaan se baat karwao" | "Theek hai, hamara banda…"; Chatwoot: status open, `needs-human`, private note |
| 8 | Phone B: another message | No bot reply (human has the chat) |
| 9 | Chatwoot: reply as an agent | The reply arrives on phone B |
| 10 | Chatwoot: resolve. Phone B: "meri gaye bemaar hai" | Safe reply with vet number; `animal-health` label; no medicine words |
| 11 | n8n → reorder-reminders → Execute workflow (phone B must be the reorder-due sample farmer) | Reminder on phone B; Reminders page shows "sent"; Workflow runs shows the run |
| 12 | Phone B: "STOP" | "ab aap ko reminder/rate update nahi bheje jayenge"; farmer shows STOP badge; running reminders again skips phone B |
| 13 | `/orders` → Dispatch the order | Phone B: "Aapka order MD-… rawana ho gaya hai. Rider: …" |

Without phones, steps 2–5, 7, 10 and 12 can be run through Chatwoot with `pnpm tsx scripts/simulate-farmer.ts "+92300…" "message" ["next message"]`.
