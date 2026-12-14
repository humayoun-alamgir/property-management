"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import type { RecordState } from "@/app/(app)/[resource]/actions";
import type { ClientField } from "@/server/masters";
import { Alert, Icon } from "./ui";

type SaveAction = (prev: RecordState, fd: FormData) => Promise<RecordState>;

/** Generic create/edit form for the profile screens (tenants, properties, owners, …). */
export function MasterForm({ action, fields, input, backHref }: { action: SaveAction; fields: ClientField[]; input: Record<string, string>; backHref: string }) {
  const [state, dispatch, pending] = useActionState(action, null);
  const errors = state?.errors ?? {};
  const formError = errors["_form"];
  const fieldErrors = Object.keys(errors).some((k) => k !== "_form");
  return (
    <>
      {formError ? <Alert kind="error">{formError}</Alert> : fieldErrors ? <Alert kind="error">Please correct the highlighted fields.</Alert> : null}
      <form
        className="card"
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          startTransition(() => dispatch(fd));
        }}
      >
        <div className="form-grid">
          {fields.map((f) => {
            const v = input[f.name] ?? "";
            const id = `f_${f.name}`;
            const section = f.section ? (
              <h3 key={`s_${f.name}`} className="wide form-section">
                {f.section}
              </h3>
            ) : null;
            if (f.type === "checkbox") {
              return [
                section,
                <label key={f.name} className="check">
                  <input type="checkbox" name={f.name} value="1" defaultChecked={v !== "" && v !== "0"} /> {f.label}
                </label>,
              ];
            }
            const numeric = f.type === "money" || f.type === "percent" || f.type === "int";
            return [
              section,
              <div key={f.name} className={`field${f.type === "textarea" ? " wide" : ""}`}>
                <label htmlFor={id}>
                  {f.label}
                  {f.required ? " *" : ""}
                </label>
                {f.type === "textarea" ? (
                  <textarea id={id} name={f.name} defaultValue={v} />
                ) : f.type === "select" ? (
                  <select id={id} name={f.name} defaultValue={v} required={f.required}>
                    {!f.required && <option value="">—</option>}
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    name={f.name}
                    defaultValue={v}
                    type={f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
                    className={numeric ? "money" : undefined}
                    inputMode={numeric ? "decimal" : undefined}
                    required={f.required}
                    readOnly={f.locked}
                  />
                )}
                {errors[f.name] ? <span className="err">{errors[f.name]}</span> : f.help ? <span className="help">{f.help}</span> : null}
              </div>,
            ];
          })}
        </div>
        <div className="btn-row form-actions">
          <button className="btn" type="submit" disabled={pending}>
            <Icon name="save" />
            {pending ? "Saving…" : "Save"}
          </button>
          <Link className="btn secondary" href={backHref}>
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
