import { useSearchParams } from "react-router";
import { Form } from "@/components/form";
import { Link } from "@/components/link";
import { Badge, Button, Card, CardBody, CardHeader, Empty, Field, Input, LinkButton, PageHeader, SampleBadge, Select, Table, Td, Textarea, Th, UrduText } from "@/components/ui";
import { reembedProduct, saveProduct } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";
import type { Product } from "@/lib/types";
import { dateTime, money } from "@shared/format";

const CATEGORIES = ["wanda", "khal", "binola", "chokar", "mineral_mix", "silage", "fodder", "other"];
const ANIMALS = ["buffalo", "cow", "goat", "sheep", "calf"];
const PURPOSES = ["milk", "fattening", "growth", "maintenance"];

interface View {
  products: Product[];
  editing: Product | null;
  history: { id: string; changedAt: string; oldPrice: number | null; price: number }[];
  embeddingModel: string;
}

export default function ProductsPage() {
  useTitle("Products");
  const [sp] = useSearchParams();
  const view = useView<View>("products");
  return (
    <Loaded view={view}>
      {({ products, editing, history, embeddingModel: model }) => {
        const showDrawer = sp.get("edit") === "new" || !!editing;
        return (
          <>
            <PageHeader
              title="Products"
              description="Your catalog, prices and stock. Price changes are logged; edits re-embed the product for semantic search."
              actions={<LinkButton href="/products?edit=new">Add product</LinkButton>}
            />
            <div className={showDrawer ? "grid gap-6 xl:grid-cols-[1fr_420px]" : ""}>
              <Card>
                {products.length === 0 ? (
                  <Empty title="No products" action={<LinkButton href="/products?edit=new">Add your first product</LinkButton>} />
                ) : (
                  <Table>
                    <thead>
                      <tr>
                        <Th>Product</Th>
                        <Th>Category</Th>
                        <Th>Bag</Th>
                        <Th>Price / bag</Th>
                        <Th>Stock</Th>
                        <Th>Search</Th>
                        <Th></Th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p) => (
                        <tr key={p.id} className={editing?.id === p.id ? "bg-brand-50/50" : "hover:bg-paper/50"}>
                          <Td>
                            <div className="flex flex-wrap items-center gap-2 font-medium">
                              {p.name} {p.isSample && <SampleBadge />} {!p.active && <Badge tone="gray">inactive</Badge>}
                            </div>
                            <UrduText>{p.nameUr}</UrduText>
                            <div className="mt-1 text-xs text-ink-400">
                              {p.animalTypes.join(", ")} · {p.purpose.join(", ")}
                              {p.proteinPct ? ` · ${p.proteinPct}% protein` : ""}
                            </div>
                          </Td>
                          <Td>{p.category.replace("_", " ")}</Td>
                          <Td className="tabular">{p.bagKg} kg</Td>
                          <Td className="tabular font-medium">
                            {money(p.pricePerBag)}
                            <div className="text-xs font-normal text-ink-400">{dateTime(p.priceUpdatedAt)}</div>
                          </Td>
                          <Td className="tabular">{p.stockBags < 20 ? <Badge tone="red">{p.stockBags}</Badge> : p.stockBags}</Td>
                          <Td>{p.embeddingModel === model ? <Badge tone="green">indexed</Badge> : <Badge tone="wheat">stale</Badge>}</Td>
                          <Td>
                            <Link className="text-sm font-medium text-brand hover:underline" href={`/products?edit=${p.id}`}>
                              Edit
                            </Link>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
              {showDrawer && (
                <Card className="self-start xl:sticky xl:top-20">
                  <CardHeader
                    title={editing ? `Edit ${editing.name}` : "Add product"}
                    actions={
                      <LinkButton href="/products" variant="ghost">
                        Close
                      </LinkButton>
                    }
                  />
                  <CardBody>
                    <Form action={saveProduct} className="space-y-3">
                      {editing && <input type="hidden" name="id" value={editing.id} />}
                      <Field label="Name">
                        <Input name="name" required defaultValue={editing?.name} />
                      </Field>
                      <Field label="Urdu name" hint="(optional)">
                        <Input name="nameUr" dir="rtl" defaultValue={editing?.nameUr ?? ""} />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Category">
                          <Select name="category" defaultValue={editing?.category ?? "wanda"}>
                            {CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c.replace("_", " ")}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Brand" hint="(optional)">
                          <Input name="brand" defaultValue={editing?.brand ?? ""} />
                        </Field>
                        <Field label="Price per bag (Rs)">
                          <Input name="pricePerBag" type="number" min={1} required defaultValue={editing?.pricePerBag} />
                        </Field>
                        <Field label="Bag size (kg)">
                          <Input name="bagKg" type="number" step="0.5" min={1} defaultValue={editing?.bagKg ?? 40} />
                        </Field>
                        <Field label="Stock (bags)">
                          <Input name="stockBags" type="number" min={0} defaultValue={editing?.stockBags ?? 0} />
                        </Field>
                        <Field label="Protein %">
                          <Input name="proteinPct" type="number" step="0.1" min={0} max={100} defaultValue={editing?.proteinPct ?? ""} />
                        </Field>
                      </div>
                      <fieldset>
                        <legend className="text-sm font-medium">Animals</legend>
                        <div className="mt-1 flex flex-wrap gap-3 text-sm">
                          {ANIMALS.map((a) => (
                            <label key={a} className="flex items-center gap-1.5">
                              <input type="checkbox" name="animalTypes" value={a} defaultChecked={editing?.animalTypes.includes(a as never)} /> {a}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <fieldset>
                        <legend className="text-sm font-medium">Purpose</legend>
                        <div className="mt-1 flex flex-wrap gap-3 text-sm">
                          {PURPOSES.map((a) => (
                            <label key={a} className="flex items-center gap-1.5">
                              <input type="checkbox" name="purpose" value={a} defaultChecked={editing?.purpose.includes(a as never)} /> {a}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <Field label="Description" hint="(what farmers ask for; used by search)">
                        <Textarea name="description" rows={3} defaultValue={editing?.description} />
                      </Field>
                      <Field label="Urdu description" hint="(optional)">
                        <Textarea name="descriptionUr" dir="rtl" rows={2} defaultValue={editing?.descriptionUr ?? ""} />
                      </Field>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="active" defaultChecked={editing ? editing.active : true} /> Active (visible to the bot)
                      </label>
                      <div className="flex gap-2 pt-1">
                        <Button type="submit">{editing ? "Save" : "Add product"}</Button>
                      </div>
                    </Form>
                    {editing && (
                      <>
                        <Form action={reembedProduct} className="mt-3">
                          <input type="hidden" name="id" value={editing.id} />
                          <Button variant="secondary" type="submit">
                            Re-embed
                          </Button>
                        </Form>
                        <div className="mt-5">
                          <h3 className="text-sm font-semibold">Price history</h3>
                          <ul className="mt-2 space-y-1 text-sm text-ink-600">
                            {history.map((h) => (
                              <li key={h.id} className="flex justify-between">
                                <span>{dateTime(h.changedAt)}</span>
                                <span className="tabular">
                                  {h.oldPrice ? `${money(h.oldPrice)} → ` : ""}
                                  {money(h.price)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </>
                    )}
                  </CardBody>
                </Card>
              )}
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
