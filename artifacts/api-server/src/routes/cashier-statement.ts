import { Router } from "express";
import { getAuthUser } from "./auth";
import { db, createDoubleEntryJournal } from "../lib/sqlite";
import { getSqlBusinessDateModifier } from "../lib/business-day";
import { isAdminRole, checkUserScreenPermission } from "../lib/permissions";
import { getEmployeeSubAccountCode, recordSafeOrBankMovement } from "../lib/erp-accounting-sync";

const router = Router();

// Ensure persistent reconciliation table exists
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cashier_reconciliations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reconciliation_number TEXT UNIQUE,
      cashier_id INTEGER NOT NULL,
      cashier_name TEXT,
      employee_id INTEGER,
      employee_name TEXT,
      employee_number TEXT,
      employee_account_code TEXT,
      safe_id INTEGER,
      safe_name TEXT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      invoice_count INTEGER DEFAULT 0,
      gross_sales REAL DEFAULT 0,
      cash_sales REAL DEFAULT 0,
      credit_sales REAL DEFAULT 0,
      discounts REAL DEFAULT 0,
      invoice_returns REAL DEFAULT 0,
      manual_returns_total REAL DEFAULT 0,
      manual_returns_json TEXT,
      net_sales REAL DEFAULT 0,
      network_total REAL DEFAULT 0,
      deposits_total REAL DEFAULT 0,
      expenses_total REAL DEFAULT 0,
      expected_cash REAL DEFAULT 0,
      actual_cash REAL DEFAULT 0,
      difference REAL DEFAULT 0,
      shortage_amount REAL DEFAULT 0,
      overage_amount REAL DEFAULT 0,
      journal_entry_id INTEGER,
      manual_ledger_entry_id INTEGER,
      status TEXT DEFAULT 'matched',
      notes TEXT,
      posted_by TEXT,
      posted_at TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);
} catch (err) {
  console.warn("cashier_reconciliations init notice:", err);
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeIsoTimestamp(d: any): string {
  if (!d) return "";
  let s = String(d).trim();
  if (s.includes(" ")) s = s.replace(" ", "T");
  if (!s.endsWith("Z") && !s.match(/[+-]\d{2}:\d{2}$/)) s += "Z";
  return s;
}

function hasCashierPerm(user: any, action: "can_view" | "can_add"): boolean {
  if (!user) return false;
  return (
    isAdminRole(user.role) ||
    user.role === "accountant" ||
    user.role === "محاسب" ||
    user.username === "admin" ||
    Boolean(Number(user.is_system_admin)) ||
    checkUserScreenPermission(user, [30, 301, 60, 66], action)
  );
}

type AccountTarget =
  | { mode: "all" }
  | { mode: "delivery_all" }
  | { mode: "delivery_employee"; employeeId: number }
  | { mode: "cashier"; userId: number };

function parseCashierAccountParam(raw: any): AccountTarget {
  const s = String(raw ?? "all").trim();
  if (!s || s === "all") return { mode: "all" };
  if (s === "delivery_all") return { mode: "delivery_all" };
  if (s.startsWith("delivery_")) {
    const empId = Number(s.slice("delivery_".length));
    if (Number.isFinite(empId) && empId > 0) {
      return { mode: "delivery_employee", employeeId: empId };
    }
    return { mode: "delivery_all" };
  }
  const num = Number(s);
  if (Number.isFinite(num) && num < 0) {
    return { mode: "delivery_employee", employeeId: Math.abs(num) };
  }
  if (Number.isFinite(num) && num > 0) {
    return { mode: "cashier", userId: num };
  }
  return { mode: "all" };
}

// SQL predicate: order is linked to a delivery employee (counted on Delivery Account, NOT on Cashier)
const IS_LINKED_DELIVERY_ORDER_SQL = `(o.order_type = 'delivery' AND o.delivery_employee_id IS NOT NULL)`;
const IS_LINKED_DELIVERY_RETURN_SQL = `(ro.order_type = 'delivery' AND ro.delivery_employee_id IS NOT NULL)`;

function syncEmployeeBalanceFromLedger(employeeId: number, empName?: string): string {
  const code = getEmployeeSubAccountCode(db, employeeId, empName);
  const jlBalRes = db
    .prepare(
      "SELECT COALESCE(SUM(credit - debit), 0) as s, COUNT(*) as c FROM journal_entry_lines WHERE account_code = ? OR account_id IN (SELECT id FROM accounts WHERE code = ?)"
    )
    .get(code, code) as any;
  const hasJournalLines = jlBalRes && jlBalRes.c > 0;
  if (hasJournalLines) {
    const bal = round2(jlBalRes.s || 0);
    db.prepare("UPDATE hr_employees SET balance = ?, account_code = ? WHERE id = ?").run(bal, code, employeeId);
    db.prepare("UPDATE accounts SET balance = ? WHERE code = ?").run(bal, code);
    const totalEmpBal = (db.prepare("SELECT COALESCE(SUM(balance), 0) as s FROM accounts WHERE parent_code = '21400'").get() as any)?.s ?? 0;
    db.prepare("UPDATE accounts SET balance = ? WHERE code = '21400'").run(round2(totalEmpBal));
  }
  return code;
}

function computeCashierPeriodSummary(_user: any, targetInput: number | AccountTarget, startDate: string, endDate: string) {
  const target: AccountTarget = typeof targetInput === "number" ? { mode: "cashier", userId: targetInput } : targetInput;
  const salesMod = getSqlBusinessDateModifier("sales");
  const salesDateExpr = `date(datetime(o.created_at, '${salesMod}'))`;
  const returnsDateExpr = `date(datetime(r.created_at, '${salesMod}'))`;
  const shiftDateExpr = `date(datetime(start_time, '${salesMod}'))`;

  let orderWhere = "";
  const orderParams: any[] = [];
  let returnWhere = "";
  const returnParams: any[] = [];
  let includeDepositsAndExpenses = false;
  let cashierUserId = -1;

  if (target.mode === "cashier") {
    // Exclude delivery orders linked to a delivery employee — those belong to the Delivery Account
    orderWhere = `AND NOT ${IS_LINKED_DELIVERY_ORDER_SQL} AND o.user_id = ?`;
    orderParams.push(target.userId);
    returnWhere = `AND NOT ${IS_LINKED_DELIVERY_RETURN_SQL} AND COALESCE(ro.user_id, r.user_id) = ?`;
    returnParams.push(target.userId);
    includeDepositsAndExpenses = true;
    cashierUserId = target.userId;
  } else if (target.mode === "delivery_employee") {
    orderWhere = `AND ${IS_LINKED_DELIVERY_ORDER_SQL} AND o.delivery_employee_id = ?`;
    orderParams.push(target.employeeId);
    returnWhere = `AND ${IS_LINKED_DELIVERY_RETURN_SQL} AND ro.delivery_employee_id = ?`;
    returnParams.push(target.employeeId);
  } else if (target.mode === "delivery_all") {
    orderWhere = `AND ${IS_LINKED_DELIVERY_ORDER_SQL}`;
    returnWhere = `AND ${IS_LINKED_DELIVERY_RETURN_SQL}`;
  }

  const salesRow = db.prepare(`
    SELECT
      COUNT(o.id) as invoice_count,
      COALESCE(SUM(CASE WHEN o.payment_method = 'cash' OR (o.payment_method IN ('split', 'mixed') AND COALESCE(o.cash_amount, 0) > 0) THEN 1 ELSE 0 END), 0) as cash_invoice_count,
      COALESCE(SUM(o.subtotal + o.tax), 0) as gross_sales,
      COALESCE(SUM(
        CASE
          WHEN o.payment_method = 'cash' THEN (o.subtotal + o.tax)
          WHEN o.payment_method IN ('split', 'mixed') THEN COALESCE(o.cash_amount, 0)
          ELSE 0
        END
      ), 0) as gross_pure_cash_sales,
      COALESCE(SUM(CASE WHEN o.payment_method = 'cash' THEN o.discount ELSE 0 END), 0) as pure_cash_discounts,
      COALESCE(SUM(CASE WHEN o.payment_method != 'credit' THEN (o.subtotal + o.tax) ELSE 0 END), 0) as cash_sales,
      COALESCE(SUM(CASE WHEN o.payment_method = 'credit' THEN (o.subtotal + o.tax) ELSE 0 END), 0) as credit_sales,
      COALESCE(SUM(o.discount), 0) as total_discounts,
      COALESCE(SUM(CASE WHEN o.payment_method != 'credit' THEN o.discount ELSE 0 END), 0) as cash_discounts,
      COALESCE(SUM(
        CASE
          WHEN o.payment_method IN ('card', 'bank') THEN COALESCE(NULLIF(o.card_amount, 0), o.total)
          WHEN o.payment_method IN ('split', 'mixed') THEN COALESCE(o.card_amount, 0)
          ELSE 0
        END
      ), 0) as network_total
    FROM orders o
    WHERE o.status != 'cancelled'
      ${orderWhere}
      AND ${salesDateExpr} BETWEEN ? AND ?
  `).get(...orderParams, startDate, endDate) as any;

  // Attribute approved Sales Return Invoices (فواتير مردود المبيعات) following the exact same rule
  const returnsRow = db.prepare(`
    SELECT
      COALESCE(SUM(r.total_refund), 0) as total_returns,
      COALESCE(SUM(CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') NOT IN ('credit', 'card', 'bank') THEN r.total_refund ELSE 0 END), 0) as cash_returns,
      COALESCE(SUM(CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') IN ('card', 'bank') THEN r.total_refund ELSE 0 END), 0) as card_returns,
      COALESCE(SUM(CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'credit' THEN r.total_refund ELSE 0 END), 0) as credit_returns,
      COUNT(r.id) as return_count
    FROM returns r
    LEFT JOIN orders ro ON ro.id = r.order_id OR (r.order_id IS NULL AND r.invoice_number IS NOT NULL AND ro.invoice_number = r.invoice_number)
    WHERE r.status = 'approved'
      AND COALESCE(r.is_suspended, 0) = 0
      ${returnWhere}
      AND ${returnsDateExpr} BETWEEN ? AND ?
  `).get(...returnParams, startDate, endDate) as any;

  // List the exact approved cash returns automatically deducted from the cashier drawer
  const cashReturnsList = db.prepare(`
    SELECT
      r.id,
      r.return_number,
      r.invoice_number,
      r.order_id,
      r.total_refund,
      COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') as payment_method,
      r.reason,
      ${returnsDateExpr} as business_date,
      r.created_at
    FROM returns r
    LEFT JOIN orders ro ON ro.id = r.order_id OR (r.order_id IS NULL AND r.invoice_number IS NOT NULL AND ro.invoice_number = r.invoice_number)
    WHERE r.status = 'approved'
      AND COALESCE(r.is_suspended, 0) = 0
      AND COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') NOT IN ('credit', 'card', 'bank')
      ${returnWhere}
      AND ${returnsDateExpr} BETWEEN ? AND ?
    ORDER BY r.id DESC
    LIMIT 100
  `).all(...returnParams, startDate, endDate) as any[];

  // Check if there are pending (unapproved) returns in this period so user sees why they aren't deducted yet
  const pendingReturnsRow = db.prepare(`
    SELECT
      COUNT(r.id) as pending_count,
      COALESCE(SUM(r.total_refund), 0) as pending_total
    FROM returns r
    LEFT JOIN orders ro ON ro.id = r.order_id OR (r.order_id IS NULL AND r.invoice_number IS NOT NULL AND ro.invoice_number = r.invoice_number)
    WHERE r.status != 'approved'
      AND COALESCE(r.is_suspended, 0) = 0
      ${returnWhere}
      AND ${returnsDateExpr} BETWEEN ? AND ?
  `).get(...returnParams, startDate, endDate) as any;

  let depositsTotal = 0;
  let expensesTotal = 0;
  if (includeDepositsAndExpenses) {
    const depositsRow = db.prepare(`
      SELECT COALESCE(SUM(deposits), 0) as total_deposits
      FROM cash_shifts
      WHERE user_id = ?
        AND ${shiftDateExpr} BETWEEN ? AND ?
    `).get(cashierUserId, startDate, endDate) as any;

    const expensesRow = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total_expenses
      FROM expenses
      WHERE user_id = ?
        AND date(expense_date) BETWEEN ? AND ?
    `).get(cashierUserId, startDate, endDate) as any;

    depositsTotal = round2(depositsRow?.total_deposits || 0);
    expensesTotal = round2(expensesRow?.total_expenses || 0);
  }

  const invoiceCount = Number(salesRow?.invoice_count || 0);
  const cashInvoiceCount = Number(salesRow?.cash_invoice_count || 0);
  const returnCount = Number(returnsRow?.return_count || 0);
  const grossSales = round2(salesRow?.gross_sales || 0);
  const grossPureCashSales = round2(salesRow?.gross_pure_cash_sales || 0);
  const pureCashDiscounts = round2(salesRow?.pure_cash_discounts || 0);
  const pureCashSales = round2(grossPureCashSales - pureCashDiscounts);
  const cashSales = round2(salesRow?.cash_sales || 0);
  const creditSales = round2(salesRow?.credit_sales || 0);
  const totalDiscounts = round2(salesRow?.total_discounts || 0);
  const cashDiscounts = round2(salesRow?.cash_discounts || 0);
  const networkTotal = round2(salesRow?.network_total || 0);
  const approvedReturns = round2(returnsRow?.total_returns || 0);
  const cashReturns = round2(returnsRow?.cash_returns || 0);
  const cardReturns = round2(returnsRow?.card_returns || 0);
  const creditReturns = round2(returnsRow?.credit_returns || 0);
  const pendingReturnsCount = Number(pendingReturnsRow?.pending_count || 0);
  const pendingReturnsTotal = round2(pendingReturnsRow?.pending_total || 0);

  const netSales = round2(grossSales - approvedReturns - totalDiscounts);
  const netNetwork = round2(Math.max(0, networkTotal - cardReturns));
  const cashAfterReturns = round2(pureCashSales - cashReturns);
  // Automatic expected cash formula: Pure Cash Sales (net of cash discounts) - Approved Cash Returns - Deposits - Expenses
  const expectedCash = round2(cashAfterReturns - depositsTotal - expensesTotal);

  return {
    invoice_count: invoiceCount,
    cash_invoice_count: cashInvoiceCount,
    return_count: returnCount,
    gross_sales: grossSales,
    gross_pure_cash_sales: grossPureCashSales,
    pure_cash_discounts: pureCashDiscounts,
    pure_cash_sales: pureCashSales,
    cash_sales: cashSales,
    card_sales: networkTotal,
    credit_sales: creditSales,
    discounts: totalDiscounts,
    cash_discounts: cashDiscounts,
    invoice_returns: approvedReturns,
    cash_returns: cashReturns,
    card_returns: cardReturns,
    credit_returns: creditReturns,
    cash_after_returns: cashAfterReturns,
    pending_returns_count: pendingReturnsCount,
    pending_returns_total: pendingReturnsTotal,
    cash_returns_list: cashReturnsList.map((r) => ({
      ...r,
      total_refund: round2(r.total_refund),
      created_at: normalizeIsoTimestamp(r.created_at),
    })),
    net_sales: netSales,
    network_total: netNetwork,
    deposits_total: depositsTotal,
    expenses_total: expensesTotal,
    expected_cash: expectedCash,
  };
}

function getSafeAccountCode(safeRow: any): string {
  const candidate = String(safeRow?.account_code || "").trim();
  if (candidate) {
    const exists = db.prepare("SELECT code FROM accounts WHERE code = ?").get(candidate) as any;
    if (exists?.code) return exists.code;
  }
  return "11100";
}

function postShortageAccountingEntries(params: {
  reconId: number;
  reconNumber: string;
  postingDate: string;
  cashierUser: any;
  emp: any;
  targetSafe: any;
  shortageAmount: number;
  notes: string;
  actorUser: any;
  isDelivery?: boolean;
}) {
  const { reconId, reconNumber, postingDate, cashierUser, emp, targetSafe, shortageAmount, notes, actorUser, isDelivery } = params;
  const empAccCode = getEmployeeSubAccountCode(db, Number(emp.id), emp.name);
  const safeAccCode = getSafeAccountCode(targetSafe);
  const roleLabel = isDelivery ? "عهدة توصيل" : "عهدة كاشير";
  const desc = `عجز صندوق / ${roleLabel} (${cashierUser.name}) - مطابقة ${reconNumber}${notes ? ` - ${notes}` : ""}`;

  // 1) Balanced double-entry journal: Debit Employee Liability Sub-Account, Credit Safe/Cashbox
  const journalEntryId = createDoubleEntryJournal(
    postingDate,
    desc,
    "cashier_shortage",
    reconId,
    [
      {
        account_code: empAccCode,
        debit: shortageAmount,
        credit: 0,
        description: `تحميل عجز ${isDelivery ? "توصيل" : "كاشير"} على الموظف ${emp.name} (${reconNumber})`,
      },
      {
        account_code: safeAccCode,
        debit: 0,
        credit: shortageAmount,
        description: `تسوية عجز نقدي للصندوق ${targetSafe?.name || "الصندوق الرئيسي"} (${reconNumber})`,
      },
    ],
    {
      reference_no: reconNumber,
      doc_type: "cashier_shortage",
    }
  );

  // 2) Record safe movement and update safe balance
  recordSafeOrBankMovement(db, {
    method: "cash",
    amount: shortageAmount,
    direction: "out",
    safe_id: targetSafe?.id ?? 1,
    reference_number: reconNumber,
    referenceType: "cashier_shortage",
    referenceId: reconId,
    statement: desc,
    user_id: actorUser?.id ?? 1,
    user_name: actorUser?.name || "مدير النظام",
  });

  // 3) Insert into manual_ledger_entries (valid columns ONLY: no created_by)
  const mleNote = `ترحيل تلقائي من جرد ومطابقة ${isDelivery ? "حساب التوصيل" : "الكاشير"} ${reconNumber} بواسطة ${actorUser?.name || "مدير النظام"}${notes ? ` | ${notes}` : ""}`;
  const mleRes = db.prepare(`
    INSERT INTO manual_ledger_entries (
      party_type, party_id, entry_date, description, debit, credit, notes
    ) VALUES ('employee', ?, ?, ?, ?, 0, ?)
  `).run(
    Number(emp.id),
    postingDate,
    desc,
    shortageAmount,
    mleNote
  );
  const manualLedgerEntryId = Number(mleRes.lastInsertRowid);

  // 4) Sync HR employee balance & chart of accounts balance
  const syncedCode = syncEmployeeBalanceFromLedger(Number(emp.id), emp.name);

  return {
    journalEntryId,
    manualLedgerEntryId,
    employeeAccountCode: syncedCode,
    safeAccountCode: safeAccCode,
  };
}

function processStatementRow(r: any, accountType: "cashier" | "delivery", accountKey: string) {
  const sales = round2(r.sales);
  const returns = round2(r.returns);
  const cardReturns = round2(r.card_returns);
  const discount = round2(r.discount);
  const deposits = round2(r.deposits);
  const grossNetwork = round2(r.network);
  const network = round2(Math.max(0, grossNetwork - cardReturns));
  const cashReturns = round2(Math.max(0, returns - cardReturns));
  const accountingEntries = round2(r.accounting_entries);
  const netSales = round2(sales - returns - discount);
  let balance: number | null = null;
  if (r.sale_type === "نقدي") {
    balance = round2(sales - discount - cashReturns - grossNetwork - deposits - accountingEntries);
  }
  return {
    ...r,
    account_type: accountType,
    account_key: accountKey,
    sales,
    returns,
    discount,
    deposits,
    network,
    accounting_entries: accountingEntries,
    netSales,
    balance,
  };
}

// ─── GET /reports/delivery-accounts ──────────────────────────────────────────
// Returns employees linked to delivery buttons in users table OR appearing on delivery orders
router.get("/reports/delivery-accounts", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });

  try {
    const rows = db.prepare(`
      SELECT
        e.id,
        e.name,
        e.employee_number,
        e.account_code,
        e.balance,
        e.phone,
        e.job_title,
        COUNT(DISTINCT u.id) as linked_users_count,
        GROUP_CONCAT(DISTINCT u.name) as linked_user_names
      FROM hr_employees e
      LEFT JOIN users u ON u.delivery_employee_id = e.id
      WHERE e.id IN (
        SELECT DISTINCT delivery_employee_id FROM users WHERE delivery_employee_id IS NOT NULL
        UNION
        SELECT DISTINCT delivery_employee_id FROM orders WHERE order_type = 'delivery' AND delivery_employee_id IS NOT NULL
      )
      GROUP BY e.id
      ORDER BY e.name ASC
    `).all() as any[];

    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        employee_number: r.employee_number ?? null,
        account_code: r.account_code ?? null,
        balance: round2(r.balance || 0),
        phone: r.phone ?? null,
        job_title: r.job_title ?? null,
        linked_users_count: Number(r.linked_users_count || 0),
        linked_user_names: r.linked_user_names || "",
        account_key: `delivery_${r.id}`,
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /reports/cashier-statement ──────────────────────────────────────────
router.get("/reports/cashier-statement", (req, res) => {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  }
  if (!hasCashierPerm(user, "can_view")) {
    return res.status(403).json({ error: "غير مصرح لك" });
  }

  const { startDate, endDate, cashierId } = req.query;

  try {
    const target = parseCashierAccountParam(cashierId);
    const isDev = user.role === "developer" || user.username === "developer";
    const devSalesFilter = isDev
      ? ""
      : " AND o.user_id NOT IN (SELECT id FROM users WHERE role='developer' OR username='developer' OR name LIKE '%مطور%') AND u.role != 'developer' AND u.username != 'developer' AND u.name NOT LIKE '%مطور%' ";
    const devReturnsFilter = isDev
      ? ""
      : " AND r.user_id NOT IN (SELECT id FROM users WHERE role='developer' OR username='developer' OR name LIKE '%مطور%') ";
    const devShiftFilter = isDev
      ? ""
      : " AND user_id NOT IN (SELECT id FROM users WHERE role='developer' OR username='developer' OR name LIKE '%مطور%') AND user_name NOT LIKE '%مطور%' AND user_name != 'developer' ";
    const devExpenseFilter = isDev
      ? ""
      : " AND user_id NOT IN (SELECT id FROM users WHERE role='developer' OR username='developer' OR name LIKE '%مطور%') ";

    const salesMod = getSqlBusinessDateModifier("sales");
    const salesDateExpr = `date(datetime(o.created_at, '${salesMod}'))`;
    const returnsDateExpr = `date(datetime(r.created_at, '${salesMod}'))`;
    const shiftDateExpr = `date(datetime(start_time, '${salesMod}'))`;

    const hasDateRange = Boolean(startDate && endDate);
    const dateCond = hasDateRange ? `BETWEEN ? AND ?` : `!= ''`;

    const processedRows: any[] = [];

    // 1) Cashier rows (exclude linked delivery orders/returns)
    if (target.mode === "all" || target.mode === "cashier") {
      const hasCashier = target.mode === "cashier";
      const userCond = hasCashier ? `= ?` : `!= -1`;
      const allParams: any[] = [];
      for (let i = 0; i < 4; i++) {
        if (hasDateRange) allParams.push(String(startDate), String(endDate));
        if (target.mode === "cashier") allParams.push(target.userId);
      }

      const cashierQuery = `
        WITH sales_data AS (
          SELECT
            ${salesDateExpr} as shift_date,
            o.user_id,
            CASE WHEN o.payment_method = 'credit' THEN 'أجل' ELSE 'نقدي' END as sale_type,
            COUNT(o.id) as invoice_count,
            SUM(o.subtotal + o.tax) as total_sales,
            SUM(o.discount) as total_discount,
            SUM(
              CASE
                WHEN o.payment_method = 'card' THEN COALESCE(NULLIF(o.card_amount, 0), o.total)
                WHEN o.payment_method IN ('split', 'mixed') THEN COALESCE(o.card_amount, 0)
                ELSE 0
              END
            ) as card_payments
          FROM orders o
          JOIN users u ON u.id = o.user_id
          WHERE o.status != 'cancelled'
            AND NOT ${IS_LINKED_DELIVERY_ORDER_SQL}
            AND ${salesDateExpr} ${dateCond}
            AND o.user_id ${userCond}
            ${devSalesFilter}
          GROUP BY ${salesDateExpr}, o.user_id, CASE WHEN o.payment_method = 'credit' THEN 'أجل' ELSE 'نقدي' END
        ),
        returns_data AS (
          SELECT
            ${returnsDateExpr} as shift_date,
            COALESCE(ro.user_id, r.user_id) as user_id,
            CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'credit' THEN 'أجل' ELSE 'نقدي' END as sale_type,
            SUM(r.total_refund) as total_returns,
            SUM(CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'card' THEN r.total_refund ELSE 0 END) as card_returns
          FROM returns r
          LEFT JOIN orders ro ON ro.id = r.order_id OR (r.order_id IS NULL AND r.invoice_number IS NOT NULL AND ro.invoice_number = r.invoice_number)
          WHERE r.status = 'approved'
            AND COALESCE(r.is_suspended, 0) = 0
            AND NOT ${IS_LINKED_DELIVERY_RETURN_SQL}
            AND ${returnsDateExpr} ${dateCond}
            AND COALESCE(ro.user_id, r.user_id) ${userCond}
            ${devReturnsFilter.replace(/r\.user_id/g, "COALESCE(ro.user_id, r.user_id)")}
          GROUP BY ${returnsDateExpr}, COALESCE(ro.user_id, r.user_id), CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'credit' THEN 'أجل' ELSE 'نقدي' END
        ),
        deposits_data AS (
          SELECT
            ${shiftDateExpr} as shift_date,
            user_id,
            SUM(deposits) as total_deposits
          FROM cash_shifts
          WHERE ${shiftDateExpr} ${dateCond} AND user_id ${userCond} ${devShiftFilter}
          GROUP BY ${shiftDateExpr}, user_id
        ),
        expenses_data AS (
          SELECT
            date(expense_date) as shift_date,
            user_id,
            SUM(amount) as total_expenses
          FROM expenses
          WHERE date(expense_date) ${dateCond} AND user_id ${userCond} ${devExpenseFilter}
          GROUP BY date(expense_date), user_id
        ),
        all_keys AS (
          SELECT shift_date, user_id, sale_type FROM sales_data
          UNION
          SELECT shift_date, user_id, sale_type FROM returns_data
        )
        SELECT
          k.shift_date as date,
          k.user_id,
          u.name as cashier,
          u.employee_id,
          emp.name as employee_name,
          emp.employee_number as employee_number,
          emp.account_code as employee_account_code,
          u.default_safe_id,
          sf.name as default_safe_name,
          COALESCE(s.invoice_count, 0) as invoice_count,
          k.sale_type,
          COALESCE(s.total_sales, 0) as sales,
          COALESCE(r.total_returns, 0) as returns,
          COALESCE(r.card_returns, 0) as card_returns,
          COALESCE(s.total_discount, 0) as discount,
          CASE WHEN k.sale_type = 'نقدي' THEN COALESCE(d.total_deposits, 0) ELSE 0 END as deposits,
          CASE WHEN k.sale_type = 'نقدي' THEN COALESCE(s.card_payments, 0) ELSE 0 END as network,
          CASE WHEN k.sale_type = 'نقدي' THEN COALESCE(e.total_expenses, 0) ELSE 0 END as accounting_entries
        FROM all_keys k
        JOIN users u ON u.id = k.user_id
        LEFT JOIN hr_employees emp ON emp.id = u.employee_id
        LEFT JOIN safes sf ON sf.id = u.default_safe_id
        LEFT JOIN sales_data s ON s.shift_date = k.shift_date AND s.user_id = k.user_id AND s.sale_type = k.sale_type
        LEFT JOIN returns_data r ON r.shift_date = k.shift_date AND r.user_id = k.user_id AND r.sale_type = k.sale_type
        LEFT JOIN deposits_data d ON d.shift_date = k.shift_date AND d.user_id = k.user_id
        LEFT JOIN expenses_data e ON e.shift_date = k.shift_date AND e.user_id = k.user_id
        ORDER BY k.shift_date DESC, u.name, k.sale_type DESC;
      `;

      const rows = db.prepare(cashierQuery).all(...allParams) as any[];
      for (const r of rows) {
        processedRows.push(processStatementRow(r, "cashier", String(r.user_id)));
      }
    }

    // 2) Linked delivery account rows (counted on Delivery Driver Account, NOT on Cashier)
    if (target.mode === "all" || target.mode === "delivery_all" || target.mode === "delivery_employee") {
      const hasEmp = target.mode === "delivery_employee";
      const empCond = hasEmp ? `= ?` : `IS NOT NULL`;
      const dParams: any[] = [];
      for (let i = 0; i < 2; i++) {
        if (hasDateRange) dParams.push(String(startDate), String(endDate));
        if (target.mode === "delivery_employee") dParams.push(target.employeeId);
      }

      const deliveryQuery = `
        WITH delivery_sales AS (
          SELECT
            ${salesDateExpr} as shift_date,
            o.delivery_employee_id as emp_id,
            CASE WHEN o.payment_method = 'credit' THEN 'أجل' ELSE 'نقدي' END as sale_type,
            COUNT(o.id) as invoice_count,
            SUM(o.subtotal + o.tax) as total_sales,
            SUM(o.discount) as total_discount,
            SUM(
              CASE
                WHEN o.payment_method = 'card' THEN COALESCE(NULLIF(o.card_amount, 0), o.total)
                WHEN o.payment_method IN ('split', 'mixed') THEN COALESCE(o.card_amount, 0)
                ELSE 0
              END
            ) as card_payments,
            MAX(o.delivery_employee_name) as fallback_name
          FROM orders o
          WHERE o.status != 'cancelled'
            AND ${IS_LINKED_DELIVERY_ORDER_SQL}
            AND ${salesDateExpr} ${dateCond}
            AND o.delivery_employee_id ${empCond}
          GROUP BY ${salesDateExpr}, o.delivery_employee_id, CASE WHEN o.payment_method = 'credit' THEN 'أجل' ELSE 'نقدي' END
        ),
        delivery_returns AS (
          SELECT
            ${returnsDateExpr} as shift_date,
            ro.delivery_employee_id as emp_id,
            CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'credit' THEN 'أجل' ELSE 'نقدي' END as sale_type,
            SUM(r.total_refund) as total_returns,
            SUM(CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'card' THEN r.total_refund ELSE 0 END) as card_returns,
            MAX(ro.delivery_employee_name) as fallback_name
          FROM returns r
          JOIN orders ro ON ro.id = r.order_id OR (r.order_id IS NULL AND r.invoice_number IS NOT NULL AND ro.invoice_number = r.invoice_number)
          WHERE r.status = 'approved'
            AND COALESCE(r.is_suspended, 0) = 0
            AND ${IS_LINKED_DELIVERY_RETURN_SQL}
            AND ${returnsDateExpr} ${dateCond}
            AND ro.delivery_employee_id ${empCond}
          GROUP BY ${returnsDateExpr}, ro.delivery_employee_id, CASE WHEN COALESCE(NULLIF(r.payment_method, ''), ro.payment_method, 'cash') = 'credit' THEN 'أجل' ELSE 'نقدي' END
        ),
        all_keys AS (
          SELECT shift_date, emp_id, sale_type FROM delivery_sales
          UNION
          SELECT shift_date, emp_id, sale_type FROM delivery_returns
        )
        SELECT
          k.shift_date as date,
          (-k.emp_id) as user_id,
          ('حساب التوصيل - ' || COALESCE(emp.name, s.fallback_name, r.fallback_name, ('موصل #' || k.emp_id))) as cashier,
          k.emp_id as employee_id,
          COALESCE(emp.name, s.fallback_name, r.fallback_name, ('موصل #' || k.emp_id)) as employee_name,
          emp.employee_number as employee_number,
          emp.account_code as employee_account_code,
          NULL as default_safe_id,
          'الصندوق الرئيسي' as default_safe_name,
          COALESCE(s.invoice_count, 0) as invoice_count,
          k.sale_type,
          COALESCE(s.total_sales, 0) as sales,
          COALESCE(r.total_returns, 0) as returns,
          COALESCE(r.card_returns, 0) as card_returns,
          COALESCE(s.total_discount, 0) as discount,
          0 as deposits,
          CASE WHEN k.sale_type = 'نقدي' THEN COALESCE(s.card_payments, 0) ELSE 0 END as network,
          0 as accounting_entries
        FROM all_keys k
        LEFT JOIN hr_employees emp ON emp.id = k.emp_id
        LEFT JOIN delivery_sales s ON s.shift_date = k.shift_date AND s.emp_id = k.emp_id AND s.sale_type = k.sale_type
        LEFT JOIN delivery_returns r ON r.shift_date = k.shift_date AND r.emp_id = k.emp_id AND r.sale_type = k.sale_type
        ORDER BY k.shift_date DESC, employee_name, k.sale_type DESC;
      `;

      const dRows = db.prepare(deliveryQuery).all(...dParams) as any[];
      for (const r of dRows) {
        processedRows.push(processStatementRow(r, "delivery", `delivery_${r.employee_id}`));
      }
    }

    processedRows.sort((a, b) => {
      if (a.date !== b.date) return String(b.date).localeCompare(String(a.date));
      if (a.account_type !== b.account_type) return a.account_type === "cashier" ? -1 : 1;
      return String(a.cashier || "").localeCompare(String(b.cashier || ""), "ar");
    });

    res.json(processedRows);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── GET /reports/cashier-invoices ───────────────────────────────────────────
router.get("/reports/cashier-invoices", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  if (!hasCashierPerm(user, "can_view")) return res.status(403).json({ error: "غير مصرح لك" });

  const { startDate, endDate, cashierId } = req.query;
  const target = parseCashierAccountParam(cashierId);
  if (target.mode === "all") {
    return res.json([]);
  }

  try {
    const salesMod = getSqlBusinessDateModifier("sales");
    const salesDateExpr = `date(datetime(o.created_at, '${salesMod}'))`;
    const params: any[] = [];
    let accountFilter = "";

    if (target.mode === "cashier") {
      accountFilter = `AND NOT ${IS_LINKED_DELIVERY_ORDER_SQL} AND o.user_id = ?`;
      params.push(target.userId);
    } else if (target.mode === "delivery_employee") {
      accountFilter = `AND ${IS_LINKED_DELIVERY_ORDER_SQL} AND o.delivery_employee_id = ?`;
      params.push(target.employeeId);
    } else {
      accountFilter = `AND ${IS_LINKED_DELIVERY_ORDER_SQL}`;
    }

    let dateFilter = "";
    if (startDate && endDate) {
      dateFilter = `AND ${salesDateExpr} BETWEEN ? AND ?`;
      params.push(String(startDate), String(endDate));
    }

    const invoices = db.prepare(`
      SELECT
        o.id,
        o.invoice_number,
        o.payment_method,
        o.subtotal,
        o.tax,
        o.discount,
        o.total,
        o.card_amount,
        o.order_type,
        o.delivery_employee_id,
        COALESCE(o.delivery_employee_name, de.name) as delivery_employee_name,
        u.name as cashier_name,
        o.customer_name,
        ${salesDateExpr} as business_date,
        o.created_at,
        COALESCE((
          SELECT SUM(r.total_refund) FROM returns r
          WHERE r.status = 'approved' AND COALESCE(r.is_suspended, 0) = 0 AND (r.order_id = o.id OR (r.invoice_number IS NOT NULL AND r.invoice_number = o.invoice_number))
        ), 0) as already_returned
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      LEFT JOIN hr_employees de ON de.id = o.delivery_employee_id
      WHERE o.status != 'cancelled'
        ${accountFilter}
        ${dateFilter}
      ORDER BY o.id DESC
      LIMIT 300
    `).all(...params);

    res.json(invoices);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /reports/cashier-summary ────────────────────────────────────────────
router.get("/reports/cashier-summary", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  if (!hasCashierPerm(user, "can_view")) return res.status(403).json({ error: "غير مصرح لك" });

  const { startDate, endDate, cashierId } = req.query;
  const target = parseCashierAccountParam(cashierId);
  if (target.mode === "all") {
    return res.json(null);
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    const sDate = String(startDate || today);
    const eDate = String(endDate || today);

    if (target.mode === "delivery_employee") {
      const emp = db.prepare("SELECT * FROM hr_employees WHERE id = ?").get(target.employeeId) as any;
      if (!emp) return res.status(404).json({ error: "موظف التوصيل غير موجود" });
      const summary = computeCashierPeriodSummary(user, target, sDate, eDate);
      return res.json({
        cashier: {
          id: -Number(emp.id),
          account_key: `delivery_${emp.id}`,
          account_type: "delivery",
          name: `حساب التوصيل - ${emp.name}`,
          username: `delivery_${emp.id}`,
          role: "delivery",
          employee_id: Number(emp.id),
          employee_name: emp.name,
          employee_number: emp.employee_number ?? null,
          employee_account_code: emp.account_code ?? null,
          employee_balance: round2(emp.balance || 0),
          default_safe_id: null,
          default_safe_name: "الصندوق الرئيسي",
        },
        start_date: sDate,
        end_date: eDate,
        summary,
      });
    }

    if (target.mode === "delivery_all") {
      const summary = computeCashierPeriodSummary(user, target, sDate, eDate);
      return res.json({
        cashier: {
          id: 0,
          account_key: "delivery_all",
          account_type: "delivery",
          name: "حساب التوصيل (الكل - المربوطين)",
          username: "delivery_all",
          role: "delivery",
          employee_id: null,
          employee_name: null,
          employee_number: null,
          employee_account_code: null,
          employee_balance: 0,
          default_safe_id: null,
          default_safe_name: "الصندوق الرئيسي",
        },
        start_date: sDate,
        end_date: eDate,
        summary,
      });
    }

    const cashierUser = db.prepare(`
      SELECT u.id, u.name, u.username, u.role, u.employee_id, u.default_safe_id,
             emp.name as employee_name, emp.employee_number, emp.account_code as employee_account_code, emp.balance as employee_balance,
             sf.name as default_safe_name
      FROM users u
      LEFT JOIN hr_employees emp ON emp.id = u.employee_id
      LEFT JOIN safes sf ON sf.id = u.default_safe_id
      WHERE u.id = ?
    `).get(target.userId) as any;
    if (!cashierUser) return res.status(404).json({ error: "المستخدم غير موجود" });

    const summary = computeCashierPeriodSummary(user, target, sDate, eDate);

    res.json({
      cashier: {
        ...cashierUser,
        account_key: String(cashierUser.id),
        account_type: "cashier",
      },
      start_date: sDate,
      end_date: eDate,
      summary,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /reports/cashier-reconciliations ────────────────────────────────────
router.get("/reports/cashier-reconciliations", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  if (!hasCashierPerm(user, "can_view")) return res.status(403).json({ error: "غير مصرح لك" });

  const { cashierId, startDate, endDate } = req.query;
  try {
    const target = parseCashierAccountParam(cashierId);
    const conditions: string[] = ["1=1"];
    const params: any[] = [];
    if (target.mode === "cashier") {
      conditions.push("cashier_id = ?");
      params.push(target.userId);
    } else if (target.mode === "delivery_employee") {
      conditions.push("cashier_id = ?");
      params.push(-target.employeeId);
    } else if (target.mode === "delivery_all") {
      conditions.push("cashier_id < 0");
    }
    if (startDate) {
      conditions.push("end_date >= ?");
      params.push(String(startDate));
    }
    if (endDate) {
      conditions.push("start_date <= ?");
      params.push(String(endDate));
    }
    const rows = db.prepare(`
      SELECT * FROM cashier_reconciliations
      WHERE ${conditions.join(" AND ")}
      ORDER BY id DESC
      LIMIT 100
    `).all(...params) as any[];

    res.json(
      rows.map((r) => ({
        ...r,
        account_type: Number(r.cashier_id) < 0 ? "delivery" : "cashier",
        manual_returns: (() => {
          try {
            return r.manual_returns_json ? JSON.parse(r.manual_returns_json) : [];
          } catch {
            return [];
          }
        })(),
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /reports/cashier-reconciliation ────────────────────────────────────
router.post("/reports/cashier-reconciliation", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  if (!hasCashierPerm(user, "can_add")) {
    return res.status(403).json({ error: "غير مصرح لك بترحيل جرد ومطابقة الكاشير" });
  }

  const { cashierId, startDate, endDate, actualCash, safeId, notes } = req.body || {};
  const target = parseCashierAccountParam(cashierId);
  if (target.mode === "all") {
    return res.status(400).json({ error: "يرجى تحديد الكاشير أو حساب التوصيل أولاً" });
  }
  if (target.mode === "delivery_all") {
    return res.status(400).json({ error: "لترحيل المطابقة أو العجز يرجى اختيار موظف توصيل محدد" });
  }

  const actualCashNum = Number(actualCash);
  if (!Number.isFinite(actualCashNum) || actualCashNum < 0) {
    return res.status(400).json({ error: "يرجى إدخال مبلغ نقدي فعلي صحيح (صفر أو أكثر)" });
  }

  const today = new Date().toISOString().slice(0, 10);
  const sDate = String(startDate || today).slice(0, 10);
  const eDate = String(endDate || sDate).slice(0, 10);

  const cleanManualReturns: { invoice_number: string; order_id: number | null; amount: number; reason: string }[] = [];
  const manualReturnsTotal = 0;

  try {
    let isDelivery = false;
    let virtualCashierId = 0;
    let accountDisplay: any = null;
    let employeeId: number | null = null;
    let emp: any = null;
    let defaultSafeId: number | null = null;

    if (target.mode === "delivery_employee") {
      isDelivery = true;
      emp = db.prepare("SELECT * FROM hr_employees WHERE id = ?").get(target.employeeId) as any;
      if (!emp) return res.status(404).json({ error: "موظف التوصيل غير موجود في شؤون الموظفين" });
      employeeId = Number(emp.id);
      virtualCashierId = -employeeId;
      accountDisplay = { id: virtualCashierId, name: `حساب التوصيل - ${emp.name}` };
    } else {
      const cashierUser = db.prepare("SELECT * FROM users WHERE id = ?").get(target.userId) as any;
      if (!cashierUser) return res.status(404).json({ error: "المستخدم/الكاشير غير موجود" });
      virtualCashierId = Number(cashierUser.id);
      accountDisplay = cashierUser;
      employeeId = cashierUser.employee_id ? Number(cashierUser.employee_id) : null;
      emp = employeeId ? (db.prepare("SELECT * FROM hr_employees WHERE id = ?").get(employeeId) as any) : null;
      defaultSafeId = cashierUser.default_safe_id ? Number(cashierUser.default_safe_id) : null;
    }

    const targetSafeId = safeId ? Number(safeId) : defaultSafeId;
    let targetSafe = targetSafeId
      ? (db.prepare("SELECT * FROM safes WHERE id = ?").get(targetSafeId) as any)
      : (db.prepare("SELECT * FROM safes WHERE active = 1 ORDER BY id ASC LIMIT 1").get() as any);
    if (!targetSafe) {
      targetSafe = db.prepare("SELECT * FROM safes ORDER BY id ASC LIMIT 1").get() as any;
    }

    const summary = computeCashierPeriodSummary(user, target, sDate, eDate);
    const expectedCash = round2(summary.expected_cash);
    const actualRounded = round2(actualCashNum);
    const difference = round2(actualRounded - expectedCash);
    const shortageAmount = difference < 0 ? round2(Math.abs(difference)) : 0;
    const overageAmount = difference > 0 ? round2(difference) : 0;
    const status = shortageAmount > 0 ? "shortage_posted" : overageAmount > 0 ? "overage" : "matched";

    if (shortageAmount > 0) {
      if (!employeeId) {
        return res.status(400).json({
          error: `المستخدم "${accountDisplay.name}" غير مرتبط بموظف في شؤون الموظفين. يرجى تفعيل ربطه بموظف أولاً من شاشة إدارة المستخدمين لترحيل العجز (${shortageAmount.toLocaleString()}).`,
        });
      }
      if (!emp) {
        return res.status(404).json({ error: "الموظف المرتبط بهذا الحساب غير موجود في شؤون الموظفين" });
      }
    }

    const nowStr = new Date().toISOString().replace("T", " ").slice(0, 19);
    const seqRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM cashier_reconciliations").get() as any;
    const prefix = isDelivery ? "DR" : "CR";
    const reconNumber = `${prefix}-${eDate.replace(/-/g, "")}-${String(Number(seqRow?.m || 0) + 1).padStart(4, "0")}`;

    const runTx = db.transaction(() => {
      const ins = db.prepare(`
        INSERT INTO cashier_reconciliations (
          reconciliation_number, cashier_id, cashier_name, employee_id, employee_name, employee_number, employee_account_code,
          safe_id, safe_name, start_date, end_date, invoice_count, gross_sales, cash_sales, credit_sales,
          discounts, invoice_returns, manual_returns_total, manual_returns_json, net_sales,
          network_total, deposits_total, expenses_total, expected_cash, actual_cash,
          difference, shortage_amount, overage_amount, status, notes, posted_by, posted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        reconNumber,
        virtualCashierId,
        accountDisplay.name,
        emp ? Number(emp.id) : null,
        emp?.name || null,
        emp?.employee_number || null,
        emp?.account_code || null,
        targetSafe?.id ?? null,
        targetSafe?.name || "الصندوق الرئيسي",
        sDate,
        eDate,
        summary.invoice_count,
        summary.gross_sales,
        summary.cash_sales,
        summary.credit_sales,
        summary.discounts,
        summary.invoice_returns,
        manualReturnsTotal,
        JSON.stringify(cleanManualReturns),
        round2(summary.gross_sales - summary.invoice_returns - manualReturnsTotal - summary.discounts),
        summary.network_total,
        summary.deposits_total,
        summary.expenses_total,
        expectedCash,
        actualRounded,
        difference,
        shortageAmount,
        overageAmount,
        status,
        String(notes || "").trim() || null,
        user.name || "مدير النظام",
        nowStr
      );

      const reconId = Number(ins.lastInsertRowid);
      let journalEntryId: number | null = null;
      let manualLedgerEntryId: number | null = null;
      let empAccountCode: string | null = emp?.account_code || null;

      if (shortageAmount > 0 && emp) {
        const posted = postShortageAccountingEntries({
          reconId,
          reconNumber,
          postingDate: eDate,
          cashierUser: accountDisplay,
          emp,
          targetSafe,
          shortageAmount,
          notes: String(notes || "").trim(),
          actorUser: user,
          isDelivery,
        });
        journalEntryId = posted.journalEntryId;
        manualLedgerEntryId = posted.manualLedgerEntryId;
        empAccountCode = posted.employeeAccountCode;

        db.prepare(`
          UPDATE cashier_reconciliations
          SET journal_entry_id = ?, manual_ledger_entry_id = ?, employee_account_code = ?
          WHERE id = ?
        `).run(journalEntryId, manualLedgerEntryId, empAccountCode, reconId);
      }

      return db.prepare("SELECT * FROM cashier_reconciliations WHERE id = ?").get(reconId) as any;
    });

    const saved = runTx();
    const message =
      shortageAmount > 0
        ? `تم حفظ المطابقة (${saved.reconciliation_number}) وترحيل العجز بمبلغ ${shortageAmount.toLocaleString()} إلى حساب الموظف: ${emp.name}`
        : overageAmount > 0
        ? `تم حفظ المطابقة (${saved.reconciliation_number}) بنجاح مع تسجيل زيادة نقدية بمبلغ ${overageAmount.toLocaleString()}`
        : `تم حفظ المطابقة (${saved.reconciliation_number}) بنجاح — الصندوق مطابق تماماً`;

    res.json({
      success: true,
      message,
      reconciliation: {
        ...saved,
        account_type: isDelivery ? "delivery" : "cashier",
        manual_returns: cleanManualReturns,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /reports/cashier-shortage (backward-compatible) ────────────────────
router.post("/reports/cashier-shortage", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  if (!hasCashierPerm(user, "can_add")) {
    return res.status(403).json({ error: "غير مصرح لك بترحيل العجز" });
  }

  const { cashierId, shortageAmount, notes, date, safeId } = req.body || {};
  const amt = round2(Number(shortageAmount || 0));
  if (!cashierId || amt <= 0) {
    return res.status(400).json({ error: "بيانات العجز غير صالحة" });
  }

  try {
    const target = parseCashierAccountParam(cashierId);
    if (target.mode === "all" || target.mode === "delivery_all") {
      return res.status(400).json({ error: "يرجى تحديد حساب كاشير أو موصل محدد" });
    }

    let isDelivery = false;
    let virtualCashierId = 0;
    let accountDisplay: any = null;
    let employeeId: number | null = null;
    let emp: any = null;
    let defaultSafeId: number | null = null;

    if (target.mode === "delivery_employee") {
      isDelivery = true;
      emp = db.prepare("SELECT * FROM hr_employees WHERE id = ?").get(target.employeeId) as any;
      if (!emp) return res.status(404).json({ error: "موظف التوصيل غير موجود في شؤون الموظفين" });
      employeeId = Number(emp.id);
      virtualCashierId = -employeeId;
      accountDisplay = { id: virtualCashierId, name: `حساب التوصيل - ${emp.name}` };
    } else {
      const cashierUser = db.prepare("SELECT * FROM users WHERE id = ?").get(target.userId) as any;
      if (!cashierUser) return res.status(404).json({ error: "المستخدم/الكاشير غير موجود" });
      virtualCashierId = Number(cashierUser.id);
      accountDisplay = cashierUser;
      employeeId = cashierUser.employee_id ? Number(cashierUser.employee_id) : null;
      if (!employeeId) {
        return res.status(400).json({
          error: `المستخدم "${cashierUser.name}" غير مرتبط بموظف في شؤون الموظفين. يرجى ربطه أولاً من شاشة المستخدمين.`,
        });
      }
      emp = db.prepare("SELECT * FROM hr_employees WHERE id = ?").get(employeeId) as any;
      if (!emp) return res.status(404).json({ error: "الموظف المرتبط بهذا المستخدم غير موجود في شؤون الموظفين" });
      defaultSafeId = cashierUser.default_safe_id ? Number(cashierUser.default_safe_id) : null;
    }

    const targetSafeId = safeId ? Number(safeId) : defaultSafeId;
    let targetSafe = targetSafeId
      ? (db.prepare("SELECT * FROM safes WHERE id = ?").get(targetSafeId) as any)
      : (db.prepare("SELECT * FROM safes WHERE active = 1 ORDER BY id ASC LIMIT 1").get() as any);
    if (!targetSafe) {
      targetSafe = db.prepare("SELECT * FROM safes ORDER BY id ASC LIMIT 1").get() as any;
    }

    const nowStr = new Date().toISOString().replace("T", " ").slice(0, 19);
    const postingDate = String(date || nowStr.slice(0, 10)).slice(0, 10);
    const seqRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM cashier_reconciliations").get() as any;
    const prefix = isDelivery ? "DS" : "CS";
    const reconNumber = `${prefix}-${postingDate.replace(/-/g, "")}-${String(Number(seqRow?.m || 0) + 1).padStart(4, "0")}`;

    const runTx = db.transaction(() => {
      const ins = db.prepare(`
        INSERT INTO cashier_reconciliations (
          reconciliation_number, cashier_id, cashier_name, employee_id, employee_name, employee_number, employee_account_code,
          safe_id, safe_name, start_date, end_date, expected_cash, actual_cash,
          difference, shortage_amount, overage_amount, status, notes, posted_by, posted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'shortage_posted', ?, ?, ?)
      `).run(
        reconNumber,
        virtualCashierId,
        accountDisplay.name,
        employeeId,
        emp.name,
        emp.employee_number || null,
        emp.account_code || null,
        targetSafe?.id ?? null,
        targetSafe?.name || "الصندوق الرئيسي",
        postingDate,
        postingDate,
        amt,
        0,
        -amt,
        amt,
        String(notes || "").trim() || null,
        user.name || "مدير النظام",
        nowStr
      );
      const reconId = Number(ins.lastInsertRowid);
      const posted = postShortageAccountingEntries({
        reconId,
        reconNumber,
        postingDate,
        cashierUser: accountDisplay,
        emp,
        targetSafe,
        shortageAmount: amt,
        notes: String(notes || "").trim(),
        actorUser: user,
        isDelivery,
      });

      db.prepare(`
        UPDATE cashier_reconciliations
        SET journal_entry_id = ?, manual_ledger_entry_id = ?, employee_account_code = ?
        WHERE id = ?
      `).run(posted.journalEntryId, posted.manualLedgerEntryId, posted.employeeAccountCode, reconId);

      return { reconId, reconNumber, ...posted };
    });

    const result = runTx();
    res.json({
      success: true,
      message: `تم ترحيل مبلغ العجز (${amt.toLocaleString()}) بنجاح إلى حساب الموظف: ${emp.name}`,
      reconciliation_number: result.reconNumber,
      journal_entry_id: result.journalEntryId,
      manual_ledger_entry_id: result.manualLedgerEntryId,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /reports/delivery-sales ─────────────────────────────────────────────
// Detailed delivery sales report grouped by driver and separated by cashier who cut each invoice
router.get("/reports/delivery-sales", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
  if (!hasCashierPerm(user, "can_view")) {
    return res.status(403).json({ error: "غير مصرح لك بعرض تقرير مبيعات التوصيل" });
  }

  try {
    const { startDate, endDate, deliveryEmployeeId, cashierId, search } = req.query;
    const salesMod = getSqlBusinessDateModifier("sales");
    const salesDateExpr = `date(datetime(o.created_at, '${salesMod}'))`;

    const where: string[] = ["o.status != 'cancelled'", "o.order_type = 'delivery'"];
    const params: any[] = [];

    if (startDate && endDate) {
      where.push(`${salesDateExpr} BETWEEN ? AND ?`);
      params.push(String(startDate), String(endDate));
    } else if (startDate) {
      where.push(`${salesDateExpr} >= ?`);
      params.push(String(startDate));
    } else if (endDate) {
      where.push(`${salesDateExpr} <= ?`);
      params.push(String(endDate));
    }

    const dFilter = String(deliveryEmployeeId ?? "all").trim();
    if (dFilter === "unlinked") {
      where.push("o.delivery_employee_id IS NULL");
    } else if (dFilter === "linked") {
      where.push("o.delivery_employee_id IS NOT NULL");
    } else if (dFilter && dFilter !== "all") {
      const empId = Number(dFilter);
      if (Number.isFinite(empId) && empId > 0) {
        where.push("o.delivery_employee_id = ?");
        params.push(empId);
      }
    }

    const cFilter = String(cashierId ?? "all").trim();
    if (cFilter && cFilter !== "all") {
      const cId = Number(cFilter);
      if (Number.isFinite(cId) && cId > 0) {
        where.push("o.user_id = ?");
        params.push(cId);
      }
    }

    const q = String(search ?? "").trim();
    if (q) {
      where.push(`(
        o.invoice_number LIKE ?
        OR CAST(o.daily_order_number AS TEXT) LIKE ?
        OR COALESCE(u.name, '') LIKE ?
        OR COALESCE(de.name, o.delivery_employee_name, '') LIKE ?
        OR COALESCE(c.name, '') LIKE ?
        OR COALESCE(o.note, '') LIKE ?
      )`);
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }

    const orders = db.prepare(`
      SELECT
        o.id,
        o.invoice_number,
        o.daily_order_number,
        o.subtotal,
        o.discount,
        o.tax,
        o.total,
        o.payment_method,
        o.cash_amount,
        o.card_amount,
        o.order_type,
        o.note,
        o.created_at,
        COALESCE(o.business_date, ${salesDateExpr}) as business_date,
        o.user_id as cashier_id,
        COALESCE(u.name, 'كاشير') as cashier_name,
        o.delivery_employee_id,
        COALESCE(de.name, o.delivery_employee_name) as delivery_employee_name,
        de.employee_number as delivery_employee_number,
        de.account_code as delivery_employee_account_code,
        c.name as customer_name
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      LEFT JOIN hr_employees de ON de.id = o.delivery_employee_id
      LEFT JOIN customers c ON c.id = o.customer_id
      WHERE ${where.join(" AND ")}
      ORDER BY o.created_at DESC, o.id DESC
    `).all(...params) as any[];

    const orderIds = orders.map((o) => Number(o.id));
    const itemsByOrder = new Map<number, any[]>();
    const returnsByOrder = new Map<number, any[]>();

    if (orderIds.length > 0) {
      const chunkSize = 400;
      for (let i = 0; i < orderIds.length; i += chunkSize) {
        const chunk = orderIds.slice(i, i + chunkSize);
        const ph = chunk.map(() => "?").join(",");
        const itemRows = db.prepare(`
          SELECT
            oi.order_id,
            oi.product_id,
            oi.product_name,
            oi.quantity,
            oi.unit_price,
            oi.total,
            COALESCE(oi.category_name, cat.name) as category_name
          FROM order_items oi
          LEFT JOIN products p ON p.id = oi.product_id
          LEFT JOIN categories cat ON cat.id = COALESCE(oi.category_id, p.category_id)
          WHERE oi.order_id IN (${ph})
          ORDER BY oi.id ASC
        `).all(...chunk) as any[];
        for (const it of itemRows) {
          const oid = Number(it.order_id);
          if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
          itemsByOrder.get(oid)!.push({
            product_id: it.product_id,
            product_name: it.product_name,
            quantity: Number(it.quantity || 0),
            unit_price: round2(it.unit_price),
            total: round2(it.total),
            category_name: it.category_name ?? null,
          });
        }

        const retRows = db.prepare(`
          SELECT
            r.id,
            r.return_number,
            r.order_id,
            r.invoice_number,
            r.total_refund,
            r.payment_method,
            r.reason,
            r.created_at
          FROM returns r
          WHERE r.status = 'approved'
            AND COALESCE(r.is_suspended, 0) = 0
            AND r.order_id IN (${ph})
          ORDER BY r.id ASC
        `).all(...chunk) as any[];
        for (const rr of retRows) {
          const oid = Number(rr.order_id);
          if (!returnsByOrder.has(oid)) returnsByOrder.set(oid, []);
          returnsByOrder.get(oid)!.push({
            id: rr.id,
            return_number: rr.return_number,
            total_refund: round2(rr.total_refund),
            payment_method: rr.payment_method,
            reason: rr.reason,
            created_at: normalizeIsoTimestamp(rr.created_at),
          });
        }
      }
    }

    const driverMap = new Map<string, any>();
    const cashierMap = new Map<number, any>();

    let grossSales = 0;
    let totalDiscounts = 0;
    let totalTax = 0;
    let totalSubtotal = 0;
    let totalSales = 0;
    let totalReturns = 0;
    let cashTotal = 0;
    let cardTotal = 0;
    let creditTotal = 0;
    let linkedTotal = 0;
    let unlinkedTotal = 0;
    let linkedCount = 0;
    let unlinkedCount = 0;

    const detailedInvoices = orders.map((o) => {
      const oid = Number(o.id);
      const items = itemsByOrder.get(oid) || [];
      const rets = returnsByOrder.get(oid) || [];
      const returnedAmount = round2(rets.reduce((s, r) => s + Number(r.total_refund || 0), 0));
      const subtotal = round2(o.subtotal);
      const discount = round2(o.discount);
      const tax = round2(o.tax);
      const total = round2(o.total);
      const gross = round2(subtotal + tax);
      const netTotal = round2(total - returnedAmount);
      const isLinked = o.delivery_employee_id !== null && o.delivery_employee_id !== undefined && Number(o.delivery_employee_id) > 0;

      const pm = String(o.payment_method || "cash");
      const orderCard = pm === "card" ? round2(Number(o.card_amount || 0) || total) : (pm === "split" || pm === "mixed" ? round2(o.card_amount || 0) : 0);
      const orderCredit = pm === "credit" ? total : 0;
      const orderCash = pm === "cash" ? total : (pm === "split" || pm === "mixed" ? round2(o.cash_amount || 0) : 0);

      grossSales += gross;
      totalSubtotal += subtotal;
      totalDiscounts += discount;
      totalTax += tax;
      totalSales += total;
      totalReturns += returnedAmount;
      cashTotal += orderCash;
      cardTotal += orderCard;
      creditTotal += orderCredit;

      if (isLinked) {
        linkedTotal += total;
        linkedCount += 1;
      } else {
        unlinkedTotal += total;
        unlinkedCount += 1;
      }

      const driverKey = isLinked ? `emp_${o.delivery_employee_id}` : "unlinked";
      const driverName = isLinked ? (o.delivery_employee_name || `موصل #${o.delivery_employee_id}`) : "توصيل غير مربوط بموظف";
      if (!driverMap.has(driverKey)) {
        driverMap.set(driverKey, {
          key: driverKey,
          delivery_employee_id: isLinked ? Number(o.delivery_employee_id) : null,
          driver_name: driverName,
          employee_number: o.delivery_employee_number ?? null,
          account_code: o.delivery_employee_account_code ?? null,
          is_unlinked: !isLinked,
          invoice_count: 0,
          gross_sales: 0,
          discounts: 0,
          tax: 0,
          total_sales: 0,
          returns_total: 0,
          net_sales: 0,
          cash_total: 0,
          card_total: 0,
          credit_total: 0,
          cashierMap: new Map<number, any>(),
        });
      }
      const dAgg = driverMap.get(driverKey)!;
      dAgg.invoice_count += 1;
      dAgg.gross_sales = round2(dAgg.gross_sales + gross);
      dAgg.discounts = round2(dAgg.discounts + discount);
      dAgg.tax = round2(dAgg.tax + tax);
      dAgg.total_sales = round2(dAgg.total_sales + total);
      dAgg.returns_total = round2(dAgg.returns_total + returnedAmount);
      dAgg.net_sales = round2(dAgg.net_sales + netTotal);
      dAgg.cash_total = round2(dAgg.cash_total + orderCash);
      dAgg.card_total = round2(dAgg.card_total + orderCard);
      dAgg.credit_total = round2(dAgg.credit_total + orderCredit);

      const cId = Number(o.cashier_id || 0);
      const cName = o.cashier_name || "كاشير";
      if (!dAgg.cashierMap.has(cId)) {
        dAgg.cashierMap.set(cId, {
          cashier_id: cId,
          cashier_name: cName,
          invoice_count: 0,
          total_sales: 0,
          returns_total: 0,
          net_sales: 0,
          cash_total: 0,
          card_total: 0,
          credit_total: 0,
        });
      }
      const dcAgg = dAgg.cashierMap.get(cId)!;
      dcAgg.invoice_count += 1;
      dcAgg.total_sales = round2(dcAgg.total_sales + total);
      dcAgg.returns_total = round2(dcAgg.returns_total + returnedAmount);
      dcAgg.net_sales = round2(dcAgg.net_sales + netTotal);
      dcAgg.cash_total = round2(dcAgg.cash_total + orderCash);
      dcAgg.card_total = round2(dcAgg.card_total + orderCard);
      dcAgg.credit_total = round2(dcAgg.credit_total + orderCredit);

      if (!cashierMap.has(cId)) {
        cashierMap.set(cId, {
          cashier_id: cId,
          cashier_name: cName,
          invoice_count: 0,
          linked_count: 0,
          unlinked_count: 0,
          total_sales: 0,
          returns_total: 0,
          net_sales: 0,
          cash_total: 0,
          card_total: 0,
          credit_total: 0,
        });
      }
      const cAgg = cashierMap.get(cId)!;
      cAgg.invoice_count += 1;
      if (isLinked) cAgg.linked_count += 1;
      else cAgg.unlinked_count += 1;
      cAgg.total_sales = round2(cAgg.total_sales + total);
      cAgg.returns_total = round2(cAgg.returns_total + returnedAmount);
      cAgg.net_sales = round2(cAgg.net_sales + netTotal);
      cAgg.cash_total = round2(cAgg.cash_total + orderCash);
      cAgg.card_total = round2(cAgg.card_total + orderCard);
      cAgg.credit_total = round2(cAgg.credit_total + orderCredit);

      return {
        id: oid,
        invoice_number: o.invoice_number,
        daily_order_number: o.daily_order_number,
        created_at: normalizeIsoTimestamp(o.created_at),
        business_date: o.business_date,
        cashier_id: cId,
        cashier_name: cName,
        delivery_employee_id: isLinked ? Number(o.delivery_employee_id) : null,
        delivery_employee_name: isLinked ? driverName : null,
        is_linked: isLinked,
        payment_method: pm,
        subtotal,
        discount,
        tax,
        total,
        returned_amount: returnedAmount,
        net_total: netTotal,
        customer_name: o.customer_name ?? null,
        note: o.note ?? null,
        items,
        returns: rets,
      };
    });

    const by_driver = Array.from(driverMap.values())
      .map((d) => ({
        key: d.key,
        delivery_employee_id: d.delivery_employee_id,
        driver_name: d.driver_name,
        employee_number: d.employee_number,
        account_code: d.account_code,
        is_unlinked: d.is_unlinked,
        invoice_count: d.invoice_count,
        gross_sales: d.gross_sales,
        discounts: d.discounts,
        tax: d.tax,
        total_sales: d.total_sales,
        returns_total: d.returns_total,
        net_sales: d.net_sales,
        cash_total: d.cash_total,
        card_total: d.card_total,
        credit_total: d.credit_total,
        by_cashier: Array.from(d.cashierMap.values()).sort((a: any, b: any) => b.total_sales - a.total_sales),
      }))
      .sort((a, b) => {
        if (a.is_unlinked !== b.is_unlinked) return a.is_unlinked ? 1 : -1;
        return b.total_sales - a.total_sales;
      });

    const by_cashier = Array.from(cashierMap.values()).sort((a, b) => b.total_sales - a.total_sales);

    const drivers_list = db.prepare(`
      SELECT e.id, e.name, e.employee_number, e.account_code
      FROM hr_employees e
      WHERE e.id IN (
        SELECT DISTINCT delivery_employee_id FROM users WHERE delivery_employee_id IS NOT NULL
        UNION
        SELECT DISTINCT delivery_employee_id FROM orders WHERE order_type = 'delivery' AND delivery_employee_id IS NOT NULL
      )
      ORDER BY e.name ASC
    `).all() as any[];

    const cashiers_list = db.prepare(`
      SELECT DISTINCT u.id, u.name
      FROM users u
      JOIN orders o ON o.user_id = u.id
      WHERE o.status != 'cancelled' AND o.order_type = 'delivery'
      ORDER BY u.name ASC
    `).all() as any[];

    res.json({
      start_date: startDate || null,
      end_date: endDate || null,
      summary: {
        invoice_count: detailedInvoices.length,
        gross_sales: round2(grossSales),
        subtotal: round2(totalSubtotal),
        discounts: round2(totalDiscounts),
        tax: round2(totalTax),
        total_sales: round2(totalSales),
        returns_total: round2(totalReturns),
        net_sales: round2(totalSales - totalReturns),
        cash_total: round2(cashTotal),
        card_total: round2(cardTotal),
        credit_total: round2(creditTotal),
        linked_total: round2(linkedTotal),
        unlinked_total: round2(unlinkedTotal),
        linked_count: linkedCount,
        unlinked_count: unlinkedCount,
        drivers_count: by_driver.filter((d) => !d.is_unlinked).length,
        cashiers_count: by_cashier.length,
      },
      by_driver,
      by_cashier,
      drivers_list,
      cashiers_list,
      invoices: detailedInvoices,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
