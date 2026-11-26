# 3-minute demo: the 50% milestone (web core + semantic search)

Works with **no API keys** (offline embeddings). With a Gemini/OpenAI key the search is smarter and shows the LLM rewrite.

1. **Login** (`/login`, `owner@demo.local` / `demo1234`). The dashboard shows today/7-day KPIs, the latest orders, the SAMPLE ration-rules warning and the system status (Chatwoot, WAHA, n8n, LLM).
2. **Products** (`/products`): SAMPLE catalog with Urdu names. Open *Milk Booster Wanda 20%*, change the price 3600 → 3700, save. The price history shows `Rs 3,600 → Rs 3,700`; the product is re-embedded.
3. **Search tester** (`/search-tester`): click the example chips:
   - `doodh barhane wali wanda` → Milk Booster Wanda first (filters: purpose milk, category wanda).
   - `bhains ke liye khal ka rate` → Sarson Khal / Binola Khal (filters: buffalo, khal).
   - `دودھ بڑھانے والا ونڈا` (Urdu script) → Milk Booster first.
   - `wanda kaise rakhein` → the *Storage of feed* guide section and FAQ (how-to boost).
   The right panel shows normalisation, glossary expansion, filters and per-list ranks (vector / keyword) fused with Reciprocal Rank Fusion.
4. **Knowledge base** (`/knowledge`): the sample feeding guide split into 11 heading-aware chunks (click *Chunks*). Upload a small `.md` file and search for something in it.
5. **Ration rules** (`/ration-rules`): SAMPLE rules with the warning. In the live calculator: buffalo, milking, 5 animals, 8 litres → 4.7 kg each, 23.5 kg/day, 18 bags/month, with the WhatsApp-style answer including "Ye aam andaza hai, dealer se confirm kar lein." (matches `tests/unit/ration.test.ts`).
6. **Orders** (`/orders` → *New order*): create 6 bags of Chokar for Abdul Sattar, Bypass Road, cash → order `MD-10xx` is confirmed with the area's delivery fee and next delivery day, and appears on the dashboard.
