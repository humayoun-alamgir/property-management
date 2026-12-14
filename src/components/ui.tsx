import type { ReactNode } from "react";
import { ICON_PATHS, type IconName, sectionOf, type Tone } from "@/lib/icons";

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg
      className={`ico ${className}`.trim()}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // Static, hard-coded path data from ICON_PATHS (never user input).
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}

export function Chip({ icon, tone, size }: { icon: IconName; tone: Tone; size?: "sm" | "lg" }) {
  return (
    <span className={`ico-chip tone-${tone}${size ? ` ${size}` : ""}`}>
      <Icon name={icon} />
    </span>
  );
}

/** Page header: section icon chip, title, optional subtitle and action buttons. */
export function PageHead({ section, title, subtitle, children }: { section: string; title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  const s = sectionOf(section);
  return (
    <div className="page-head">
      <div>
        <h1 className="title">
          <Chip icon={s.icon} tone={s.tone} />
          <span>{title}</span>
        </h1>
        {subtitle ? <div className="muted">{subtitle}</div> : null}
      </div>
      {children ? <div className="btn-row">{children}</div> : null}
    </div>
  );
}

type AlertKind = "error" | "ok" | "warn" | "info";
const ALERT_ICON: Record<AlertKind, IconName> = { error: "alert", ok: "check", warn: "info", info: "info" };

export function Alert({ kind, children, small, className = "" }: { kind: AlertKind; children: ReactNode; small?: boolean; className?: string }) {
  return (
    <div className={`alert ${kind}${small ? " small" : ""} ${className}`.trim()} role={kind === "error" ? "alert" : undefined}>
      <Icon name={ALERT_ICON[kind]} />
      <span>{children}</span>
    </div>
  );
}

/** Success messages driven by ?saved=1 / ?deleted=1 / ?created=1 after a redirect. */
export function Flash({ params }: { params: Record<string, string | string[] | undefined> }) {
  if (params["saved"] === "1") return <Alert kind="ok">Saved.</Alert>;
  if (params["deleted"] === "1") return <Alert kind="ok">Deleted.</Alert>;
  if (params["created"] === "1") return <Alert kind="ok" className="no-print">Saved successfully.</Alert>;
  return null;
}

export function Empty({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} className="ico-xl" />
      <p>{children}</p>
    </div>
  );
}

export function CardHead({ icon, tone, children }: { icon: IconName; tone: Tone; children: ReactNode }) {
  return (
    <div className="card-head">
      <Chip icon={icon} tone={tone} size="sm" />
      <h3>{children}</h3>
    </div>
  );
}

export function NotFoundCard({ message }: { message: string }) {
  return (
    <div className="card error-card">
      <Chip icon="alert" tone="red" size="lg" />
      <h1>Not found</h1>
      <p className="muted">{message}</p>
      <div className="btn-row">
        <a className="btn" href="/">
          <Icon name="dashboard" />
          Dashboard
        </a>
      </div>
    </div>
  );
}
