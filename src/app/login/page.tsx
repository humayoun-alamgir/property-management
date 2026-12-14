import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/client";
import { Alert } from "@/components/ui";
import { currentUser } from "@/server/auth";
import { businessName } from "@/server/business";
import { param, type SearchParams } from "@/server/form";
import { loginAction } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  if (await currentUser()) redirect("/");
  const business = businessName();
  return (
    <div className="login-wrap">
      <div className="card login-card">
        {/* eslint-disable-next-line @next/next/no-img-element -- static logo */}
        <img className="login-logo" src="/logo.png" alt={business} />
        <p className="muted login-sub">Sign in to continue</p>
        {param(sp["restored"]) === "1" && <Alert kind="ok">Backup restored. Sign in with a user from the restored data.</Alert>}
        <ActionForm action={loginAction}>
          <input type="hidden" name="next" value={param(sp["next"]) || "/"} />
          <div className="field">
            <label htmlFor="u">Username</label>
            <input id="u" name="username" autoComplete="username" required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="p">Password</label>
            <input id="p" type="password" name="password" autoComplete="current-password" required />
          </div>
          <SubmitButton className="btn btn-block">Sign in</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
