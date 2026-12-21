import { Form } from "@/components/form";
import { Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Select, UrduText } from "@/components/ui";
import { saveArea } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";
import type { Area } from "@/lib/types";
import { dateOnly, money } from "@shared/format";
import { DAY_LABELS, nextDeliveryDate } from "@shared/hours";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
type Rider = { id: string; name: string };

function AreaForm({ a, riders }: { a?: Area; riders: Rider[] }) {
  return (
    <Form action={saveArea} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_110px_1.6fr_1fr_auto]">
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Name">
        <Input name="name" required defaultValue={a?.name} />
      </Field>
      <Field label="Urdu name">
        <Input name="nameUr" dir="rtl" defaultValue={a?.nameUr ?? ""} />
      </Field>
      <Field label="Fee (Rs)">
        <Input name="deliveryFee" type="number" min={0} defaultValue={a?.deliveryFee ?? 0} />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Delivery days</legend>
        <div className="flex flex-wrap gap-2 text-xs">
          {DAYS.map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" name="deliveryDays" value={d} defaultChecked={a?.deliveryDays.includes(d)} />
              {d}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Rider">
        <Select name="riderUserId" defaultValue={a?.riderUserId ?? ""}>
          <option value="">-</option>
          {riders.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex gap-1">
        <Button type="submit" variant={a ? "secondary" : "primary"}>
          {a ? "Save" : "Add"}
        </Button>
        {a && (
          <Button type="submit" name="_action" value="delete" variant="ghost" className="text-red-700" aria-label="delete area">
            ✕
          </Button>
        )}
      </div>
    </Form>
  );
}

export default function AreasPage() {
  useTitle("Areas");
  const view = useView<{ areas: Area[]; riders: Rider[] }>("areas");
  return (
    <Loaded view={view}>
      {({ areas: list, riders }) => (
        <>
          <PageHeader title="Areas" description="Delivery areas, fees and days. The bot uses these to price delivery and promise a date." />
          <Card>
            {list.map((a) => (
              <CardBody key={a.id} className="border-b border-line">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{a.name}</span> <UrduText>{a.nameUr}</UrduText>
                  <span className="text-ink-400">
                    · {money(a.deliveryFee)} · {a.deliveryDays.map((d) => DAY_LABELS[d as "mon"] ?? d).join(", ") || "any day"} · next: {dateOnly(nextDeliveryDate(a.deliveryDays))}
                  </span>
                </div>
                <AreaForm a={a} riders={riders} />
              </CardBody>
            ))}
          </Card>
          <Card className="mt-6">
            <CardHeader title="Add area" />
            <CardBody>
              <AreaForm riders={riders} />
            </CardBody>
          </Card>
        </>
      )}
    </Loaded>
  );
}
