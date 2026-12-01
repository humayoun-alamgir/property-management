import { Router, type Request, type Response } from "express";
import { getDb, SYSTEM_ACCOUNTS, type DB } from "../db.ts";
import { requirePerm, type Permission } from "../lib/auth.ts";
import { isIsoDate, money, moneyInput, parseMoney, pct, dateLabel } from "../lib/format.ts";

type FieldType = "text" | "textarea" | "email" | "money" | "percent" | "int" | "date" | "select" | "checkbox";

interface Option {
  value: string;
  label: string;
}

interface Field {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** Can only be set when creating (e.g. primary-key codes). */
  immutable?: boolean;
  /** Show as a column on the list page. */
  list?: boolean;
  help?: string;
  section?: string;
  options?: (db: DB) => Option[];
}

interface Resource {
  key: string;
  title: string;
  singular: string;
  table: string;
  pk: string;
  pkIsText?: boolean;
  perm: Permission;
  orderBy: string;
  search: string[];
  fields: Field[];
  /** Extra links on each list row. */
  rowLinks?: (row: Record<string, unknown>) => Array<{ href: string; label: string }>;
}

const opts = (sql: string) => (db: DB) => db.prepare<[], Option>(sql).all();
const fixed = (...values: string[]) => () => values.map((v) => ({ value: v, label: v }));
const ownerOptions = opts("SELECT CAST(id AS TEXT) AS value, name AS label FROM owners ORDER BY name");
const locationOptions = opts("SELECT CAST(id AS TEXT) AS value, name AS label FROM locations ORDER BY name");

export const RESOURCES: Resource[] = [
  {
    key: "tenants",
    title: "Tenants",
    singular: "Tenant",
    table: "tenants",
    pk: "id",
    perm: "tenants",
    orderBy: "active DESC, name",
    search: ["code", "name", "mobile", "nid_no"],
    rowLinks: (r) => [
      { href: `/reports/tenant-ledger?tenant=${String(r["id"])}`, label: "Ledger" },
      { href: `/bills/new?tenant=${String(r["id"])}`, label: "Bill" },
      { href: `/collections/new?tenant=${String(r["id"])}`, label: "Collect" },
    ],
    fields: [
      { section: "Identity", name: "code", label: "Tenant code", type: "text", required: true, list: true, help: "Short unique code, e.g. ABU" },
      { name: "name", label: "Tenant name", type: "text", required: true, list: true },
      { name: "mobile", label: "Mobile", type: "text", list: true },
      { name: "email", label: "Email", type: "email" },
      { name: "nid_no", label: "NID / Smart card no", type: "text" },
      { name: "occupation", label: "Occupation", type: "text" },
      { name: "office_address", label: "Office address", type: "text" },
      { name: "permanent_address", label: "Permanent address", type: "textarea" },
      { name: "contact_person", label: "Contact person", type: "text" },
      { name: "emergency_name", label: "Emergency contact name", type: "text" },
      { name: "emergency_relation", label: "Emergency contact relation", type: "text" },
      { name: "emergency_mobile", label: "Emergency contact mobile", type: "text" },
      {
        section: "Tenancy",
        name: "property_id",
        label: "Property",
        type: "select",
        list: true,
        options: opts("SELECT CAST(id AS TEXT) AS value, code || ' — ' || name AS label FROM properties ORDER BY code"),
      },
      { name: "billing_type", label: "Billing type", type: "select", required: true, options: fixed("Residential", "Commercial") },
      { name: "agreement_date", label: "Agreement date", type: "date" },
      { name: "effective_date", label: "Effective date", type: "date" },
      { name: "end_date", label: "End of agreement", type: "date", list: true },
      { name: "active", label: "Active tenant", type: "checkbox", list: true },
      { section: "Charges", name: "monthly_rent", label: "Monthly rent", type: "money", list: true },
      { name: "service_charge", label: "Service charge", type: "money" },
      { name: "security_deposit", label: "Security deposit (agreed)", type: "money" },
      { name: "advance_received", label: "Advance (agreed)", type: "money" },
      { name: "adjust_advance", label: "Adjust advance with monthly bill", type: "checkbox" },
      { name: "monthly_advance_adjust", label: "Monthly amount adjusted from advance", type: "money" },
      {
        name: "gas_category_id",
        label: "Gas bill category",
        type: "select",
        options: opts("SELECT CAST(id AS TEXT) AS value, name || ' (' || (rate / 100) || ')' AS label FROM gas_categories ORDER BY name"),
      },
      { section: "Utilities", name: "elec_meters", label: "No. of electricity meters", type: "int", help: "1 or 2" },
      { name: "elec_rate", label: "Electricity rate / unit", type: "money", help: "Blank = use the location rate" },
      { name: "elec_rate_2", label: "2nd meter rate / unit", type: "money" },
      { name: "water_rate", label: "Water rate / unit", type: "money", help: "Blank = use the location rate" },
      { name: "sewerage_fixed", label: "Fixed water / sewerage bill", type: "money" },
      { name: "commission_based", label: "Commission based", type: "checkbox" },
      { name: "notes", label: "Notes", type: "textarea" },
    ],
  },
  {
    key: "properties",
    title: "Properties",
    singular: "Property",
    table: "properties",
    pk: "id",
    perm: "tenants",
    orderBy: "code",
    search: ["code", "name", "address"],
    fields: [
      { name: "code", label: "Property code", type: "text", required: true, list: true },
      { name: "name", label: "Property name", type: "text", required: true, list: true },
      { name: "type", label: "Type", type: "select", required: true, list: true, options: fixed("RESIDENCE", "COMMERCIAL", "SHOP", "OFFICE", "GARAGE", "OTHER") },
      { name: "location_id", label: "Location", type: "select", list: true, options: locationOptions },
      { name: "owner_id", label: "Owner", type: "select", list: true, options: ownerOptions },
      { name: "sub_address", label: "Unit / sub address", type: "text" },
      { name: "address", label: "Full address", type: "textarea" },
      { name: "monthly_rent", label: "Standard monthly rent", type: "money", list: true },
      { name: "service_charge", label: "Standard service charge", type: "money" },
      { name: "security_deposit", label: "Standard security deposit", type: "money" },
      { name: "contact_mobile", label: "Contact mobile", type: "text" },
      { name: "active", label: "Active", type: "checkbox", list: true },
      { name: "notes", label: "Notes", type: "textarea" },
    ],
  },
  {
    key: "owners",
    title: "Property Owners",
    singular: "Owner",
    table: "owners",
    pk: "id",
    perm: "masters",
    orderBy: "name",
    search: ["name", "mobile", "email"],
    fields: [
      { name: "name", label: "Owner name", type: "text", required: true, list: true },
      { name: "address", label: "Address", type: "textarea" },
      { name: "mobile", label: "Mobile", type: "text", list: true },
      { name: "email", label: "Email", type: "email" },
      { name: "agreement_date", label: "Agreement date", type: "date" },
      { name: "effective_date", label: "Effective date", type: "date" },
      { name: "end_date", label: "End of agreement", type: "date" },
      { section: "Management commission", name: "comm_rent_pct", label: "Commission on rent (%)", type: "percent", list: true },
      { name: "comm_service_pct", label: "Commission on service charge (%)", type: "percent", list: true },
      { name: "comm_gas", label: "Fee per gas bill payment", type: "money" },
      { name: "comm_water", label: "Fee per water bill payment", type: "money" },
      { name: "comm_electricity", label: "Fee per electricity bill payment", type: "money" },
      { name: "comm_tax", label: "Fee per tax payment", type: "money" },
      { name: "comm_repair", label: "Fee per repair", type: "money" },
      { name: "notes", label: "Notes", type: "textarea" },
    ],
  },
  {
    key: "locations",
    title: "Property Locations",
    singular: "Location",
    table: "locations",
    pk: "id",
    perm: "masters",
    orderBy: "name",
    search: ["name"],
    fields: [
      { name: "name", label: "Location", type: "text", required: true, list: true },
      { name: "owner_id", label: "Owner", type: "select", list: true, options: ownerOptions },
      { name: "bill_header_name", label: "Bill header (collector name)", type: "text" },
      { name: "bill_header_authorization", label: "Bill header (authorization line)", type: "text" },
      { section: "Utility rates per unit", name: "elec_rate_residential", label: "Electricity — residential", type: "money", list: true },
      { name: "elec_rate_commercial", label: "Electricity — commercial", type: "money", list: true },
      { name: "water_rate_residential", label: "Water — residential", type: "money" },
      { name: "water_rate_commercial", label: "Water — commercial", type: "money" },
    ],
  },
  {
    key: "accounts",
    title: "Chart of Accounts",
    singular: "Account",
    table: "accounts",
    pk: "code",
    pkIsText: true,
    perm: "masters",
    orderBy: "statement, type, code",
    search: ["code", "name"],
    fields: [
      { name: "code", label: "Account code", type: "text", required: true, immutable: true, list: true },
      { name: "name", label: "Account name", type: "text", required: true, list: true },
      { name: "statement", label: "Statement", type: "select", required: true, list: true, options: fixed("Balance Sheet", "Income Statement") },
      { name: "type", label: "Type", type: "select", required: true, list: true, options: fixed("Asset", "Liabilities", "Equity", "Income", "Expenses") },
      { name: "category", label: "Category", type: "select", required: true, list: true, options: fixed("Others", "BILL"), help: "BILL = can be charged on a tenant bill" },
      { name: "invoice_name", label: "Name on invoice", type: "text" },
      { name: "billing_serial", label: "Order on invoice", type: "int" },
      { name: "report_serial", label: "Order on reports", type: "int" },
      { name: "active", label: "Active", type: "checkbox", list: true },
    ],
  },
  {
    key: "gas-categories",
    title: "Gas Bill Rates",
    singular: "Gas category",
    table: "gas_categories",
    pk: "id",
    perm: "masters",
    orderBy: "name",
    search: ["name"],
    fields: [
      { name: "name", label: "Category", type: "text", required: true, list: true },
      { name: "rate", label: "Monthly rate", type: "money", list: true },
    ],
  },
  {
    key: "employees",
    title: "Employees",
    singular: "Employee",
    table: "employees",
    pk: "id",
    perm: "employees",
    orderBy: "name",
    search: ["code", "name", "mobile"],
    fields: [
      { name: "code", label: "Employee code", type: "text", required: true, list: true },
      { name: "name", label: "Name", type: "text", required: true, list: true },
      { name: "designation", label: "Designation", type: "text", list: true },
      { name: "department", label: "Department", type: "text", list: true },
      { name: "joining_date", label: "Joining date", type: "date" },
      { name: "salary", label: "Salary", type: "money", list: true },
      { name: "bonus", label: "Bonus", type: "money" },
      { name: "mobile", label: "Mobile", type: "text", list: true },
      { name: "nid", label: "NID", type: "text" },
      { name: "present_address", label: "Present address", type: "textarea" },
      { name: "permanent_address", label: "Permanent address", type: "textarea" },
      { name: "emergency_contact", label: "Emergency contact", type: "text" },
    ],
  },
];

type Row = Record<string, unknown>;
type Value = string | number | null;

/** Converts a stored value to the string shown in an <input>. */
function toInput(f: Field, v: unknown): string {
  if (v === null || v === undefined) return "";
  switch (f.type) {
    case "money":
      return moneyInput(Number(v), true);
    case "percent":
      return Number(v) ? pct(Number(v)) : "";
    default:
      return String(v);
  }
}

/** Converts a stored value to list-page display text. */
function toDisplay(f: Field, v: unknown, optionMap: Map<string, string> | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  switch (f.type) {
    case "money":
      return money(Number(v));
    case "percent":
      return `${pct(Number(v))}%`;
    case "checkbox":
      return Number(v) ? "Yes" : "No";
    case "date":
      return dateLabel(String(v));
    case "select":
      return optionMap?.get(String(v)) ?? String(v);
    default:
      return String(v);
  }
}

function parseBody(db: DB, res: Resource, body: Record<string, unknown>, creating: boolean) {
  const values: Record<string, Value> = {};
  const errors: Record<string, string> = {};
  for (const f of res.fields) {
    if (f.immutable && !creating) continue;
    const raw = body[f.name];
    const s = typeof raw === "string" ? raw.trim() : "";
    if (f.type === "checkbox") {
      values[f.name] = raw === undefined ? 0 : 1;
      continue;
    }
    if (f.required && s === "") {
      errors[f.name] = "Required";
      continue;
    }
    switch (f.type) {
      case "money": {
        const m = s === "" ? 0 : parseMoney(s);
        if (m === null || m < 0) errors[f.name] = "Enter a valid amount";
        else values[f.name] = m;
        break;
      }
      case "percent": {
        const n = s === "" ? 0 : Number(s);
        if (!Number.isFinite(n) || n < 0 || n > 100) errors[f.name] = "Enter 0–100";
        else values[f.name] = n / 100;
        break;
      }
      case "int": {
        const n = s === "" ? 0 : Number(s);
        if (!Number.isInteger(n)) errors[f.name] = "Enter a whole number";
        else values[f.name] = n;
        break;
      }
      case "date":
        if (s !== "" && !isIsoDate(s)) errors[f.name] = "Invalid date";
        else values[f.name] = s || null;
        break;
      case "email":
        if (s !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) errors[f.name] = "Invalid email";
        else values[f.name] = s;
        break;
      case "select": {
        if (s === "") {
          values[f.name] = null;
          break;
        }
        const allowed = f.options?.(db).some((o) => o.value === s);
        if (!allowed) errors[f.name] = "Choose a valid option";
        else values[f.name] = /_id$/.test(f.name) ? Number(s) : s;
        break;
      }
      default:
        values[f.name] = s;
    }
  }
  if (res.key === "tenants" && typeof values["elec_meters"] === "number" && ![1, 2].includes(values["elec_meters"])) {
    errors["elec_meters"] = "Must be 1 or 2";
  }
  return { values, errors };
}

function friendlyDbError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("UNIQUE")) return "A record with this code / name already exists.";
  if (msg.includes("FOREIGN KEY")) return "This record is in use by other records (tenants, vouchers, …) and cannot be deleted.";
  return msg;
}

function renderForm(req: Request, res: Response, r: Resource, row: Row | null, input: Record<string, string>, errors: Record<string, string>, status = 200) {
  const db = getDb();
  const fields = r.fields.map((f) => ({ ...f, optionList: f.options?.(db) ?? [] }));
  res.status(status).render("masters/form", { title: row ? `Edit ${r.singular}` : `New ${r.singular}`, r, fields, row, input, errors });
}

function rowToInput(r: Resource, row: Row | null): Record<string, string> {
  const input: Record<string, string> = {};
  for (const f of r.fields) {
    if (row) input[f.name] = toInput(f, row[f.name]);
    else input[f.name] = f.type === "checkbox" && f.name === "active" ? "1" : "";
  }
  if (!row && r.key === "tenants") {
    input["billing_type"] = "Residential";
    input["elec_meters"] = "1";
  }
  if (!row && r.key === "accounts") input["category"] = "Others";
  return input;
}

export function mastersRouter(): Router {
  const router = Router();

  for (const r of RESOURCES) {
    const base = `/${r.key}`;
    const guard = requirePerm(r.perm);
    const findRow = (id: string): Row | undefined =>
      getDb().prepare<[string | number], Row>(`SELECT * FROM ${r.table} WHERE ${r.pk} = ?`).get(r.pkIsText ? id : Number(id));

    router.get(base, guard, (req, res) => {
      const db = getDb();
      const q = typeof req.query["q"] === "string" ? req.query["q"].trim() : "";
      const where = q ? `WHERE ${r.search.map((c) => `${c} LIKE @q`).join(" OR ")}` : "";
      const rows = db.prepare<{ q: string }, Row>(`SELECT * FROM ${r.table} ${where} ORDER BY ${r.orderBy}`).all({ q: `%${q}%` });
      const cols = r.fields.filter((f) => f.list);
      const optionMaps = new Map(cols.filter((f) => f.options).map((f) => [f.name, new Map(f.options!(db).map((o) => [o.value, o.label]))]));
      const table = rows.map((row) => ({
        id: String(row[r.pk]),
        cells: cols.map((f) => toDisplay(f, row[f.name], optionMaps.get(f.name))),
        links: r.rowLinks?.(row) ?? [],
      }));
      res.render("masters/list", { title: r.title, r, cols, table, q });
    });

    router.get(`${base}/new`, guard, (req, res) => renderForm(req, res, r, null, rowToInput(r, null), {}));

    router.post(`${base}/new`, guard, (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { values, errors } = parseBody(getDb(), r, body, true);
      const input = Object.fromEntries(r.fields.map((f) => [f.name, typeof body[f.name] === "string" ? String(body[f.name]) : body[f.name] ? "1" : ""]));
      if (Object.keys(errors).length) return renderForm(req, res, r, null, input, errors, 422);
      try {
        const cols = Object.keys(values);
        getDb()
          .prepare(`INSERT INTO ${r.table} (${cols.join(",")}) VALUES (${cols.map((c) => `@${c}`).join(",")})`)
          .run(values);
        res.redirect(`${base}?saved=1`);
      } catch (err) {
        renderForm(req, res, r, null, input, { _form: friendlyDbError(err) }, 422);
      }
    });

    router.get(`${base}/:id`, guard, (req, res) => {
      const row = findRow(String(req.params["id"]));
      if (!row) return res.status(404).render("error", { title: "Not found", message: `${r.singular} not found.` });
      renderForm(req, res, r, row, rowToInput(r, row), {});
    });

    router.post(`${base}/:id`, guard, (req, res) => {
      const id = String(req.params["id"]);
      const row = findRow(id);
      if (!row) return res.status(404).render("error", { title: "Not found", message: `${r.singular} not found.` });
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { values, errors } = parseBody(getDb(), r, body, false);
      const input = Object.fromEntries(
        r.fields.map((f) => [f.name, f.immutable ? toInput(f, row[f.name]) : typeof body[f.name] === "string" ? String(body[f.name]) : body[f.name] ? "1" : ""]),
      );
      if (Object.keys(errors).length) return renderForm(req, res, r, row, input, errors, 422);
      try {
        const sets = Object.keys(values).map((c) => `${c} = @${c}`);
        getDb()
          .prepare(`UPDATE ${r.table} SET ${sets.join(", ")} WHERE ${r.pk} = @__pk`)
          .run({ ...values, __pk: r.pkIsText ? id : Number(id) });
        res.redirect(`${base}?saved=1`);
      } catch (err) {
        renderForm(req, res, r, row, input, { _form: friendlyDbError(err) }, 422);
      }
    });

    router.post(`${base}/:id/delete`, guard, (req, res) => {
      const id = String(req.params["id"]);
      const row = findRow(id);
      if (!row) return res.status(404).render("error", { title: "Not found", message: `${r.singular} not found.` });
      if (r.key === "accounts" && SYSTEM_ACCOUNTS.some((a) => a.code.toUpperCase() === id.toUpperCase())) {
        return renderForm(req, res, r, row, rowToInput(r, row), { _form: "This is a system account used by billing and collections; it cannot be deleted." }, 409);
      }
      try {
        getDb().prepare(`DELETE FROM ${r.table} WHERE ${r.pk} = ?`).run(r.pkIsText ? id : Number(id));
        res.redirect(`${base}?deleted=1`);
      } catch (err) {
        renderForm(req, res, r, row, rowToInput(r, row), { _form: friendlyDbError(err) }, 409);
      }
    });
  }

  return router;
}
