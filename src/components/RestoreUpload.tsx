"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, CardHead, Icon } from "./ui";

/** Step 1 of a restore: sends the chosen file to /api/restore, then shows the checked summary. */
export function RestoreUpload() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        const input = e.currentTarget.elements.namedItem("backup");
        const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
        if (!file) return setError("Choose a backup file to upload.");
        setBusy(true);
        setError("");
        try {
          const res = await fetch("/api/restore", {
            method: "POST",
            body: file,
            headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name) },
          });
          const data = (await res.json()) as { token?: string; error?: string };
          if (data.token) router.push(`/settings/restore?token=${data.token}`);
          else setError(data.error ?? "The upload failed. Try again.");
        } catch {
          setError("The upload failed. Check the connection and try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <CardHead icon="download" tone="blue">Step 1 — Upload a backup</CardHead>
      {error && <Alert kind="error">{error}</Alert>}
      <p className="muted small">
        Choose a <strong>.db</strong> file made with <em>Download backup</em>. Nothing changes yet: the file is checked first and you will see what it contains before confirming.
      </p>
      <div className="field">
        <label htmlFor="backup">Backup file</label>
        <input id="backup" type="file" name="backup" accept=".db,.sqlite,.sqlite3,application/octet-stream" required />
      </div>
      <div className="btn-row form-actions">
        <button className="btn" type="submit" disabled={busy}>
          <Icon name="search" />
          {busy ? "Checking…" : "Check backup"}
        </button>
      </div>
    </form>
  );
}
