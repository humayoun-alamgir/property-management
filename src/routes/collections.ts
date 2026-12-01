import { Router } from "express";
import { getDb } from "../db.ts";
import { requirePerm } from "../lib/auth.ts";
import { isIsoDate, todayIso } from "../lib/format.ts";
import { body, FormError, idParam, moneyField, queryStr, str } from "../lib/http.ts";
import { saveCollection, type CollectionForm } from "../services/collections.ts";
import { buildReceipt } from "../services/documents.ts";
import { advanceBalance, LedgerError, receivableByMonth, securityBalance } from "../services/ledger.ts";
import { getTenantContext } from "../services/billing.ts";
import { tenantOptions } from "./bills.ts";

export function collectionsRouter(): Router {
  const router = Router();

  router.get("/collections", requirePerm("collection"), (req, res) => {
    const from = isIsoDate(queryStr(req, "from")) ? queryStr(req, "from") : todayIso().slice(0, 8) + "01";
    const to = isIsoDate(queryStr(req, "to")) ? queryStr(req, "to") : todayIso();
    const rows = getDb()
      .prepare(
        `SELECT v.id, v.voucher_no, v.date, v.payment_method, v.reference, v.void, t.code, t.name,
                (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id) AS amount
         FROM vouchers v JOIN tenants t ON t.id = v.tenant_id
         WHERE v.type = 'COLLECTION' AND v.date BETWEEN ? AND ?
         ORDER BY v.date DESC, v.id DESC`,
      )
      .all(from, to);
    res.render("collections/list", { title: "Collections", rows, from, to });
  });

  const renderForm = (tenantId: number | null, values: Record<string, string>, error: string | undefined, status = 200) => {
    const db = getDb();
    const tenant = tenantId ? getTenantContext(db, tenantId) : undefined;
    const dues = tenant ? receivableByMonth(db, tenant.id) : [];
    return {
      status,
      view: "collections/form",
      locals: {
        title: "Collection Entry",
        tenants: tenantOptions(db),
        tenant,
        dues,
        totalDue: dues.reduce((s, d) => s + d.balance, 0),
        advance: tenant ? advanceBalance(db, tenant.id) : 0,
        security: tenant ? securityBalance(db, tenant.id) : 0,
        values,
        error,
      },
    };
  };

  router.get("/collections/new", requirePerm("collection"), (req, res) => {
    const tenantId = idParam(req.query["tenant"]);
    const f = renderForm(tenantId, { date: todayIso(), method: "CAS" }, undefined);
    if (f.locals.tenant) f.locals.values["against_dues"] = f.locals.totalDue > 0 ? (f.locals.totalDue / 100).toFixed(2) : "";
    res.status(f.status).render(f.view, f.locals);
  });

  router.post("/collections/new", requirePerm("collection"), (req, res) => {
    const b = body(req);
    const tenantId = idParam(b["tenant"]);
    const values = Object.fromEntries(
      ["date", "method", "reference", "against_dues", "advance", "security", "narration"].map((k) => [k, str(b[k])]),
    );
    try {
      if (!tenantId) throw new FormError("Choose a tenant.");
      const date = str(b["date"]);
      if (!isIsoDate(date)) throw new FormError("Enter a valid date.");
      const method = str(b["method"]);
      if (method !== "CAS" && method !== "BAN") throw new FormError("Choose cash or bank.");
      const form: CollectionForm = {
        tenantId,
        date,
        method,
        reference: str(b["reference"]),
        againstDues: moneyField(b["against_dues"], "Amount against dues"),
        advance: moneyField(b["advance"], "Advance"),
        security: moneyField(b["security"], "Security deposit"),
        narration: str(b["narration"]),
      };
      const { id } = saveCollection(getDb(), form, req.user!.id);
      res.redirect(`/collections/${id}/receipt?created=1`);
    } catch (err) {
      if (!(err instanceof FormError || err instanceof LedgerError)) throw err;
      const f = renderForm(tenantId, values, err.message, 422);
      res.status(f.status).render(f.view, f.locals);
    }
  });

  router.get("/collections/:id/receipt", requirePerm("collection"), (req, res) => {
    const id = idParam(req.params["id"]);
    const receipt = id ? buildReceipt(getDb(), id) : null;
    if (!receipt) return res.status(404).render("error", { title: "Not found", message: "Money receipt not found." });
    res.render("collections/receipt", {
      title: `Money Receipt ${receipt.voucher.voucher_no}`,
      receipt,
      created: req.query["created"] === "1",
      layout: "print",
    });
  });

  return router;
}
