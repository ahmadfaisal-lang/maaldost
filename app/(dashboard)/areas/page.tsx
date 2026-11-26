import { eq } from "drizzle-orm";
import { db } from "@/db";
import { areas, users } from "@/db/schema";
import { Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Select, UrduText } from "@/components/ui";
import { Flash } from "@/components/flash";
import { DAY_LABELS, nextDeliveryDate } from "@/lib/hours";
import { dateOnly, money } from "@/lib/format";
import { getSessionCtx } from "@/server/http";
import { deleteArea, saveArea } from "../actions";

export const metadata = { title: "Areas" };
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function AreaForm({ a, riders }: { a?: typeof areas.$inferSelect; riders: (typeof users.$inferSelect)[] }) {
  return (
    <form action={saveArea} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_110px_1.6fr_1fr_auto]">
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
          <Button formAction={deleteArea} variant="ghost" className="text-red-700">
            ✕
          </Button>
        )}
      </div>
    </form>
  );
}

export default async function AreasPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const sp = await searchParams;
  const ctx = (await getSessionCtx())!;
  const list = await db.select().from(areas).where(eq(areas.dealerId, ctx.dealerId));
  const riders = (await db.select().from(users).where(eq(users.dealerId, ctx.dealerId))).filter((u) => u.role !== "owner");
  return (
    <>
      <PageHeader title="Areas" description="Delivery areas, fees and days. The bot uses these to price delivery and promise a date." />
      <Flash msg={sp.msg} />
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
  );
}
