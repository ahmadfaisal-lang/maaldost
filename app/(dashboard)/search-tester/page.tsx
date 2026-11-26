import { Badge, Button, Card, CardBody, CardHeader, Empty, Input, Notice, PageHeader, UrduText } from "@/components/ui";
import { money } from "@/lib/format";
import { getSessionCtx } from "@/server/http";
import { hybridSearch } from "@/server/search";

export const metadata = { title: "Search tester" };

const EXAMPLES = ["doodh barhane wali wanda", "bhains ke liye khal ka rate", "دودھ بڑھانے والا ونڈا", "katte ko mota karna hai", "wanda kaise rakhein", "jazzcash se payment"];

export default async function SearchTester({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const ctx = (await getSessionCtx())!;
  const r = q ? await hybridSearch(ctx.dealerId, q, { limit: 10, source: "tester" }) : null;
  return (
    <>
      <PageHeader title="Search tester" description="Type a farmer-style question and see what the bot would find: hybrid pgvector + keyword search, glossary expansion, LLM rewrite and Reciprocal Rank Fusion." />
      <Card>
        <CardBody>
          <form className="flex gap-2">
            <Input name="q" defaultValue={q} placeholder="e.g. doodh barhane wali wanda" autoFocus />
            <Button type="submit">Search</Button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLES.map((e) => (
              <a key={e} href={`/search-tester?q=${encodeURIComponent(e)}`} className="rounded-full border border-line bg-paper px-3 py-1 text-xs hover:border-brand hover:text-brand">
                {e}
              </a>
            ))}
          </div>
        </CardBody>
      </Card>
      {r && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
          <Card>
            <CardHeader title={`${r.results.length} results`} description={`Embedding model: ${r.embeddingModel}`} />
            {r.results.length === 0 ? (
              <Empty title="Nothing found">Add a product, FAQ or guide that answers this, or a glossary term for the farmer&apos;s word.</Empty>
            ) : (
              <ol className="divide-y divide-line">
                {r.results.map((h, i) => (
                  <li key={h.key} className="flex gap-4 px-5 py-4">
                    <div className="tabular w-6 shrink-0 pt-0.5 text-sm font-semibold text-ink-400">{i + 1}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={h.type === "product" ? "green" : h.type === "faq" ? "blue" : "wheat"}>{h.type}</Badge>
                        <span className="font-medium">{h.title}</span>
                        {h.product && <span className="tabular text-sm text-brand">{money(h.product.pricePerBag)} / {h.product.bagKg} kg</span>}
                        {h.product && h.product.stockBags <= 0 && <Badge tone="red">out of stock</Badge>}
                      </div>
                      {h.product?.nameUr && <UrduText>{h.product.nameUr}</UrduText>}
                      <p className="mt-1 text-sm text-ink-600">{h.snippet}</p>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-ink-400">
                        <span>{h.sourceLabel}</span>
                        <span className="tabular">RRF {h.score.toFixed(4)}</span>
                        {h.vectorSimilarity !== undefined && <span className="tabular">cosine {h.vectorSimilarity.toFixed(3)}</span>}
                        <span>{Object.entries(h.ranks).map(([k, v]) => `${k}#${v}`).join(" · ")}</span>
                        {h.filterMatches ? <span>filter matches: {h.filterMatches}</span> : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card className="self-start">
            <CardHeader title="How the query was understood" />
            <CardBody className="space-y-3 text-sm">
              <div>
                <div className="text-xs font-semibold uppercase text-ink-400">Normalized</div>
                <div>{r.normalized}</div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-ink-400">Glossary expanded</div>
                <div>{r.expanded}</div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-ink-400">LLM rewrite</div>
                {r.rewrite ? (
                  <div>
                    {r.rewrite.english}
                    <br />
                    <UrduText>{r.rewrite.urdu}</UrduText>
                  </div>
                ) : (
                  <div className="text-ink-400">Off (no LLM key): glossary only</div>
                )}
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-ink-400">Filters</div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(r.filters)
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <Badge key={k}>
                        {k}: {String(v)}
                      </Badge>
                    ))}
                  {!Object.values(r.filters).some(Boolean) && <span className="text-ink-400">none</span>}
                </div>
              </div>
              {r.embeddingModel === "local-hash-v1" && <Notice>Offline embeddings in use. Add OPENAI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY for true semantic matching, then re-embed on the Knowledge page.</Notice>}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
