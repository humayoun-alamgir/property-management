import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/client";
import { RestoreUpload } from "@/components/RestoreUpload";
import { Alert, CardHead, Icon, PageHead } from "@/components/ui";
import { dateLabel, money } from "@/lib/format";
import { requireAdmin } from "@/server/auth";
import { param, type SearchParams } from "@/server/form";
import { type BackupSummary, getStaged } from "@/server/services/restore";
import { cancelRestoreAction, confirmRestoreAction } from "../actions";

export const metadata: Metadata = { title: "Restore Backup" };

export default async function RestorePage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const token = param((await searchParams)["token"]);
  const staged = token ? getStaged(token) : null;
  return (
    <>
      <PageHead section="/settings" title="Restore Backup" subtitle="Replace all current data with a backup file">
        <a className="btn secondary" href="/settings/backup">
          <Icon name="download" />
          Download current backup
        </a>
      </PageHead>
      {token && !staged && <Alert kind="error">This restore has expired or was already used. Upload the backup again.</Alert>}
      {staged ? (
        <Confirm s={staged} />
      ) : (
        <div className="grid restore-grid">
          <RestoreUpload />
          <div className="card">
            <CardHead icon="info" tone="amber">What happens</CardHead>
            <ul className="steps">
              <li>The file is checked for damage and must be a backup from this app.</li>
              <li>Older backups are upgraded to the current version automatically.</li>
              <li>
                Before replacing anything, the current data is saved to <code>data/backups/</code> on the server.
              </li>
              <li>
                Everyone is signed out. Sign in again with a username and password <strong>from the backup</strong>.
              </li>
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

function Confirm({ s }: { s: BackupSummary }) {
  return (
    <div className="card">
      <CardHead icon="check" tone="green">Step 2 — Backup checked: confirm restore</CardHead>
      <div className="restore-summary">
        <Item label="File" value={s.originalName} sub={`${(s.sizeBytes / 1024 / 1024).toFixed(2)} MB`} />
        <Item label="Business" value={s.business || "—"} />
        <Item label="Tenants" value={String(s.tenants)} sub={`${s.activeTenants} active · ${s.properties} properties`} />
        <Item label="Vouchers" value={String(s.vouchers)} sub={`${s.voidVouchers} void`} />
        <Item label="Latest voucher" value={s.lastVoucherDate ? dateLabel(s.lastVoucherDate) : "No vouchers"} sub={s.firstVoucherDate ? `from ${dateLabel(s.firstVoucherDate)}` : ""} />
        <Item label="Total receivable" value={money(s.receivable)} />
        <Item label="Administrators" value={s.admins.join(", ")} sub={`${s.users} active user${s.users === 1 ? "" : "s"}`} />
      </div>
      {s.upgraded && <Alert kind="info" small>This backup is from an older version and will be upgraded automatically.</Alert>}
      <Alert kind="warn">
        <strong>All current data will be replaced</strong> by this backup, including users and passwords. A copy of the current data is saved on the server first. Everyone will be signed out.
      </Alert>
      <label className="check" style={{ paddingTop: 0 }}>
        <input type="checkbox" name="understand" value="1" required form="restore-confirm" /> I understand the current data will be replaced
      </label>
      <div className="btn-row form-actions">
        <ActionForm id="restore-confirm" action={confirmRestoreAction.bind(null, s.token)} confirm="Replace ALL current data with this backup?">
          <SubmitButton className="btn danger" icon="download">Restore this backup</SubmitButton>
        </ActionForm>
        <ActionForm action={cancelRestoreAction.bind(null, s.token)}>
          <SubmitButton className="btn secondary" icon="back">Cancel</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

function Item({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <span className="label">{label}</span>
      <strong>{value}</strong>
      {sub ? <span className="small muted">{sub}</span> : null}
    </div>
  );
}
