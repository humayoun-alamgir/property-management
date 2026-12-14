"use client";

import { useState } from "react";
import { Icon } from "./ui";

const toNum = (v: string) => {
  const n = parseFloat(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Line {
  key: number;
  dr: string;
  cr: string;
}

/** Debit/credit lines of a journal voucher, with "add line" and a live balance check. */
export function JournalLines({ accounts }: { accounts: Array<{ code: string; name: string }> }) {
  const [lines, setLines] = useState<Line[]>(() => [0, 1, 2, 3].map((key) => ({ key, dr: "", cr: "" })));
  const dr = lines.reduce((s, l) => s + toNum(l.dr), 0);
  const cr = lines.reduce((s, l) => s + toNum(l.cr), 0);
  const balanced = Math.abs(dr - cr) < 0.005;
  const update = (key: number, field: "dr" | "cr", value: string) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [field]: value } : l)));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th style={{ minWidth: 240 }}>Account</th>
            <th>Line description</th>
            <th className="num">Debit</th>
            <th className="num">Credit</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key}>
              <td>
                <select name="account" aria-label="Account" defaultValue="">
                  <option value="">—</option>
                  {accounts.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <input name="description" aria-label="Description" />
              </td>
              <td>
                <input className="money" name="dr" inputMode="decimal" aria-label="Debit" value={l.dr} onChange={(e) => update(l.key, "dr", e.target.value)} />
              </td>
              <td>
                <input className="money" name="cr" inputMode="decimal" aria-label="Credit" value={l.cr} onChange={(e) => update(l.key, "cr", e.target.value)} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>
              <button type="button" className="btn secondary small" onClick={() => setLines((ls) => [...ls, { key: (ls.at(-1)?.key ?? 0) + 1, dr: "", cr: "" }])}>
                <Icon name="plus" />
                Add line
              </button>
            </td>
            <td className="right">
              <span className={balanced ? "badge" : "badge void"}>{balanced ? "Balanced" : `Difference: ${fmt(dr - cr)}`}</span>
            </td>
            <td className="num">{fmt(dr)}</td>
            <td className="num">{fmt(cr)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
