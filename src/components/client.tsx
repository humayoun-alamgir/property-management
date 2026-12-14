"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, startTransition, useActionState, useContext, useEffect } from "react";
import type { ActionState } from "@/server/form";
import { Alert, Icon } from "./ui";
import type { IconName } from "@/lib/icons";

// ---------------------------------------------------------------- forms backed by Server Actions

type FormAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;
const PendingContext = createContext(false);

/**
 * A form that posts to a Server Action and shows its error message.
 * Submits manually (not via `action=`) so React does not reset the fields on an error,
 * and asks for confirmation first when `confirm` is set (buttons with data-no-confirm skip it).
 */
export function ActionForm({ action, confirm, className, id, children }: { action: FormAction; confirm?: string; className?: string; id?: string; children: ReactNode }) {
  const [state, dispatch, pending] = useActionState(action, null);
  return (
    <>
      {state?.error ? <Alert kind="error">{state.error}</Alert> : null}
      <form
        id={id}
        className={className}
        // If submitted before scripts load, POST (never GET) so field values such as passwords stay out of the URL.
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          if (confirm && !submitter?.hasAttribute("data-no-confirm") && !window.confirm(confirm)) return;
          const fd = new FormData(e.currentTarget, submitter);
          startTransition(() => dispatch(fd));
        }}
      >
        <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      </form>
    </>
  );
}

export function SubmitButton({ icon, children, className = "btn", disabled, name, value, noConfirm }: { icon?: IconName; children: ReactNode; className?: string; disabled?: boolean; name?: string; value?: string; noConfirm?: boolean }) {
  const pending = useContext(PendingContext);
  return (
    <button className={className} type="submit" disabled={disabled || pending} name={name} value={value} data-no-confirm={noConfirm ? "" : undefined}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- small behaviours

/** A <select> that submits its form when changed (tenant pickers, report filters). */
export function AutoSubmitSelect({ children, ...props }: React.ComponentProps<"select">) {
  return (
    <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      {children}
    </select>
  );
}

export function PrintButton({ className = "btn secondary" }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.print()}>
      <Icon name="printer" />
      Print
    </button>
  );
}

/** Goes back in history when there is one, otherwise follows the link. */
export function BackLink({ href, className = "btn secondary", children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        if (window.history.length > 1) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      {children}
    </a>
  );
}

/** Top-bar link that highlights itself for the current section. */
export function NavLink({ href, icon, children, exact }: { href: string; icon: IconName; children: ReactNode; exact?: boolean }) {
  const path = usePathname();
  const active = exact ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} className={active ? "active" : ""}>
      <Icon name={icon} />
      {children}
    </Link>
  );
}

/** Closes open top-bar menus after navigating or clicking elsewhere. */
export function MenuCloser() {
  const path = usePathname();
  useEffect(() => {
    document.querySelectorAll<HTMLDetailsElement>(".topbar details[open]").forEach((d) => (d.open = false));
  }, [path]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      document.querySelectorAll<HTMLDetailsElement>(".topbar details[open]").forEach((d) => {
        if (!d.contains(e.target as Node) || (e.target as HTMLElement).closest(".menu a")) d.open = false;
      });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}

// ---------------------------------------------------------------- bill entry live totals

const toNum = (v: string | undefined | null): number => {
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Recalculates the bill totals (data-out cells) whenever an input in the bill form changes. */
export function BillTotals({ formId, previousDue }: { formId: string; previousDue: number }) {
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    const val = (name: string) => {
      const el = form.elements.namedItem(name);
      return el instanceof HTMLInputElement ? toNum(el.value) : 0;
    };
    const out = (key: string, n: number) => {
      const el = form.querySelector(`[data-out="${key}"]`);
      if (el) el.textContent = fmt(n);
    };
    const recalc = () => {
      let total = val("rent") + val("service") + val("gas") + val("vat");
      const waterUnits = Math.max(0, val("water_curr") - val("water_prev"));
      const water = Math.round(waterUnits * val("water_rate") * 100) / 100 + val("sewerage");
      out("water_units", waterUnits);
      out("water_amount", water);
      total += water;
      for (const m of [1, 2]) {
        if (!form.elements.namedItem(`elec_curr_${m}`)) continue;
        const units = Math.max(0, val(`elec_curr_${m}`) - val(`elec_prev_${m}`));
        const amt = Math.round(units * val(`elec_rate_${m}`) * 100) / 100;
        out(`elec_units_${m}`, units);
        out(`elec_amount_${m}`, amt);
        total += amt;
      }
      form.querySelectorAll<HTMLInputElement>("input[name=extra_amount]").forEach((i) => (total += toNum(i.value)));
      const adv = val("adv_adjust");
      out("total", total);
      out("net", total - adv);
      out("payable", previousDue + total - adv);
    };
    form.addEventListener("input", recalc);
    recalc();
    return () => form.removeEventListener("input", recalc);
  });
  return null;
}
