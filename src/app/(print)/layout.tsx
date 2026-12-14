import Link from "next/link";
import type { ReactNode } from "react";
import { BackLink, PrintButton } from "@/components/client";
import { Icon } from "@/components/ui";
import { requireUser } from "@/server/auth";

export default async function PrintLayout({ children }: { children: ReactNode }) {
  await requireUser();
  return (
    <>
      <div className="print-toolbar no-print">
        <PrintButton className="btn" />
        <BackLink href="/" className="btn secondary">
          <Icon name="back" />
          Back
        </BackLink>
        <Link className="btn secondary" href="/">
          Dashboard
        </Link>
      </div>
      {children}
    </>
  );
}
