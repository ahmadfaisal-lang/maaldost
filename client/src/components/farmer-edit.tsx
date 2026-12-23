import { Pencil } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Form } from "@/components/form";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, Td, Textarea } from "@/components/ui";
import { saveFarmer, saveHerdLine } from "@/lib/actions";
import type { Area, Farmer } from "@/lib/types";
import { dateTime, money } from "@shared/format";
import { speciesEn, stageEn } from "@shared/labels";
import { formatPhoneLocal } from "@shared/phone";
import type { Species, Stage } from "@shared/types";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="shrink-0 text-ink-600">{label}</dt>
      <dd className="text-right font-medium break-words">{children || <span className="font-normal text-ink-400">not set</span>}</dd>
    </div>
  );
}

/** The farmer's details: read-only until Edit is pressed. */
export function FarmerDetails({ farmer: f, areas, canEdit, editing, setEditing }: { farmer: Farmer; areas: Area[]; canEdit: boolean; editing: boolean; setEditing: (on: boolean) => void }) {
  const card = useRef<HTMLDivElement>(null);
  const open = canEdit && editing;
  // on a narrow screen this card is far below the Edit button at the top
  useEffect(() => {
    if (open) card.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <Card ref={card} className="scroll-mt-20">
      <CardHeader
        title={open ? "Edit details" : "Details"}
        actions={
          canEdit &&
          !open && (
            <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
            </Button>
          )
        }
      />
      <CardBody>
        {open ? (
          <Form
            action={async (fd) => {
              if (await saveFarmer(fd)) setEditing(false);
            }}
            className="grid gap-3"
          >
            <input type="hidden" name="id" value={f.id} />
            <Field label="Name">
              <Input name="name" defaultValue={f.name ?? ""} autoFocus />
            </Field>
            <Field label="WhatsApp number">
              <Input name="phone" required inputMode="tel" defaultValue={formatPhoneLocal(f.phone)} />
              {f.lastConversationId && <span className="block text-xs text-ink-600">If you change it, messages stop going to the old number. Reminders start again once the new number has messaged the shop.</span>}
            </Field>
            <Field label="Village">
              <Input name="village" defaultValue={f.village ?? ""} />
            </Field>
            <Field label="Area">
              <Select name="areaId" defaultValue={f.areaId ?? ""}>
                <option value="">-</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Credit limit (Rs)">
              <Input name="creditLimit" type="number" min={0} defaultValue={f.creditLimit} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="optInReminders" defaultChecked={f.optInReminders} /> Reorder & payment reminders
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="optInPriceUpdates" defaultChecked={f.optInPriceUpdates} /> Price updates
            </label>
            {f.optedOutAt && <div className="text-xs text-red-700">Farmer replied STOP on {dateTime(f.optedOutAt)}. Only turn opt-ins back on if they ask.</div>}
            <Field label="Notes">
              <Textarea name="notes" rows={2} defaultValue={f.notes ?? ""} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit">Save</Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </Form>
        ) : (
          <dl className="-my-2 divide-y divide-line text-sm">
            <Row label="Name">{f.name}</Row>
            <Row label="WhatsApp">{formatPhoneLocal(f.phone)}</Row>
            <Row label="Village">{f.village}</Row>
            <Row label="Area">{areas.find((a) => a.id === f.areaId)?.name}</Row>
            <Row label="Credit limit">{money(f.creditLimit)}</Row>
            <Row label="Price updates">{f.optInPriceUpdates ? "On" : "Off"}</Row>
            <Row label="Notes">{f.notes}</Row>
            {f.optedOutAt && <div className="py-2 text-xs text-red-700">Farmer replied STOP on {dateTime(f.optedOutAt)}.</div>}
          </dl>
        )}
      </CardBody>
    </Card>
  );
}

/** One line of the herd table; Edit turns it into a small form. */
export function HerdRow({ farmerId, line: h, feedKg, canEdit }: { farmerId: string; line: { species: Species; stage: Stage; count: number; avgMilkLitres: number | null }; feedKg?: number; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const name = `${speciesEn[h.species]} ${stageEn[h.stage]}`;
  if (editing) {
    return (
      <tr>
        <Td colSpan={6}>
          <Form action={saveHerdLine} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="farmerId" value={farmerId} />
            <input type="hidden" name="species" value={h.species} />
            <input type="hidden" name="stage" value={h.stage} />
            <span className="mr-2 self-center text-sm font-medium">{name}</span>
            <Field label="Count" className="w-20">
              <Input name="count" type="number" min={1} defaultValue={h.count} required autoFocus />
            </Field>
            <Field label="Milk (L)" className="w-24">
              <Input name="avgMilkLitres" type="number" step="0.5" min={0} defaultValue={h.avgMilkLitres ?? ""} />
            </Field>
            <Button type="submit">Save</Button>
            <Button type="submit" name="remove" value="1" variant="secondary" formNoValidate>
              Remove
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </Form>
        </Td>
      </tr>
    );
  }
  return (
    <tr>
      <Td>{speciesEn[h.species]}</Td>
      <Td>{stageEn[h.stage]}</Td>
      <Td className="tabular">{h.count}</Td>
      <Td className="tabular">{h.avgMilkLitres ?? "-"}</Td>
      <Td className="tabular">{feedKg ?? "-"}</Td>
      <Td>
        {canEdit && (
          <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => setEditing(true)} aria-label={`edit ${name}`}>
            <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
          </Button>
        )}
      </Td>
    </tr>
  );
}
