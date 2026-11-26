# 5-minute class demo

**Before class:** `docker compose up -d`, an LLM key in `.env` (`bash scripts/setup.sh` re-run after adding it), the shop's spare phone linked (Settings → WhatsApp shows *connected*), `SEED_DEMO_FARMER_PHONE` set to your second phone and `pnpm seed -- --reset` (so the reorder-due sample farmer is you), `STAFF_WHATSAPP_NUMBERS` set to a staff phone. Open three tabs: MaalDost dashboard, Chatwoot, n8n.

| # | Show | Say |
|---|---|---|
| 1 | **Dashboard** (`/dashboard`): KPIs, latest orders, green "WhatsApp connected" badge. **Products** with SAMPLE badges; **Ration rules** with the SAMPLE warning. | "The dealer manages the catalog; the bot only uses these numbers." |
| 2 | **Search tester**: `doodh barhane wali wanda` → Milk Booster first; show the expanded query, filters and RRF ranks. Then the Urdu-script example. | **Semantic search**: pgvector + keyword, glossary for farmer words. |
| 3 | **Phone:** voice note "meri 5 bhainsein 8 litre doodh deti hain, kitni wanda chahiye?" → reply with 4.7 kg each, 23.5 kg/day, bags and monthly cost + SAMPLE note. In Chatwoot show the "🎙️ Transcript" private note. | **Chatbot + voice**: amounts come from the calculator tool, not the LLM. |
| 4 | **Phone:** "10 bori bhej do, Chak 12, JazzCash" → summary + "Confirm karein? (haan / nahi)" → "haan" → order code + tracking link. Refresh **Orders**: it is there. The staff phone gets the order alert with a map link. | **Workflow automation**: order-confirmed workflow. |
| 5 | **Phone:** send a JazzCash/Easypaisa screenshot → "Rs … ki payment mili, order MD-… se match hui". **Payments** page: proof image + AI-read amount → *Verify* → the farmer gets a thank-you. | Vision + human verification. |
| 6 | **Phone:** "meri gaye bemaar hai" → safe reply with the vet's number. In Chatwoot: labels `needs-human` + `animal-health`, private note, status open. Reply from Chatwoot → it arrives on WhatsApp; the bot stays silent. | Safety rule enforced in code. |
| 7 | **n8n:** Executions list (agent runs), then open **reorder-reminders** → *Execute workflow* → your phone gets "aapki 10 bori ~2 din mein khatam ho jayengi". Dashboard → Settings → Workflow runs shows the run. | Scheduled automation with opt-in + daily cap. |

**Backup without phones:** `pnpm tsx scripts/simulate-farmer.ts "+923001234567" "meri 5 bhainsein 8 litre doodh deti hain, kitni wanda chahiye?"` shows the same flow through Chatwoot.
