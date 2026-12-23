import { useSearchParams } from "react-router";
import { Form } from "@/components/form";
import { Link } from "@/components/link";
import { StatusBadge } from "@/components/order-status";
import { Badge, Button, Card, CardBody, CardHeader, Empty, Field, Input, LinkButton, Notice, PageHeader, SampleBadge, Select, Table, Td, Textarea, Th, UrduText } from "@/components/ui";
import { addTerm, reembedEverything, removeDoc, removeFaq, reprocessDoc, saveFaq, uploadDoc } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";
import { dateTime } from "@shared/format";

interface View {
  docs: { id: string; title: string; kind: string; status: string; chunkCount: number; error: string | null; isSample: boolean; createdAt: string }[];
  faqs: { id: string; question: string; answer: string; answerUr: string | null; isSample: boolean }[];
  glossary: { term: string; variants: string[]; meaningEn: string }[];
  coverage: { total: number; stale: number };
  chunks: { id: string; position: number; sourceLabel: string; lang: string; embeddingModel: string | null; text: string }[];
  embeddingModel: string;
}

export default function KnowledgePage() {
  useTitle("Knowledge base");
  const [sp] = useSearchParams();
  const view = useView<View>("knowledge");
  const docId = sp.get("doc");
  return (
    <Loaded view={view}>
      {({ docs, faqs, glossary, coverage, chunks, embeddingModel }) => {
        const editingFaq = sp.get("faq") ? faqs.find((f) => f.id === sp.get("faq")) : null;
        return (
          <>
            <PageHeader title="Knowledge base" description="Feeding guides, policies and FAQs the bot answers from. Documents are chunked by heading (~500 tokens) and embedded for semantic search." />
            {coverage.stale > 0 && (
              <Notice className="mb-5" title={`${coverage.stale} of ${coverage.total} items were embedded with another model`}>
                <Form action={reembedEverything} className="mt-2">
                  <Button variant="wheat" type="submit">
                    Re-embed everything with {embeddingModel}
                  </Button>
                </Form>
              </Notice>
            )}
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
              <div className="space-y-6">
                <Card>
                  <CardHeader title="Documents" description="Upload markdown, text, PDF (unpdf) or an image of a printed guide (read by the vision model)." />
                  {docs.length === 0 ? (
                    <Empty title="No documents yet" />
                  ) : (
                    <Table>
                      <thead>
                        <tr>
                          <Th>Title</Th>
                          <Th>Kind</Th>
                          <Th>Status</Th>
                          <Th>Chunks</Th>
                          <Th></Th>
                        </tr>
                      </thead>
                      <tbody>
                        {docs.map((d) => (
                          <tr key={d.id} className={docId === d.id ? "bg-brand-50/50" : ""}>
                            <Td>
                              <div className="flex items-center gap-2 font-medium">
                                {d.title} {d.isSample && <SampleBadge />}
                              </div>
                              <div className="text-xs text-ink-400">{dateTime(d.createdAt)}</div>
                              {d.error && <div className="mt-1 text-xs text-red-700">{d.error}</div>}
                            </Td>
                            <Td>{d.kind.replace("_", " ")}</Td>
                            <Td>
                              <StatusBadge status={d.status} />
                            </Td>
                            <Td className="tabular">{d.chunkCount}</Td>
                            <Td className="whitespace-nowrap text-right">
                              <Link className="mr-3 text-sm text-brand hover:underline" href={`/knowledge?doc=${d.id}`}>
                                Chunks
                              </Link>
                              <Form action={reprocessDoc} className="inline">
                                <input type="hidden" name="id" value={d.id} />
                                <button className="mr-3 text-sm text-ink-600 hover:underline">Re-process</button>
                              </Form>
                              <Form action={removeDoc} className="inline">
                                <input type="hidden" name="id" value={d.id} />
                                <button className="text-sm text-red-700 hover:underline">Delete</button>
                              </Form>
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </Card>
                {docId && (
                  <Card>
                    <CardHeader
                      title="Chunk preview"
                      actions={
                        <LinkButton href="/knowledge" variant="ghost">
                          Close
                        </LinkButton>
                      }
                    />
                    <ol className="divide-y divide-line">
                      {chunks.map((c) => (
                        <li key={c.id} className="px-5 py-3">
                          <div className="flex items-center gap-2 text-xs text-ink-400">
                            <span>#{c.position + 1}</span>
                            <span>{c.sourceLabel}</span>
                            <Badge>{c.lang}</Badge>
                            <Badge tone={c.embeddingModel === embeddingModel ? "green" : "wheat"}>{c.embeddingModel}</Badge>
                          </div>
                          <p className="mt-1 whitespace-pre-line text-sm">{c.text}</p>
                        </li>
                      ))}
                    </ol>
                  </Card>
                )}
                <Card>
                  <CardHeader title={`FAQs (${faqs.length})`} />
                  <ul className="divide-y divide-line">
                    {faqs.map((f) => (
                      <li key={f.id} className="flex gap-4 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 font-medium">
                            {f.question} {f.isSample && <SampleBadge />}
                          </div>
                          <p className="text-sm text-ink-600">{f.answer}</p>
                          {f.answerUr && <p className="text-sm text-ink-400">{f.answerUr}</p>}
                        </div>
                        <div className="flex shrink-0 gap-3 text-sm">
                          <Link className="text-brand hover:underline" href={`/knowledge?faq=${f.id}#faq-form`}>
                            Edit
                          </Link>
                          <Form action={removeFaq}>
                            <input type="hidden" name="id" value={f.id} />
                            <button className="text-red-700 hover:underline">Delete</button>
                          </Form>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
              <div className="space-y-6">
                <Card>
                  <CardHeader title="Upload document" />
                  <CardBody>
                    <Form action={uploadDoc} className="space-y-3">
                      <Field label="Title">
                        <Input name="title" placeholder="e.g. Winter feeding guide" />
                      </Field>
                      <Field label="Kind">
                        <Select name="kind" defaultValue="feeding_guide">
                          <option value="feeding_guide">Feeding guide</option>
                          <option value="policy">Policy</option>
                          <option value="product_sheet">Product sheet</option>
                          <option value="faq">FAQ document</option>
                        </Select>
                      </Field>
                      <Field label="File" hint="(.md, .txt, .pdf, image)">
                        <Input name="file" type="file" accept=".md,.txt,.pdf,image/*" />
                      </Field>
                      <Field label="…or paste text" hint="(markdown headings become sections)">
                        <Textarea name="text" rows={5} />
                      </Field>
                      <Button type="submit">Upload & index</Button>
                    </Form>
                  </CardBody>
                </Card>
                <Card id="faq-form">
                  <CardHeader title={editingFaq ? "Edit FAQ" : "Add FAQ"} />
                  <CardBody>
                    <Form action={saveFaq} className="space-y-3">
                      {editingFaq && <input type="hidden" name="id" value={editingFaq.id} />}
                      <Field label="Question">
                        <Input name="question" required defaultValue={editingFaq?.question} />
                      </Field>
                      <Field label="Answer">
                        <Textarea name="answer" rows={3} required defaultValue={editingFaq?.answer} />
                      </Field>
                      <Field label="Answer in Roman Urdu / Urdu" hint="(optional)">
                        <Textarea name="answerUr" rows={2} defaultValue={editingFaq?.answerUr ?? ""} />
                      </Field>
                      <Button type="submit">Save FAQ</Button>
                    </Form>
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader title="Glossary" description="Farmer words → meanings used to expand searches." />
                  <CardBody>
                    <Form action={addTerm} className="mb-4 grid gap-2">
                      <Input name="term" placeholder="term, e.g. khal" required />
                      <Input name="variants" placeholder="variants, comma separated" />
                      <Input name="meaningEn" placeholder="meaning in English" required />
                      <Button variant="secondary" type="submit">
                        Add term
                      </Button>
                    </Form>
                    <ul className="max-h-80 space-y-1.5 overflow-y-auto text-sm">
                      {glossary.map((g) => (
                        <li key={g.term}>
                          <span className="font-medium">{g.term}</span> <span className="text-ink-400">→ {g.meaningEn}</span>
                          <div className="text-xs text-ink-400">
                            {g.variants.filter((v) => !/[؀-ۿ]/.test(v)).join(", ")} <UrduText>{g.variants.filter((v) => /[؀-ۿ]/.test(v)).join("، ")}</UrduText>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </CardBody>
                </Card>
              </div>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
