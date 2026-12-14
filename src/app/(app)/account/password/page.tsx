import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/client";
import { Alert, PageHead } from "@/components/ui";
import { requireUser } from "@/server/auth";
import { param, type SearchParams } from "@/server/form";
import { changePasswordAction } from "../../users/actions";

export const metadata: Metadata = { title: "Change Password" };

export default async function PasswordPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const saved = param((await searchParams)["saved"]) === "1";
  return (
    <>
      <PageHead section="/account" title="Change Password" />
      {saved && <Alert kind="ok">Password changed.</Alert>}
      <ActionForm action={changePasswordAction} className="card" id="password-form">
        <div style={{ maxWidth: 420 }}>
          <div className="field">
            <label htmlFor="c">Current password</label>
            <input id="c" type="password" name="current" autoComplete="current-password" required />
          </div>
          <div className="field">
            <label htmlFor="p">New password</label>
            <input id="p" type="password" name="password" autoComplete="new-password" minLength={6} required />
          </div>
          <div className="field">
            <label htmlFor="p2">Repeat new password</label>
            <input id="p2" type="password" name="confirm" autoComplete="new-password" minLength={6} required />
          </div>
        </div>
        <div className="btn-row form-actions">
          <SubmitButton icon="lock">Change password</SubmitButton>
        </div>
      </ActionForm>
    </>
  );
}
