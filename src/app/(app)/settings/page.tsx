import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/client";
import { Alert, Flash, Icon, PageHead } from "@/components/ui";
import { requirePerm } from "@/server/auth";
import { settings } from "@/server/business";
import { type SearchParams } from "@/server/form";
import { SETTING_KEYS, type SettingKey } from "@/server/services/documents";
import { saveSettingsAction } from "./actions";

export const metadata: Metadata = { title: "Business Profile" };

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePerm("settings");
  const values = settings();
  return (
    <>
      <PageHead section="/settings" title="Business Profile">
        <a className="btn secondary" href="/settings/backup">
          <Icon name="download" />
          Download backup
        </a>
        {user.isAdmin && (
          <Link className="btn secondary" href="/settings/restore">
            <Icon name="save" />
            Restore backup
          </Link>
        )}
      </PageHead>
      <Flash params={await searchParams} />
      <ActionForm action={saveSettingsAction} className="card">
        <div className="form-grid">
          {(Object.keys(SETTING_KEYS) as SettingKey[]).map((k) => (
            <div key={k} className={`field${k === "business_address" || k === "bill_footer" ? " wide" : ""}`}>
              <label htmlFor={`s_${k}`}>{SETTING_KEYS[k]}</label>
              {k === "vat_applicable" ? (
                <select id={`s_${k}`} name={k} defaultValue={values[k] === "Yes" ? "Yes" : "No"}>
                  <option>No</option>
                  <option>Yes</option>
                </select>
              ) : (
                <input id={`s_${k}`} name={k} defaultValue={values[k]} />
              )}
            </div>
          ))}
        </div>
        <div className="btn-row form-actions">
          <SubmitButton icon="save">Save</SubmitButton>
        </div>
      </ActionForm>
      <Alert kind="info" small>
        The whole database is a single file. Back it up regularly with the button above. To restore, an administrator can use <strong>Restore backup</strong>.
      </Alert>
    </>
  );
}
