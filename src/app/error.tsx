"use client";

import { Chip, Icon } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main>
      <div className="card error-card">
        <Chip icon="alert" tone="red" size="lg" />
        <h1>Something went wrong</h1>
        <p className="muted">An unexpected error occurred. The details were written to the server log{error.digest ? ` (reference ${error.digest})` : ""}.</p>
        <div className="btn-row">
          <button type="button" className="btn secondary" onClick={reset}>
            Try again
          </button>
          <a className="btn" href="/">
            <Icon name="dashboard" />
            Dashboard
          </a>
        </div>
      </div>
    </main>
  );
}
