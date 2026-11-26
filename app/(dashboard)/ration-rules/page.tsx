import { Button, Card, CardBody, CardHeader, Field, Input, Notice, PageHeader, SampleBadge, Select, Table, Td, Th } from "@/components/ui";
import { Flash } from "@/components/flash";
import { money } from "@/lib/format";
import { SPECIES, STAGES, speciesEn, stageEn } from "@/lib/labels";
import { getSessionCtx } from "@/server/http";
import { listProducts } from "@/server/products";
import { calculateForHerd, loadRationInputs } from "@/server/ration";
import type { Species, Stage } from "@/db/schema";
import { deleteRationRule, saveRationRule } from "../actions";

export const metadata = { title: "Ration rules" };

export default async function RationRulesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = (await getSessionCtx())!;
  const { rules } = await loadRationInputs(ctx.dealerId);
  const products = await listProducts(ctx.dealerId);
  const anySample = rules.length === 0 || rules.some((r) => r.isSample);
  const species = (sp.species as Species) || "buffalo";
  const stage = (sp.stage as Stage) || "milking";
  const count = Number(sp.count || 5);
  const milk = sp.milk === undefined ? 8 : Number(sp.milk);
  const preview = await calculateForHerd(ctx.dealerId, [{ species, stage, count, avgMilkLitres: stage === "milking" ? milk : null }]);

  return (
    <>
      <PageHeader title="Ration rules" description="The ONLY source of feed amounts. The bot calls a deterministic calculator: kg/animal = min(max, base + kg per litre × milk) for milking animals, base otherwise." />
      <Flash msg={sp.msg} />
      {anySample && (
        <Notice tone="wheat" title="⚠ These are SAMPLE rules" className="mb-5">
          They are general placeholders. Until every rule is edited and saved, each ration answer on WhatsApp says the amounts are general and should be confirmed with the dealer.
        </Notice>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Animal / stage</Th>
                <Th>Base kg/day</Th>
                <Th>kg per litre</Th>
                <Th>Max kg/day</Th>
                <Th>Recommended product</Th>
                <Th></Th>
              </tr>
            </thead>
            <tbody>
              {rules
                .sort((a, b) => SPECIES.indexOf(a.species) - SPECIES.indexOf(b.species) || STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage))
                .map((r) => (
                  <tr key={r.id}>
                    <Td colSpan={6} className="p-0">
                      <form action={saveRationRule} className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_1.6fr_auto] items-center gap-2 px-4 py-2.5">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="species" value={r.species} />
                        <input type="hidden" name="stage" value={r.stage} />
                        <input type="hidden" name="notes" value={r.isSample ? "" : r.notes} />
                        <div className="text-sm font-medium">
                          {speciesEn[r.species]} · {stageEn[r.stage]} {r.isSample && <SampleBadge />}
                        </div>
                        <Input name="baseKgPerDay" type="number" step="0.05" min={0} defaultValue={r.baseKgPerDay} aria-label="base kg/day" />
                        <Input name="kgPerLitreMilk" type="number" step="0.05" min={0} defaultValue={r.kgPerLitreMilk} aria-label="kg per litre" disabled={r.stage !== "milking"} />
                        <Input name="maxKgPerDay" type="number" step="0.05" min={0.1} defaultValue={r.maxKgPerDay} aria-label="max kg/day" />
                        <Select name="recommendedProductId" defaultValue={r.recommendedProductId ?? ""} aria-label="product">
                          <option value="">(none)</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({money(p.pricePerBag)}/{p.bagKg}kg)
                            </option>
                          ))}
                        </Select>
                        <div className="flex gap-1">
                          <Button type="submit" variant="secondary" className="px-2.5 py-1.5">
                            Save
                          </Button>
                          <Button formAction={deleteRationRule} variant="ghost" className="px-2 py-1.5 text-red-700">
                            ✕
                          </Button>
                        </div>
                      </form>
                    </Td>
                  </tr>
                ))}
            </tbody>
          </Table>
          <CardBody className="border-t border-line">
            <form action={saveRationRule} className="grid grid-cols-2 items-end gap-2 md:grid-cols-[1fr_1fr_0.7fr_0.7fr_0.7fr_1.4fr_auto]">
              <Field label="Animal">
                <Select name="species">
                  {SPECIES.map((s) => (
                    <option key={s} value={s}>
                      {speciesEn[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Stage">
                <Select name="stage">
                  {STAGES.map((s) => (
                    <option key={s} value={s}>
                      {stageEn[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Base">
                <Input name="baseKgPerDay" type="number" step="0.05" min={0} required />
              </Field>
              <Field label="Per litre">
                <Input name="kgPerLitreMilk" type="number" step="0.05" min={0} defaultValue={0} />
              </Field>
              <Field label="Max">
                <Input name="maxKgPerDay" type="number" step="0.05" min={0.1} required />
              </Field>
              <Field label="Product">
                <Select name="recommendedProductId">
                  <option value="">(none)</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button type="submit">Add rule</Button>
            </form>
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title="Live calculator preview" description="Exactly what the bot's calculate_ration tool returns." />
          <CardBody>
            <form className="grid grid-cols-2 gap-2">
              <Field label="Animal">
                <Select name="species" defaultValue={species}>
                  {SPECIES.map((s) => (
                    <option key={s} value={s}>
                      {speciesEn[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Stage">
                <Select name="stage" defaultValue={stage}>
                  {STAGES.map((s) => (
                    <option key={s} value={s}>
                      {stageEn[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Count">
                <Input name="count" type="number" min={1} defaultValue={count} />
              </Field>
              <Field label="Milk litres/animal">
                <Input name="milk" type="number" step="0.5" min={0} defaultValue={milk} />
              </Field>
              <Button type="submit" variant="secondary" className="col-span-2">
                Calculate
              </Button>
            </form>
            <div className="mt-4 space-y-2 text-sm">
              {preview.lines.map((l, i) => (
                <div key={i} className="flex justify-between">
                  <span>
                    {l.count} × {speciesEn[l.species]} {stageEn[l.stage]}
                  </span>
                  <span className="tabular">{l.ruleFound ? `${l.kgPerAnimal} kg each${l.capped ? " (max)" : ""}` : "no rule"}</span>
                </div>
              ))}
              <div className="flex justify-between border-t border-line pt-2 font-medium">
                <span>Total per day</span>
                <span className="tabular">{preview.totalKgPerDay} kg</span>
              </div>
              {preview.products.map((p, i) => (
                <div key={i} className="flex justify-between">
                  <span>{p.productName ?? "No product set"}</span>
                  <span className="tabular">{p.bagsPerMonth !== null ? `${p.bagsPerMonth} bags · ${money(p.costPerMonth)}/month` : "-"}</span>
                </div>
              ))}
              <div className="mt-3 whitespace-pre-line rounded-lg bg-[#dcf8c6] px-3 py-2 text-[13px] text-ink shadow-sm">{preview.say}</div>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
