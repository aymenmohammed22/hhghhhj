import { Router } from "express";
import { db, logAudit, getLocalCurrencyCode } from "../lib/sqlite";
import { getAuthUser } from "./auth";

const router = Router();

function requireAuth(req: any, res: any): any {
  const user = getAuthUser(req);
  if (!user) { res.status(401).json({ error: "غير مصرح" }); return null; }
  return user;
}

function getActiveCurrencies(): any[] {
  try {
    const rows = db.prepare("SELECT * FROM currencies WHERE active = 1").all() as any[];
    if (rows && rows.length > 0) return rows;
  } catch {}
  return [
    { id: 1, name: "ريال يمني", symbol: "YER", exchange_rate: 1.0 },
    { id: 2, name: "ريال سعودي", symbol: "SAR", exchange_rate: 0.27 },
    { id: 3, name: "دولار أمريكي", symbol: "USD", exchange_rate: 1.0 },
    { id: 4, name: "دينار أردني", symbol: "JOD", exchange_rate: 0.71 }
  ];
}

router.get("/shifts/active", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const shift = db.prepare("SELECT * FROM cash_shifts WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(user.id) as any;
  if (!shift) {
    res.json(null);
    return;
  }

  const localCur = getLocalCurrencyCode();
  const currencies = getActiveCurrencies();

  // Calculate sales per currency
  const salesRows = db.prepare(`
    SELECT 
      COALESCE(currency, ?) as curr,
      COALESCE(SUM(CASE WHEN payment_method='cash' THEN total ELSE 0 END), 0) as gross_cash_sales,
      COALESCE(SUM(CASE WHEN payment_method!='cash' THEN total ELSE 0 END), 0) as gross_card_sales,
      COUNT(id) as orders_count
    FROM orders 
    WHERE user_id=? AND created_at >= ?
    GROUP BY curr
  `).all(localCur, user.id, shift.start_time) as any[];

  const returnsRows = db.prepare(`
    SELECT 
      COALESCE(r.currency, ?) as curr,
      COALESCE(SUM(CASE WHEN r.payment_method='cash' THEN r.total_refund ELSE 0 END), 0) as cash_returns,
      COALESCE(SUM(CASE WHEN r.payment_method!='cash' THEN r.total_refund ELSE 0 END), 0) as card_returns,
      COUNT(r.id) as returns_count
    FROM returns r
    LEFT JOIN orders o ON o.id = r.order_id OR (r.order_id IS NULL AND o.invoice_number = r.invoice_number)
    WHERE (r.user_id = ? OR o.user_id = ?) AND r.created_at >= ?
    GROUP BY curr
  `).all(localCur, user.id, user.id, shift.start_time) as any[];

  // Fetch or initialize shift_currency_balances
  let balances = db.prepare("SELECT * FROM shift_currency_balances WHERE shift_id = ?").all(shift.id) as any[];
  if (!balances || balances.length === 0) {
    for (const c of currencies) {
      const code = c.symbol || c.code || localCur;
      db.prepare(`
        INSERT OR IGNORE INTO shift_currency_balances (shift_id, currency_code, starting_cash, status)
        VALUES (?, ?, 0, 'open')
      `).run(shift.id, code);
    }
    balances = db.prepare("SELECT * FROM shift_currency_balances WHERE shift_id = ?").all(shift.id) as any[];
  }

  // Fetch transfers during shift
  const transfers = db.prepare("SELECT * FROM shift_currency_transfers WHERE shift_id = ? ORDER BY id DESC").all(shift.id) as any[];
  // Fetch denominations during shift
  const denominations = db.prepare("SELECT * FROM shift_denominations WHERE shift_id = ?").all(shift.id) as any[];

  const currencyBreakdown: Record<string, any> = {};
  for (const c of currencies) {
    const code = c.symbol || c.code || localCur;
    const b = balances.find(x => x.currency_code === code) || { starting_cash: 0, actual_cash: 0 };
    const s = salesRows.find(x => x.curr === code) || { gross_cash_sales: 0, gross_card_sales: 0, orders_count: 0 };
    const r = returnsRows.find(x => x.curr === code) || { cash_returns: 0, card_returns: 0, returns_count: 0 };
    
    const tin = transfers.filter(t => t.to_currency === code).reduce((acc, t) => acc + Number(t.to_amount || 0), 0);
    const tout = transfers.filter(t => t.from_currency === code).reduce((acc, t) => acc + Number(t.from_amount || 0), 0);

    const netCash = Math.max(0, Number(s.gross_cash_sales) - Number(r.cash_returns));
    const netCard = Math.max(0, Number(s.gross_card_sales) - Number(r.card_returns));
    const startCash = Number(b.starting_cash || 0);
    const expected = startCash + netCash + tin - tout;
    const actual = b.actual_cash !== null && b.actual_cash !== undefined ? Number(b.actual_cash) : expected;
    const diff = actual - expected;

    currencyBreakdown[code] = {
      currencyName: c.name,
      currencyCode: code,
      exchangeRate: Number(c.exchange_rate || 1.0),
      startingCash: startCash,
      grossCashSales: Number(s.gross_cash_sales),
      grossCardSales: Number(s.gross_card_sales),
      cashReturns: Number(r.cash_returns),
      cardReturns: Number(r.card_returns),
      cashSales: netCash,
      cardSales: netCard,
      transfersIn: tin,
      transfersOut: tout,
      withdrawals: Number(b.withdrawals || 0),
      deposits: Number(b.deposits || 0),
      expectedCash: expected,
      actualCash: actual,
      difference: diff,
      ordersCount: Number(s.orders_count || 0),
      returnsCount: Number(r.returns_count || 0)
    };
  }

  res.json({
    ...shift,
    currencies,
    currencyBreakdown,
    transfers,
    denominations
  });
});

router.post("/shifts/open", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { starting_cash, starting_balances, safe_id, branch_id } = req.body;
  const activeShift = db.prepare("SELECT id FROM cash_shifts WHERE user_id=? AND status='open'").get(user.id);
  if (activeShift) {
    res.status(400).json({ error: "لديك وردية مفتوحة بالفعل" });
    return;
  }

  const defaultStarting = Number(starting_cash ?? 500);
  const r = db.prepare(`
    INSERT INTO cash_shifts (user_id, user_name, starting_cash, status, safe_id, branch_id) 
    VALUES (?,?,?, 'open', ?, ?)
  `).run(user.id, user.name, defaultStarting, safe_id ? Number(safe_id) : 1, branch_id ? Number(branch_id) : 1);

  const shiftId = r.lastInsertRowid;
  const localCur = getLocalCurrencyCode();
  const currencies = getActiveCurrencies();

  const balancesObj = starting_balances && typeof starting_balances === "object" ? starting_balances : { [localCur]: defaultStarting };
  for (const c of currencies) {
    const code = c.symbol || c.code || localCur;
    const amt = Number(balancesObj[code] ?? (code === localCur ? defaultStarting : 0));
    db.prepare(`
      INSERT INTO shift_currency_balances (shift_id, currency_code, starting_cash, expected_cash, actual_cash, status)
      VALUES (?, ?, ?, ?, ?, 'open')
    `).run(shiftId, code, amt, amt, amt);
  }

  logAudit(user.id, user.name, "فتح وردية متعددة العملات", `فتح وردية جديدة رقم ${shiftId}`);
  res.status(201).json({ id: shiftId, status: "open", starting_cash: defaultStarting });
});

router.post("/shifts/transfer", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { shift_id, from_currency, from_amount, to_currency, to_amount, exchange_rate, fee, notes } = req.body;
  if (!shift_id || !from_currency || !to_currency || !from_amount || !to_amount) {
    res.status(400).json({ error: "بيانات التحويل غير مكتملة" });
    return;
  }

  db.prepare(`
    INSERT INTO shift_currency_transfers (shift_id, user_id, user_name, from_currency, from_amount, to_currency, to_amount, exchange_rate, fee, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    shift_id, user.id, user.name,
    from_currency, Number(from_amount),
    to_currency, Number(to_amount),
    Number(exchange_rate || 1.0),
    Number(fee || 0),
    notes || "تحويل داخلي بين العملات داخل الصندوق"
  );

  logAudit(user.id, user.name, "تحويل عملات داخل الصندوق", `تحويل ${from_amount} ${from_currency} إلى ${to_amount} ${to_currency}`);
  res.json({ success: true, message: "تم تسجيل التحويل بنجاح" });
});

router.post("/shifts/denominations", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { shift_id, currency_code, denominations } = req.body;
  if (!shift_id || !currency_code || !Array.isArray(denominations)) {
    res.status(400).json({ error: "بيانات الجرد غير صحيحة" });
    return;
  }

  db.prepare("DELETE FROM shift_denominations WHERE shift_id = ? AND currency_code = ?").run(shift_id, currency_code);

  let totalActual = 0;
  const ins = db.prepare(`
    INSERT INTO shift_denominations (shift_id, currency_code, denomination_value, count_qty, total_amount)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (const d of denominations) {
    const val = Number(d.value || 0);
    const qty = Number(d.count || 0);
    const tot = val * qty;
    totalActual += tot;
    ins.run(shift_id, currency_code, val, qty, tot);
  }

  // Update actual_cash in shift_currency_balances
  db.prepare(`
    UPDATE shift_currency_balances 
    SET actual_cash = ?, difference = ? - expected_cash
    WHERE shift_id = ? AND currency_code = ?
  `).run(totalActual, totalActual, shift_id, currency_code);

  res.json({ success: true, currency_code, totalActual });
});

router.post("/shifts/close", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { shift_id, actual_balances, actual_cash } = req.body;
  const shift = db.prepare("SELECT * FROM cash_shifts WHERE id=? AND user_id=? AND status='open'").get(shift_id, user.id) as any;
  if (!shift) {
    res.status(404).json({ error: "الوردية غير موجودة أو مغلقة مسبقاً" });
    return;
  }

  const localCur = getLocalCurrencyCode();
  const currencies = getActiveCurrencies();
  const actBalances = actual_balances && typeof actual_balances === "object" ? actual_balances : {};
  if (actual_cash !== undefined && Object.keys(actBalances).length === 0) {
    actBalances[localCur] = Number(actual_cash);
  }

  // Calculate sales & returns during shift time
  const salesRows = db.prepare(`
    SELECT 
      COALESCE(currency, ?) as curr,
      COALESCE(SUM(CASE WHEN payment_method='cash' THEN total ELSE 0 END), 0) as gross_cash_sales,
      COALESCE(SUM(CASE WHEN payment_method!='cash' THEN total ELSE 0 END), 0) as gross_card_sales
    FROM orders 
    WHERE user_id=? AND created_at >= ?
    GROUP BY curr
  `).all(localCur, user.id, shift.start_time) as any[];

  const returnsRows = db.prepare(`
    SELECT 
      COALESCE(r.currency, ?) as curr,
      COALESCE(SUM(CASE WHEN r.payment_method='cash' THEN r.total_refund ELSE 0 END), 0) as cash_returns
    FROM returns r
    LEFT JOIN orders o ON o.id = r.order_id OR (r.order_id IS NULL AND o.invoice_number = r.invoice_number)
    WHERE (r.user_id = ? OR o.user_id = ?) AND r.created_at >= ?
    GROUP BY curr
  `).all(localCur, user.id, user.id, shift.start_time) as any[];

  const transfers = db.prepare("SELECT * FROM shift_currency_transfers WHERE shift_id = ?").all(shift.id) as any[];
  const existingBalances = db.prepare("SELECT * FROM shift_currency_balances WHERE shift_id = ?").all(shift.id) as any[];

  let totalNetCashLocal = 0;
  let totalNetCardLocal = 0;

  for (const c of currencies) {
    const code = c.symbol || c.code || localCur;
    const eb = existingBalances.find(x => x.currency_code === code) || { starting_cash: 0 };
    const s = salesRows.find(x => x.curr === code) || { gross_cash_sales: 0, gross_card_sales: 0 };
    const r = returnsRows.find(x => x.curr === code) || { cash_returns: 0 };

    const tin = transfers.filter(t => t.to_currency === code).reduce((acc, t) => acc + Number(t.to_amount || 0), 0);
    const tout = transfers.filter(t => t.from_currency === code).reduce((acc, t) => acc + Number(t.from_amount || 0), 0);

    const netCash = Math.max(0, Number(s.gross_cash_sales) - Number(r.cash_returns));
    const netCard = Math.max(0, Number(s.gross_card_sales));
    const startCash = Number(eb.starting_cash || 0);
    const expected = startCash + netCash + tin - tout;

    const act = actBalances[code] !== undefined ? Number(actBalances[code]) : expected;
    const diff = act - expected;

    if (code === localCur) {
      totalNetCashLocal = netCash;
      totalNetCardLocal = netCard;
    }

    db.prepare(`
      INSERT INTO shift_currency_balances (shift_id, currency_code, starting_cash, cash_sales, card_sales, cash_returns, transfers_in, transfers_out, expected_cash, actual_cash, difference, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'closed')
      ON CONFLICT(shift_id, currency_code) DO UPDATE SET
        cash_sales = excluded.cash_sales,
        card_sales = excluded.card_sales,
        cash_returns = excluded.cash_returns,
        transfers_in = excluded.transfers_in,
        transfers_out = excluded.transfers_out,
        expected_cash = excluded.expected_cash,
        actual_cash = excluded.actual_cash,
        difference = excluded.difference,
        status = 'closed'
    `).run(shift.id, code, startCash, netCash, netCard, Number(r.cash_returns), tin, tout, expected, act, diff);
  }

  const primaryActual = actBalances[localCur] !== undefined ? Number(actBalances[localCur]) : totalNetCashLocal;
  const primaryExpected = totalNetCashLocal;
  const primaryDiff = primaryActual - primaryExpected;

  db.prepare(`
    UPDATE cash_shifts 
    SET end_time = datetime('now'), cash_sales = ?, card_sales = ?, actual_cash = ?, difference = ?, status = 'closed'
    WHERE id = ?
  `).run(totalNetCashLocal, totalNetCardLocal, primaryActual, primaryDiff, shift.id);

  logAudit(user.id, user.name, "إغلاق وردية متعددة العملات", `إغلاق الوردية رقم ${shift.id} بنجاح`);
  res.json({ success: true, message: "تم إغلاق الوردية بنجاح والمطابقة جارية لكل العملات" });
});

router.get("/shifts/history", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const shifts = db.prepare("SELECT * FROM cash_shifts ORDER BY id DESC LIMIT 50").all() as any[];
  const result = shifts.map(sh => {
    const balances = db.prepare("SELECT * FROM shift_currency_balances WHERE shift_id = ?").all(sh.id);
    const transfers = db.prepare("SELECT * FROM shift_currency_transfers WHERE shift_id = ?").all(sh.id);
    return { ...sh, balances, transfers };
  });
  res.json(result);
});

export default router;
