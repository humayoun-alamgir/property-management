import { Router, type Request, type Response } from "express";
import { getDb, type DB } from "../db.ts";
import { requirePerm } from "../lib/auth.ts";
import { currentMonth, isIsoDate, isMonth, todayIso } from "../lib/format.ts";
import { arr, body, FormError, idParam, intField, moneyField, queryStr, str } from "../lib/http.ts";
import { buildBillDraft, saveBill, type BillDraft, type BillForm } from "../services/billing.ts";
import { LedgerError } from "../services/ledger.ts";
import { buildInvoice } from "../services/documents.ts";

export interface TenantOption {
  id: number;
  code: string;
  name: string;
  property: string | null;
}

export function tenantOptions(db: DB, activeOnly = true): TenantOption[] {
  return db
    .prepare<[], TenantOption>(
      `SELECT t.id, t.code, t.name, p.code AS property
       FROM tenants t LEFT JOIN properties p ON p.id = t.property_id
       ${activeOnly ? "WHERE t.active = 1" : ""}
       ORDER BY t.name`,
    )
    .all();
}

function billAccounts(db: DB) {
  return db
    .prepare<[], { code: string; name: string }>(
      `SELECT code, name FROM accounts
       WHERE active = 1 AND (category = 'BILL' OR code = 'ERFT') AND code NOT IN ('REN','SER','GAS','WAT','ELE','VAT')
       ORDER BY billing_serial, name`,
    )
    .all();
}

function parseBillForm(req: Request): BillForm {
  const b = body(req);
  const tenantId = idParam(b["tenant"]);
  if (!tenantId) throw new FormError("Choose a tenant.");
  const month = str(b["month"]);
  if (!isMonth(month)) throw new FormError("Choose a billing month.");
  const date = str(b["date"]);
  if (!isIsoDate(date)) throw new FormError("Enter a valid bill date.");
  const elec = [1, 2]
    .filter((m) => str(b[`elec_curr_${m}`]) !== "" || str(b[`elec_prev_${m}`]) !== "")
    .map((m) => ({
      meter: m,
      prev: intField(b[`elec_prev_${m}`], `Meter ${m} previous reading`),
      curr: intField(b[`elec_curr_${m}`], `Meter ${m} current reading`),
      rate: moneyField(b[`elec_rate_${m}`], `Meter ${m} rate`),
    }));
  const accounts = arr(b["extra_account"]);
  const amounts = arr(b["extra_amount"]);
  const descs = arr(b["extra_desc"]);
  const extras = accounts
    .map((account, i) => ({ account, amount: moneyField(amounts[i], "Other charge"), description: descs[i] ?? "" }))
    .filter((x) => x.account !== "" && x.amount > 0);
  return {
    tenantId,
    month,
    date,
    rent: moneyField(b["rent"], "Rent"),
    service: moneyField(b["service"], "Service charge"),
    gas: moneyField(b["gas"], "Gas bill"),
    water: {
      meter: 1,
      prev: intField(b["water_prev"], "Water previous reading"),
      curr: intField(b["water_curr"], "Water current reading"),
      rate: moneyField(b["water_rate"], "Water rate"),
      sewerage: moneyField(b["sewerage"], "Fixed water / sewerage"),
    },
    elec,
    extras,
    vat: moneyField(b["vat"], "VAT"),
    advAdjust: moneyField(b["adv_adjust"], "Advance adjustment"),
    narration: str(b["narration"]),
  };
}

export function billsRouter(): Router {
  const router = Router();

  router.get("/bills", requirePerm("bill_entry"), (req, res) => {
    const db = getDb();
    const month = isMonth(queryStr(req, "month")) ? queryStr(req, "month") : currentMonth();
    const rows = db
      .prepare(
        `SELECT v.id, v.voucher_no, v.date, v.billing_month, v.void, t.code, t.name,
                (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id AND e.account_code = 'AR') AS total,
                (SELECT SUM(cr) FROM entries e WHERE e.voucher_id = v.id AND e.account_code = 'AR') AS adjusted
         FROM vouchers v JOIN tenants t ON t.id = v.tenant_id
         WHERE v.type = 'BILL' AND v.billing_month = ?
         ORDER BY v.void, t.name`,
      )
      .all(month);
    res.render("bills/list", { title: "Bills", month, rows });
  });

  const showForm = (res: Response, draft: BillDraft | null, extra: { error?: string; tenantId?: number | null; month: string; date: string }, status = 200) => {
    const db = getDb();
    res.status(status).render("bills/form", {
      title: "Bill Entry",
      tenants: tenantOptions(db),
      accounts: billAccounts(db),
      draft,
      ...extra,
    });
  };

  router.get("/bills/new", requirePerm("bill_entry"), (req, res) => {
    const db = getDb();
    const tenantId = idParam(req.query["tenant"]);
    const month = isMonth(queryStr(req, "month")) ? queryStr(req, "month") : currentMonth();
    const date = isIsoDate(queryStr(req, "date")) ? queryStr(req, "date") : todayIso();
    if (!tenantId) return showForm(res, null, { tenantId, month, date });
    try {
      showForm(res, buildBillDraft(db, tenantId, month, date), { tenantId, month, date });
    } catch (err) {
      if (err instanceof LedgerError) return showForm(res, null, { error: err.message, tenantId, month, date }, 404);
      throw err;
    }
  });

  router.post("/bills/new", requirePerm("bill_entry"), (req, res) => {
    const db = getDb();
    let form: BillForm | null = null;
    try {
      form = parseBillForm(req);
      const { id } = saveBill(db, form, req.user!.id);
      res.redirect(`/bills/${id}/print?created=1`);
    } catch (err) {
      if (!(err instanceof FormError || err instanceof LedgerError)) throw err;
      const tenantId = idParam(body(req)["tenant"]);
      const month = isMonth(str(body(req)["month"])) ? str(body(req)["month"]) : currentMonth();
      const date = isIsoDate(str(body(req)["date"])) ? str(body(req)["date"]) : todayIso();
      let draft: BillDraft | null = null;
      if (tenantId) {
        try {
          draft = buildBillDraft(db, tenantId, month, date);
          if (form) Object.assign(draft, form, { elec: form.elec.length ? form.elec : draft.elec });
        } catch {
          draft = null;
        }
      }
      showForm(res, draft, { error: err.message, tenantId, month, date }, 422);
    }
  });

  router.get("/bills/print", requirePerm("bill_entry"), (req, res) => {
    const db = getDb();
    const month = isMonth(queryStr(req, "month")) ? queryStr(req, "month") : currentMonth();
    const ids = db
      .prepare<[string], { id: number }>(
        `SELECT v.id FROM vouchers v JOIN tenants t ON t.id = v.tenant_id
         WHERE v.type = 'BILL' AND v.void = 0 AND v.billing_month = ? ORDER BY t.name`,
      )
      .all(month);
    const invoices = ids.map((r) => buildInvoice(db, r.id)).filter((x) => x !== null);
    res.render("bills/invoice", { title: "Print Bills", invoices, copies: queryStr(req, "copies") === "2" ? 2 : 1, layout: "print" });
  });

  router.get("/bills/:id/print", requirePerm("bill_entry"), (req, res) => {
    const id = idParam(req.params["id"]);
    const invoice = id ? buildInvoice(getDb(), id) : null;
    if (!invoice) return res.status(404).render("error", { title: "Not found", message: "Bill not found." });
    res.render("bills/invoice", {
      title: `Bill ${invoice.voucher.voucher_no}`,
      invoices: [invoice],
      copies: queryStr(req, "copies") === "1" ? 1 : 2,
      created: req.query["created"] === "1",
      layout: "print",
    });
  });

  return router;
}
