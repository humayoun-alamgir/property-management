import { Router } from "express";
import { getDb } from "../db.ts";
import { can, requirePerm } from "../lib/auth.ts";
import { isIsoDate, todayIso } from "../lib/format.ts";
import { arr, body, FormError, idParam, moneyField, queryStr, str } from "../lib/http.ts";
import { getVoucher, LedgerError, postVoucher, voidVoucher, VOUCHER_LABEL, type LineInput, type VoucherType } from "../services/ledger.ts";
import { tenantOptions } from "./bills.ts";

const TYPES: VoucherType[] = ["BILL", "COLLECTION", "JOURNAL", "OPENING"];

function accountList() {
  return getDb()
    .prepare<[], { code: string; name: string; type: string }>("SELECT code, name, type FROM accounts WHERE active = 1 ORDER BY code")
    .all();
}

export function vouchersRouter(): Router {
  const router = Router();

  router.get("/vouchers", requirePerm("reports"), (req, res) => {
    const from = isIsoDate(queryStr(req, "from")) ? queryStr(req, "from") : todayIso().slice(0, 8) + "01";
    const to = isIsoDate(queryStr(req, "to")) ? queryStr(req, "to") : todayIso();
    const typeQ = queryStr(req, "type");
    const type = TYPES.find((t) => t === typeQ) ?? "";
    const q = queryStr(req, "q");
    const rows = getDb()
      .prepare(
        `SELECT v.id, v.voucher_no, v.type, v.date, v.billing_month, v.narration, v.void, t.name AS tenant,
                (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id) AS amount
         FROM vouchers v LEFT JOIN tenants t ON t.id = v.tenant_id
         WHERE v.date BETWEEN @from AND @to
           AND (@type = '' OR v.type = @type)
           AND (@q = '' OR v.voucher_no LIKE @like OR v.narration LIKE @like OR t.name LIKE @like OR v.reference LIKE @like)
         ORDER BY v.date DESC, v.id DESC LIMIT 1000`,
      )
      .all({ from, to, type, q, like: `%${q}%` });
    res.render("vouchers/list", { title: "Vouchers", rows, from, to, type, q, types: TYPES, labels: VOUCHER_LABEL });
  });

  const renderJournal = (values: { date: string; narration: string; tenant: string; reference: string; type: string; lines: Array<{ account: string; dr: string; cr: string; description: string }> }, error?: string, status = 200) => ({
    status,
    locals: { title: "Journal Entry", accounts: accountList(), tenants: tenantOptions(getDb(), false), values, error },
  });

  router.get("/vouchers/new", requirePerm("journal"), (_req, res) => {
    const lines = Array.from({ length: 4 }, () => ({ account: "", dr: "", cr: "", description: "" }));
    const f = renderJournal({ date: todayIso(), narration: "", tenant: "", reference: "", type: "JOURNAL", lines });
    res.status(f.status).render("vouchers/journal", f.locals);
  });

  router.post("/vouchers/new", requirePerm("journal"), (req, res) => {
    const b = body(req);
    const accounts = arr(b["account"]);
    const drs = arr(b["dr"]);
    const crs = arr(b["cr"]);
    const descs = arr(b["description"]);
    const values = {
      date: str(b["date"]),
      narration: str(b["narration"]),
      tenant: str(b["tenant"]),
      reference: str(b["reference"]),
      type: str(b["type"]) === "OPENING" ? "OPENING" : "JOURNAL",
      lines: accounts.map((account, i) => ({ account, dr: drs[i] ?? "", cr: crs[i] ?? "", description: descs[i] ?? "" })),
    };
    try {
      if (!isIsoDate(values.date)) throw new FormError("Enter a valid date.");
      if (!values.narration) throw new FormError("Enter a narration.");
      const tenantId = values.tenant ? idParam(values.tenant) : null;
      if (values.tenant && !tenantId) throw new FormError("Invalid tenant.");
      const lines: LineInput[] = values.lines
        .filter((l) => l.account !== "" || l.dr !== "" || l.cr !== "")
        .map((l, i) => {
          if (!l.account) throw new FormError(`Line ${i + 1}: choose an account.`);
          return { account: l.account, dr: moneyField(l.dr, `Line ${i + 1} debit`), cr: moneyField(l.cr, `Line ${i + 1} credit`), description: l.description || values.narration };
        });
      const { id } = postVoucher(
        getDb(),
        { type: values.type as VoucherType, date: values.date, tenantId, narration: values.narration, reference: values.reference, createdBy: req.user!.id },
        lines,
      );
      res.redirect(`/vouchers/${id}?created=1`);
    } catch (err) {
      if (!(err instanceof FormError || err instanceof LedgerError)) throw err;
      while (values.lines.length < 4) values.lines.push({ account: "", dr: "", cr: "", description: "" });
      const f = renderJournal(values, err.message, 422);
      res.status(f.status).render("vouchers/journal", f.locals);
    }
  });

  router.get("/vouchers/:id", requirePerm("reports"), (req, res) => {
    const id = idParam(req.params["id"]);
    const db = getDb();
    const v = id ? getVoucher(db, id) : null;
    if (!v) return res.status(404).render("error", { title: "Not found", message: "Voucher not found." });
    const tenant = v.voucher.tenant_id ? db.prepare("SELECT id, code, name FROM tenants WHERE id = ?").get(v.voucher.tenant_id) : null;
    const names = new Map(accountList().map((a) => [a.code.toUpperCase(), a.name]));
    const creator = v.voucher.created_by ? db.prepare<[number], { username: string }>("SELECT username FROM users WHERE id = ?").get(v.voucher.created_by) : undefined;
    res.render("vouchers/view", {
      title: `${VOUCHER_LABEL[v.voucher.type]} ${v.voucher.voucher_no}`,
      ...v,
      tenant,
      names,
      creator: creator?.username ?? "",
      label: VOUCHER_LABEL[v.voucher.type],
      created: req.query["created"] === "1",
      canVoid: can(req.user, "bill_edit") && !v.voucher.void,
    });
  });

  router.post("/vouchers/:id/void", requirePerm("bill_edit"), (req, res) => {
    const id = idParam(req.params["id"]);
    const reason = str(body(req)["reason"]);
    if (!id) return res.status(404).render("error", { title: "Not found", message: "Voucher not found." });
    if (!reason) return res.status(422).render("error", { title: "Reason required", message: "Enter a reason for voiding the voucher." });
    try {
      voidVoucher(getDb(), id, req.user!.id, reason);
    } catch (err) {
      if (err instanceof LedgerError) return res.status(409).render("error", { title: "Cannot void", message: err.message });
      throw err;
    }
    res.redirect(`/vouchers/${id}`);
  });

  return router;
}
