/**
 * Imports data from the legacy MS Access database (.accdb) into SQLite.
 *
 *   npm run import-accdb -- "path/to/Property Management.accdb" [--replace]
 *
 * --replace  overwrite an existing database that already has data (a backup copy is made first).
 *
 * Not imported: photos / NID images / attachment fields (OLE & attachment columns),
 * Access-only helper tables (calendar, age categories, derived receivable/payable tables).
 */
import MDBReader from "mdb-reader";
import { copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { DB_PATH, openDb, type DB } from "../src/server/db";
import { hashPassword, type Permission } from "../src/server/auth";
import { monthLabel, parseMoney, parseMonthLabel } from "../src/lib/format";
import { LedgerError, postVoucher, type LineInput, type VoucherType } from "../src/server/services/ledger";

type Row = Record<string, unknown>;

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const replace = args.includes("--replace");
if (!file || !existsSync(file)) {
  console.error('Usage: npm run import-accdb -- "path/to/database.accdb" [--replace]');
  process.exit(1);
}

const reader = new MDBReader(readFileSync(file));
const tableNames = new Set(reader.getTableNames());
function table(name: string): Row[] {
  if (!tableNames.has(name)) {
    console.warn(`  ! table ${name} not found — skipped`);
    return [];
  }
  const t = reader.getTable(name);
  const cols = t.getColumns().filter((c) => c.type !== "ole" && c.type !== "complex").map((c) => c.name);
  return t.getData({ columns: cols }) as Row[];
}

// ---------------------------------------------------------------- value helpers
const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const m = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  return parseMoney(typeof v === "number" ? String(v) : s(v)) ?? 0;
};
const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const d = (v: unknown): string | null => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  return null;
};
const yes = (v: unknown): boolean => v === true || /^(yes|true|1)$/i.test(s(v));

// ---------------------------------------------------------------- target database
if (existsSync(DB_PATH)) {
  const existing = openDb(DB_PATH);
  const count = existing.prepare<[], { n: number }>("SELECT (SELECT COUNT(*) FROM tenants) + (SELECT COUNT(*) FROM vouchers) AS n").get()?.n ?? 0;
  existing.close();
  if (count > 0 && !replace) {
    console.error(`${DB_PATH} already contains data. Re-run with --replace to overwrite it (a backup is made first).`);
    process.exit(1);
  }
  const backup = `${DB_PATH}.before-import-${Date.now()}`;
  copyFileSync(DB_PATH, backup);
  console.log(`Existing database backed up to ${backup}`);
  for (const suffix of ["", "-wal", "-shm"]) rmSync(DB_PATH + suffix, { force: true });
}
const db: DB = openDb(DB_PATH);
const warnings: string[] = [];

const run = db.transaction(() => {
  // -------------------------------------------------------------- settings
  const setting = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  const bp = table("Business_Profile")[0];
  if (bp) {
    setting.run("business_name", s(bp["Business_Name"]));
    setting.run("business_address", s(bp["Address"]));
    setting.run("business_mobile", s(bp["Mobile"]));
    setting.run("business_note", s(bp["OtherNote"]));
    setting.run("business_email", s(bp["eMail_For_highlight"]) || s(bp["eMail_For_Data_Backup"]));
    setting.run("vat_applicable", yes(bp["VAT_Applicable"]) ? "Yes" : "No");
    setting.run("vat_on_rent", String(n(bp["VAT_On_Rent"])));
  }
  const hdr = table("Tbl_Bill_Header_Owner_Collector")[0];
  if (hdr) {
    setting.run("bill_header_name", s(hdr["Bill_Header_Owner_Collector_Name"]));
    setting.run("bill_header_authorization", s(hdr["Bill_Header_Collector_Authorization"]));
  }
  const mr = table("Money_Receipt_Description")[0];
  if (mr) setting.run("receipt_description", s(mr["MR_Description"]));

  // -------------------------------------------------------------- accounts
  const STATEMENTS = new Set(["Balance Sheet", "Income Statement"]);
  const TYPES = new Set(["Asset", "Liabilities", "Equity", "Income", "Expenses"]);
  const insAccount = db.prepare(
    `INSERT INTO accounts (code, name, category, statement, type, billing_serial, invoice_name, report_serial, active)
     VALUES (@code, @name, @category, @statement, @type, @billing_serial, @invoice_name, @report_serial, @active)
     ON CONFLICT(code) DO UPDATE SET name = excluded.name, category = excluded.category, statement = excluded.statement, type = excluded.type,
       billing_serial = excluded.billing_serial, invoice_name = excluded.invoice_name, report_serial = excluded.report_serial, active = excluded.active`,
  );
  let accounts = 0;
  for (const a of table("COA")) {
    const code = s(a["Acc_Code"]);
    if (!code) continue;
    let statement = s(a["BS_IS"]);
    let type = s(a["EXP_INC"]);
    if (!TYPES.has(type)) {
      warnings.push(`Account ${code}: unknown type "${type}", set to Expenses`);
      type = "Expenses";
    }
    if (!STATEMENTS.has(statement)) statement = ["Income", "Expenses"].includes(type) ? "Income Statement" : "Balance Sheet";
    insAccount.run({
      code,
      name: s(a["Acc_Name"]) || code,
      category: s(a["Category"]).toUpperCase() === "BILL" ? "BILL" : "Others",
      statement,
      type,
      billing_serial: Math.trunc(n(a["Billing_Serial"])),
      invoice_name: s(a["Acc_Name_Invoice"]),
      report_serial: Math.trunc(n(a["Reporting_Serial"])),
      active: s(a["Active"]).toLowerCase() === "no" ? 0 : 1,
    });
    accounts++;
  }

  // -------------------------------------------------------------- owners
  const ownerId = new Map<string, number>();
  const insOwner = db.prepare(
    `INSERT INTO owners (name, address, mobile, email, agreement_date, effective_date, end_date, comm_rent_pct, comm_service_pct,
       comm_gas, comm_water, comm_electricity, comm_tax, comm_repair)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const ensureOwner = (name: string): number | null => {
    if (!name) return null;
    const key = name.toLowerCase();
    if (!ownerId.has(key)) ownerId.set(key, Number(insOwner.run(name, "", "", "", null, null, null, 0, 0, 0, 0, 0, 0, 0).lastInsertRowid));
    return ownerId.get(key)!;
  };
  for (const o of table("Tbl_Property_Owner")) {
    const name = s(o["Property_Owner"]);
    if (!name || ownerId.has(name.toLowerCase())) continue;
    const id = insOwner.run(
      name, s(o["Owner_Address"]), s(o["Owner_Mobile"]), s(o["Owner_email"]),
      d(o["Agreement_Date"]), d(o["Effective_Date"]), d(o["End_Of_Agreement"]),
      n(o["Commission_Rate_Rent"]), n(o["Commission_Rate_Service"]),
      m(o["Commission_Gas_Bill_Payment"]), m(o["Commission_Water_Bill_Payment"]), m(o["Commission_Electricity_Bill_Payment"]),
      m(o["Commission_Tax_Payment"]), m(o["Commission_Repair"]),
    ).lastInsertRowid;
    ownerId.set(name.toLowerCase(), Number(id));
  }

  // -------------------------------------------------------------- locations
  const locationId = new Map<string, number>();
  const insLocation = db.prepare(
    `INSERT INTO locations (name, owner_id, bill_header_name, bill_header_authorization, elec_rate_commercial, elec_rate_residential, water_rate_commercial, water_rate_residential)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const ensureLocation = (name: string, owner: string): number | null => {
    if (!name) return null;
    const key = name.toLowerCase();
    if (!locationId.has(key)) locationId.set(key, Number(insLocation.run(name, ensureOwner(owner), "", "", 0, 0, 0, 0).lastInsertRowid));
    return locationId.get(key)!;
  };
  for (const l of table("Tbl_Property_Location")) {
    const name = s(l["Property_Location"]);
    if (!name || locationId.has(name.toLowerCase())) continue;
    const id = insLocation.run(
      name, ensureOwner(s(l["Property_Owner"])), s(l["Bill_Header_Owner_Collector_Name"]), s(l["Bill_Header_Collector_Authorization"]),
      m(l["EBill_Com"]), m(l["EBill_Res"]), m(l["WBill_Com"]), m(l["WBill_Res"]),
    ).lastInsertRowid;
    locationId.set(name.toLowerCase(), Number(id));
  }

  // -------------------------------------------------------------- properties
  const propertyId = new Map<string, number>();
  const insProperty = db.prepare(
    `INSERT INTO properties (code, name, type, location_id, owner_id, sub_address, address, monthly_rent, service_charge, security_deposit, contact_mobile, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  );
  for (const p of table("Property_Details")) {
    const code = s(p["Ppoperty_Code"]);
    if (!code || propertyId.has(code.toLowerCase())) continue;
    const id = insProperty.run(
      code, s(p["Ppoperty_Name"]) || code, s(p["Type"]) || "RESIDENCE",
      ensureLocation(s(p["Rented_Property_Location"]), s(p["Property_Owner"])), ensureOwner(s(p["Property_Owner"])),
      s(p["Property_Sub_Address"]), s(p["Rented_Property_Address"]),
      m(p["Monthly_Rent"]), m(p["Service_Charge"]), m(p["Security_Deposit"]), s(p["Cell_Number"]),
    ).lastInsertRowid;
    propertyId.set(code.toLowerCase(), Number(id));
  }

  // -------------------------------------------------------------- gas categories
  const gasId = new Map<string, number>();
  const insGas = db.prepare("INSERT INTO gas_categories (name, rate) VALUES (?, ?)");
  for (const g of table("Gas_Bill_Category")) {
    const name = s(g["Gas_Bill_Category"]);
    if (!name || gasId.has(name.toLowerCase())) continue;
    gasId.set(name.toLowerCase(), Number(insGas.run(name, m(g["Rate"])).lastInsertRowid));
  }

  // -------------------------------------------------------------- tenants
  const tenantId = new Map<string, number>();
  const insTenant = db.prepare(
    `INSERT INTO tenants (code, name, mobile, email, permanent_address, occupation, office_address, nid_no, contact_person,
       emergency_name, emergency_relation, emergency_mobile, property_id, billing_type, agreement_date, effective_date, end_date,
       monthly_rent, service_charge, security_deposit, advance_received, adjust_advance, monthly_advance_adjust, gas_category_id,
       elec_meters, elec_rate, elec_rate_2, water_rate, sewerage_fixed, commission_based, active)
     VALUES (@code, @name, @mobile, @email, @permanent_address, @occupation, @office_address, @nid_no, @contact_person,
       @emergency_name, @emergency_relation, @emergency_mobile, @property_id, @billing_type, @agreement_date, @effective_date, @end_date,
       @monthly_rent, @service_charge, @security_deposit, @advance_received, @adjust_advance, @monthly_advance_adjust, @gas_category_id,
       @elec_meters, @elec_rate, @elec_rate_2, @water_rate, @sewerage_fixed, @commission_based, @active)`,
  );
  for (const t of table("PARTY_PROFILE")) {
    const code = s(t["Mobile_No"]);
    if (!code) continue;
    if (tenantId.has(code.toLowerCase())) {
      warnings.push(`Duplicate tenant code ${code} — second record skipped`);
      continue;
    }
    const commercial = /commercial/i.test(s(t["Billing_Type"]));
    let propId: number | null = null;
    const propCode = s(t["Property_Code"]);
    if (propCode) {
      propId = propertyId.get(propCode.toLowerCase()) ?? null;
      if (!propId) {
        // Tenant references a property that has no Property_Details row: create it from the tenant's address data.
        propId = Number(
          insProperty.run(
            propCode, s(t["Rented_Property_Address"]) || propCode, s(t["Type"]) || "RESIDENCE",
            ensureLocation(s(t["Rented_Property_Location"]), s(t["Property_Owner"])), ensureOwner(s(t["Property_Owner"])),
            s(t["Property_Sub_Address"]), s(t["Rented_Property_Address"]), m(t["Monthly_Rent"]), m(t["Service_Charge"]), m(t["Security_Deposit"]), "",
          ).lastInsertRowid,
        );
        propertyId.set(propCode.toLowerCase(), propId);
      }
    }
    const meters = Math.trunc(n(t["No_Of_Elec_Meter"]));
    const id = insTenant.run({
      code,
      name: s(t["Party_Name"]) || code,
      mobile: s(t["Cell_Number"]),
      email: s(t["Email"]),
      permanent_address: s(t["Permanent_Address"]),
      occupation: s(t["Occupation"]),
      office_address: s(t["Office_Address"]),
      nid_no: s(t["NID_Smart_Card_No"]),
      contact_person: s(t["Contact_Person"]),
      emergency_name: s(t["Emergency_Contact_Name"]),
      emergency_relation: s(t["Emergency_Contact_Relation"]),
      emergency_mobile: s(t["Emergency_Contact_Mobile"]),
      property_id: propId,
      billing_type: commercial ? "Commercial" : "Residential",
      agreement_date: d(t["Agreement_Date"]),
      effective_date: d(t["Effective_Date"]),
      end_date: d(t["End_Of_Agreement"]),
      monthly_rent: m(t["Monthly_Rent"]),
      service_charge: m(t["Service_Charge"]),
      security_deposit: m(t["Security_Deposit"]),
      advance_received: m(t["Advance_Received"]),
      adjust_advance: yes(t["Adj_With_Monthly_Rent"]) ? 1 : 0,
      monthly_advance_adjust: m(t["Monthly_Tk_Adj_With_Adv"]),
      gas_category_id: gasId.get(s(t["Gas_Bill_Category"]).toLowerCase()) ?? null,
      elec_meters: meters === 2 ? 2 : 1,
      elec_rate: commercial ? m(t["EBill_Com"]) : m(t["EBill_Res"]),
      elec_rate_2: m(t["Second_EMeter_Billing_Rate"]),
      water_rate: commercial ? m(t["WBill_Com"]) : m(t["WBill_Res"]),
      sewerage_fixed: m(t["Sewerage_bill"]),
      commission_based: yes(t["Commission_Based_Or_Not"]) ? 1 : 0,
      active: s(t["Active"]).toLowerCase() === "no" ? 0 : 1,
    }).lastInsertRowid;
    tenantId.set(code.toLowerCase(), Number(id));
  }

  // -------------------------------------------------------------- employees
  const insEmp = db.prepare(
    `INSERT OR IGNORE INTO employees (code, name, designation, department, joining_date, salary, bonus, mobile, nid, present_address, permanent_address, emergency_contact)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const e of table("Tbl_Employee_List")) {
    const code = s(e["Emp_Code"]);
    if (!code) continue;
    const jd = s(e["Joining_Date"]);
    insEmp.run(code, s(e["Emp_Name"]) || code, s(e["Designation"]), s(e["Department"]), /^\d{4}-\d{2}-\d{2}/.test(jd) ? jd.slice(0, 10) : null,
      m(e["Salary"]), m(e["Bonus"]), s(e["Mobile"]), s(e["NID"]), s(e["Present_Address"]), s(e["Permanent_Address"]), s(e["Emergency_Contact"]));
  }

  // -------------------------------------------------------------- users
  const insUser = db.prepare("INSERT OR IGNORE INTO users (username, password_hash, is_admin, permissions) VALUES (?, ?, ?, ?)");
  const importedUsers: string[] = [];
  for (const u of table("TblUser")) {
    const username = s(u["User_Name"]);
    if (!username) continue;
    const f = (k: string) => u[k] === true;
    const perms: Permission[] = [];
    const add = (p: Permission, ok: boolean) => ok && perms.push(p);
    add("bill_entry", f("Bill_Entry") || f("Bill_Printing"));
    add("bill_edit", f("Edit_Bill"));
    add("collection", f("Collection_Entry"));
    add("journal", f("Other_Than_Bill_Entry") || f("Opening_Entry"));
    add("tenants", f("Tenant_Profile"));
    add("masters", f("COA") || f("Property_Location") || f("Gas_Bill_Rate_Update") || f("Calendar_Define"));
    add("employees", f("Employee_Profile"));
    add("reports", ["Deed_Rpt", "Receivable_Rpt", "TB_Rpt", "Advance_Ledger", "SD_Ledger", "Tenant_At_A_Glance", "Balance_Sheet"].some(f));
    add("settings", f("Business_Profile"));
    add("users", f("User_Responsibilities"));
    const password = s(u["Password"]);
    insUser.run(username, hashPassword(password || "changeme"), f("User_Responsibilities") ? 1 : 0, JSON.stringify(perms));
    importedUsers.push(username);
  }

  // -------------------------------------------------------------- opening balances
  let openingCount = 0;
  for (const o of table("Opening_AR_MtrRdng")) {
    const tid = tenantId.get(s(o["Tenant"]).toLowerCase());
    if (!tid) continue;
    const amount = m(o["Receivable"]);
    const reading = Math.trunc(n(o["Meter_Reading"]));
    if (amount > 0) {
      const { id } = postVoucher(db, { type: "OPENING", date: "2000-01-01", tenantId: tid, narration: "Opening receivable (imported)" }, [
        { account: "AR", dr: amount, cr: 0, billingMonth: null, description: "Opening receivable" },
        { account: "OBE", dr: 0, cr: amount, billingMonth: null, description: "Opening receivable" },
      ]);
      if (reading > 0) {
        db.prepare("INSERT INTO entries (voucher_id, line_no, account_code, tenant_id, dr, cr, description, meter, reading_prev, reading_curr) VALUES (?, 99, 'ELE', ?, 0, 0, 'Opening meter reading', 1, ?, ?)").run(id, tid, reading, reading);
      }
      openingCount++;
    }
  }

  // -------------------------------------------------------------- transactions (Detail_data)
  const detail = table("Detail_data");
  const groups = new Map<string, Row[]>();
  for (const r of detail) {
    const key = [s(r["Voucher_No"]), d(r["Datee"]) ?? "", s(r["Tenant"]).toLowerCase()].join("|");
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const knownAccounts = new Set(db.prepare<[], { code: string }>("SELECT code FROM accounts").all().map((a) => a.code.toUpperCase()));
  const billAccounts = new Set(db.prepare<[], { code: string }>("SELECT code FROM accounts WHERE category = 'BILL'").all().map((a) => a.code.toUpperCase()));
  const sorted = [...groups.values()].sort((a, b) => {
    const da = d(a[0]!["Datee"]) ?? "";
    const dbb = d(b[0]!["Datee"]) ?? "";
    return da.localeCompare(dbb) || n(a[0]!["System_Auto_Number"]) - n(b[0]!["System_Auto_Number"]);
  });
  const seq: Record<VoucherType, number> = { BILL: 0, COLLECTION: 0, JOURNAL: 0, OPENING: openingCount };
  let posted = 0;
  for (const rows of sorted) {
    rows.sort((a, b) => n(a["System_Auto_Number"]) - n(b["System_Auto_Number"]));
    const first = rows[0]!;
    const date = d(first["Datee"]);
    const voucherNo = s(first["Voucher_No"]);
    if (!date) {
      warnings.push(`Voucher ${voucherNo}: no date — skipped`);
      continue;
    }
    const tid = tenantId.get(s(first["Tenant"]).toLowerCase()) ?? null;
    if (s(first["Tenant"]) && !tid) warnings.push(`Voucher ${voucherNo}: tenant "${s(first["Tenant"])}" not found — imported without tenant`);
    const lines: LineInput[] = [];
    for (const r of rows) {
      const code = s(r["COA"]).toUpperCase();
      const dr = m(r["DR_Taka"]);
      const cr = m(r["CR_Taka"]);
      if (!code || (dr === 0 && cr === 0)) continue;
      if (!knownAccounts.has(code)) {
        warnings.push(`Voucher ${voucherNo}: unknown account "${code}" — line of ${(dr || cr) / 100} skipped`);
        continue;
      }
      const net = dr - cr;
      const line: LineInput = {
        account: code,
        dr: net > 0 ? net : 0,
        cr: net < 0 ? -net : 0,
        description: s(r["Description"]),
        tenantId: tid,
        billingMonth: parseMonthLabel(s(r["Billing_Month_And_Year"])),
      };
      if (code === "ELE" && n(r["Current_Reading"]) > 0) {
        Object.assign(line, { meter: 1, readingPrev: Math.trunc(n(r["Previuos_Reading"])), readingCurr: Math.trunc(n(r["Current_Reading"])), unitRate: m(r["E_Bill_Unit_Rate"]) });
      }
      if (code === "WAT" && n(r["Water_Curr_Reading"]) > 0) {
        Object.assign(line, { meter: 1, readingPrev: Math.trunc(n(r["Water_Prev_Reading"])), readingCurr: Math.trunc(n(r["Water_Curr_Reading"])), unitRate: m(r["W_Bill_Unit_Rate"]) });
      }
      lines.push(line);
    }
    if (!lines.length) continue;
    const codes = new Set(lines.map((l) => l.account));
    const type: VoucherType = lines.some((l) => (l.account === "CAS" || l.account === "BAN") && l.dr > 0)
      ? "COLLECTION"
      : lines.some((l) => l.account === "AR" && l.dr > 0) && [...codes].some((c) => billAccounts.has(c))
        ? "BILL"
        : "JOURNAL";
    const months = [...new Set(lines.map((l) => l.billingMonth).filter((x): x is string => !!x))];
    const dr = lines.reduce((a, l) => a + l.dr, 0);
    const cr = lines.reduce((a, l) => a + l.cr, 0);
    if (dr !== cr) {
      warnings.push(`Voucher ${voucherNo} (${date}): not balanced (DR ${dr / 100} / CR ${cr / 100}) — difference posted to OBE (Opening Balance Equity) for review`);
      lines.push({ account: "OBE", dr: dr < cr ? cr - dr : 0, cr: dr > cr ? dr - cr : 0, description: "Import balancing difference — review" });
    }
    seq[type] += 1;
    try {
      postVoucher(
        db,
        {
          type,
          seq: seq[type],
          date,
          tenantId: tid,
          billingMonth: type === "BILL" ? (months[0] ?? null) : null,
          narration: type === "BILL" && months[0] ? `Bill for ${monthLabel(months[0])}` : s(first["Description"]) || `Imported voucher ${voucherNo}`,
          paymentMethod: type === "COLLECTION" ? (codes.has("BAN") ? "BAN" : "CAS") : null,
          reference: `Access voucher ${voucherNo}`,
        },
        lines,
      );
      posted++;
    } catch (err) {
      if (err instanceof LedgerError) {
        seq[type] -= 1;
        warnings.push(`Voucher ${voucherNo}: ${err.message} — skipped`);
      } else throw err;
    }
  }

  for (const name of ["Tbl_Payable_To_Property_Owner", "Tbl_Expense_Receivable", "Cheque_No"]) {
    const count = table(name).length;
    if (count) warnings.push(`${name} has ${count} rows that were not imported (derived / not used by the new app)`);
  }

  return { accounts, tenants: tenantId.size, properties: propertyId.size, owners: ownerId.size, vouchers: posted, rows: detail.length, users: importedUsers };
});

const result = run();
console.log(`
Imported into ${DB_PATH}
  accounts:   ${result.accounts}
  owners:     ${result.owners}
  properties: ${result.properties}
  tenants:    ${result.tenants}
  vouchers:   ${result.vouchers} (from ${result.rows} Access journal rows)
  users:      ${result.users.join(", ") || "(none)"} — they keep their existing Access passwords; ask them to change it after first login.
`);
if (warnings.length) {
  console.log("Warnings:");
  for (const w of warnings) console.log(`  - ${w}`);
}
db.close();
