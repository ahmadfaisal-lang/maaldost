/**
 * <Form action={fn}> runs an async action with the form's FormData (what server actions did), disabling the
 * controls while it runs. The submit button's name/value is included, so one form can have several buttons.
 * <GetForm> turns a search/filter form into a client-side navigation (?q=...).
 */
import { useState, type ComponentProps, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";

export type Action = (fd: FormData) => Promise<unknown>;

export function Form({ action, children, ...p }: Omit<ComponentProps<"form">, "action"> & { action: Action }) {
  const [pending, setPending] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    setPending(true);
    try {
      await action(fd);
    } finally {
      setPending(false);
    }
  }
  return (
    <form {...p} onSubmit={onSubmit} aria-busy={pending}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  );
}

export function GetForm({ children, ...p }: ComponentProps<"form">) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const qs = new URLSearchParams();
    for (const [k, v] of new FormData(e.currentTarget)) if (typeof v === "string" && v !== "") qs.append(k, v);
    navigate(`${pathname}${qs.size ? `?${qs}` : ""}`);
  }
  return (
    <form {...p} onSubmit={onSubmit}>
      {children}
    </form>
  );
}
