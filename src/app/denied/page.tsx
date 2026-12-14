import type { Metadata } from "next";
import { Chip, Icon } from "@/components/ui";
import { isPermission, PERMISSIONS, requireUser } from "@/server/auth";
import { param, type SearchParams } from "@/server/form";

export const metadata: Metadata = { title: "Not allowed" };

export default async function DeniedPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const need = param((await searchParams)["need"]);
  const message = isPermission(need) ? `You need the “${PERMISSIONS[need]}” permission.` : "Administrator access required.";
  return (
    <main>
      <div className="card error-card">
        <Chip icon="lock" tone="red" size="lg" />
        <h1>Not allowed</h1>
        <p className="muted">{message} Ask an administrator to give you access.</p>
        <div className="btn-row">
          <a className="btn" href="/">
            <Icon name="dashboard" />
            Dashboard
          </a>
        </div>
      </div>
    </main>
  );
}
