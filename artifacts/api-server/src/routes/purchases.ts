import { Router } from "express";
import { db, logAudit, createDoubleEntryJournal } from "../lib/sqlite";
import { runErpAccountingSync, recordSafeOrBankMovement } from "../lib/erp-accounting-sync";
import { getAuthUser } from "./auth";
import { getBusinessDate } from "../lib/business-day";

const router = Router();

function getSupplierSubAccountCode(supplierId?: number | null, supplierName?: string | null): string {
  let supp: any = null;
  if (supplierId) {
    supp = db.prepare("SELECT id, name, account_code, balance FROM suppliers WHERE id = ?").get(supplierId);
  }
  if (!supp && supplierName) {
    supp = db.prepare("SELECT id, name, account_code, balance FROM suppliers WHERE name = ?").get(supplierName.trim());
  }
  if (supp?.account_code) {
    const exists = db.prepare("SELECT code FROM accounts WHERE code = ?").get(supp.account_code) as any;
    if (exists?.code) return exists.code;
  }
  if (supp?.id) {
    const canonicalCode = `211${String(supp.id).padStart(2, "0")}`;
    const existingAcc = db.prepare("SELECT code FROM accounts WHERE code = ?").get(canonicalCode) as any;
    const rawName = String(supp.name || supplierName || `مورد #${supp.id}`).trim();
    const sName = rawName.startsWith("مورد:") ? rawName : `مورد: ${rawName}`;
    if (!existingAcc) {
      try {
        const localCur = resolveLocalCurrencyCode();
        db.prepare(`
          INSERT INTO accounts (code, name, category, type, parent_code, balance, currency, active, is_parent, auto_add, level, description)
          VALUES (?, ?, 'الالتزامات المتداولة - الموردين', 'liability', '21100', ?, ?, 1, 0, 1, 3, ?)
        `).run(canonicalCode, sName, Number(supp.balance || 0), localCur, `حساب الذمم الدائنة للمورد ${rawName}`);
      } catch {
        return "21100";
      }
    }
    try {
      db.prepare("UPDATE suppliers SET account_code = ? WHERE id = ?").run(canonicalCode, supp.id);
    } catch {}
    return canonicalCode;
  }
  return "21100";
}

function getPaymentAccountCode(method?: string | null, customCode?: string | null): string {
  if (customCode && db.prepare("SELECT id FROM accounts WHERE code = ?").get(customCode)) {
    return customCode;
  }
  const m = (method || "cash").toLowerCase();
  if (m === "bank" || m === "bank_transfer" || m === "check" || m === "cheque" || m === "credit_card" || m === "card") {
    return "11200";
  }
  return "11100";
}

function requireAuth(req: any, res: any): any {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: "غير مصرح" });
    return null;
  }
  return user;
}

// ─────────────────────────────────────────────────────────────
// SCHEMA MIGRATIONS (Additive & Idempotent for Purchase Invoices)
// ─────────────────────────────────────────────────────────────
function ensureColumn(table: string, column: string, definition: string): void {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  } catch (err: any) {
    console.warn(`Migration skipped for ${table}.${column}:`, err?.message);
  }
}

function ensurePurchaseInvoiceSchema(): void {
  try {
    ensureColumn("purchase_invoices", "status", "TEXT DEFAULT 'final'");
    ensureColumn("purchase_invoices", "currency", "TEXT");
    ensureColumn("purchase_invoices", "exchange_rate", "REAL DEFAULT 1");
    ensureColumn("purchase_invoices", "safe_id", "INTEGER");
    ensureColumn("purchase_invoices", "cost_center_id", "INTEGER");
    ensureColumn("purchase_invoices", "delegate_id", "INTEGER");
    ensureColumn("purchase_invoices", "delegate_name", "TEXT");
    ensureColumn("purchase_invoices", "manual_ref", "TEXT");
    ensureColumn("purchase_invoices", "discount_percent", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "discount_after_tax", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "tax_rate", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "include_landed_costs", "INTEGER DEFAULT 0");
    ensureColumn("purchase_invoices", "apply_item_discount", "INTEGER DEFAULT 1");
    ensureColumn("purchase_invoices", "line_discounts_total", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "bonus_discount", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "landed_costs_paid", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "landed_costs_unpaid", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "landed_costs_total", "REAL DEFAULT 0");
    ensureColumn("purchase_invoices", "supplier_invoice_date", "TEXT");
    ensureColumn("purchase_invoices", "shipping_ref", "TEXT");
    ensureColumn("purchase_invoices", "invoice_type", "TEXT DEFAULT 'purchase'");
    ensureColumn("purchase_invoices", "check_number", "TEXT");
    ensureColumn("purchase_invoices", "bank_name", "TEXT");
    ensureColumn("purchase_invoices", "details_notes", "TEXT");
    ensureColumn("purchase_invoices", "extra_details", "TEXT");
    ensureColumn("purchase_invoices", "updated_at", "TEXT");
    ensureColumn("purchase_invoices", "unposted_at", "TEXT");
    ensureColumn("purchase_invoices", "unposted_by", "TEXT");
    ensureColumn("purchase_invoices", "unpost_reason", "TEXT");
    ensureColumn("purchase_returns", "unposted_at", "TEXT");
    ensureColumn("purchase_returns", "unposted_by", "TEXT");
    ensureColumn("purchase_returns", "unpost_reason", "TEXT");
    ensureColumn("goods_receipt_notes", "status", "TEXT DEFAULT 'accepted'");
    ensureColumn("goods_receipt_notes", "unposted_at", "TEXT");
    ensureColumn("goods_receipt_notes", "unposted_by", "TEXT");
    ensureColumn("goods_receipt_notes", "unpost_reason", "TEXT");
    ensureColumn("purchase_orders", "unposted_at", "TEXT");
    ensureColumn("purchase_orders", "unposted_by", "TEXT");
    ensureColumn("purchase_orders", "unpost_reason", "TEXT");

    ensureColumn("purchase_invoice_items", "product_code", "TEXT");
    ensureColumn("purchase_invoice_items", "category_name", "TEXT");
    ensureColumn("purchase_invoice_items", "warehouse_id", "INTEGER");
    ensureColumn("purchase_invoice_items", "bonus_qty", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "discount_percent", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "discount_amount", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "expiry_date", "TEXT");
    ensureColumn("purchase_invoice_items", "batch_number", "TEXT");
    ensureColumn("purchase_invoice_items", "serial_numbers", "TEXT");
    ensureColumn("purchase_invoice_items", "tax_rate", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "tax_amount", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "subtotal_after_discount", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "allocated_unpaid_cost", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "allocated_paid_cost", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "allocated_cost", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "landed_unit_cost", "REAL DEFAULT 0");
    ensureColumn("purchase_invoice_items", "new_selling_price", "REAL");
    ensureColumn("purchase_invoice_items", "update_selling_price", "INTEGER DEFAULT 0");
    ensureColumn("purchase_invoice_items", "notes", "TEXT");

    db.exec(`
      CREATE TABLE IF NOT EXISTS purchase_invoice_expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_id INTEGER NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
        expense_kind TEXT NOT NULL DEFAULT 'unpaid',
        expense_type TEXT NOT NULL DEFAULT 'شحن ونقل',
        description TEXT,
        reference_no TEXT,
        beneficiary_name TEXT,
        supplier_id INTEGER,
        payment_method TEXT DEFAULT 'cash',
        safe_id INTEGER,
        account_code TEXT,
        currency TEXT,
        exchange_rate REAL DEFAULT 1,
        amount REAL NOT NULL DEFAULT 0,
        amount_local REAL NOT NULL DEFAULT 0,
        allocation_method TEXT DEFAULT 'by_value',
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE TABLE IF NOT EXISTS user_screen_favorites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        screen_key TEXT NOT NULL,
        screen_title TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        UNIQUE(user_id, screen_key)
      );
    `);
    // Idempotent migration: normalize legacy PINV-* invoice numbers to clean sequential integers (1, 2, 3, ...)
    const legacyRows = db.prepare("SELECT id, invoice_number FROM purchase_invoices WHERE invoice_number LIKE 'PINV-%' ORDER BY id ASC").all() as { id: number; invoice_number: string }[];
    if (legacyRows.length > 0) {
      const existingNumeric = db.prepare("SELECT invoice_number FROM purchase_invoices WHERE invoice_number NOT LIKE 'PINV-%'").all() as { invoice_number: string }[];
      let maxNum = 0;
      for (const r of existingNumeric) {
        const raw = String(r.invoice_number || "").trim();
        if (/^\d+$/.test(raw)) {
          const n = Number(raw);
          if (Number.isFinite(n) && n > maxNum) maxNum = n;
        }
      }
      const migrateTx = db.transaction(() => {
        for (const row of legacyRows) {
          const oldNum = String(row.invoice_number);
          maxNum += 1;
          while (db.prepare("SELECT 1 FROM purchase_invoices WHERE invoice_number = ?").get(String(maxNum))) {
            maxNum += 1;
          }
          const newNum = String(maxNum);
          db.prepare("UPDATE purchase_invoices SET invoice_number = ? WHERE id = ?").run(newNum, row.id);
          try { db.prepare("UPDATE supplier_payments SET reference_number = ?, notes = REPLACE(COALESCE(notes, ''), ?, ?) WHERE invoice_id = ?").run(newNum, oldNum, newNum, row.id); } catch {}
          try {
            db.prepare("UPDATE journal_entries SET reference_no = ?, description = REPLACE(COALESCE(description, ''), ?, ?) WHERE source_type IN ('purchase', 'purchase_expense') AND source_id = ?").run(newNum, oldNum, newNum, row.id);
            db.prepare("UPDATE journal_entries SET reference_no = ?, description = REPLACE(COALESCE(description, ''), ?, ?) WHERE reference_no = ?").run(`${newNum}-EXP`, oldNum, newNum, `${oldNum}-EXP`);
            db.prepare("UPDATE journal_entries SET description = REPLACE(COALESCE(description, ''), ?, ?) WHERE description LIKE ?").run(oldNum, newNum, `%${oldNum}%`);
            db.prepare("UPDATE journal_entry_lines SET description = REPLACE(COALESCE(description, ''), ?, ?) WHERE description LIKE ?").run(oldNum, newNum, `%${oldNum}%`);
          } catch {}
          try {
            db.prepare("UPDATE safe_transactions SET reference_number = ? WHERE reference_number = ?").run(newNum, oldNum);
            db.prepare("UPDATE safe_transactions SET reference_number = REPLACE(reference_number, ?, ?) WHERE reference_number LIKE ?").run(`${oldNum}-EXP-`, `${newNum}-EXP-`, `${oldNum}-EXP-%`);
            db.prepare("UPDATE safe_transactions SET statement = REPLACE(COALESCE(statement, ''), ?, ?) WHERE statement LIKE ?").run(oldNum, newNum, `%${oldNum}%`);
          } catch {}
          try {
            db.prepare("UPDATE stock_movements SET reason = REPLACE(COALESCE(reason, ''), ?, ?) WHERE reason LIKE ?").run(oldNum, newNum, `%${oldNum}%`);
          } catch {}
        }
      });
      migrateTx();
    }
  } catch (err: any) {
    console.error("Failed to ensure purchase invoice schema:", err?.message);
  }
}

function getNextPurchaseInvoiceNumber(): string {
  const rows = db.prepare("SELECT invoice_number FROM purchase_invoices").all() as { invoice_number: string }[];
  let maxNum = 0;
  for (const r of rows) {
    const raw = String(r.invoice_number || "").trim();
    if (/^\d+$/.test(raw)) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (db.prepare("SELECT 1 FROM purchase_invoices WHERE invoice_number = ?").get(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}

ensurePurchaseInvoiceSchema();

function resolveLocalCurrencyCode(): string {
  try {
    const row = db.prepare("SELECT symbol FROM currencies WHERE type = 'local' AND active = 1 ORDER BY id ASC LIMIT 1").get() as any;
    if (row?.symbol && String(row.symbol).trim()) return String(row.symbol).trim().toUpperCase();
  } catch {}
  return "YER";
}

function safeParseJsonArray(raw: any): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x || "").trim()).filter(Boolean);
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x || "").trim()).filter(Boolean);
    } catch {
      return raw.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

function normalizeInvoiceRow(inv: any) {
  const items = (db.prepare("SELECT * FROM purchase_invoice_items WHERE invoice_id = ? ORDER BY id ASC").all(inv.id) as any[]).map((it) => ({
    ...it,
    serial_numbers: safeParseJsonArray(it.serial_numbers),
    bonus_qty: Number(it.bonus_qty) || 0,
    discount_percent: Number(it.discount_percent) || 0,
    discount_amount: Number(it.discount_amount ?? it.discount) || 0,
    tax_rate: Number(it.tax_rate) || 0,
    tax_amount: Number(it.tax_amount ?? it.tax) || 0,
    allocated_unpaid_cost: Number(it.allocated_unpaid_cost) || 0,
    allocated_paid_cost: Number(it.allocated_paid_cost) || 0,
    allocated_cost: Number(it.allocated_cost) || 0,
    landed_unit_cost: Number(it.landed_unit_cost) || Number(it.unit_price) || 0,
    update_selling_price: Number(it.update_selling_price) ? 1 : 0,
  }));
  let expenses: any[] = [];
  try {
    expenses = db.prepare("SELECT * FROM purchase_invoice_expenses WHERE invoice_id = ? ORDER BY id ASC").all(inv.id) as any[];
  } catch {}
  const unpaid_expenses = expenses.filter((e) => e.expense_kind === "unpaid");
  const paid_expenses = expenses.filter((e) => e.expense_kind === "paid");

  return {
    ...inv,
    status: inv.status || "final",
    currency: inv.currency || resolveLocalCurrencyCode(),
    exchange_rate: Number(inv.exchange_rate) || 1,
    include_landed_costs: Number(inv.include_landed_costs) ? true : false,
    apply_item_discount: inv.apply_item_discount === null || inv.apply_item_discount === undefined ? true : Boolean(Number(inv.apply_item_discount)),
    items,
    expenses,
    unpaid_expenses,
    paid_expenses,
  };
}

function upsertWarehouseStock(warehouseId: number, productId: number, delta: number): void {
  try {
    if (!warehouseId || !productId || !delta) return;
    const existing = db.prepare("SELECT id, stock FROM warehouse_stocks WHERE warehouse_id = ? AND product_id = ?").get(warehouseId, productId) as any;
    if (existing) {
      db.prepare("UPDATE warehouse_stocks SET stock = ? WHERE id = ?").run(Math.max(0, (Number(existing.stock) || 0) + delta), existing.id);
    } else if (delta > 0) {
      db.prepare("INSERT INTO warehouse_stocks (warehouse_id, product_id, stock) VALUES (?, ?, ?)").run(warehouseId, productId, delta);
    }
  } catch {}
}

function reversePurchaseInvoiceEffects(inv: any, user: any): void {
  if (!inv) return;
  const status = String(inv.status || "final");
  const invId = Number(inv.id);

  // Reverse stock & warehouse stock if previously posted
  if (status !== "draft" && status !== "cancelled") {
    const oldItems = db.prepare("SELECT * FROM purchase_invoice_items WHERE invoice_id = ?").all(invId) as any[];
    for (const it of oldItems) {
      const prodId = it.product_id ? Number(it.product_id) : null;
      const totalQty = (Number(it.quantity) || 0) + (Number(it.bonus_qty) || 0);
      if (prodId && totalQty > 0) {
        try {
          const prod = db.prepare("SELECT stock FROM products WHERE id = ?").get(prodId) as any;
          if (prod) {
            const prevStock = Number(prod.stock) || 0;
            const newStock = Math.max(0, prevStock - totalQty);
            db.prepare("UPDATE products SET stock = ? WHERE id = ?").run(newStock, prodId);
            db.prepare(`
              INSERT INTO stock_movements (product_id, type, quantity, previous_stock, new_stock, reason, reference_id, user_id, user_name)
              VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?)
            `).run(prodId, totalQty, prevStock, newStock, `عكس/تعديل فاتورة شراء #${inv.invoice_number}`, invId, user.id, user.name);
          }
          const whId = Number(it.warehouse_id || inv.warehouse_id || 1);
          upsertWarehouseStock(whId, prodId, -totalQty);
        } catch {}
      }
    }

    // Reverse supplier balance (remaining portion owed)
    if (inv.supplier_id && Number(inv.remaining_amount) > 0) {
      try {
        db.prepare("UPDATE suppliers SET balance = MAX(0, COALESCE(balance, 0) - ?) WHERE id = ?").run(Number(inv.remaining_amount), Number(inv.supplier_id));
      } catch {}
    }

    // Reverse auto-created payment vouchers linked directly to this invoice number
    try {
      const linkedPays = db.prepare("SELECT * FROM supplier_payments WHERE invoice_id = ? AND reference_number = ?").all(invId, inv.invoice_number) as any[];
      for (const lp of linkedPays) {
        const payJournals = db.prepare("SELECT id FROM journal_entries WHERE source_type = 'voucher' AND source_id = ?").all(lp.id) as any[];
        for (const pj of payJournals) {
          db.prepare("DELETE FROM journal_entry_lines WHERE journal_entry_id = ?").run(pj.id);
          db.prepare("DELETE FROM journal_entries WHERE id = ?").run(pj.id);
        }
        // Reverse safe/bank balance
        const m = String(lp.payment_method || "cash").toLowerCase();
        const isBank = ["bank", "bank_transfer", "check", "cheque", "card", "credit_card"].includes(m);
        if (isBank) {
          const bank = db.prepare("SELECT id FROM bank_accounts WHERE active = 1 ORDER BY id ASC LIMIT 1").get() as any;
          if (bank) db.prepare("UPDATE bank_accounts SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(Number(lp.amount) || 0, bank.id);
        } else {
          const safeId = inv.safe_id ? Number(inv.safe_id) : null;
          const safe = safeId
            ? (db.prepare("SELECT id FROM safes WHERE id = ?").get(safeId) as any)
            : (db.prepare("SELECT id FROM safes ORDER BY id ASC LIMIT 1").get() as any);
          if (safe) db.prepare("UPDATE safes SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(Number(lp.amount) || 0, safe.id);
        }
        db.prepare("DELETE FROM safe_transactions WHERE reference_number = ?").run(lp.payment_number);
        db.prepare("DELETE FROM supplier_payments WHERE id = ?").run(lp.id);
      }
    } catch {}

    // Reverse direct safe movement if no supplier
    if (!inv.supplier_id && Number(inv.paid_amount) > 0) {
      try {
        const m = String(inv.payment_method || "cash").toLowerCase();
        const isBank = ["bank", "bank_transfer", "check", "cheque", "card", "credit_card"].includes(m);
        if (isBank) {
          const bank = db.prepare("SELECT id FROM bank_accounts WHERE active = 1 ORDER BY id ASC LIMIT 1").get() as any;
          if (bank) db.prepare("UPDATE bank_accounts SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(Number(inv.paid_amount) || 0, bank.id);
        } else {
          const safeId = inv.safe_id ? Number(inv.safe_id) : null;
          const safe = safeId
            ? (db.prepare("SELECT id FROM safes WHERE id = ?").get(safeId) as any)
            : (db.prepare("SELECT id FROM safes ORDER BY id ASC LIMIT 1").get() as any);
          if (safe) db.prepare("UPDATE safes SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(Number(inv.paid_amount) || 0, safe.id);
        }
        db.prepare("DELETE FROM safe_transactions WHERE reference_number = ?").run(inv.invoice_number);
      } catch {}
    }

    // Reverse paid landed expenses safe movements
    try {
      const oldPaidExp = db.prepare("SELECT * FROM purchase_invoice_expenses WHERE invoice_id = ? AND expense_kind = 'paid'").all(invId) as any[];
      for (const exp of oldPaidExp) {
        const expAmt = Number(exp.amount_local ?? exp.amount) || 0;
        if (expAmt <= 0) continue;
        const m = String(exp.payment_method || "cash").toLowerCase();
        const isBank = ["bank", "bank_transfer", "check", "cheque", "card", "credit_card"].includes(m);
        if (isBank) {
          const bank = db.prepare("SELECT id FROM bank_accounts WHERE active = 1 ORDER BY id ASC LIMIT 1").get() as any;
          if (bank) db.prepare("UPDATE bank_accounts SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(expAmt, bank.id);
        } else {
          const safeId = exp.safe_id ? Number(exp.safe_id) : (inv.safe_id ? Number(inv.safe_id) : null);
          const safe = safeId
            ? (db.prepare("SELECT id FROM safes WHERE id = ?").get(safeId) as any)
            : (db.prepare("SELECT id FROM safes ORDER BY id ASC LIMIT 1").get() as any);
          if (safe) db.prepare("UPDATE safes SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(expAmt, safe.id);
        }
      }
      db.prepare("DELETE FROM safe_transactions WHERE reference_number LIKE ?").run(`${inv.invoice_number}-EXP-%`);
    } catch {}

    // Reverse journal entries created for this purchase invoice
    try {
      const journals = db.prepare("SELECT id FROM journal_entries WHERE source_type IN ('purchase', 'purchase_expense') AND source_id = ?").all(invId) as any[];
      for (const j of journals) {
        db.prepare("DELETE FROM journal_entry_lines WHERE journal_entry_id = ?").run(j.id);
        db.prepare("DELETE FROM journal_entries WHERE id = ?").run(j.id);
      }
    } catch {}
  }
}

interface ComputedInvoiceResult {
  items: any[];
  unpaidExpenses: any[];
  paidExpenses: any[];
  subtotal: number;
  lineDiscountsTotal: number;
  bonusDiscount: number;
  headerDiscount: number;
  headerDiscountPercent: number;
  taxRate: number;
  taxAmount: number;
  unpaidLandedTotal: number;
  paidLandedTotal: number;
  landedTotal: number;
  discountAfterTax: number;
  netTotal: number;
  totalPieces: number;
}

function computeInvoiceTotals(body: any): ComputedInvoiceResult {
  const rawItems: any[] = Array.isArray(body.items) ? body.items : [];
  const rawUnpaid: any[] = Array.isArray(body.unpaid_expenses) ? body.unpaid_expenses : [];
  const rawPaid: any[] = Array.isArray(body.paid_expenses) ? body.paid_expenses : [];
  const applyItemDiscount = body.apply_item_discount !== undefined ? Boolean(body.apply_item_discount) : true;
  const includeLandedCosts = Boolean(body.include_landed_costs);
  const invExchangeRate = Math.max(0.0001, Number(body.exchange_rate) || 1);

  const normalizeExpense = (e: any, kind: "paid" | "unpaid") => {
    const amount = Math.max(0, Number(e.amount) || 0);
    const rate = Math.max(0.0001, Number(e.exchange_rate) || invExchangeRate || 1);
    // Keep amount_local relative to invoice currency ratio if different; otherwise amount itself
    const amountLocal = Number(e.amount_local) > 0 ? Number(e.amount_local) : (amount * (rate / invExchangeRate));
    return {
      expense_kind: kind,
      expense_type: String(e.expense_type || "شحن ونقل").trim(),
      description: e.description ? String(e.description).trim() : null,
      reference_no: e.reference_no ? String(e.reference_no).trim() : null,
      beneficiary_name: e.beneficiary_name ? String(e.beneficiary_name).trim() : null,
      supplier_id: e.supplier_id && !isNaN(Number(e.supplier_id)) ? Number(e.supplier_id) : null,
      payment_method: String(e.payment_method || (kind === "paid" ? "cash" : "credit")),
      safe_id: e.safe_id && !isNaN(Number(e.safe_id)) ? Number(e.safe_id) : null,
      account_code: e.account_code ? String(e.account_code).trim() : null,
      currency: e.currency ? String(e.currency).trim() : (body.currency || resolveLocalCurrencyCode()),
      exchange_rate: rate,
      amount,
      amount_local: Number(amountLocal.toFixed(4)),
      allocation_method: ["by_value", "by_qty", "equal"].includes(e.allocation_method) ? e.allocation_method : "by_value",
      notes: e.notes ? String(e.notes).trim() : null,
    };
  };

  const unpaidExpenses = rawUnpaid.map((e) => normalizeExpense(e, "unpaid")).filter((e) => e.amount > 0);
  const paidExpenses = rawPaid.map((e) => normalizeExpense(e, "paid")).filter((e) => e.amount > 0);

  // Backwards compatibility for legacy shipping_cost / additional_expenses fields
  const legacyShip = Number(body.shipping_cost) || 0;
  const legacyExtra = Number(body.additional_expenses) || 0;
  let unpaidLandedTotal = unpaidExpenses.reduce((s, e) => s + e.amount_local, 0);
  let paidLandedTotal = paidExpenses.reduce((s, e) => s + e.amount_local, 0);
  if (unpaidExpenses.length === 0 && paidExpenses.length === 0 && (legacyShip > 0 || legacyExtra > 0)) {
    paidLandedTotal = legacyShip + legacyExtra;
  }
  const landedTotal = Number((unpaidLandedTotal + paidLandedTotal).toFixed(4));

  let grossSubtotal = 0;
  let lineDiscountsTotal = 0;
  let bonusDiscount = 0;
  let totalPieces = 0;
  let sumTaxFromItems = 0;
  let hasExplicitItemTax = false;

  const computedItems = rawItems.map((it) => {
    const qty = Math.max(0, Number(it.quantity) || 0);
    const bonusQty = Math.max(0, Number(it.bonus_qty) || 0);
    const price = Math.max(0, Number(it.unit_price) || 0);
    const lineGross = qty * price;
    const discPct = Math.max(0, Math.min(100, Number(it.discount_percent) || 0));
    const rawDiscAmt = it.discount_amount !== undefined ? Number(it.discount_amount) : (it.discount !== undefined ? Number(it.discount) : 0);
    const lineDisc = applyItemDiscount
      ? (rawDiscAmt > 0 ? Math.min(lineGross, rawDiscAmt) : (discPct > 0 ? Number(((lineGross * discPct) / 100).toFixed(4)) : 0))
      : 0;
    const effectiveDiscPct = lineGross > 0 ? Number(((lineDisc / lineGross) * 100).toFixed(4)) : discPct;
    const subAfterDisc = Math.max(0, lineGross - lineDisc);

    const itemTaxRate = Number(it.tax_rate) || 0;
    const hasLineTax = it.tax_amount !== undefined || it.tax !== undefined;
    let itemTax = 0;
    if (hasLineTax) {
      hasExplicitItemTax = true;
      itemTax = Math.max(0, Number(it.tax_amount ?? it.tax) || 0);
    } else if (itemTaxRate > 0) {
      hasExplicitItemTax = true;
      itemTax = Number(((subAfterDisc * itemTaxRate) / 100).toFixed(4));
    }

    grossSubtotal += lineGross;
    lineDiscountsTotal += lineDisc;
    bonusDiscount += bonusQty * price;
    totalPieces += qty + bonusQty;
    sumTaxFromItems += itemTax;

    return {
      ...it,
      quantity: qty,
      bonus_qty: bonusQty,
      unit_price: price,
      discount_percent: effectiveDiscPct,
      discount_amount: Number(lineDisc.toFixed(4)),
      subtotal_after_discount: Number(subAfterDisc.toFixed(4)),
      tax_rate: itemTaxRate,
      tax_amount: Number(itemTax.toFixed(4)),
      line_total_incl_tax: Number((subAfterDisc + itemTax).toFixed(4)),
      serial_numbers: safeParseJsonArray(it.serial_numbers),
    };
  });

  const subtotalAfterLineDisc = Math.max(0, grossSubtotal - lineDiscountsTotal);

  const headerDiscountPct = Math.max(0, Math.min(100, Number(body.discount_percent) || 0));
  let headerDiscount = Math.max(0, Number(body.discount) || 0);
  if (headerDiscount === 0 && headerDiscountPct > 0) {
    headerDiscount = Number(((subtotalAfterLineDisc * headerDiscountPct) / 100).toFixed(4));
  }
  const effectiveHeaderDiscPct = subtotalAfterLineDisc > 0 ? Number(((headerDiscount / subtotalAfterLineDisc) * 100).toFixed(4)) : headerDiscountPct;

  const taxableBase = Math.max(0, subtotalAfterLineDisc - headerDiscount);
  const taxRate = body.tax_rate !== undefined ? Math.max(0, Number(body.tax_rate) || 0) : 0;

  let taxAmount = 0;
  if (body.tax !== undefined && body.tax !== null && body.tax !== "") {
    taxAmount = Math.max(0, Number(body.tax) || 0);
  } else if (hasExplicitItemTax && sumTaxFromItems > 0) {
    taxAmount = Number(sumTaxFromItems.toFixed(4));
  } else if (taxRate > 0) {
    taxAmount = Number(((taxableBase * taxRate) / 100).toFixed(4));
  }

  const discountAfterTax = Math.max(0, Number(body.discount_after_tax) || 0);
  const addLandedToInvoiceTotal = includeLandedCosts ? 0 : 0; // Landed costs are capitalized into item cost separately (or paid/accrued via expense lines)
  const netTotal = Math.max(0, Number((taxableBase + taxAmount - discountAfterTax + addLandedToInvoiceTotal + (legacyShip + legacyExtra > 0 && unpaidExpenses.length === 0 && paidExpenses.length === 0 ? legacyShip + legacyExtra : 0)).toFixed(4)));

  // Allocate landed costs across items
  const totalBaseValue = computedItems.reduce((s, it) => s + it.subtotal_after_discount, 0);
  const totalBaseQty = computedItems.reduce((s, it) => s + it.quantity + it.bonus_qty, 0);
  const itemCount = Math.max(1, computedItems.length);

  const allocationMethod = unpaidExpenses[0]?.allocation_method || paidExpenses[0]?.allocation_method || "by_value";

  const itemsWithAllocation = computedItems.map((it) => {
    const qtyAll = it.quantity + it.bonus_qty;
    let weight = 1 / itemCount;
    if (allocationMethod === "by_qty" && totalBaseQty > 0) {
      weight = qtyAll / totalBaseQty;
    } else if (totalBaseValue > 0) {
      weight = it.subtotal_after_discount / totalBaseValue;
    } else if (totalBaseQty > 0) {
      weight = qtyAll / totalBaseQty;
    }

    const allocUnpaid = Number((unpaidLandedTotal * weight).toFixed(4));
    const allocPaid = Number((paidLandedTotal * weight).toFixed(4));
    const allocTotal = Number((allocUnpaid + allocPaid).toFixed(4));
    const effectiveUnitCost = qtyAll > 0
      ? Number(((it.subtotal_after_discount + (includeLandedCosts ? allocTotal : 0)) / qtyAll).toFixed(4))
      : it.unit_price;

    return {
      ...it,
      allocated_unpaid_cost: allocUnpaid,
      allocated_paid_cost: allocPaid,
      allocated_cost: allocTotal,
      landed_unit_cost: effectiveUnitCost,
    };
  });

  return {
    items: itemsWithAllocation,
    unpaidExpenses,
    paidExpenses,
    subtotal: Number(grossSubtotal.toFixed(4)),
    lineDiscountsTotal: Number(lineDiscountsTotal.toFixed(4)),
    bonusDiscount: Number(bonusDiscount.toFixed(4)),
    headerDiscount: Number(headerDiscount.toFixed(4)),
    headerDiscountPercent: effectiveHeaderDiscPct,
    taxRate,
    taxAmount: Number(taxAmount.toFixed(4)),
    unpaidLandedTotal: Number(unpaidLandedTotal.toFixed(4)),
    paidLandedTotal: Number(paidLandedTotal.toFixed(4)),
    landedTotal,
    discountAfterTax: Number(discountAfterTax.toFixed(4)),
    netTotal,
    totalPieces: Number(totalPieces.toFixed(4)),
  };
}

function applyPurchaseInvoiceEffects(invId: number, invNum: string, payload: any, computed: ComputedInvoiceResult, user: any): { supplierAccCode: string } {
  const actualSupplierId = payload.actualSupplierId;
  const supName = payload.supName;
  const invDateStr = payload.invoice_date;
  const paymentMethod = payload.payment_method || "credit";
  const paid = payload.paid;
  const remaining = payload.remaining;
  const safeId = payload.safe_id ? Number(payload.safe_id) : null;
  const defaultWarehouseId = payload.warehouse_id ? Number(payload.warehouse_id) : 1;
  const includeLandedCosts = Boolean(payload.include_landed_costs);
  const currencyCode = payload.currency || resolveLocalCurrencyCode();

  // Update Stock, Warehouse Stock, Product Cost & Optional Selling Price
  for (const it of computed.items) {
    const prodId = it.product_id && !isNaN(Number(it.product_id)) ? Number(it.product_id) : null;
    const totalQty = (Number(it.quantity) || 0) + (Number(it.bonus_qty) || 0);
    const whId = Number(it.warehouse_id || defaultWarehouseId || 1);
    if (prodId && totalQty > 0) {
      try {
        const prod = db.prepare("SELECT stock, cost, price FROM products WHERE id = ?").get(prodId) as any;
        const prevStock = Number(prod?.stock) || 0;
        const newStock = prevStock + totalQty;
        const newCost = includeLandedCosts ? Number(it.landed_unit_cost || it.unit_price) : Number(it.unit_price || prod?.cost || 0);

        if (it.update_selling_price && Number(it.new_selling_price) > 0) {
          db.prepare("UPDATE products SET stock = ?, cost = ?, price = ? WHERE id = ?").run(newStock, newCost, Number(it.new_selling_price), prodId);
        } else {
          db.prepare("UPDATE products SET stock = ?, cost = ? WHERE id = ?").run(newStock, newCost, prodId);
        }

        if (it.expiry_date) {
          try { db.prepare("UPDATE products SET expiry_date = ? WHERE id = ?").run(it.expiry_date, prodId); } catch {}
        }
        if (it.batch_number) {
          try { db.prepare("UPDATE products SET batch_number = ? WHERE id = ?").run(it.batch_number, prodId); } catch {}
        }

        upsertWarehouseStock(whId, prodId, totalQty);

        db.prepare(`
          INSERT INTO stock_movements (product_id, type, quantity, previous_stock, new_stock, reason, reference_id, user_id, user_name)
          VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          prodId,
          totalQty,
          prevStock,
          newStock,
          `فاتورة شراء #${invNum}${it.bonus_qty > 0 ? ` (شامل مجاني ${it.bonus_qty})` : ""}`,
          invId,
          user.id,
          user.name
        );
      } catch {}
    }
  }

  // Update supplier balance (remaining owed)
  if (actualSupplierId && remaining > 0) {
    try {
      db.prepare("UPDATE suppliers SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(remaining, actualSupplierId);
    } catch {}
  }

  const supplierAccCode = actualSupplierId ? getSupplierSubAccountCode(actualSupplierId, supName) : "21100";
  const payAccCode = getPaymentAccountCode(paymentMethod, payload.payment_account_code);
  const netInventoryAmount = Math.max(0, computed.netTotal - computed.taxAmount);

  try {
    const journalLines: { account_code: string; debit: number; credit: number; description?: string }[] = [];
    if (netInventoryAmount > 0) {
      journalLines.push({
        account_code: "11300",
        debit: netInventoryAmount,
        credit: 0,
        description: `توريد بضاعة للمخزن (المخزون السلعي) - فاتورة مشتريات ${invNum}`
      });
    }
    if (computed.taxAmount > 0) {
      journalLines.push({
        account_code: "11500",
        debit: computed.taxAmount,
        credit: 0,
        description: `ضريبة القيمة المضافة للمشتريات (مدخلات) - فاتورة ${invNum}`
      });
    }

    if (actualSupplierId) {
      journalLines.push({
        account_code: supplierAccCode,
        debit: 0,
        credit: computed.netTotal,
        description: `استحقاق فاتورة مشتريات رقم ${invNum} للمورد ${supName}`
      });
    } else {
      journalLines.push({
        account_code: remaining > 0 ? "21100" : payAccCode,
        debit: 0,
        credit: computed.netTotal,
        description: `سداد فاتورة مشتريات مباشرة رقم ${invNum} - ${supName}`
      });
    }

    if (journalLines.length >= 2) {
      createDoubleEntryJournal(
        invDateStr,
        `فاتورة مشتريات رقم ${invNum} - المورد: ${supName} (${currencyCode})`,
        "purchase",
        invId,
        journalLines,
        { reference_no: invNum, doc_type: "فاتورة مشتريات", entry_class: "مشتريات" }
      );
    }

    // Paid / Unpaid landed expenses accounting entries
    if (computed.landedTotal > 0 && (computed.paidExpenses.length > 0 || computed.unpaidExpenses.length > 0)) {
      const expLines: { account_code: string; debit: number; credit: number; description?: string }[] = [];
      const fallbackExpAcc = (["51200", "53000", "52000", "11300"] as const).find((code) =>
        Boolean(db.prepare("SELECT id FROM accounts WHERE code = ?").get(code))
      ) || "11300";
      const debitAccount = includeLandedCosts ? "11300" : fallbackExpAcc;
      const totalExp = computed.paidLandedTotal + computed.unpaidLandedTotal;
      if (totalExp > 0) {
        expLines.push({
          account_code: debitAccount,
          debit: totalExp,
          credit: 0,
          description: includeLandedCosts
            ? `تحميل تكاليف ومصاريف شراء على المخزون - فاتورة ${invNum}`
            : `مصاريف وتكاليف شراء إضافية - فاتورة ${invNum}`
        });
      }
      if (computed.unpaidLandedTotal > 0) {
        expLines.push({
          account_code: "21100",
          debit: 0,
          credit: computed.unpaidLandedTotal,
          description: `تكاليف ومصاريف شراء غير مدفوعة (مستحقة) - فاتورة ${invNum}`
        });
      }
      if (computed.paidLandedTotal > 0) {
        expLines.push({
          account_code: payAccCode,
          debit: 0,
          credit: computed.paidLandedTotal,
          description: `تكاليف ومصاريف شراء مدفوعة - فاتورة ${invNum}`
        });
      }
      if (expLines.length >= 2) {
        createDoubleEntryJournal(
          invDateStr,
          `تكاليف ومصاريف فاتورة مشتريات ${invNum}`,
          "purchase_expense",
          invId,
          expLines,
          { reference_no: `${invNum}-EXP`, doc_type: "تكاليف مشتريات", entry_class: "مشتريات" }
        );
      }

      // Record safe/bank movements for paid landed expenses
      computed.paidExpenses.forEach((exp, idx) => {
        if (exp.amount_local <= 0) return;
        recordSafeOrBankMovement(db as any, {
          method: exp.payment_method || "cash",
          safe_id: exp.safe_id || safeId,
          amount: exp.amount_local,
          direction: "out",
          statement: `مصاريف فاتورة شراء ${invNum}: ${exp.expense_type}${exp.description ? ` - ${exp.description}` : ""}`,
          reference_number: `${invNum}-EXP-${idx + 1}`,
          user_id: user.id,
          user_name: user.name
        });
      });
    }

    // Payment voucher & safe/bank movement for paid portion of invoice
    if (actualSupplierId && paid > 0) {
      const payMaxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM supplier_payments").get() as { m: number };
      let paySeq = (payMaxRow?.m || 0) + 1;
      let autoPayNum = `SPAY-${String(paySeq).padStart(5, "0")}`;
      while (db.prepare("SELECT 1 FROM supplier_payments WHERE payment_number = ?").get(autoPayNum)) {
        paySeq++;
        autoPayNum = `SPAY-${String(paySeq).padStart(5, "0")}`;
      }
      const payRes = db.prepare(`
        INSERT INTO supplier_payments (payment_number, supplier_id, supplier_name, invoice_id, payment_date, amount, payment_method, check_number, bank_name, reference_number, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        autoPayNum,
        actualSupplierId,
        supName,
        invId,
        invDateStr,
        paid,
        paymentMethod === "credit" ? "cash" : paymentMethod,
        payload.check_number || null,
        payload.bank_name || null,
        invNum,
        `دفعة مسددة مع فاتورة المشتريات رقم ${invNum}`
      );

      createDoubleEntryJournal(
        invDateStr,
        `سند صرف سداد دفعة فاتورة مشتريات ${invNum} للمورد ${supName} (#${autoPayNum})`,
        "voucher",
        payRes.lastInsertRowid as number,
        [
          {
            account_code: supplierAccCode,
            debit: paid,
            credit: 0,
            description: `سداد دفعة من فاتورة المشتريات ${invNum} للمورد ${supName}`
          },
          {
            account_code: payAccCode,
            debit: 0,
            credit: paid,
            description: `صرف مقابل فاتورة المشتريات ${invNum} (${payAccCode === "11200" ? "البنك" : "الصندوق الرئيسي"})`
          }
        ],
        { reference_no: autoPayNum, doc_type: "سند صرف مورد", entry_class: "مشتريات" }
      );

      recordSafeOrBankMovement(db as any, {
        method: payAccCode === "11200" ? "bank" : "cash",
        safe_id: safeId,
        amount: paid,
        direction: "out",
        statement: `سداد دفعة فاتورة مشتريات رقم ${invNum} للمورد ${supName}`,
        reference_number: autoPayNum,
        user_id: user.id,
        user_name: user.name
      });
    } else if (!actualSupplierId && paid > 0) {
      recordSafeOrBankMovement(db as any, {
        method: payAccCode === "11200" ? "bank" : "cash",
        safe_id: safeId,
        amount: paid,
        direction: "out",
        statement: `سداد فاتورة مشتريات مباشرة رقم ${invNum} - ${supName}`,
        reference_number: invNum,
        user_id: user.id,
        user_name: user.name
      });
    }
  } catch (journalErr: any) {
    console.error("Accounting journal failed:", journalErr.message);
  }

  return { supplierAccCode };
}

// ─────────────────────────────────────────────────────────────
// 1. DASHBOARD & OVERVIEW INDICATORS (لوحة تحكم المشتريات)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/dashboard", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const today = getBusinessDate("purchases");
    const thisMonth = today.slice(0, 7);
    const thisYear = today.slice(0, 4);

    // Purchase Totals
    const todayPurchases = (db.prepare(`
      SELECT COALESCE(SUM(total), 0) as total FROM purchase_invoices WHERE invoice_date LIKE ?
    `).get(`${today}%`) as any).total;

    const monthPurchases = (db.prepare(`
      SELECT COALESCE(SUM(total), 0) as total FROM purchase_invoices WHERE invoice_date LIKE ?
    `).get(`${thisMonth}%`) as any).total;

    const yearPurchases = (db.prepare(`
      SELECT COALESCE(SUM(total), 0) as total FROM purchase_invoices WHERE invoice_date LIKE ?
    `).get(`${thisYear}%`) as any).total;

    // Counts
    const poCount = (db.prepare(`SELECT COUNT(*) as c FROM purchase_orders`).get() as any).c;
    const pendingPrCount = (db.prepare(`SELECT COUNT(*) as c FROM purchase_requests WHERE status IN ('pending_approval', 'review', 'draft')`).get() as any).c;
    const openPoCount = (db.prepare(`SELECT COUNT(*) as c FROM purchase_orders WHERE status IN ('pending', 'under_review', 'approved', 'sent', 'in_transit', 'partially_received')`).get() as any).c;
    const completedPoCount = (db.prepare(`SELECT COUNT(*) as c FROM purchase_orders WHERE status IN ('received', 'completed')`).get() as any).c;

    const totalReturns = (db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM purchase_returns`).get() as any).total;
    const supplierPayables = (db.prepare(`SELECT COALESCE(SUM(remaining_amount), 0) as total FROM purchase_invoices WHERE payment_status != 'paid'`).get() as any).total;
    const supplierTotalPaid = (db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM supplier_payments`).get() as any).total;

    // Top Suppliers
    const topSuppliers = db.prepare(`
      SELECT s.id, s.name, COUNT(pi.id) as invoice_count, COALESCE(SUM(pi.total), 0) as total_purchases
      FROM suppliers s
      LEFT JOIN purchase_invoices pi ON pi.supplier_id = s.id
      GROUP BY s.id
      ORDER BY total_purchases DESC
      LIMIT 5
    `).all();

    // Top Purchased Items
    const topItems = db.prepare(`
      SELECT p.id, p.name, COALESCE(SUM(item.quantity), 0) as total_qty, COALESCE(SUM(item.total), 0) as total_cost
      FROM products p
      JOIN purchase_invoice_items item ON item.product_id = p.id
      GROUP BY p.id
      ORDER BY total_qty DESC
      LIMIT 5
    `).all();

    // Items with Price Surge
    const priceSurges = db.prepare(`
      SELECT p.id, p.name, p.cost as current_cost,
        (SELECT pii.unit_price FROM purchase_invoice_items pii JOIN purchase_invoices pi ON pi.id = pii.invoice_id WHERE pii.product_id = p.id ORDER BY pi.invoice_date DESC LIMIT 1 OFFSET 1) as prev_cost
      FROM products p
      WHERE prev_cost IS NOT NULL AND current_cost > prev_cost
      LIMIT 5
    `).all().map((i: any) => ({
      ...i,
      diff: i.current_cost - (i.prev_cost || 0),
      percentage: i.prev_cost ? Math.round(((i.current_cost - i.prev_cost) / i.prev_cost) * 100) : 0
    }));

    // Items needing reorder
    const itemsNeedingReorder = db.prepare(`
      SELECT id, name, stock, min_stock, cost
      FROM products
      WHERE COALESCE(stock, 0) <= COALESCE(min_stock, 10) AND active = 1
      ORDER BY stock ASC
      LIMIT 8
    `).all();

    res.json({
      todayPurchases,
      monthPurchases,
      yearPurchases,
      poCount,
      pendingPrCount,
      openPoCount,
      completedPoCount,
      totalReturns,
      supplierPayables,
      supplierTotalPaid,
      topSuppliers,
      topItems,
      priceSurges,
      itemsNeedingReorder
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 2. PURCHASE REQUESTS (طلبات الشراء)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/requests", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const requests = db.prepare(`
      SELECT pr.*, b.name as branch_name, w.name as warehouse_name
      FROM purchase_requests pr
      LEFT JOIN branches b ON b.id = pr.branch_id
      LEFT JOIN warehouses w ON w.id = pr.warehouse_id
      ORDER BY pr.created_at DESC
    `).all();

    const result = requests.map((pr: any) => ({
      ...pr,
      items: db.prepare("SELECT * FROM purchase_request_items WHERE pr_id = ?").all(pr.id)
    }));

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/requests", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { requester_name, department, branch_id, warehouse_id, request_date, need_date, priority, reason, items, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "يجب اختيار صنف واحد على الأقل في طلب الشراء" });
    return;
  }

  try {
    const countRow = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM purchase_requests").get() as { next_id: number };
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const prNumber = `PR-${String(countRow?.next_id || 1).padStart(5, "0")}-${randSuffix.toString().slice(-2)}`;

    const r = db.prepare(`
      INSERT INTO purchase_requests (pr_number, requester_name, department, branch_id, warehouse_id, request_date, need_date, priority, reason, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?)
    `).run(
      prNumber,
      requester_name?.trim() || user.name || "المستودع",
      department || "المخازن",
      branch_id ? Number(branch_id) : 1,
      warehouse_id ? Number(warehouse_id) : 1,
      request_date || new Date().toISOString().slice(0, 10),
      need_date || null,
      priority || "عادي",
      reason || "استكمال حد المخزون والاحتياج",
      notes || null
    );

    const prId = r.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO purchase_request_items (pr_id, product_id, product_name, unit, requested_qty, need_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const it of items) {
      const prodName = (it.product_name || (it.product_id ? (db.prepare("SELECT name FROM products WHERE id = ?").get(it.product_id) as any)?.name : null) || "صنف مستودعي").trim();
      insertItem.run(
        prId,
        it.product_id ? Number(it.product_id) : null,
        prodName,
        it.unit || "كجم",
        Number(it.requested_qty) || 1,
        it.need_date || need_date || null,
        it.notes || null
      );
    }

    logAudit(user.id, user.name, "طلب شراء", `إنشاء طلب شراء رقم ${prNumber}`);
    res.status(201).json({ id: prId, pr_number: prNumber, status: "pending_approval" });
  } catch (err: any) {
    console.error("Error creating PR:", err);
    res.status(500).json({ error: "فشل في إنشاء طلب الشراء: " + err.message });
  }
});

router.post("/purchases/requests/:id/status", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { status, notes } = req.body;
  const prId = req.params.id;

  try {
    db.prepare(`
      UPDATE purchase_requests
      SET status = ?, approved_by = ?, approval_date = ?, notes = COALESCE(?, notes), updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      status,
      user.name,
      new Date().toISOString().slice(0, 10),
      notes || null,
      prId
    );

    logAudit(user.id, user.name, "تحديث طلب شراء", `تحديث حالة طلب الشراء #${prId} إلى ${status}`);
    res.json({ success: true, status });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 3. AUTO PURCHASE REORDER ALERTS (طلب الشراء التلقائي)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/auto-reorder", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const lowStockItems = db.prepare(`
      SELECT p.id as product_id, p.name as product_name, p.stock as current_stock,
             COALESCE(p.min_stock, 10) as min_stock, (COALESCE(p.min_stock, 10) * 3) as max_stock,
             p.cost as last_unit_cost,
             (SELECT s.name FROM suppliers s JOIN purchase_orders po ON po.supplier_id = s.id JOIN purchase_order_items poi ON poi.purchase_order_id = po.id WHERE poi.product_id = p.id ORDER BY po.created_at DESC LIMIT 1) as preferred_supplier
      FROM products p
      WHERE COALESCE(p.stock, 0) <= COALESCE(p.min_stock, 10) AND p.active = 1
      ORDER BY p.stock ASC
    `).all();

    const suggestions = lowStockItems.map((item: any) => {
      const suggestedQty = Math.max(10, item.max_stock - item.current_stock);
      return {
        ...item,
        suggested_qty: suggestedQty,
        estimated_total: suggestedQty * (item.last_unit_cost || 0),
        reason: `المخزون الحالي (${item.current_stock}) أقل من/يساوي الحد الأدنى (${item.min_stock})`
      };
    });

    res.json(suggestions);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/auto-reorder/create-pr", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { items } = req.body;
  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "اختر الأصناف المراد توليد طلب شراء تلقائي لها" });
    return;
  }

  try {
    const countRow = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM purchase_requests").get() as { next_id: number };
    const randSuffix = Math.floor(100 + Math.random() * 900);
    const prNumber = `PR-AUTO-${String(countRow?.next_id || 1).padStart(4, "0")}-${randSuffix}`;

    const r = db.prepare(`
      INSERT INTO purchase_requests (pr_number, requester_name, department, branch_id, warehouse_id, request_date, priority, reason, status, notes)
      VALUES (?, ?, 'المخازن', 1, 1, ?, 'عالي', 'توليد تلقائي بناءً على تنبيهات الحد الأدنى للمخزون', 'pending_approval', 'طلب آلي ذكي')
    `).run(prNumber, user.name || "النظام", new Date().toISOString().slice(0, 10));

    const prId = r.lastInsertRowid;
    const insertItem = db.prepare(`
      INSERT INTO purchase_request_items (pr_id, product_id, product_name, unit, requested_qty, notes)
      VALUES (?, ?, ?, 'كجم', ?, 'إعادة إمداد تلقائية')
    `);

    for (const it of items) {
      const prodName = it.product_name || "صنف ذكي";
      insertItem.run(prId, it.product_id ? Number(it.product_id) : null, prodName, Number(it.suggested_qty) || 10);
    }

    logAudit(user.id, user.name, "طلب شراء آلي", `توليد طلب شراء تلقائي رقم ${prNumber}`);
    res.status(201).json({ id: prId, pr_number: prNumber, count: items.length });
  } catch (err: any) {
    console.error("Error auto creating PR:", err);
    res.status(500).json({ error: "فشل في توليد طلب الشراء الآلي: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 4. QUOTATIONS & RFQ COMPARISON (عروض الأسعار ومقارنة العروض)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/rfqs", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rfqs = db.prepare(`
      SELECT r.*, s.phone as supplier_phone, s.rating as supplier_rating
      FROM purchase_rfqs r
      LEFT JOIN suppliers s ON s.id = r.supplier_id
      ORDER BY r.created_at DESC
    `).all();

    res.json(rfqs);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/rfqs", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { pr_id, item_name, quantity, unit, supplier_id, supplier_name, unit_price, lead_time_days, payment_terms, quality_rating, min_order_qty, notes } = req.body;

  if (!item_name || !supplier_name || !unit_price) {
    res.status(400).json({ error: "اسم الصنف، المورد، وسعر الوحدة معلومات إجبارية" });
    return;
  }

  try {
    const countRow = db.prepare("SELECT COUNT(*) as c FROM purchase_rfqs").get() as { c: number };
    const rfqNum = `RFQ-${String(countRow.c + 1).padStart(5, "0")}`;
    const qty = quantity || 1;
    const price = unit_price || 0;
    const total = qty * price;

    const r = db.prepare(`
      INSERT INTO purchase_rfqs (rfq_number, pr_id, item_name, quantity, unit, supplier_id, supplier_name, unit_price, lead_time_days, total_price, quality_rating, payment_terms, min_order_qty, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      rfqNum,
      pr_id || null,
      item_name,
      qty,
      unit || "كجم",
      supplier_id || null,
      supplier_name,
      price,
      lead_time_days || 1,
      total,
      quality_rating || 5.0,
      payment_terms || "نقداً",
      min_order_qty || 1,
      notes || null
    );

    logAudit(user.id, user.name, "عرض سعر", `تسجيل عرض سعر من ${supplier_name} للصنف ${item_name}`);
    res.status(201).json({ id: r.lastInsertRowid, rfq_number: rfqNum, total_price: total });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/rfqs/:id/accept", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const rfqId = req.params.id;

  try {
    const quote = db.prepare("SELECT * FROM purchase_rfqs WHERE id = ?").get(rfqId) as any;
    if (!quote) {
      res.status(404).json({ error: "عرض السعر غير موجود" });
      return;
    }

    db.prepare("UPDATE purchase_rfqs SET status = 'accepted' WHERE id = ?").run(rfqId);
    if (quote.item_name) {
      db.prepare("UPDATE purchase_rfqs SET status = 'rejected' WHERE item_name = ? AND id != ? AND status = 'pending'").run(quote.item_name, rfqId);
    }

    logAudit(user.id, user.name, "اعتماد عرض سعر", `قبول عرض السعر رقم ${quote.rfq_number} للمورد ${quote.supplier_name}`);
    res.json({ success: true, acceptedQuote: quote });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 5. PURCHASE ORDERS (أوامر الشراء)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/orders", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const orders = db.prepare(`
      SELECT po.*, s.name as supplier_name, s.phone as supplier_phone, b.name as branch_name, w.name as warehouse_name
      FROM purchase_orders po
      LEFT JOIN suppliers s ON s.id = po.supplier_id
      LEFT JOIN branches b ON b.id = po.branch_id
      LEFT JOIN warehouses w ON w.id = po.warehouse_id
      ORDER BY po.created_at DESC
    `).all();

    const result = orders.map((p: any) => ({
      ...p,
      items: db.prepare("SELECT * FROM purchase_order_items WHERE purchase_order_id = ?").all(p.id)
    }));

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/orders", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { supplier_id, pr_id, branch_id, warehouse_id, order_date, expected_delivery_date, items, discount, tax, shipping_cost, payment_terms, delivery_terms, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "عناصر أمر الشراء مطلوبة" });
    return;
  }

  try {
    const subtotal = items.reduce((sum: number, it: any) => sum + ((Number(it.unit_price) || 0) * (Number(it.quantity) || Number(it.ordered_qty) || 1)), 0);
    const disc = Number(discount) || 0;
    const taxVal = tax !== undefined ? Number(tax) : (subtotal * 0.15);
    const ship = Number(shipping_cost) || 0;
    const total = subtotal - disc + taxVal + ship;

    const countRow = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM purchase_orders").get() as { next_id: number };
    const randSuffix = Math.floor(100 + Math.random() * 900);
    const poNum = `PO-${String(countRow?.next_id || 1).padStart(5, "0")}-${randSuffix}`;

    // Determine approval tier based on total
    let approvalTier = "branch"; // < 500,000
    if (total >= 2000000) {
      approvalTier = "executive"; // > 2,000,000
    } else if (total >= 500000) {
      approvalTier = "system"; // 500k - 2M
    }

    const initialStatus = approvalTier === "branch" ? "approved" : "pending_approval";
    const actualSupplierId = supplier_id && !isNaN(Number(supplier_id)) ? Number(supplier_id) : null;
    const actualPrId = pr_id && !isNaN(Number(pr_id)) ? Number(pr_id) : null;

    const r = db.prepare(`
      INSERT INTO purchase_orders (po_number, pr_id, supplier_id, branch_id, warehouse_id, order_date, expected_delivery_date, status, subtotal, discount, tax, shipping_cost, total, payment_terms, delivery_terms, approval_tier, approved_by, approved_at, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      poNum,
      actualPrId,
      actualSupplierId,
      branch_id ? Number(branch_id) : 1,
      warehouse_id ? Number(warehouse_id) : 1,
      order_date || getBusinessDate("purchases"),
      expected_delivery_date || null,
      initialStatus,
      subtotal,
      disc,
      taxVal,
      ship,
      total,
      payment_terms || "30 يوم",
      delivery_terms || "تسليم بالمستودع الرئيسي",
      approvalTier,
      initialStatus === "approved" ? user.name : null,
      initialStatus === "approved" ? new Date().toISOString().slice(0, 10) : null,
      notes || null
    );

    const poId = r.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO purchase_order_items (purchase_order_id, product_id, product_name, quantity, unit_price, total)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const it of items) {
      const prodId = it.product_id && !isNaN(Number(it.product_id)) ? Number(it.product_id) : null;
      const prodName = (it.product_name || (prodId ? (db.prepare("SELECT name FROM products WHERE id = ?").get(prodId) as any)?.name : null) || "صنف أمر الشراء").trim();
      const qty = Number(it.quantity) || Number(it.ordered_qty) || 1;
      const price = Number(it.unit_price) || 0;
      insertItem.run(poId, prodId, prodName, qty, price, qty * price);
    }

    if (actualPrId) {
      try {
        db.prepare("UPDATE purchase_requests SET status = 'converted_to_po' WHERE id = ?").run(actualPrId);
      } catch {}
    }

    logAudit(user.id, user.name, "أمر شراء", `إنشاء أمر شراء رقم ${poNum} بمبلغ ${total}`);
    res.status(201).json({ id: poId, po_number: poNum, total, status: initialStatus, approval_tier: approvalTier });
  } catch (err: any) {
    console.error("Error creating PO:", err);
    res.status(500).json({ error: "فشل في إنشاء أمر الشراء: " + err.message });
  }
});

router.post("/purchases/orders/:id/approve", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { status } = req.body; // 'approved' or 'rejected'
  const poId = req.params.id;

  try {
    db.prepare(`
      UPDATE purchase_orders
      SET status = ?, approved_by = ?, approved_at = ?
      WHERE id = ?
    `).run(status, user.name, new Date().toISOString().slice(0, 10), poId);

    logAudit(user.id, user.name, "موافقة أمر شراء", `اعتماد أمر الشراء #${poId} بحالة ${status}`);
    res.json({ success: true, status });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 6. GOODS RECEIVING (GRN) & QUALITY INSPECTION (استلام المشتريات وفحص الجودة)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/grn", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const grns = db.prepare(`
      SELECT g.*, po.po_number, s.name as supplier_name, b.name as branch_name, w.name as warehouse_name
      FROM goods_receipt_notes g
      LEFT JOIN purchase_orders po ON po.id = g.po_id
      LEFT JOIN suppliers s ON s.id = g.supplier_id
      LEFT JOIN branches b ON b.id = g.branch_id
      LEFT JOIN warehouses w ON w.id = g.warehouse_id
      ORDER BY g.created_at DESC
    `).all();

    const result = grns.map((g: any) => ({
      ...g,
      items: db.prepare("SELECT * FROM goods_receipt_items WHERE grn_id = ?").all(g.id)
    }));

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/grn", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { po_id, supplier_id, supplier_name, branch_id, warehouse_id, delivery_note_ref, items, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "بيانات الاستلام وفحص الجودة مطلوبة" });
    return;
  }

  try {
    const countRow = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM goods_receipt_notes").get() as { next_id: number };
    const randSuffix = Math.floor(100 + Math.random() * 900);
    const grnNum = `GRN-${String(countRow?.next_id || 1).padStart(5, "0")}-${randSuffix}`;

    const actualPoId = (po_id && po_id !== "direct" && !isNaN(Number(po_id))) ? Number(po_id) : null;
    const actualSupplierId = (supplier_id && !isNaN(Number(supplier_id))) ? Number(supplier_id) : null;
    
    let supName = (supplier_name || "").trim();
    if (!supName && actualSupplierId) {
      supName = (db.prepare("SELECT name FROM suppliers WHERE id = ?").get(actualSupplierId) as any)?.name || "";
    }
    if (!supName && actualPoId) {
      const poObj = db.prepare("SELECT s.name as s_name FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id WHERE po.id = ?").get(actualPoId) as any;
      supName = poObj?.s_name || "";
    }
    if (!supName) {
      supName = "مورد عام";
    }

    const allPassed = items.every((it: any) => (Number(it.rejected_qty) || 0) === 0);

    const r = db.prepare(`
      INSERT INTO goods_receipt_notes (grn_number, po_id, supplier_id, supplier_name, branch_id, warehouse_id, received_date, delivery_note_ref, received_by, qc_passed, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      grnNum,
      actualPoId,
      actualSupplierId,
      supName,
      branch_id ? Number(branch_id) : 1,
      warehouse_id ? Number(warehouse_id) : 1,
      new Date().toISOString().slice(0, 10),
      delivery_note_ref || null,
      user.name || "أمين المستودع",
      allPassed ? 1 : 0,
      notes || null
    );

    const grnId = r.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO goods_receipt_items (grn_id, product_id, product_name, ordered_qty, received_qty, accepted_qty, rejected_qty, rejection_reason, temperature, expiry_date, batch_number, quality_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let isPartial = false;

    for (const it of items) {
      const prodId = it.product_id && !isNaN(Number(it.product_id)) ? Number(it.product_id) : null;
      const prodName = (it.product_name || (prodId ? (db.prepare("SELECT name FROM products WHERE id = ?").get(prodId) as any)?.name : null) || "صنف مستلم").trim();
      const ordered = Number(it.ordered_qty) || Number(it.quantity) || 1;
      const rec = Number(it.received_qty) ?? ordered;
      const rej = Number(it.rejected_qty) || 0;
      const acc = Number(it.accepted_qty) ?? Math.max(0, rec - rej);
      const temp = (it.temperature !== undefined && it.temperature !== "" && !isNaN(Number(it.temperature))) ? Number(it.temperature) : null;

      insertItem.run(
        grnId,
        prodId,
        prodName,
        ordered,
        rec,
        acc,
        rej,
        it.rejection_reason || null,
        temp,
        it.expiry_date || null,
        it.batch_number || null,
        rej > 0 ? "مطابق جزئياً مع وجود مرفوضات" : "مطابق بالمواصفات"
      );

      // Check if partially received compared to PO
      if (rec < ordered) {
        isPartial = true;
      }

      // Automatically update PO item received_qty if actualPoId exists
      if (actualPoId && prodId) {
        try {
          db.prepare(`
            UPDATE purchase_order_items
            SET received_qty = COALESCE(received_qty, 0) + ?
            WHERE purchase_order_id = ? AND product_id = ?
          `).run(acc, actualPoId, prodId);
        } catch {}
      }
    }

    if (actualPoId) {
      try {
        db.prepare("UPDATE purchase_orders SET status = ? WHERE id = ?").run(
          isPartial ? "partially_received" : "received",
          actualPoId
        );
      } catch {}
    }

    logAudit(user.id, user.name, "استلام مشتريات", `إنشاء سند استلام مشتريات رقم ${grnNum}`);
    res.status(201).json({ id: grnId, grn_number: grnNum, is_partial: isPartial });
  } catch (err: any) {
    console.error("Error creating GRN:", err);
    res.status(500).json({ error: "فشل في تسجيل سند الاستلام: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 6B. LOOKUPS, ITEM INTELLIGENCE, SUPPLIER BALANCE & FAVORITES
// ─────────────────────────────────────────────────────────────
router.get("/purchases/lookups", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    let branches: any[] = [];
    let warehouses: any[] = [];
    let safes: any[] = [];
    let currencies: any[] = [];
    let cost_centers: any[] = [];
    let delegates: any[] = [];
    let categories: any[] = [];
    let units: any[] = [];
    let is_favorite = false;

    try { branches = db.prepare("SELECT id, name, address, phone, active FROM branches WHERE COALESCE(active, 1) = 1 ORDER BY id ASC").all(); } catch {}
    try { warehouses = db.prepare("SELECT id, branch_id, name, location, active FROM warehouses WHERE COALESCE(active, 1) = 1 ORDER BY id ASC").all(); } catch {}
    try { safes = db.prepare("SELECT id, name, balance, currency, active FROM safes WHERE COALESCE(active, 1) = 1 ORDER BY id ASC").all(); } catch {}
    try { currencies = db.prepare("SELECT id, name, symbol, fraction, type, exchange_rate, active FROM currencies WHERE COALESCE(active, 1) = 1 ORDER BY CASE WHEN type = 'local' THEN 0 ELSE 1 END, id ASC").all(); } catch {}
    try { cost_centers = db.prepare("SELECT id, code, name, branch_id, active FROM cost_centers WHERE COALESCE(active, 1) = 1 ORDER BY code ASC").all(); } catch {}
    try {
      delegates = db.prepare("SELECT id, name, job_title, phone FROM hr_employees WHERE COALESCE(status, 'active') != 'terminated' ORDER BY name ASC").all();
    } catch {
      try { delegates = db.prepare("SELECT id, name FROM hr_employees ORDER BY name ASC").all(); } catch {}
    }
    try { categories = db.prepare("SELECT id, name FROM categories ORDER BY id ASC").all(); } catch {}
    try { units = db.prepare("SELECT id, code, name, default_package FROM units_of_measurement ORDER BY id ASC").all(); } catch {}
    try {
      const fav = db.prepare("SELECT 1 FROM user_screen_favorites WHERE user_id = ? AND screen_key = 'purchase_invoices'").get(user.id);
      is_favorite = Boolean(fav);
    } catch {}

    const defaultCurrencyRow = currencies.find((c) => c.type === "local") || currencies[0] || { symbol: resolveLocalCurrencyCode(), name: resolveLocalCurrencyCode(), exchange_rate: 1 };

    res.json({
      branches,
      warehouses,
      safes,
      currencies,
      cost_centers,
      delegates,
      categories,
      units,
      default_currency: defaultCurrencyRow.symbol || resolveLocalCurrencyCode(),
      business_date: getBusinessDate("purchases"),
      next_invoice_number: getNextPurchaseInvoiceNumber(),
      is_favorite,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/purchases/supplier-balance/:supplierId", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const supId = Number(req.params.supplierId);
    if (!supId || isNaN(supId)) {
      res.status(400).json({ error: "معرف المورد غير صالح" });
      return;
    }
    const sup = db.prepare("SELECT id, name, balance, account_code FROM suppliers WHERE id = ?").get(supId) as any;
    if (!sup) {
      res.status(404).json({ error: "المورد غير موجود" });
      return;
    }
    const rate = Math.max(0.0001, Number(req.query.exchange_rate) || 1);
    const currency = String(req.query.currency || resolveLocalCurrencyCode());
    const balanceLocal = Number(sup.balance) || 0;
    const stats = db.prepare(`
      SELECT COUNT(*) as invoices_count,
             SUM(CASE WHEN payment_status != 'paid' AND remaining_amount > 0 THEN 1 ELSE 0 END) as unpaid_count,
             COALESCE(SUM(remaining_amount), 0) as total_remaining
      FROM purchase_invoices
      WHERE supplier_id = ? AND COALESCE(status, 'final') != 'draft'
    `).get(supId) as any;

    res.json({
      supplier_id: sup.id,
      supplier_name: sup.name,
      account_code: sup.account_code || `211${String(sup.id).padStart(2, "0")}`,
      balance: balanceLocal,
      currency,
      exchange_rate: rate,
      balance_in_currency: Number((balanceLocal / rate).toFixed(2)),
      invoices_count: Number(stats?.invoices_count) || 0,
      unpaid_count: Number(stats?.unpaid_count) || 0,
      total_remaining: Number(stats?.total_remaining) || 0,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/purchases/item-intelligence/:productId", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const prodId = Number(req.params.productId);
    if (!prodId || isNaN(prodId)) {
      res.status(400).json({ error: "معرف الصنف غير صالح" });
      return;
    }
    const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
    const supplierId = req.query.supplier_id ? Number(req.query.supplier_id) : null;
    const rate = Math.max(0.0001, Number(req.query.exchange_rate) || 1);

    const product = db.prepare(`
      SELECT p.id, p.number, p.name, p.barcode, p.price, p.cost, p.stock, p.min_stock, p.max_stock,
             p.unit, p.category_id, c.name as category_name, p.warehouse_id, p.expiry_date, p.batch_number
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.id = ?
    `).get(prodId) as any;

    if (!product) {
      res.status(404).json({ error: "الصنف غير موجود" });
      return;
    }

    const priceStats = db.prepare(`
      SELECT MIN(pii.unit_price) as min_price,
             MAX(pii.unit_price) as max_price,
             AVG(pii.unit_price) as avg_price,
             COUNT(pii.id) as purchases_count
      FROM purchase_invoice_items pii
      JOIN purchase_invoices pi ON pi.id = pii.invoice_id
      WHERE pii.product_id = ? AND COALESCE(pi.status, 'final') != 'draft'
    `).get(prodId) as any;

    const lastPurchase = db.prepare(`
      SELECT pii.unit_price, pii.landed_unit_cost, pii.quantity, pii.bonus_qty,
             pi.invoice_number, pi.invoice_date, pi.supplier_name, pi.currency
      FROM purchase_invoice_items pii
      JOIN purchase_invoices pi ON pi.id = pii.invoice_id
      WHERE pii.product_id = ? AND COALESCE(pi.status, 'final') != 'draft'
      ORDER BY pi.invoice_date DESC, pi.id DESC
      LIMIT 1
    `).get(prodId) as any;

    const warehousesList = db.prepare("SELECT id, name, branch_id FROM warehouses WHERE COALESCE(active, 1) = 1 ORDER BY id ASC").all() as any[];
    const wsRows = db.prepare("SELECT warehouse_id, stock FROM warehouse_stocks WHERE product_id = ?").all(prodId) as any[];
    const wsMap = new Map<number, number>();
    wsRows.forEach((r) => wsMap.set(Number(r.warehouse_id), Number(r.stock) || 0));

    const warehouses_breakdown = warehousesList.map((w) => ({
      warehouse_id: w.id,
      warehouse_name: w.name,
      branch_id: w.branch_id,
      stock: wsMap.has(Number(w.id)) ? wsMap.get(Number(w.id))! : (Number(product.warehouse_id || 1) === Number(w.id) ? (Number(product.stock) || 0) : 0),
    }));

    const wsSum = warehouses_breakdown.reduce((s, w) => s + w.stock, 0);
    const totalStock = Math.max(Number(product.stock) || 0, wsSum);
    const selectedWh = warehouseId ? warehouses_breakdown.find((w) => Number(w.warehouse_id) === warehouseId) : null;
    const warehouseStock = selectedWh ? selectedWh.stock : (wsRows.length === 0 ? (Number(product.stock) || 0) : 0);

    const movements = db.prepare(`
      SELECT id, type, quantity, previous_stock, new_stock, reason, reference_id, user_name, created_at
      FROM stock_movements
      WHERE product_id = ?
      ORDER BY id DESC
      LIMIT 20
    `).all(prodId);

    const purchaseHistory = db.prepare(`
      SELECT pi.id as invoice_id, pi.invoice_number, pi.invoice_date, pi.supplier_name,
             pii.quantity, pii.bonus_qty, pii.unit_price, pii.landed_unit_cost, pii.discount_amount, pii.tax_amount, pi.currency
      FROM purchase_invoice_items pii
      JOIN purchase_invoices pi ON pi.id = pii.invoice_id
      WHERE pii.product_id = ?
      ORDER BY pi.invoice_date DESC, pi.id DESC
      LIMIT 15
    `).all(prodId);

    let supplier_balance = 0;
    let supplier_balance_in_currency = 0;
    if (supplierId && !isNaN(supplierId)) {
      const sup = db.prepare("SELECT balance FROM suppliers WHERE id = ?").get(supplierId) as any;
      supplier_balance = Number(sup?.balance) || 0;
      supplier_balance_in_currency = Number((supplier_balance / rate).toFixed(2));
    }

    const lastPrice = Number(lastPurchase?.unit_price ?? product.cost ?? 0);
    res.json({
      product,
      last_price: lastPrice,
      last_purchase_price: lastPrice,
      max_price: Number(priceStats?.max_price ?? product.cost ?? 0),
      min_price: Number(priceStats?.min_price ?? product.cost ?? 0),
      avg_price: Number(priceStats?.avg_price ?? product.cost ?? 0),
      purchases_count: Number(priceStats?.purchases_count) || 0,
      current_cost: Number(product.cost) || 0,
      current_price: Number(product.price) || 0,
      last_purchase: lastPurchase || null,
      warehouse_stock: warehouseStock,
      total_stock: totalStock,
      warehouses_breakdown,
      movements,
      purchase_history: purchaseHistory,
      supplier_balance,
      supplier_balance_in_currency,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/purchases/favorites/:screenKey", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  try {
    const row = db.prepare("SELECT * FROM user_screen_favorites WHERE user_id = ? AND screen_key = ?").get(user.id, req.params.screenKey);
    res.json({ is_favorite: Boolean(row) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/favorites/toggle", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const screenKey = String(req.body.screen_key || "purchase_invoices").trim();
  const screenTitle = String(req.body.screen_title || "فواتير المشتريات").trim();
  try {
    const existing = db.prepare("SELECT id FROM user_screen_favorites WHERE user_id = ? AND screen_key = ?").get(user.id, screenKey) as any;
    if (existing) {
      db.prepare("DELETE FROM user_screen_favorites WHERE id = ?").run(existing.id);
      res.json({ is_favorite: false });
    } else {
      db.prepare("INSERT INTO user_screen_favorites (user_id, screen_key, screen_title) VALUES (?, ?, ?)").run(user.id, screenKey, screenTitle);
      res.json({ is_favorite: true });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 7. PURCHASE INVOICES (فواتير المشتريات والربط بالمخزون والحسابات)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/invoices", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const invoices = db.prepare(`
      SELECT pi.*,
             COALESCE(s.name, pi.supplier_name) as supplier_name,
             s.phone as supplier_phone,
             s.account_code as supplier_account_code,
             s.balance as supplier_balance,
             po.po_number,
             grn.grn_number,
             b.name as branch_name,
             w.name as warehouse_name,
             sf.name as safe_name,
             cc.name as cost_center_name,
             cc.code as cost_center_code
      FROM purchase_invoices pi
      LEFT JOIN suppliers s ON s.id = pi.supplier_id
      LEFT JOIN purchase_orders po ON po.id = pi.po_id
      LEFT JOIN goods_receipt_notes grn ON grn.id = pi.grn_id
      LEFT JOIN branches b ON b.id = pi.branch_id
      LEFT JOIN warehouses w ON w.id = pi.warehouse_id
      LEFT JOIN safes sf ON sf.id = pi.safe_id
      LEFT JOIN cost_centers cc ON cc.id = pi.cost_center_id
      ORDER BY pi.id DESC
    `).all();

    const result = invoices.map((inv: any) => normalizeInvoiceRow(inv));
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/purchases/invoices/:id", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const inv = db.prepare(`
      SELECT pi.*,
             COALESCE(s.name, pi.supplier_name) as supplier_name,
             s.phone as supplier_phone,
             s.account_code as supplier_account_code,
             s.balance as supplier_balance,
             po.po_number,
             grn.grn_number,
             b.name as branch_name,
             w.name as warehouse_name,
             sf.name as safe_name,
             cc.name as cost_center_name,
             cc.code as cost_center_code
      FROM purchase_invoices pi
      LEFT JOIN suppliers s ON s.id = pi.supplier_id
      LEFT JOIN purchase_orders po ON po.id = pi.po_id
      LEFT JOIN goods_receipt_notes grn ON grn.id = pi.grn_id
      LEFT JOIN branches b ON b.id = pi.branch_id
      LEFT JOIN warehouses w ON w.id = pi.warehouse_id
      LEFT JOIN safes sf ON sf.id = pi.safe_id
      LEFT JOIN cost_centers cc ON cc.id = pi.cost_center_id
      WHERE pi.id = ?
    `).get(Number(req.params.id)) as any;

    if (!inv) {
      res.status(404).json({ error: "فاتورة المشتريات غير موجودة" });
      return;
    }
    res.json(normalizeInvoiceRow(inv));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/invoices", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const body = req.body || {};
  const {
    supplier_id, supplier_name, po_id, grn_id, supplier_invoice_ref,
    invoice_date, due_date, branch_id, warehouse_id, items,
    paid_amount, payment_method, is_direct_purchase, notes,
    status, currency, exchange_rate, safe_id, cost_center_id,
    delegate_id, delegate_name, manual_ref, include_landed_costs,
    apply_item_discount, supplier_invoice_date, shipping_ref,
    invoice_type, check_number, bank_name, details_notes, extra_details
  } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "عناصر فاتورة المشتريات مطلوبة" });
    return;
  }

  try {
    const computed = computeInvoiceTotals(body);
    const invStatus = ["final", "draft", "approved"].includes(String(status || "final")) ? String(status || "final") : "final";
    const payMethod = String(payment_method || "credit").toLowerCase();
    const isCashLike = ["cash", "check", "card", "credit_card", "bank_transfer", "bank"].includes(payMethod);
    const explicitPaid = paid_amount !== undefined && paid_amount !== null && paid_amount !== "";
    const paid = explicitPaid
      ? Math.max(0, Math.min(computed.netTotal, Number(paid_amount) || 0))
      : (isCashLike && payMethod !== "credit" ? computed.netTotal : 0);
    const remaining = Math.max(0, Number((computed.netTotal - paid).toFixed(4)));
    const effectiveSafeId = payMethod === "credit" && paid <= 0 ? null : (safe_id ? Number(safe_id) : null);

    let paymentStatus = "unpaid";
    if (computed.netTotal > 0 && remaining <= 0.001) paymentStatus = "paid";
    else if (paid > 0) paymentStatus = "partially_paid";

    const invNum = body.invoice_number && String(body.invoice_number).trim()
      ? String(body.invoice_number).trim()
      : getNextPurchaseInvoiceNumber();

    const actualSupplierId = supplier_id && !isNaN(Number(supplier_id)) ? Number(supplier_id) : null;
    const actualPoId = po_id && po_id !== "direct" && !isNaN(Number(po_id)) ? Number(po_id) : null;
    const actualGrnId = grn_id && !isNaN(Number(grn_id)) ? Number(grn_id) : null;

    let supName = (supplier_name || "").trim();
    if (!supName && actualSupplierId) {
      supName = (db.prepare("SELECT name FROM suppliers WHERE id = ?").get(actualSupplierId) as any)?.name || "";
    }
    if (!supName) supName = "مورد نقدي عام";

    const invDateStr = invoice_date || getBusinessDate("purchases");
    const dueDateStr = due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const currencyCode = currency || resolveLocalCurrencyCode();
    const exchRate = Math.max(0.0001, Number(exchange_rate) || 1);

    let invId = 0;
    let supplierAccCode = "21100";

    const runCreate = db.transaction(() => {
      const r = db.prepare(`
        INSERT INTO purchase_invoices (
          invoice_number, supplier_invoice_ref, po_id, grn_id, supplier_id, supplier_name,
          branch_id, warehouse_id, invoice_date, due_date,
          subtotal, discount, tax, shipping_cost, additional_expenses, total,
          paid_amount, remaining_amount, payment_status, payment_method, is_direct_purchase, notes,
          status, currency, exchange_rate, safe_id, cost_center_id, delegate_id, delegate_name,
          manual_ref, discount_percent, discount_after_tax, tax_rate,
          include_landed_costs, apply_item_discount, line_discounts_total, bonus_discount,
          landed_costs_paid, landed_costs_unpaid, landed_costs_total,
          supplier_invoice_date, shipping_ref, invoice_type, check_number, bank_name,
          details_notes, extra_details, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
      `).run(
        invNum,
        supplier_invoice_ref || manual_ref || null,
        actualPoId,
        actualGrnId,
        actualSupplierId,
        supName,
        branch_id ? Number(branch_id) : 1,
        warehouse_id ? Number(warehouse_id) : 1,
        invDateStr,
        dueDateStr,
        computed.subtotal,
        computed.headerDiscount,
        computed.taxAmount,
        computed.paidLandedTotal,
        computed.unpaidLandedTotal,
        computed.netTotal,
        paid,
        remaining,
        paymentStatus,
        payMethod,
        is_direct_purchase ? 1 : 0,
        notes || details_notes || null,
        invStatus,
        currencyCode,
        exchRate,
        effectiveSafeId,
        cost_center_id ? Number(cost_center_id) : null,
        delegate_id ? Number(delegate_id) : null,
        delegate_name || null,
        manual_ref || supplier_invoice_ref || null,
        computed.headerDiscountPercent,
        computed.discountAfterTax,
        computed.taxRate,
        include_landed_costs ? 1 : 0,
        apply_item_discount === false ? 0 : 1,
        computed.lineDiscountsTotal,
        computed.bonusDiscount,
        computed.paidLandedTotal,
        computed.unpaidLandedTotal,
        computed.landedTotal,
        supplier_invoice_date || null,
        shipping_ref || null,
        invoice_type || "purchase",
        check_number || null,
        bank_name || null,
        details_notes || null,
        typeof extra_details === "string" ? extra_details : (extra_details ? JSON.stringify(extra_details) : null)
      );

      invId = Number(r.lastInsertRowid);

      const insertItem = db.prepare(`
        INSERT INTO purchase_invoice_items (
          invoice_id, product_id, product_name, unit, quantity, unit_price, discount, tax, total,
          product_code, category_name, warehouse_id, bonus_qty, discount_percent, discount_amount,
          expiry_date, batch_number, serial_numbers, tax_rate, tax_amount, subtotal_after_discount,
          allocated_unpaid_cost, allocated_paid_cost, allocated_cost, landed_unit_cost,
          new_selling_price, update_selling_price, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const it of computed.items) {
        const prodId = it.product_id && !isNaN(Number(it.product_id)) ? Number(it.product_id) : null;
        const prodRow = prodId ? (db.prepare("SELECT name, number, barcode, category_id FROM products WHERE id = ?").get(prodId) as any) : null;
        const prodName = (it.product_name || prodRow?.name || "صنف الفاتورة").trim();
        const catName = it.category_name || (prodRow?.category_id ? (db.prepare("SELECT name FROM categories WHERE id = ?").get(prodRow.category_id) as any)?.name : "") || "";
        const prodCode = it.product_code || (prodRow?.number !== undefined ? String(prodRow.number) : "") || prodRow?.barcode || "";

        insertItem.run(
          invId,
          prodId,
          prodName,
          it.unit || "حبة",
          it.quantity,
          it.unit_price,
          it.discount_amount,
          it.tax_amount,
          it.line_total_incl_tax,
          prodCode || null,
          catName || null,
          it.warehouse_id ? Number(it.warehouse_id) : (warehouse_id ? Number(warehouse_id) : 1),
          it.bonus_qty,
          it.discount_percent,
          it.discount_amount,
          it.expiry_date || null,
          it.batch_number || null,
          it.serial_numbers && it.serial_numbers.length > 0 ? JSON.stringify(it.serial_numbers) : null,
          it.tax_rate,
          it.tax_amount,
          it.subtotal_after_discount,
          it.allocated_unpaid_cost,
          it.allocated_paid_cost,
          it.allocated_cost,
          it.landed_unit_cost,
          it.new_selling_price !== undefined && it.new_selling_price !== null && it.new_selling_price !== "" ? Number(it.new_selling_price) : null,
          it.update_selling_price ? 1 : 0,
          it.notes || null
        );
      }

      const insertExp = db.prepare(`
        INSERT INTO purchase_invoice_expenses (
          invoice_id, expense_kind, expense_type, description, reference_no, beneficiary_name,
          supplier_id, payment_method, safe_id, account_code, currency, exchange_rate,
          amount, amount_local, allocation_method, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const exp of [...computed.unpaidExpenses, ...computed.paidExpenses]) {
        insertExp.run(
          invId, exp.expense_kind, exp.expense_type, exp.description, exp.reference_no, exp.beneficiary_name,
          exp.supplier_id, exp.payment_method, exp.safe_id, exp.account_code, exp.currency, exp.exchange_rate,
          exp.amount, exp.amount_local, exp.allocation_method, exp.notes
        );
      }

      if (invStatus !== "draft") {
        const resEff = applyPurchaseInvoiceEffects(invId, invNum, {
          actualSupplierId,
          supName,
          invoice_date: invDateStr,
          payment_method: payMethod,
          payment_account_code: body.payment_account_code,
          paid,
          remaining,
          safe_id: effectiveSafeId,
          warehouse_id,
          include_landed_costs,
          currency: currencyCode,
          check_number,
          bank_name,
        }, computed, user);
        supplierAccCode = resEff.supplierAccCode;
      }
    });

    runCreate();

    if (invStatus !== "draft") {
      try { runErpAccountingSync(db); } catch {}
    }
    logAudit(user.id, user.name, "فاتورة مشتريات", `تسجيل فاتورة مشتريات رقم ${invNum} (${invStatus === "draft" ? "مسودة" : "نهائي"}) بمبلغ ${computed.netTotal} ${currencyCode}`);

    const saved = db.prepare("SELECT * FROM purchase_invoices WHERE id = ?").get(invId);
    res.status(201).json({
      ...normalizeInvoiceRow(saved),
      total: computed.netTotal,
      remaining,
      account_code: supplierAccCode,
    });
  } catch (err: any) {
    console.error("Error creating purchase invoice:", err);
    res.status(500).json({ error: "فشل في تسجيل فاتورة المشتريات: " + err.message });
  }
});

router.put("/purchases/invoices/:id", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const invId = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM purchase_invoices WHERE id = ?").get(invId) as any;
  if (!existing) {
    res.status(404).json({ error: "فاتورة المشتريات غير موجودة" });
    return;
  }

  const body = req.body || {};
  const {
    supplier_id, supplier_name, po_id, grn_id, supplier_invoice_ref,
    invoice_date, due_date, branch_id, warehouse_id, items,
    paid_amount, payment_method, is_direct_purchase, notes,
    status, currency, exchange_rate, safe_id, cost_center_id,
    delegate_id, delegate_name, manual_ref, include_landed_costs,
    apply_item_discount, supplier_invoice_date, shipping_ref,
    invoice_type, check_number, bank_name, details_notes, extra_details
  } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "عناصر فاتورة المشتريات مطلوبة" });
    return;
  }

  try {
    const computed = computeInvoiceTotals(body);
    const invStatus = ["final", "draft", "approved"].includes(String(status || existing.status || "final")) ? String(status || existing.status || "final") : "final";
    const payMethod = String(payment_method || existing.payment_method || "credit").toLowerCase();
    const isCashLike = ["cash", "check", "card", "credit_card", "bank_transfer", "bank"].includes(payMethod);
    const explicitPaid = paid_amount !== undefined && paid_amount !== null && paid_amount !== "";
    const paid = explicitPaid
      ? Math.max(0, Math.min(computed.netTotal, Number(paid_amount) || 0))
      : (isCashLike && payMethod !== "credit" ? computed.netTotal : 0);
    const remaining = Math.max(0, Number((computed.netTotal - paid).toFixed(4)));
    const effectiveSafeId = payMethod === "credit" && paid <= 0 ? null : (safe_id ? Number(safe_id) : null);

    let paymentStatus = "unpaid";
    if (computed.netTotal > 0 && remaining <= 0.001) paymentStatus = "paid";
    else if (paid > 0) paymentStatus = "partially_paid";

    const actualSupplierId = supplier_id !== undefined
      ? (supplier_id && !isNaN(Number(supplier_id)) ? Number(supplier_id) : null)
      : existing.supplier_id;
    const actualPoId = po_id !== undefined
      ? (po_id && po_id !== "direct" && !isNaN(Number(po_id)) ? Number(po_id) : null)
      : existing.po_id;
    const actualGrnId = grn_id !== undefined
      ? (grn_id && !isNaN(Number(grn_id)) ? Number(grn_id) : null)
      : existing.grn_id;

    let supName = (supplier_name || "").trim();
    if (!supName && actualSupplierId) {
      supName = (db.prepare("SELECT name FROM suppliers WHERE id = ?").get(actualSupplierId) as any)?.name || "";
    }
    if (!supName) supName = existing.supplier_name || "مورد نقدي عام";

    const invDateStr = invoice_date || existing.invoice_date || getBusinessDate("purchases");
    const dueDateStr = due_date || existing.due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const currencyCode = currency || existing.currency || resolveLocalCurrencyCode();
    const exchRate = Math.max(0.0001, Number(exchange_rate) || Number(existing.exchange_rate) || 1);

    let supplierAccCode = "21100";

    const runUpdate = db.transaction(() => {
      // 1. Reverse prior effects cleanly
      reversePurchaseInvoiceEffects(existing, user);

      // 2. Replace invoice header
      db.prepare(`
        UPDATE purchase_invoices SET
          supplier_invoice_ref = ?, po_id = ?, grn_id = ?, supplier_id = ?, supplier_name = ?,
          branch_id = ?, warehouse_id = ?, invoice_date = ?, due_date = ?,
          subtotal = ?, discount = ?, tax = ?, shipping_cost = ?, additional_expenses = ?, total = ?,
          paid_amount = ?, remaining_amount = ?, payment_status = ?, payment_method = ?, is_direct_purchase = ?, notes = ?,
          status = ?, currency = ?, exchange_rate = ?, safe_id = ?, cost_center_id = ?, delegate_id = ?, delegate_name = ?,
          manual_ref = ?, discount_percent = ?, discount_after_tax = ?, tax_rate = ?,
          include_landed_costs = ?, apply_item_discount = ?, line_discounts_total = ?, bonus_discount = ?,
          landed_costs_paid = ?, landed_costs_unpaid = ?, landed_costs_total = ?,
          supplier_invoice_date = ?, shipping_ref = ?, invoice_type = ?, check_number = ?, bank_name = ?,
          details_notes = ?, extra_details = ?, updated_at = datetime('now', 'localtime')
        WHERE id = ?
      `).run(
        supplier_invoice_ref || manual_ref || null,
        actualPoId,
        actualGrnId,
        actualSupplierId,
        supName,
        branch_id ? Number(branch_id) : 1,
        warehouse_id ? Number(warehouse_id) : 1,
        invDateStr,
        dueDateStr,
        computed.subtotal,
        computed.headerDiscount,
        computed.taxAmount,
        computed.paidLandedTotal,
        computed.unpaidLandedTotal,
        computed.netTotal,
        paid,
        remaining,
        paymentStatus,
        payMethod,
        is_direct_purchase ? 1 : 0,
        notes || details_notes || null,
        invStatus,
        currencyCode,
        exchRate,
        effectiveSafeId,
        cost_center_id ? Number(cost_center_id) : null,
        delegate_id ? Number(delegate_id) : null,
        delegate_name || null,
        manual_ref || supplier_invoice_ref || null,
        computed.headerDiscountPercent,
        computed.discountAfterTax,
        computed.taxRate,
        include_landed_costs ? 1 : 0,
        apply_item_discount === false ? 0 : 1,
        computed.lineDiscountsTotal,
        computed.bonusDiscount,
        computed.paidLandedTotal,
        computed.unpaidLandedTotal,
        computed.landedTotal,
        supplier_invoice_date || null,
        shipping_ref || null,
        invoice_type || "purchase",
        check_number || null,
        bank_name || null,
        details_notes || null,
        typeof extra_details === "string" ? extra_details : (extra_details ? JSON.stringify(extra_details) : null),
        invId
      );

      // 3. Replace items & expenses
      db.prepare("DELETE FROM purchase_invoice_items WHERE invoice_id = ?").run(invId);
      db.prepare("DELETE FROM purchase_invoice_expenses WHERE invoice_id = ?").run(invId);

      const insertItem = db.prepare(`
        INSERT INTO purchase_invoice_items (
          invoice_id, product_id, product_name, unit, quantity, unit_price, discount, tax, total,
          product_code, category_name, warehouse_id, bonus_qty, discount_percent, discount_amount,
          expiry_date, batch_number, serial_numbers, tax_rate, tax_amount, subtotal_after_discount,
          allocated_unpaid_cost, allocated_paid_cost, allocated_cost, landed_unit_cost,
          new_selling_price, update_selling_price, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const it of computed.items) {
        const prodId = it.product_id && !isNaN(Number(it.product_id)) ? Number(it.product_id) : null;
        const prodRow = prodId ? (db.prepare("SELECT name, number, barcode, category_id FROM products WHERE id = ?").get(prodId) as any) : null;
        const prodName = (it.product_name || prodRow?.name || "صنف الفاتورة").trim();
        const catName = it.category_name || (prodRow?.category_id ? (db.prepare("SELECT name FROM categories WHERE id = ?").get(prodRow.category_id) as any)?.name : "") || "";
        const prodCode = it.product_code || (prodRow?.number !== undefined ? String(prodRow.number) : "") || prodRow?.barcode || "";

        insertItem.run(
          invId,
          prodId,
          prodName,
          it.unit || "حبة",
          it.quantity,
          it.unit_price,
          it.discount_amount,
          it.tax_amount,
          it.line_total_incl_tax,
          prodCode || null,
          catName || null,
          it.warehouse_id ? Number(it.warehouse_id) : (warehouse_id ? Number(warehouse_id) : 1),
          it.bonus_qty,
          it.discount_percent,
          it.discount_amount,
          it.expiry_date || null,
          it.batch_number || null,
          it.serial_numbers && it.serial_numbers.length > 0 ? JSON.stringify(it.serial_numbers) : null,
          it.tax_rate,
          it.tax_amount,
          it.subtotal_after_discount,
          it.allocated_unpaid_cost,
          it.allocated_paid_cost,
          it.allocated_cost,
          it.landed_unit_cost,
          it.new_selling_price !== undefined && it.new_selling_price !== null && it.new_selling_price !== "" ? Number(it.new_selling_price) : null,
          it.update_selling_price ? 1 : 0,
          it.notes || null
        );
      }

      const insertExp = db.prepare(`
        INSERT INTO purchase_invoice_expenses (
          invoice_id, expense_kind, expense_type, description, reference_no, beneficiary_name,
          supplier_id, payment_method, safe_id, account_code, currency, exchange_rate,
          amount, amount_local, allocation_method, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const exp of [...computed.unpaidExpenses, ...computed.paidExpenses]) {
        insertExp.run(
          invId, exp.expense_kind, exp.expense_type, exp.description, exp.reference_no, exp.beneficiary_name,
          exp.supplier_id, exp.payment_method, exp.safe_id, exp.account_code, exp.currency, exp.exchange_rate,
          exp.amount, exp.amount_local, exp.allocation_method, exp.notes
        );
      }

      // 4. Apply new effects if not draft
      if (invStatus !== "draft") {
        const resEff = applyPurchaseInvoiceEffects(invId, existing.invoice_number, {
          actualSupplierId,
          supName,
          invoice_date: invDateStr,
          payment_method: payMethod,
          payment_account_code: body.payment_account_code,
          paid,
          remaining,
          safe_id: effectiveSafeId,
          warehouse_id,
          include_landed_costs,
          currency: currencyCode,
          check_number,
          bank_name,
        }, computed, user);
        supplierAccCode = resEff.supplierAccCode;
      }
    });

    runUpdate();

    try { runErpAccountingSync(db); } catch {}
    logAudit(user.id, user.name, "تعديل فاتورة مشتريات", `تعديل فاتورة مشتريات رقم ${existing.invoice_number} بمبلغ ${computed.netTotal} ${currencyCode}`);

    const updated = db.prepare("SELECT * FROM purchase_invoices WHERE id = ?").get(invId);
    res.json({
      ...normalizeInvoiceRow(updated),
      total: computed.netTotal,
      remaining,
      account_code: supplierAccCode,
    });
  } catch (err: any) {
    console.error("Error updating purchase invoice:", err);
    res.status(500).json({ error: "فشل في تعديل فاتورة المشتريات: " + err.message });
  }
});

router.delete("/purchases/invoices/:id", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const invId = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM purchase_invoices WHERE id = ?").get(invId) as any;
  if (!existing) {
    res.status(404).json({ error: "فاتورة المشتريات غير موجودة" });
    return;
  }

  try {
    const runDelete = db.transaction(() => {
      reversePurchaseInvoiceEffects(existing, user);
      db.prepare("DELETE FROM purchase_invoice_expenses WHERE invoice_id = ?").run(invId);
      db.prepare("DELETE FROM purchase_invoice_items WHERE invoice_id = ?").run(invId);
      db.prepare("DELETE FROM purchase_invoices WHERE id = ?").run(invId);
    });
    runDelete();

    try { runErpAccountingSync(db); } catch {}
    logAudit(user.id, user.name, "حذف فاتورة مشتريات", `حذف فاتورة مشتريات رقم ${existing.invoice_number}`);
    res.json({ ok: true, deleted_id: invId, invoice_number: existing.invoice_number });
  } catch (err: any) {
    console.error("Error deleting purchase invoice:", err);
    res.status(500).json({ error: "فشل في حذف فاتورة المشتريات: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 7B. UNPOST PURCHASE DOCUMENTS (الغاء ترحيل الفواتير والمستندات)
// ─────────────────────────────────────────────────────────────
const UNPOST_DOC_META: Record<number, { code: string; name: string }> = {
  1: { code: "BIL_M", name: "فاتورة مشتريات" },
  2: { code: "RET_M", name: "مرتجع مشتريات" },
  3: { code: "GRN_M", name: "سند استلام مشتريات" },
  4: { code: "PO_M", name: "أمر شراء" },
};

function findPurchaseDocForUnpost(docType: number, rawNumber: string, branchId?: number | null): any {
  const numStr = String(rawNumber || "").trim();
  const isNumeric = /^\d+$/.test(numStr);
  const numId = isNumeric ? Number(numStr) : -1;

  if (docType === 1) {
    let sql = `
      SELECT pi.*,
             COALESCE(s.name, pi.supplier_name) as supplier_name,
             s.account_code as supplier_account_code,
             s.phone as supplier_phone,
             b.name as branch_name,
             w.name as warehouse_name,
             sf.name as safe_name,
             cc.code as cost_center_code,
             cc.name as cost_center_name,
             po.po_number,
             grn.grn_number
      FROM purchase_invoices pi
      LEFT JOIN suppliers s ON s.id = pi.supplier_id
      LEFT JOIN branches b ON b.id = pi.branch_id
      LEFT JOIN warehouses w ON w.id = pi.warehouse_id
      LEFT JOIN safes sf ON sf.id = pi.safe_id
      LEFT JOIN cost_centers cc ON cc.id = pi.cost_center_id
      LEFT JOIN purchase_orders po ON po.id = pi.po_id
      LEFT JOIN goods_receipt_notes grn ON grn.id = pi.grn_id
      WHERE (pi.id = ? OR LOWER(pi.invoice_number) = LOWER(?) OR LOWER(COALESCE(pi.manual_ref, '')) = LOWER(?) OR LOWER(COALESCE(pi.supplier_invoice_ref, '')) = LOWER(?))
    `;
    const params: any[] = [numId, numStr, numStr, numStr];
    const orderClause = " ORDER BY CASE WHEN LOWER(pi.invoice_number) = LOWER(?) THEN 0 WHEN LOWER(COALESCE(pi.manual_ref, '')) = LOWER(?) THEN 1 ELSE 2 END, pi.id DESC LIMIT 1";
    if (branchId && branchId > 0) {
      const withBranch = db.prepare(sql + " AND COALESCE(pi.branch_id, 1) = ?" + orderClause).get(...params, branchId, numStr, numStr) as any;
      if (withBranch) return withBranch;
    }
    return db.prepare(sql + orderClause).get(...params, numStr, numStr) as any;
  }

  if (docType === 2) {
    return db.prepare(`
      SELECT pr.*, COALESCE(s.name, pr.supplier_name) as supplier_name,
             s.account_code as supplier_account_code, pi.invoice_number
      FROM purchase_returns pr
      LEFT JOIN suppliers s ON s.id = pr.supplier_id
      LEFT JOIN purchase_invoices pi ON pi.id = pr.invoice_id
      WHERE pr.id = ? OR LOWER(pr.return_number) = LOWER(?)
      ORDER BY pr.id DESC LIMIT 1
    `).get(numId, numStr) as any;
  }

  if (docType === 3) {
    return db.prepare(`
      SELECT grn.*, COALESCE(s.name, grn.supplier_name) as supplier_name,
             s.account_code as supplier_account_code, po.po_number
      FROM goods_receipt_notes grn
      LEFT JOIN suppliers s ON s.id = grn.supplier_id
      LEFT JOIN purchase_orders po ON po.id = grn.po_id
      WHERE grn.id = ? OR LOWER(grn.grn_number) = LOWER(?)
      ORDER BY grn.id DESC LIMIT 1
    `).get(numId, numStr) as any;
  }

  if (docType === 4) {
    return db.prepare(`
      SELECT po.*, s.name as supplier_name, s.account_code as supplier_account_code
      FROM purchase_orders po
      LEFT JOIN suppliers s ON s.id = po.supplier_id
      WHERE po.id = ? OR LOWER(po.po_number) = LOWER(?)
      ORDER BY po.id DESC LIMIT 1
    `).get(numId, numStr) as any;
  }

  return null;
}

function getJournalDetailsForSource(sourceTypes: string[], sourceId: number) {
  try {
    if (!sourceTypes.length || !sourceId) return [];
    const ph = sourceTypes.map(() => "?").join(",");
    const entries = db.prepare(`
      SELECT id, entry_number, entry_date, description, source_type, source_id, created_at
      FROM journal_entries
      WHERE source_type IN (${ph}) AND source_id = ?
      ORDER BY id ASC
    `).all(...sourceTypes, sourceId) as any[];

    return entries.map((je) => {
      const lines = db.prepare(`
        SELECT jl.id, jl.debit, jl.credit, jl.description, a.code as account_code, a.name as account_name
        FROM journal_entry_lines jl
        LEFT JOIN accounts a ON a.id = jl.account_id
        WHERE jl.journal_entry_id = ?
        ORDER BY jl.id ASC
      `).all(je.id) as any[];
      return { ...je, lines };
    });
  } catch {
    return [];
  }
}

router.get("/purchases/unpost/lookup", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const docType = Number(req.query.doc_type) || 1;
    const rawNumber = String(req.query.number || "").trim();
    const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
    const meta = UNPOST_DOC_META[docType] || UNPOST_DOC_META[1];

    if (!rawNumber) {
      res.status(400).json({ error: "يرجى إدخال رقم المستند أو الفاتورة" });
      return;
    }

    const doc = findPurchaseDocForUnpost(docType, rawNumber, branchId);
    if (!doc) {
      res.status(404).json({ error: `لم يتم العثور على ${meta.name} برقم "${rawNumber}"` });
      return;
    }

    let items: any[] = [];
    let expenses: any[] = [];
    let returns: any[] = [];
    let affecting_movements: any[] = [];
    let installments: any[] = [];
    let serial_numbers: { product_name: string; serial: string; batch_number?: string }[] = [];
    let journal_entries: any[] = [];
    const blockers: string[] = [];
    const warnings: string[] = [];
    const currencyCode = doc.currency || resolveLocalCurrencyCode();
    let currencyObj: any = null;
    try {
      currencyObj = db.prepare("SELECT id, name, symbol, exchange_rate FROM currencies WHERE UPPER(symbol) = UPPER(?) LIMIT 1").get(currencyCode);
    } catch {}

    let alreadyUnposted = false;

    if (docType === 1) {
      const normalized = normalizeInvoiceRow(doc);
      items = normalized.items;
      expenses = normalized.expenses || [];
      alreadyUnposted = String(normalized.status || "final") === "draft";

      // 1. Linked purchase returns (مردودات للفاتوره)
      try {
        returns = db.prepare(`
          SELECT id, return_number, return_date, total_amount, status, notes
          FROM purchase_returns
          WHERE invoice_id = ?
          ORDER BY id DESC
        `).all(doc.id) as any[];
      } catch {}
      const activeReturns = returns.filter((r) => String(r.status || "approved") !== "draft");
      if (activeReturns.length > 0) {
        blockers.push(`توجد ${activeReturns.length} مردودات مشتريات مرحلة مرتبطة بهذه الفاتورة، يجب إلغاء ترحيلها أو حذفها أولاً.`);
      }

      // 2. Subsequent stock movements affecting invoice items (حركات اثرت على اصناف الفاتوره)
      const prodIds = Array.from(new Set(items.map((it) => Number(it.product_id)).filter((n) => n > 0)));
      if (prodIds.length > 0 && doc.created_at) {
        try {
          const ph = prodIds.map(() => "?").join(",");
          affecting_movements = db.prepare(`
            SELECT sm.id, sm.product_id, p.name as product_name, sm.type, sm.quantity,
                   sm.previous_stock, sm.new_stock, sm.reason, sm.reference_id, sm.created_at
            FROM stock_movements sm
            LEFT JOIN products p ON p.id = sm.product_id
            WHERE sm.product_id IN (${ph})
              AND datetime(sm.created_at) >= datetime(?)
              AND NOT (COALESCE(sm.reference_id, '') = ? AND sm.type = 'in')
              AND COALESCE(sm.reason, '') NOT LIKE ?
            ORDER BY sm.id DESC
            LIMIT 40
          `).all(...prodIds, doc.created_at, String(doc.id), `%${doc.invoice_number}%`) as any[];
        } catch {}
      }
      if (affecting_movements.length > 0) {
        warnings.push(`توجد ${affecting_movements.length} حركة مخزنية لاحقة أثرت على أصناف هذه الفاتورة (مثل مبيعات أو صرف أو تسويات).`);
      }

      // 3. Linked installments / payments (DIS_B)
      try {
        const pays = db.prepare(`
          SELECT id, payment_number, payment_date, amount, payment_method, reference_number, notes
          FROM supplier_payments
          WHERE invoice_id = ?
          ORDER BY id DESC
        `).all(doc.id) as any[];
        installments = pays.map((p) => ({
          ...p,
          is_auto_invoice_payment: String(p.reference_number || "") === String(doc.invoice_number || ""),
        }));
      } catch {}
      const externalPayments = installments.filter((p) => !p.is_auto_invoice_payment);
      if (externalPayments.length > 0) {
        blockers.push(`توجد ${externalPayments.length} سندات صرف / أقساط مستقلة مسددة على هذه الفاتورة، يجب إلغاؤها أولاً قبل إلغاء الترحيل.`);
      }

      // 4. Serial numbers (S.N)
      for (const it of items) {
        const sns: string[] = Array.isArray(it.serial_numbers) ? it.serial_numbers : [];
        for (const sn of sns) {
          serial_numbers.push({ product_name: it.product_name, serial: sn, batch_number: it.batch_number || "" });
        }
      }

      // 5. Journal entries (invoice + landed expenses + auto payments)
      const invJournals = getJournalDetailsForSource(["purchase", "purchase_expense"], Number(doc.id));
      const autoPayIds = installments.filter((p) => p.is_auto_invoice_payment).map((p) => Number(p.id));
      let payJournals: any[] = [];
      for (const pid of autoPayIds) {
        payJournals = payJournals.concat(getJournalDetailsForSource(["voucher"], pid));
      }
      journal_entries = [...invJournals, ...payJournals];

      if (alreadyUnposted) {
        warnings.push("هذه الفاتورة غير مرحلة بالفعل (بحالة مسودة).");
      }

      res.json({
        doc_type: docType,
        doc_code: meta.code,
        doc_type_name: meta.name,
        document: {
          id: doc.id,
          number: doc.invoice_number,
          branch_id: doc.branch_id || 1,
          branch_name: doc.branch_name || "المركز الرئيسي",
          warehouse_id: doc.warehouse_id || 1,
          warehouse_name: doc.warehouse_name || "المخزن الرئيسي",
          supplier_id: doc.supplier_id,
          supplier_name: doc.supplier_name,
          account_code: doc.supplier_account_code || (doc.supplier_id ? `211${String(doc.supplier_id).padStart(2, "0")}` : "21100"),
          payment_method: doc.payment_method || "credit",
          invoice_date: doc.invoice_date,
          due_date: doc.due_date,
          order_ref: doc.po_number || (doc.po_id ? `PO-${doc.po_id}` : ""),
          status: normalized.status || "final",
          safe_id: doc.safe_id,
          safe_name: doc.safe_name || "",
          inventory_rate: Number(doc.exchange_rate) || 1,
          currency_id: currencyObj?.id || 1,
          currency: currencyCode,
          currency_name: currencyObj?.name || currencyCode,
          exchange_rate: Number(doc.exchange_rate) || 1,
          bank_name: doc.bank_name || "",
          check_number: doc.check_number || "",
          user_id: user.id,
          user_name: doc.unposted_by || user.name,
          details: doc.details_notes || doc.notes || "",
          landed_costs_total: Number(doc.landed_costs_total ?? ((Number(doc.shipping_cost) || 0) + (Number(doc.additional_expenses) || 0))),
          cost_center_code: doc.cost_center_code || "",
          cost_center_name: doc.cost_center_name || "",
          manual_ref: doc.manual_ref || doc.supplier_invoice_ref || "",
          manual_ref_2: doc.grn_number || doc.shipping_ref || "",
          delegate_name: doc.delegate_name || "",
          discount: Number(doc.discount) || 0,
          discount_percent: Number(doc.discount_percent) || 0,
          subtotal: Number(doc.subtotal) || 0,
          tax: Number(doc.tax) || 0,
          total: Number(doc.total) || 0,
          paid_amount: Number(doc.paid_amount) || 0,
          remaining_amount: Number(doc.remaining_amount) || 0,
          unposted_at: doc.unposted_at || null,
          unposted_by: doc.unposted_by || null,
          unpost_reason: doc.unpost_reason || null,
          created_at: doc.created_at,
        },
        items,
        expenses,
        returns,
        affecting_movements,
        installments,
        serial_numbers,
        journal_entries,
        already_unposted: alreadyUnposted,
        can_unpost: !alreadyUnposted && blockers.length === 0,
        blockers,
        warnings,
      });
      return;
    }

    if (docType === 2) {
      items = db.prepare("SELECT * FROM purchase_return_items WHERE return_id = ?").all(doc.id) as any[];
      alreadyUnposted = String(doc.status || "approved") === "draft";
      journal_entries = getJournalDetailsForSource(["voucher"], Number(doc.id));
      res.json({
        doc_type: docType,
        doc_code: meta.code,
        doc_type_name: meta.name,
        document: {
          id: doc.id,
          number: doc.return_number,
          branch_id: 1,
          branch_name: "المركز الرئيسي",
          warehouse_id: 1,
          warehouse_name: "المخزن الرئيسي",
          supplier_id: doc.supplier_id,
          supplier_name: doc.supplier_name,
          account_code: doc.supplier_account_code || "21100",
          payment_method: "credit",
          invoice_date: doc.return_date,
          due_date: doc.return_date,
          order_ref: doc.invoice_number || "",
          status: doc.status || "approved",
          safe_name: "",
          inventory_rate: 1,
          currency_id: currencyObj?.id || 1,
          currency: currencyCode,
          currency_name: currencyObj?.name || currencyCode,
          exchange_rate: 1,
          bank_name: "",
          check_number: "",
          user_id: user.id,
          user_name: doc.created_by || user.name,
          details: doc.notes || "مرتجع مشتريات",
          landed_costs_total: 0,
          cost_center_code: "",
          cost_center_name: "",
          manual_ref: doc.invoice_number || "",
          manual_ref_2: "",
          delegate_name: "",
          discount: 0,
          discount_percent: 0,
          subtotal: Number(doc.total_amount) || 0,
          tax: 0,
          total: Number(doc.total_amount) || 0,
          unposted_at: doc.unposted_at || null,
          unposted_by: doc.unposted_by || null,
          unpost_reason: doc.unpost_reason || null,
        },
        items,
        expenses: [],
        returns: [],
        affecting_movements: [],
        installments: [],
        serial_numbers: [],
        journal_entries,
        already_unposted: alreadyUnposted,
        can_unpost: !alreadyUnposted,
        blockers: [],
        warnings: alreadyUnposted ? ["هذا المرتجع غير مرحل بالفعل (مسودة)."] : [],
      });
      return;
    }

    if (docType === 3) {
      items = db.prepare("SELECT * FROM goods_receipt_items WHERE grn_id = ?").all(doc.id) as any[];
      alreadyUnposted = String(doc.status || "accepted") === "draft";
      const linkedInvs = db.prepare("SELECT id, invoice_number, status FROM purchase_invoices WHERE grn_id = ? AND COALESCE(status, 'final') != 'draft'").all(doc.id) as any[];
      if (linkedInvs.length > 0) {
        blockers.push(`يوجد ${linkedInvs.length} فواتير مشتريات مرحلة مرتبطة بسند الاستلام، يجب إلغاء ترحيلها أولاً.`);
      }
      res.json({
        doc_type: docType,
        doc_code: meta.code,
        doc_type_name: meta.name,
        document: {
          id: doc.id,
          number: doc.grn_number,
          branch_id: 1,
          branch_name: "المركز الرئيسي",
          warehouse_id: 1,
          warehouse_name: "المخزن الرئيسي",
          supplier_id: doc.supplier_id,
          supplier_name: doc.supplier_name,
          account_code: doc.supplier_account_code || "21100",
          payment_method: "credit",
          invoice_date: doc.receipt_date || String(doc.created_at || "").slice(0, 10),
          due_date: "",
          order_ref: doc.po_number || "",
          status: doc.status || "accepted",
          safe_name: "",
          inventory_rate: 1,
          currency_id: currencyObj?.id || 1,
          currency: currencyCode,
          currency_name: currencyObj?.name || currencyCode,
          exchange_rate: 1,
          user_id: user.id,
          user_name: user.name,
          details: doc.notes || "سند استلام بضاعة",
          landed_costs_total: 0,
          manual_ref: doc.delivery_note_ref || "",
          manual_ref_2: doc.po_number || "",
          total: 0,
          discount: 0,
          discount_percent: 0,
          unposted_at: doc.unposted_at || null,
          unposted_by: doc.unposted_by || null,
          unpost_reason: doc.unpost_reason || null,
        },
        items,
        expenses: [],
        returns: [],
        affecting_movements: [],
        installments: [],
        serial_numbers: [],
        journal_entries: [],
        already_unposted: alreadyUnposted,
        can_unpost: !alreadyUnposted && blockers.length === 0,
        blockers,
        warnings: alreadyUnposted ? ["سند الاستلام غير مرحل بالفعل (مسودة)."] : [],
      });
      return;
    }

    // docType === 4: Purchase Order
    items = db.prepare("SELECT * FROM purchase_order_items WHERE purchase_order_id = ?").all(doc.id) as any[];
    alreadyUnposted = String(doc.status || "pending") === "draft";
    const linkedGrns = db.prepare("SELECT id, grn_number FROM goods_receipt_notes WHERE po_id = ? AND COALESCE(status, 'accepted') != 'draft'").all(doc.id) as any[];
    const linkedInvs = db.prepare("SELECT id, invoice_number FROM purchase_invoices WHERE po_id = ? AND COALESCE(status, 'final') != 'draft'").all(doc.id) as any[];
    if (linkedGrns.length > 0) blockers.push(`توجد ${linkedGrns.length} سندات استلام مرتبطة بأمر الشراء.`);
    if (linkedInvs.length > 0) blockers.push(`توجد ${linkedInvs.length} فواتير مشتريات مرتبطة بأمر الشراء.`);
    res.json({
      doc_type: docType,
      doc_code: meta.code,
      doc_type_name: meta.name,
      document: {
        id: doc.id,
        number: doc.po_number,
        branch_id: 1,
        branch_name: "المركز الرئيسي",
        warehouse_id: 1,
        warehouse_name: "المخزن الرئيسي",
        supplier_id: doc.supplier_id,
        supplier_name: doc.supplier_name || "مورد",
        account_code: doc.supplier_account_code || "21100",
        payment_method: "credit",
        invoice_date: String(doc.created_at || "").slice(0, 10),
        due_date: "",
        order_ref: doc.po_number,
        status: doc.status || "pending",
        safe_name: "",
        inventory_rate: 1,
        currency_id: currencyObj?.id || 1,
        currency: currencyCode,
        currency_name: currencyObj?.name || currencyCode,
        exchange_rate: 1,
        user_id: user.id,
        user_name: user.name,
        details: doc.notes || "أمر شراء",
        landed_costs_total: 0,
        manual_ref: "",
        manual_ref_2: "",
        total: Number(doc.total) || 0,
        discount: 0,
        discount_percent: 0,
        unposted_at: doc.unposted_at || null,
        unposted_by: doc.unposted_by || null,
        unpost_reason: doc.unpost_reason || null,
      },
      items,
      expenses: [],
      returns: [],
      affecting_movements: [],
      installments: [],
      serial_numbers: [],
      journal_entries: [],
      already_unposted: alreadyUnposted,
      can_unpost: !alreadyUnposted && blockers.length === 0,
      blockers,
      warnings: alreadyUnposted ? ["أمر الشراء بحالة مسودة بالفعل."] : [],
    });
  } catch (err: any) {
    console.error("Error in unpost lookup:", err);
    res.status(500).json({ error: "فشل في استدعاء بيانات المستند: " + err.message });
  }
});

router.post("/purchases/unpost/execute", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const docType = Number(req.body.doc_type) || 1;
  const docId = Number(req.body.id);
  const reason = String(req.body.reason || "إلغاء ترحيل للمراجعة والتعديل").trim();
  const meta = UNPOST_DOC_META[docType] || UNPOST_DOC_META[1];

  if (!docId || isNaN(docId)) {
    res.status(400).json({ error: "معرف المستند مطلوب" });
    return;
  }

  try {
    let docNumber = "";

    const runUnpost = db.transaction(() => {
      if (docType === 1) {
        const inv = db.prepare("SELECT * FROM purchase_invoices WHERE id = ?").get(docId) as any;
        if (!inv) throw new Error("NOT_FOUND:فاتورة المشتريات غير موجودة");
        docNumber = inv.invoice_number;
        if (String(inv.status || "final") === "draft") {
          throw new Error("CONFLICT:هذه الفاتورة غير مرحلة بالفعل (مسودة)");
        }
        const activeReturns = db.prepare("SELECT id, return_number FROM purchase_returns WHERE invoice_id = ? AND COALESCE(status, 'approved') != 'draft'").all(docId) as any[];
        if (activeReturns.length > 0) {
          throw new Error(`CONFLICT:لا يمكن إلغاء ترحيل الفاتورة لوجود مردودات مشتريات مرتبطة (${activeReturns.map((r) => r.return_number).join(", ")})`);
        }
        const externalPays = db.prepare("SELECT id, payment_number FROM supplier_payments WHERE invoice_id = ? AND COALESCE(reference_number, '') != ?").all(docId, inv.invoice_number) as any[];
        if (externalPays.length > 0) {
          throw new Error(`CONFLICT:لا يمكن إلغاء ترحيل الفاتورة لوجود سندات صرف/أقساط مستقلة مسددة عليها (${externalPays.map((p) => p.payment_number).join(", ")})`);
        }

        // Reverse stock, warehouse stock, supplier balance, auto payments, paid expenses & journal entries
        reversePurchaseInvoiceEffects(inv, user);

        db.prepare(`
          UPDATE purchase_invoices
          SET status = 'draft',
              payment_status = 'unpaid',
              paid_amount = 0,
              remaining_amount = total,
              unposted_at = datetime('now', 'localtime'),
              unposted_by = ?,
              unpost_reason = ?,
              updated_at = datetime('now', 'localtime')
          WHERE id = ?
        `).run(user.name, reason, docId);
        return;
      }

      if (docType === 2) {
        const ret = db.prepare("SELECT * FROM purchase_returns WHERE id = ?").get(docId) as any;
        if (!ret) throw new Error("NOT_FOUND:مرتجع المشتريات غير موجود");
        docNumber = ret.return_number;
        if (String(ret.status || "approved") === "draft") {
          throw new Error("CONFLICT:المرتجع غير مرحل بالفعل");
        }
        const retItems = db.prepare("SELECT * FROM purchase_return_items WHERE return_id = ?").all(docId) as any[];
        for (const it of retItems) {
          if (it.product_id && Number(it.quantity) > 0) {
            const prod = db.prepare("SELECT stock FROM products WHERE id = ?").get(it.product_id) as any;
            if (prod) {
              const prevStock = Number(prod.stock) || 0;
              const newStock = prevStock + Number(it.quantity);
              db.prepare("UPDATE products SET stock = ? WHERE id = ?").run(newStock, it.product_id);
              db.prepare(`
                INSERT INTO stock_movements (product_id, type, quantity, previous_stock, new_stock, reason, reference_id, user_id, user_name)
                VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?)
              `).run(it.product_id, Number(it.quantity), prevStock, newStock, `إلغاء ترحيل مرتجع مشتريات #${ret.return_number}`, docId, user.id, user.name);
            }
          }
        }
        if (ret.supplier_id && Number(ret.total_amount) > 0) {
          db.prepare("UPDATE suppliers SET balance = COALESCE(balance, 0) + ? WHERE id = ?").run(Number(ret.total_amount), ret.supplier_id);
        }
        const retJournals = db.prepare("SELECT id FROM journal_entries WHERE source_type = 'voucher' AND source_id = ?").all(docId) as any[];
        for (const j of retJournals) {
          db.prepare("DELETE FROM journal_entry_lines WHERE journal_entry_id = ?").run(j.id);
          db.prepare("DELETE FROM journal_entries WHERE id = ?").run(j.id);
        }
        db.prepare("UPDATE purchase_returns SET status = 'draft', unposted_at = datetime('now', 'localtime'), unposted_by = ?, unpost_reason = ? WHERE id = ?").run(user.name, reason, docId);
        return;
      }

      if (docType === 3) {
        const grn = db.prepare("SELECT * FROM goods_receipt_notes WHERE id = ?").get(docId) as any;
        if (!grn) throw new Error("NOT_FOUND:سند الاستلام غير موجود");
        docNumber = grn.grn_number;
        if (String(grn.status || "accepted") === "draft") {
          throw new Error("CONFLICT:سند الاستلام غير مرحل بالفعل");
        }
        const linkedInvs = db.prepare("SELECT invoice_number FROM purchase_invoices WHERE grn_id = ? AND COALESCE(status, 'final') != 'draft'").all(docId) as any[];
        if (linkedInvs.length > 0) {
          throw new Error(`CONFLICT:توجد فواتير مشتريات مرتبطة بسند الاستلام (${linkedInvs.map((i) => i.invoice_number).join(", ")})`);
        }
        const grnItems = db.prepare("SELECT * FROM goods_receipt_items WHERE grn_id = ?").all(docId) as any[];
        for (const it of grnItems) {
          const acc = Number(it.accepted_qty || it.received_qty) || 0;
          if (it.product_id && acc > 0) {
            const prod = db.prepare("SELECT stock FROM products WHERE id = ?").get(it.product_id) as any;
            if (prod) {
              const prevStock = Number(prod.stock) || 0;
              const newStock = Math.max(0, prevStock - acc);
              db.prepare("UPDATE products SET stock = ? WHERE id = ?").run(newStock, it.product_id);
              db.prepare(`
                INSERT INTO stock_movements (product_id, type, quantity, previous_stock, new_stock, reason, reference_id, user_id, user_name)
                VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?)
              `).run(it.product_id, acc, prevStock, newStock, `إلغاء ترحيل سند استلام #${grn.grn_number}`, docId, user.id, user.name);
            }
            if (grn.po_id) {
              try {
                db.prepare("UPDATE purchase_order_items SET received_qty = MAX(0, COALESCE(received_qty, 0) - ?) WHERE purchase_order_id = ? AND product_id = ?").run(acc, grn.po_id, it.product_id);
              } catch {}
            }
          }
        }
        db.prepare("UPDATE goods_receipt_notes SET status = 'draft', unposted_at = datetime('now', 'localtime'), unposted_by = ?, unpost_reason = ? WHERE id = ?").run(user.name, reason, docId);
        return;
      }

      const po = db.prepare("SELECT * FROM purchase_orders WHERE id = ?").get(docId) as any;
      if (!po) throw new Error("NOT_FOUND:أمر الشراء غير موجود");
      docNumber = po.po_number;
      if (String(po.status || "pending") === "draft") {
        throw new Error("CONFLICT:أمر الشراء بحالة مسودة بالفعل");
      }
      const linkedGrns = db.prepare("SELECT grn_number FROM goods_receipt_notes WHERE po_id = ? AND COALESCE(status, 'accepted') != 'draft'").all(docId) as any[];
      const linkedInvs = db.prepare("SELECT invoice_number FROM purchase_invoices WHERE po_id = ? AND COALESCE(status, 'final') != 'draft'").all(docId) as any[];
      if (linkedGrns.length > 0 || linkedInvs.length > 0) {
        throw new Error("CONFLICT:لا يمكن إلغاء ترحيل أمر الشراء لوجود سندات استلام أو فواتير مرتبطة به");
      }
      db.prepare("UPDATE purchase_orders SET status = 'draft', unposted_at = datetime('now', 'localtime'), unposted_by = ?, unpost_reason = ? WHERE id = ?").run(user.name, reason, docId);
    });

    runUnpost();

    try { runErpAccountingSync(db); } catch {}
    logAudit(user.id, user.name, "إلغاء ترحيل", `إلغاء ترحيل ${meta.name} رقم ${docNumber} — السبب: ${reason}`);

    res.json({
      ok: true,
      doc_type: docType,
      doc_code: meta.code,
      id: docId,
      number: docNumber,
      new_status: "draft",
      unposted_by: user.name,
      message: `تم إلغاء ترحيل ${meta.name} رقم ${docNumber} بنجاح وعكس كافة آثارها المحاسبية والمخزنية.`,
    });
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (msg.startsWith("NOT_FOUND:")) {
      res.status(404).json({ error: msg.slice(10) });
      return;
    }
    if (msg.startsWith("CONFLICT:")) {
      res.status(409).json({ error: msg.slice(9) });
      return;
    }
    console.error("Error unposting purchase document:", err);
    res.status(500).json({ error: "فشل في إلغاء الترحيل: " + msg });
  }
});

// ─────────────────────────────────────────────────────────────
// 8. SUPPLIER PAYMENTS & LEDGER (دفعات الموردين وكشف الحساب)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/payments", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const payments = db.prepare(`
      SELECT p.*, s.name as supplier_name, pi.invoice_number
      FROM supplier_payments p
      JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN purchase_invoices pi ON pi.id = p.invoice_id
      ORDER BY p.created_at DESC
    `).all();

    res.json(payments);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/payments", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { supplier_id, invoice_id, payment_date, amount, payment_method, check_number, bank_name, reference_number, notes } = req.body;

  if (!supplier_id || !amount || amount <= 0) {
    res.status(400).json({ error: "المورد والمبلغ المدفوع إجباريان" });
    return;
  }

  try {
    const supplier = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(supplier_id) as any;
    if (!supplier) {
      res.status(404).json({ error: "المورد غير موجود" });
      return;
    }

    const payMaxRow = db.prepare("SELECT COALESCE(MAX(id), 0) as m FROM supplier_payments").get() as { m: number };
    let paySeq = (payMaxRow?.m || 0) + 1;
    let payNum = `SPAY-${String(paySeq).padStart(5, "0")}`;
    while (db.prepare("SELECT 1 FROM supplier_payments WHERE payment_number = ?").get(payNum)) {
      paySeq++;
      payNum = `SPAY-${String(paySeq).padStart(5, "0")}`;
    }

    const r = db.prepare(`
      INSERT INTO supplier_payments (payment_number, supplier_id, supplier_name, invoice_id, payment_date, amount, payment_method, check_number, bank_name, reference_number, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      payNum,
      supplier_id,
      supplier.name,
      invoice_id || null,
      payment_date || getBusinessDate("purchases"),
      amount,
      payment_method || "cash",
      check_number || null,
      bank_name || null,
      reference_number || null,
      notes || null
    );

    // Deduct from supplier balance
    db.prepare("UPDATE suppliers SET balance = MAX(0, COALESCE(balance, 0) - ?) WHERE id = ?").run(amount, supplier_id);

    // If linked to specific invoice, update invoice paid/remaining
    if (invoice_id) {
      const inv = db.prepare("SELECT * FROM purchase_invoices WHERE id = ?").get(invoice_id) as any;
      if (inv) {
        const newPaid = inv.paid_amount + amount;
        const newRem = Math.max(0, inv.total - newPaid);
        const newStatus = newRem === 0 ? "paid" : "partially_paid";
        db.prepare("UPDATE purchase_invoices SET paid_amount = ?, remaining_amount = ?, payment_status = ? WHERE id = ?").run(newPaid, newRem, newStatus, invoice_id);
      }
    }

    // Double-entry accounting
    const supplierAccCode = getSupplierSubAccountCode(Number(supplier_id), supplier.name);
    const cashOrBank = getPaymentAccountCode(payment_method, req.body.payment_account_code);
    try {
      createDoubleEntryJournal(
        payment_date || new Date().toISOString().slice(0, 10),
        `سند صرف سداد دفعة للمورد ${supplier.name} سند #${payNum}`,
        "voucher",
        r.lastInsertRowid as number,
        [
          { account_code: supplierAccCode, debit: Number(amount), credit: 0, description: `تخفيض حساب المورد ${supplier.name} (${supplierAccCode})` },
          { account_code: cashOrBank, debit: 0, credit: Number(amount), description: `سداد مستحقات مورد (${cashOrBank === "11200" ? "البنوك والحسابات الجارية" : "الصندوق الرئيسي والخزينة"})` }
        ],
        { reference_no: payNum, doc_type: "سند صرف مورد", entry_class: "مشتريات" }
      );
      recordSafeOrBankMovement(db as any, {
        method: cashOrBank === "11200" ? "bank" : "cash",
        amount: Number(amount),
        direction: "out",
        statement: `سند صرف سداد دفعة للمورد ${supplier.name} (#${payNum})`,
        reference_number: payNum,
        user_id: user.id,
        user_name: user.name
      });
    } catch {}

    try { runErpAccountingSync(db); } catch {}
    logAudit(user.id, user.name, "دفعة مورد", `سداد دفعة للمورد ${supplier.name} بمبلغ ${amount}`);
    res.status(201).json({ id: r.lastInsertRowid, payment_number: payNum, account_code: supplierAccCode });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 9. PURCHASE RETURNS (مرتجعات المشتريات)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/returns", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const returns = db.prepare(`
      SELECT pr.*, s.name as supplier_name, pi.invoice_number
      FROM purchase_returns pr
      LEFT JOIN suppliers s ON s.id = pr.supplier_id
      LEFT JOIN purchase_invoices pi ON pi.id = pr.invoice_id
      ORDER BY pr.created_at DESC
    `).all();

    const result = returns.map((ret: any) => ({
      ...ret,
      items: db.prepare("SELECT * FROM purchase_return_items WHERE return_id = ?").all(ret.id)
    }));

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/returns", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { supplier_id, invoice_id, return_date, reason, items, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "عناصر المرتجع مطلوبة" });
    return;
  }

  try {
    const totalAmount = items.reduce((sum: number, it: any) => sum + ((it.unit_price || 0) * (it.quantity || 1)), 0);

    const countRow = db.prepare("SELECT COUNT(*) as c FROM purchase_returns").get() as { c: number };
    const retNum = `PRET-${String(countRow.c + 1).padStart(5, "0")}`;

    const supplier = supplier_id ? db.prepare("SELECT name FROM suppliers WHERE id = ?").get(supplier_id) as any : null;
    const supName = supplier?.name || "مورد عام";

    const r = db.prepare(`
      INSERT INTO purchase_returns (return_number, supplier_id, supplier_name, invoice_id, return_date, total_amount, status, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?)
    `).run(
      retNum,
      supplier_id || null,
      supName,
      invoice_id || null,
      return_date || getBusinessDate("purchases"),
      totalAmount,
      notes || reason || "مرتجع مشتريات للمورد",
      user.name
    );

    const retId = r.lastInsertRowid;
    const insertItem = db.prepare(`
      INSERT INTO purchase_return_items (return_id, product_id, product_name, quantity, unit_price, total_price)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const it of items) {
      const qty = it.quantity || 1;
      const price = it.unit_price || 0;
      insertItem.run(retId, it.product_id || null, it.product_name, qty, price, qty * price);

      // Reduce product stock automatically
      if (it.product_id) {
        const prod = db.prepare("SELECT stock FROM products WHERE id = ?").get(it.product_id) as any;
        const prevStock = prod?.stock || 0;
        const newStock = Math.max(0, prevStock - qty);
        db.prepare("UPDATE products SET stock = ? WHERE id = ?").run(newStock, it.product_id);

        try {
          db.prepare(`
            INSERT INTO stock_movements (product_id, type, quantity, previous_stock, new_stock, reason, reference_id, user_id, user_name)
            VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?)
          `).run(it.product_id, qty, prevStock, newStock, `مرتجع مشتريات #${retNum}`, retId, user.id, user.name);
        } catch {}
      }
    }

    // Deduct supplier balance
    if (supplier_id) {
      db.prepare("UPDATE suppliers SET balance = MAX(0, COALESCE(balance, 0) - ?) WHERE id = ?").run(totalAmount, supplier_id);
    }

    // Double-entry accounting for returns (Debits Supplier Sub-Account 211XX, Credits Inventory 11300)
    const supplierAccCode = supplier_id ? getSupplierSubAccountCode(Number(supplier_id), supName) : "11100";
    try {
      createDoubleEntryJournal(
        return_date || new Date().toISOString().slice(0, 10),
        `مرتجع مشتريات رقم ${retNum} - المورد: ${supName}`,
        "voucher",
        retId as number,
        [
          { account_code: supplierAccCode, debit: totalAmount, credit: 0, description: `إشعار خصم مرتجع مشتريات وتخفيض مديونية المورد ${supName}` },
          { account_code: "11300", debit: 0, credit: totalAmount, description: `إخراج بضاعة مرتجعة من المخزون السلعي (#${retNum})` }
        ],
        { reference_no: retNum, doc_type: "مرتجع مشتريات", entry_class: "مشتريات" }
      );
    } catch (journalErr: any) {
      console.error("Accounting journal failed for purchase returns:", journalErr.message);
    }

    try { runErpAccountingSync(db); } catch {}
    logAudit(user.id, user.name, "مرتجع مشتريات", `إنشاء مرتجع مشتريات رقم ${retNum} بمبلغ ${totalAmount}`);
    res.status(201).json({ id: retId, return_number: retNum, total_amount: totalAmount, account_code: supplierAccCode });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 10. SUPPLIER CONTRACTS (عقود واتفاقيات الموردين)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/contracts", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const contracts = db.prepare(`
      SELECT c.*, s.phone as supplier_phone
      FROM supplier_contracts c
      JOIN suppliers s ON s.id = c.supplier_id
      ORDER BY c.end_date ASC
    `).all();

    res.json(contracts);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/purchases/contracts", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { supplier_id, title, start_date, end_date, agreed_amount, payment_terms, notes } = req.body;

  if (!supplier_id || !title || !start_date || !end_date) {
    res.status(400).json({ error: "المورد، عنوان العقد، وتاريخ البداية والنهاية معلومات مطلوبة" });
    return;
  }

  try {
    const supplier = db.prepare("SELECT name FROM suppliers WHERE id = ?").get(supplier_id) as any;
    const countRow = db.prepare("SELECT COUNT(*) as c FROM supplier_contracts").get() as { c: number };
    const cntNum = `CNT-${String(countRow.c + 1).padStart(5, "0")}`;

    const r = db.prepare(`
      INSERT INTO supplier_contracts (contract_number, supplier_id, supplier_name, title, start_date, end_date, agreed_amount, payment_terms, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      cntNum,
      supplier_id,
      supplier?.name || "مورد",
      title,
      start_date,
      end_date,
      agreed_amount || 0,
      payment_terms || "30 يوم",
      notes || null
    );

    logAudit(user.id, user.name, "عقد مورد", `إنشاء عقد توريد جديد رقم ${cntNum}`);
    res.status(201).json({ id: r.lastInsertRowid, contract_number: cntNum });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 11. PRICE TRENDS & SUPPLIER EVALUATIONS (مقارنة أسعار الشراء وتحليل الموردين)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/analytics/price-trends", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const trends = db.prepare(`
      SELECT p.id as product_id, p.name as product_name, p.cost as current_price,
        (
          SELECT pii.unit_price
          FROM purchase_invoice_items pii
          JOIN purchase_invoices pi ON pi.id = pii.invoice_id
          WHERE pii.product_id = p.id
          ORDER BY pi.invoice_date DESC
          LIMIT 1 OFFSET 1
        ) as previous_price,
        (
          SELECT pi.supplier_name
          FROM purchase_invoice_items pii
          JOIN purchase_invoices pi ON pi.id = pii.invoice_id
          WHERE pii.product_id = p.id
          ORDER BY pi.invoice_date DESC
          LIMIT 1
        ) as latest_supplier
      FROM products p
      WHERE p.active = 1
      ORDER BY p.name ASC
    `).all().map((t: any) => {
      const curr = t.current_price || 0;
      const prev = t.previous_price || curr;
      const diff = curr - prev;
      const pct = prev > 0 ? ((diff / prev) * 100) : 0;
      return {
        ...t,
        previous_price: prev,
        price_diff: diff,
        percentage_change: Number(pct.toFixed(1)),
        is_surge: pct > 5
      };
    });

    res.json(trends);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// 12. PROCUREMENT REPORTS (تقارير المشتريات والموردين)
// ─────────────────────────────────────────────────────────────
router.get("/purchases/reports", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { type, from_date, to_date, supplier_id, branch_id } = req.query as any;

  try {
    if (type === "daily") {
      const today = new Date().toISOString().slice(0, 10);
      const data = db.prepare(`
        SELECT pi.*, s.name as supplier_name, b.name as branch_name
        FROM purchase_invoices pi
        LEFT JOIN suppliers s ON s.id = pi.supplier_id
        LEFT JOIN branches b ON b.id = pi.branch_id
        WHERE pi.invoice_date LIKE ? OR pi.invoice_date = ?
        ORDER BY pi.id DESC
      `).all(`${today}%`, today);
      return res.json(data);
    }

    if (type === "by_period") {
      const start = from_date || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const end = to_date || new Date().toISOString().slice(0, 10);
      const data = db.prepare(`
        SELECT pi.*, s.name as supplier_name, b.name as branch_name
        FROM purchase_invoices pi
        LEFT JOIN suppliers s ON s.id = pi.supplier_id
        LEFT JOIN branches b ON b.id = pi.branch_id
        WHERE pi.invoice_date BETWEEN ? AND ?
        ORDER BY pi.invoice_date DESC
      `).all(start, end);
      return res.json(data);
    }

    if (type === "by_supplier") {
      const data = db.prepare(`
        SELECT s.id, s.name, s.phone, s.balance,
               COUNT(pi.id) as invoice_count,
               COALESCE(SUM(pi.total), 0) as total_purchases,
               COALESCE(SUM(pi.paid_amount), 0) as total_paid,
               COALESCE(SUM(pi.remaining_amount), 0) as total_remaining
         FROM suppliers s
         LEFT JOIN purchase_invoices pi ON pi.supplier_id = s.id
         GROUP BY s.id
         ORDER BY total_purchases DESC
      `).all();
      return res.json(data);
    }

    if (type === "by_item") {
      const data = db.prepare(`
        SELECT p.id, p.name as item_name,
               COALESCE(SUM(pii.quantity), 0) as total_qty,
               AVG(pii.unit_price) as avg_price,
               MIN(pii.unit_price) as min_price,
               MAX(pii.unit_price) as max_price,
               COALESCE(SUM(pii.total), 0) as total_cost
        FROM products p
        JOIN purchase_invoice_items pii ON pii.product_id = p.id
        GROUP BY p.id
        ORDER BY total_cost DESC
      `).all();
      return res.json(data);
    }

    if (type === "by_branch") {
      const data = db.prepare(`
        SELECT b.id, b.name as branch_name,
               COUNT(pi.id) as invoice_count,
               COALESCE(SUM(pi.total), 0) as total_purchases,
               COALESCE(SUM(pi.paid_amount), 0) as total_paid,
               COALESCE(SUM(pi.remaining_amount), 0) as total_remaining
        FROM branches b
        LEFT JOIN purchase_invoices pi ON pi.branch_id = b.id
        GROUP BY b.id
        ORDER BY total_purchases DESC
      `).all();
      return res.json(data);
    }

    if (type === "credit") {
      const data = db.prepare(`
        SELECT pi.*, s.name as supplier_name, b.name as branch_name
        FROM purchase_invoices pi
        LEFT JOIN suppliers s ON s.id = pi.supplier_id
        LEFT JOIN branches b ON b.id = pi.branch_id
        WHERE pi.payment_status IN ('unpaid', 'partially_paid') OR pi.remaining_amount > 0
        ORDER BY pi.invoice_date DESC
      `).all();
      return res.json(data);
    }

    if (type === "payables") {
      const data = db.prepare(`
        SELECT s.id, s.name as supplier_name, s.phone, s.balance as total_due,
               COUNT(pi.id) as unpaid_invoices_count
        FROM suppliers s
        LEFT JOIN purchase_invoices pi ON pi.supplier_id = s.id AND pi.payment_status != 'paid'
        GROUP BY s.id
        HAVING s.balance > 0 OR total_due > 0
        ORDER BY total_due DESC
      `).all();
      return res.json(data);
    }

    if (type === "supplier_statement") {
      const supId = parseInt(supplier_id) || 1;
      const invoices = db.prepare(`
        SELECT 'فاتورة شراء' as type_name, invoice_number as ref_no, invoice_date as date, total as debit, 0.0 as credit, notes
        FROM purchase_invoices
        WHERE supplier_id = ?
      `).all(supId);

      const payments = db.prepare(`
        SELECT 'سند صرف دفعة' as type_name, payment_number as ref_no, payment_date as date, 0.0 as debit, amount as credit, notes
        FROM supplier_payments
        WHERE supplier_id = ?
      `).all(supId);

      const returns = db.prepare(`
        SELECT 'مرتجع مشتريات' as type_name, return_number as ref_no, return_date as date, 0.0 as debit, total_amount as credit, notes
        FROM purchase_returns
        WHERE supplier_id = ?
      `).all(supId);

      const merged = [...invoices, ...payments, ...returns].sort((a, b) => {
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      });

      return res.json(merged);
    }

    if (type === "price_analysis") {
      const data = db.prepare(`
        SELECT p.id, p.name as item_name, p.cost as current_cost,
               COALESCE(AVG(pii.unit_price), p.cost) as average_purchase_price,
               COALESCE(MIN(pii.unit_price), p.cost) as minimum_purchase_price,
               COALESCE(MAX(pii.unit_price), p.cost) as maximum_purchase_price,
               COUNT(pii.id) as purchases_count
        FROM products p
        LEFT JOIN purchase_invoice_items pii ON pii.product_id = p.id
        GROUP BY p.id
        ORDER BY current_cost DESC
      `).all();
      return res.json(data);
    }

    if (type === "most_purchased") {
      const data = db.prepare(`
        SELECT p.id, p.name as item_name,
               COALESCE(SUM(pii.quantity), 0) as total_qty,
               COALESCE(SUM(pii.total), 0) as total_cost
        FROM products p
        JOIN purchase_invoice_items pii ON pii.product_id = p.id
        GROUP BY p.id
        ORDER BY total_qty DESC
        LIMIT 15
      `).all();
      return res.json(data);
    }

    if (type === "debt_aging") {
      const data = db.prepare(`
        SELECT s.id, s.name as supplier_name, s.balance as total_balance,
               COALESCE(SUM(CASE WHEN JULIANDAY('now') - JULIANDAY(pi.invoice_date) <= 30 THEN pi.remaining_amount ELSE 0 END), 0) as age_0_30,
               COALESCE(SUM(CASE WHEN JULIANDAY('now') - JULIANDAY(pi.invoice_date) BETWEEN 31 AND 60 THEN pi.remaining_amount ELSE 0 END), 0) as age_31_60,
               COALESCE(SUM(CASE WHEN JULIANDAY('now') - JULIANDAY(pi.invoice_date) BETWEEN 61 AND 90 THEN pi.remaining_amount ELSE 0 END), 0) as age_61_90,
               COALESCE(SUM(CASE WHEN JULIANDAY('now') - JULIANDAY(pi.invoice_date) > 90 THEN pi.remaining_amount ELSE 0 END), 0) as age_above_90
        FROM suppliers s
        LEFT JOIN purchase_invoices pi ON pi.supplier_id = s.id AND pi.payment_status != 'paid'
        GROUP BY s.id
      `).all();
      return res.json(data);
    }

    // Default: General purchases report
    const general = db.prepare(`
      SELECT pi.*, s.name as supplier_name
      FROM purchase_invoices pi
      LEFT JOIN suppliers s ON s.id = pi.supplier_id
      ORDER BY pi.invoice_date DESC
    `).all();

    res.json(general);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Backward compatible basic purchases route
router.get("/purchases", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const purchases = db.prepare(`
    SELECT po.*, s.name as supplier_name
    FROM purchase_orders po
    LEFT JOIN suppliers s ON s.id = po.supplier_id
    ORDER BY po.created_at DESC
  `).all();
  const result = purchases.map((p: any) => ({
    ...p,
    items: db.prepare("SELECT * FROM purchase_order_items WHERE purchase_order_id=?").all(p.id)
  }));
  res.json(result);
});

export default router;

