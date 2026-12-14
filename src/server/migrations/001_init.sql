-- Initial schema. All money columns are INTEGER poisha (1 Taka = 100 poisha).
-- Percent columns are REAL fractions (0.10 = 10%).

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  permissions   TEXT NOT NULL DEFAULT '[]',   -- JSON array of permission keys
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE owners (
  id               INTEGER PRIMARY KEY,
  name             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  address          TEXT NOT NULL DEFAULT '',
  mobile           TEXT NOT NULL DEFAULT '',
  email            TEXT NOT NULL DEFAULT '',
  agreement_date   TEXT,
  effective_date   TEXT,
  end_date         TEXT,
  comm_rent_pct    REAL NOT NULL DEFAULT 0,
  comm_service_pct REAL NOT NULL DEFAULT 0,
  comm_gas         INTEGER NOT NULL DEFAULT 0,
  comm_water       INTEGER NOT NULL DEFAULT 0,
  comm_electricity INTEGER NOT NULL DEFAULT 0,
  comm_tax         INTEGER NOT NULL DEFAULT 0,
  comm_repair      INTEGER NOT NULL DEFAULT 0,
  notes            TEXT NOT NULL DEFAULT ''
);

CREATE TABLE locations (
  id                        INTEGER PRIMARY KEY,
  name                      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  owner_id                  INTEGER REFERENCES owners(id),
  bill_header_name          TEXT NOT NULL DEFAULT '',
  bill_header_authorization TEXT NOT NULL DEFAULT '',
  elec_rate_commercial      INTEGER NOT NULL DEFAULT 0,  -- poisha per unit
  elec_rate_residential     INTEGER NOT NULL DEFAULT 0,
  water_rate_commercial     INTEGER NOT NULL DEFAULT 0,
  water_rate_residential    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE properties (
  id               INTEGER PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name             TEXT NOT NULL,
  type             TEXT NOT NULL DEFAULT 'RESIDENCE',
  location_id      INTEGER REFERENCES locations(id),
  owner_id         INTEGER REFERENCES owners(id),
  sub_address      TEXT NOT NULL DEFAULT '',
  address          TEXT NOT NULL DEFAULT '',
  monthly_rent     INTEGER NOT NULL DEFAULT 0,
  service_charge   INTEGER NOT NULL DEFAULT 0,
  security_deposit INTEGER NOT NULL DEFAULT 0,
  contact_mobile   TEXT NOT NULL DEFAULT '',
  active           INTEGER NOT NULL DEFAULT 1,
  notes            TEXT NOT NULL DEFAULT ''
);

CREATE TABLE gas_categories (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  rate INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE tenants (
  id                     INTEGER PRIMARY KEY,
  code                   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name                   TEXT NOT NULL,
  mobile                 TEXT NOT NULL DEFAULT '',
  email                  TEXT NOT NULL DEFAULT '',
  permanent_address      TEXT NOT NULL DEFAULT '',
  occupation             TEXT NOT NULL DEFAULT '',
  office_address         TEXT NOT NULL DEFAULT '',
  nid_no                 TEXT NOT NULL DEFAULT '',
  contact_person         TEXT NOT NULL DEFAULT '',
  emergency_name         TEXT NOT NULL DEFAULT '',
  emergency_relation     TEXT NOT NULL DEFAULT '',
  emergency_mobile       TEXT NOT NULL DEFAULT '',
  property_id            INTEGER REFERENCES properties(id),
  billing_type           TEXT NOT NULL DEFAULT 'Residential',
  agreement_date         TEXT,
  effective_date         TEXT,
  end_date               TEXT,
  monthly_rent           INTEGER NOT NULL DEFAULT 0,
  service_charge         INTEGER NOT NULL DEFAULT 0,
  security_deposit       INTEGER NOT NULL DEFAULT 0,
  advance_received       INTEGER NOT NULL DEFAULT 0,
  adjust_advance         INTEGER NOT NULL DEFAULT 0,
  monthly_advance_adjust INTEGER NOT NULL DEFAULT 0,
  gas_category_id        INTEGER REFERENCES gas_categories(id),
  elec_meters            INTEGER NOT NULL DEFAULT 1,
  elec_rate              INTEGER NOT NULL DEFAULT 0,  -- 0 = use location rate
  elec_rate_2            INTEGER NOT NULL DEFAULT 0,
  water_rate             INTEGER NOT NULL DEFAULT 0,  -- 0 = use location rate
  sewerage_fixed         INTEGER NOT NULL DEFAULT 0,
  commission_based       INTEGER NOT NULL DEFAULT 0,
  active                 INTEGER NOT NULL DEFAULT 1,
  notes                  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE accounts (
  code           TEXT PRIMARY KEY COLLATE NOCASE,
  name           TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'Others' CHECK (category IN ('BILL','Others')),
  statement      TEXT NOT NULL CHECK (statement IN ('Balance Sheet','Income Statement')),
  type           TEXT NOT NULL CHECK (type IN ('Asset','Liabilities','Equity','Income','Expenses')),
  billing_serial INTEGER NOT NULL DEFAULT 0,
  invoice_name   TEXT NOT NULL DEFAULT '',
  report_serial  INTEGER NOT NULL DEFAULT 0,
  active         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE employees (
  id                INTEGER PRIMARY KEY,
  code              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name              TEXT NOT NULL,
  designation       TEXT NOT NULL DEFAULT '',
  department        TEXT NOT NULL DEFAULT '',
  joining_date      TEXT,
  salary            INTEGER NOT NULL DEFAULT 0,
  bonus             INTEGER NOT NULL DEFAULT 0,
  mobile            TEXT NOT NULL DEFAULT '',
  nid               TEXT NOT NULL DEFAULT '',
  present_address   TEXT NOT NULL DEFAULT '',
  permanent_address TEXT NOT NULL DEFAULT '',
  emergency_contact TEXT NOT NULL DEFAULT ''
);

-- A voucher is one business transaction; entries are its balanced DR/CR lines.
CREATE TABLE vouchers (
  id             INTEGER PRIMARY KEY,
  type           TEXT NOT NULL CHECK (type IN ('BILL','COLLECTION','JOURNAL','OPENING')),
  seq            INTEGER NOT NULL,
  voucher_no     TEXT NOT NULL UNIQUE,
  date           TEXT NOT NULL,              -- YYYY-MM-DD
  tenant_id      INTEGER REFERENCES tenants(id),
  billing_month  TEXT,                       -- YYYY-MM
  narration      TEXT NOT NULL DEFAULT '',
  payment_method TEXT,                       -- account code CAS / BAN for collections
  reference      TEXT NOT NULL DEFAULT '',   -- cheque / transaction ref
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  void           INTEGER NOT NULL DEFAULT 0,
  void_reason    TEXT NOT NULL DEFAULT '',
  voided_by      INTEGER REFERENCES users(id),
  voided_at      TEXT,
  UNIQUE (type, seq)
);
CREATE INDEX idx_vouchers_tenant_month ON vouchers(tenant_id, billing_month);
CREATE INDEX idx_vouchers_date ON vouchers(date);

CREATE TABLE entries (
  id            INTEGER PRIMARY KEY,
  voucher_id    INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  line_no       INTEGER NOT NULL,
  account_code  TEXT NOT NULL REFERENCES accounts(code),
  tenant_id     INTEGER REFERENCES tenants(id),
  billing_month TEXT,
  dr            INTEGER NOT NULL DEFAULT 0 CHECK (dr >= 0),
  cr            INTEGER NOT NULL DEFAULT 0 CHECK (cr >= 0),
  description   TEXT NOT NULL DEFAULT '',
  meter         INTEGER,          -- 1/2 for electricity meters, 1 for water
  reading_prev  INTEGER,
  reading_curr  INTEGER,
  unit_rate     INTEGER,          -- poisha per unit
  CHECK (NOT (dr > 0 AND cr > 0))
);
CREATE INDEX idx_entries_voucher ON entries(voucher_id);
CREATE INDEX idx_entries_account_tenant ON entries(account_code, tenant_id);

-- Posted (non-void) entries with their voucher header, used by every report.
CREATE VIEW v_entries AS
SELECT e.*, v.date, v.type AS voucher_type, v.voucher_no, v.narration
FROM entries e JOIN vouchers v ON v.id = e.voucher_id
WHERE v.void = 0;
