import { Form } from "@/components/form";
import { Button } from "@/components/ui";
import { sendReminderAction, setRemindersAction } from "@/lib/actions";

export interface ReminderFarmer {
  id: string;
  name: string | null;
  phone: string;
  balance: number;
  /** the farmer agreed to reminders */
  on: boolean;
  /** the farmer wrote STOP */
  stopped: boolean;
  /** has a private chat with the shop (writing in a group does not count) */
  hasChat: boolean;
}

/** On/off for one farmer; saves as soon as it is clicked. */
export function ReminderSwitch({ farmerId, name, on }: { farmerId: string; name: string; on: boolean }) {
  return (
    <Form action={setRemindersAction}>
      <input type="hidden" name="farmerId" value={farmerId} />
      <input type="hidden" name="name" value={name} />
      <input type="hidden" name="on" value={on ? "" : "1"} />
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={on} onChange={(e) => e.currentTarget.form?.requestSubmit()} aria-label={`reminders for ${name}`} />
        {on ? "On" : "Off"}
      </label>
    </Form>
  );
}

/** The two send buttons for one farmer, or the reason why nothing can be sent. */
export function SendReminder({ farmer: f }: { farmer: ReminderFarmer }) {
  if (f.stopped) return <p className="text-sm text-ink-600">Wrote STOP, so reminders are off.</p>;
  if (!f.hasChat) return <p className="text-sm text-ink-600">Has no private chat with the shop yet. They need to message the shop&apos;s number directly first.</p>;
  if (!f.on) return <p className="text-sm text-ink-600">Ask the farmer, then turn reminders on.</p>;
  return (
    <Form action={sendReminderAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="farmerId" value={f.id} />
      <Button type="submit" name="type" value="reorder">
        Send reorder reminder
      </Button>
      {f.balance > 0 && (
        <Button type="submit" name="type" value="credit" variant="secondary">
          Send credit reminder
        </Button>
      )}
    </Form>
  );
}
