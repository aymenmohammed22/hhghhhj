import { Router } from "express";
import { db, logAudit, verifyPassword } from "../lib/sqlite";
import { getAuthUser, toBool } from "./auth";
import {
  getNextDailyOrderNumber,
  getNextMainInvoiceNumber,
  normalizeOrderInvoiceNumber,
} from "./orders";
import { checkUserScreenPermission, isAdminRole } from "../lib/permissions";

const router = Router();

function requireAuth(req: any, res: any): any {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: "غير مصرح" });
    return null;
  }
  return user;
}

function canManageStaffMeals(req: any, res: any, action: "can_add" | "can_edit" | "can_delete" = "can_add"): any {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: "غير مصرح" });
    return null;
  }
  const isAdmin =
    isAdminRole(user.role) ||
    user.username === "admin" ||
    user.username === "developer" ||
    toBool(user.is_system_admin);
  if (isAdmin || checkUserScreenPermission(user, [691], action)) {
    return user;
  }
  res.status(403).json({ error: "غير مصرح — إدارة وجبات تغذية العمال للمديرين أو من لديهم الصلاحية فقط" });
  return null;
}

function getLocalDateStr(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getLocalTimeStr(d = new Date()): string {
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function isSupervisorUser(u: any): boolean {
  if (!u) return false;
  if (isAdminRole(u.role) || toBool(u.is_system_admin)) return true;
  const r = String(u.role || "").trim().toLowerCase();
  return r === "accountant" || r === "محاسب" || u.username === "admin" || u.username === "developer";
}

function evaluateMealEligibility(employee: any, mealType: any, clientTime?: string) {
  const now = clientTime ? new Date(clientTime) : new Date();
  const validNow = isNaN(now.getTime()) ? new Date() : now;
  const currentTimeStr = getLocalTimeStr(validNow);
  const todayLocal = getLocalDateStr(validNow);

  // 1. Time Window Check
  if (mealType.start_time && mealType.end_time) {
    const start = String(mealType.start_time).trim();
    const end = String(mealType.end_time).trim();

    let isWithinTime = false;
    if (start <= end) {
      isWithinTime = currentTimeStr >= start && currentTimeStr <= end;
    } else {
      // Overnight window e.g. 22:00 to 04:00
      isWithinTime = currentTimeStr >= start || currentTimeStr <= end;
    }

    if (!isWithinTime) {
      return {
        eligible: false,
        reason: "time_window",
        current_time: currentTimeStr,
        allowed_start: mealType.start_time,
        allowed_end: mealType.end_time,
        can_supervisor_override: Boolean(mealType.allow_supervisor_override),
        message: `غير مسموح بقطع (${mealType.name}) في هذا الوقت!\nالمواعيد المعتمدة لهذه الوجبة من الساعة ${mealType.start_time} إلى الساعة ${mealType.end_time}.\n(الوقت الحالي بالنظام: ${currentTimeStr})`,
      };
    }
  }

  // 2. Daily Limit Check (local date)
  const countRow = db
    .prepare(
      `
      SELECT COUNT(*) as count
      FROM staff_meals_log
      WHERE employee_id = ?
        AND meal_type_id = ?
        AND DATE(created_at) = ?
        AND status != 'cancelled'
    `
    )
    .get(employee.id, mealType.id, todayLocal) as any;

  const countToday = Number(countRow?.count || 0);
  const maxAllowed = Math.max(1, Number(mealType.max_daily_count || 1));

  if (countToday >= maxAllowed) {
    return {
      eligible: false,
      reason: "daily_limit",
      count_today: countToday,
      max_daily_count: maxAllowed,
      can_supervisor_override: Boolean(mealType.allow_supervisor_override),
      message: `تم صرف (${mealType.name}) للموظف [${employee.name}] اليوم بالفعل (${countToday}/${maxAllowed})!\nالحد المسموح يومياً هو: (${maxAllowed}) مرة.\nيلزم موافقة وتصريح المدير أو المشرف للسماح بتكرار الصرف.`,
    };
  }

  return {
    eligible: true,
    count_today: countToday,
    max_daily_count: maxAllowed,
    can_supervisor_override: Boolean(mealType.allow_supervisor_override),
    message: "مسموح بصرف الوجبة",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. GET ALL MEAL TYPES
// ─────────────────────────────────────────────────────────────────────────────
router.get("/staff-meals/types", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rows = db
      .prepare(
        `
      SELECT * FROM staff_meal_types
      ORDER BY id ASC
    `
      )
      .all();
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. CREATE MEAL TYPE
// ─────────────────────────────────────────────────────────────────────────────
router.post("/staff-meals/types", (req, res) => {
  const user = canManageStaffMeals(req, res, "can_add");
  if (!user) return;

  const {
    name,
    code,
    price = 0,
    start_time,
    end_time,
    max_daily_count = 1,
    allow_supervisor_override = 1,
    is_active = 1,
    notes = "",
  } = req.body;

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "اسم وجبة تغذية العمال مطلوب" });
  }

  try {
    const generatedCode = code && String(code).trim() ? String(code).trim() : `meal_${Date.now()}`;
    const parsedPrice = price === "" || price === null || price === undefined ? 0 : Math.max(0, Number(price) || 0);
    const result = db
      .prepare(
        `
      INSERT INTO staff_meal_types (
        name, code, price, start_time, end_time, max_daily_count,
        allow_supervisor_override, is_active, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'), datetime('now','localtime'))
    `
      )
      .run(
        String(name).trim(),
        generatedCode,
        parsedPrice,
        start_time && String(start_time).trim() ? String(start_time).trim() : null,
        end_time && String(end_time).trim() ? String(end_time).trim() : null,
        Math.max(1, Number(max_daily_count) || 1),
        allow_supervisor_override ? 1 : 0,
        is_active ? 1 : 0,
        notes ? String(notes).trim() : null
      );

    logAudit(user.id, user.name, "تهيئة وجبات العمال", `إضافة نوع وجبة تغذية عمال جديدة: ${name}`);

    const created = db.prepare("SELECT * FROM staff_meal_types WHERE id = ?").get(result.lastInsertRowid);
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. UPDATE MEAL TYPE
// ─────────────────────────────────────────────────────────────────────────────
router.put("/staff-meals/types/:id", (req, res) => {
  const user = canManageStaffMeals(req, res, "can_edit");
  if (!user) return;
  const { id } = req.params;

  const {
    name,
    code,
    price,
    start_time,
    end_time,
    max_daily_count,
    allow_supervisor_override,
    is_active,
    notes,
  } = req.body;

  try {
    const existing = db.prepare("SELECT * FROM staff_meal_types WHERE id = ?").get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: "نوع الوجبة غير موجود" });
    }

    const parsedPrice =
      price === undefined
        ? existing.price
        : price === "" || price === null
        ? 0
        : Math.max(0, Number(price) || 0);

    db.prepare(
      `
      UPDATE staff_meal_types SET
        name = ?,
        code = ?,
        price = ?,
        start_time = ?,
        end_time = ?,
        max_daily_count = ?,
        allow_supervisor_override = ?,
        is_active = ?,
        notes = ?,
        updated_at = datetime('now','localtime')
      WHERE id = ?
    `
    ).run(
      name && String(name).trim() ? String(name).trim() : existing.name,
      code && String(code).trim() ? String(code).trim() : existing.code,
      parsedPrice,
      start_time !== undefined ? (start_time && String(start_time).trim() ? String(start_time).trim() : null) : existing.start_time,
      end_time !== undefined ? (end_time && String(end_time).trim() ? String(end_time).trim() : null) : existing.end_time,
      max_daily_count !== undefined ? Math.max(1, Number(max_daily_count) || 1) : existing.max_daily_count,
      allow_supervisor_override !== undefined ? (allow_supervisor_override ? 1 : 0) : existing.allow_supervisor_override,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      notes !== undefined ? (notes ? String(notes).trim() : null) : existing.notes,
      id
    );

    logAudit(user.id, user.name, "تعديل وجبات العمال", `تحديث إعدادات وجبة العمال #${id} (${existing.name})`);

    const updated = db.prepare("SELECT * FROM staff_meal_types WHERE id = ?").get(id);
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. DELETE MEAL TYPE
// ─────────────────────────────────────────────────────────────────────────────
router.delete("/staff-meals/types/:id", (req, res) => {
  const user = canManageStaffMeals(req, res, "can_delete");
  if (!user) return;
  const { id } = req.params;

  try {
    const existing = db.prepare("SELECT * FROM staff_meal_types WHERE id = ?").get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: "نوع الوجبة غير موجود" });
    }

    db.prepare("DELETE FROM staff_meal_types WHERE id = ?").run(id);
    logAudit(user.id, user.name, "حذف وجبات العمال", `حذف نوع وجبة العمال #${id} (${existing.name})`);
    res.json({ success: true, message: "تم حذف نوع الوجبة بنجاح" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. CHECK MEAL ELIGIBILITY (Time Window & Daily Limit Check)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/staff-meals/check-eligibility", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { employee_id, meal_type_id, client_time } = req.body;

  if (!employee_id || !meal_type_id) {
    return res.status(400).json({ error: "معرف الموظف ومعرف نوع الوجبة مطلوبان" });
  }

  try {
    const employee = db
      .prepare("SELECT e.*, d.name as department_name FROM hr_employees e LEFT JOIN hr_departments d ON d.id = e.department_id WHERE e.id = ?")
      .get(employee_id) as any;
    if (!employee) {
      return res.status(404).json({ eligible: false, reason: "not_found", message: "الموظف غير موجود بالنظام" });
    }
    if (employee.active !== 1 && employee.active !== true) {
      return res.status(400).json({ eligible: false, reason: "inactive", message: "الموظف غير نشط أو موقوف عن العمل" });
    }

    const mealType = db.prepare("SELECT * FROM staff_meal_types WHERE id = ?").get(meal_type_id) as any;
    if (!mealType) {
      return res.status(404).json({ eligible: false, reason: "not_found", message: "نوع الوجبة غير موجود" });
    }
    if (!mealType.is_active) {
      return res.status(400).json({ eligible: false, reason: "inactive", message: "نوع الوجبة معطل حالياً من قبل الإدارة" });
    }

    const evalRes = evaluateMealEligibility(employee, mealType, client_time);

    return res.json({
      ...evalRes,
      meal_type: mealType,
      employee: {
        id: employee.id,
        name: employee.name,
        employee_number: employee.employee_number,
        position: employee.position || employee.department_name || "موظف",
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. RECORD / DISPENSE STAFF MEAL (تأكيد وصرف وجبة تغذية عمال مجانية)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/staff-meals/record", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const {
    employee_id,
    meal_type_id,
    notes = "",
    is_override = false,
    override_by = "",
    override_reason = "",
    override_username = "",
    override_password = "",
    client_time,
    items = [],
  } = req.body;

  if (!employee_id || !meal_type_id) {
    return res.status(400).json({ error: "معرف الموظف ونوع الوجبة مطلوبان" });
  }

  try {
    const employee = db
      .prepare("SELECT e.*, d.name as department_name FROM hr_employees e LEFT JOIN hr_departments d ON d.id = e.department_id WHERE e.id = ?")
      .get(employee_id) as any;
    if (!employee) {
      return res.status(404).json({ error: "الموظف غير موجود" });
    }
    if (employee.active !== 1 && employee.active !== true) {
      return res.status(400).json({ error: "الموظف غير نشط أو موقوف عن العمل" });
    }

    const mealType = db.prepare("SELECT * FROM staff_meal_types WHERE id = ?").get(meal_type_id) as any;
    if (!mealType) {
      return res.status(404).json({ error: "نوع الوجبة غير موجود" });
    }
    if (!mealType.is_active) {
      return res.status(400).json({ error: "نوع الوجبة معطل حالياً من قبل الإدارة" });
    }

    // Server-side eligibility enforcement
    const evalRes = evaluateMealEligibility(employee, mealType, client_time);
    let resolvedOverrideBy = override_by || "";
    let usedOverride = false;

    if (!evalRes.eligible) {
      if (!is_override) {
        return res.status(403).json({
          error: evalRes.message,
          ...evalRes,
        });
      }

      if (!mealType.allow_supervisor_override && !isSupervisorUser(user)) {
        return res.status(403).json({
          error: "هذا النوع من الوجبات لا يسمح بتجاوز المدير أو المشرف في الإعدادات",
          reason: evalRes.reason,
        });
      }

      if (override_username && override_password) {
        const sup = db
          .prepare("SELECT * FROM users WHERE (username=? OR name=?) AND active=1")
          .get(String(override_username).trim(), String(override_username).trim()) as any;
        if (!sup || !isSupervisorUser(sup) || !verifyPassword(String(override_password), sup.password_hash)) {
          return res.status(403).json({ error: "بيانات اعتماد المدير / المشرف للتجاوز غير صحيحة أو لا تملك الصلاحية" });
        }
        resolvedOverrideBy = sup.name;
        usedOverride = true;
      } else if (isSupervisorUser(user)) {
        resolvedOverrideBy = resolvedOverrideBy || user.name;
        usedOverride = true;
      } else {
        return res.status(403).json({
          error: "يتطلب التجاوز إدخال اسم المستخدم وكلمة المرور الخاصة بالمدير أو المشرف",
        });
      }
    }

    // Generate proper daily order number & main permanent invoice number
    const dailyInfo = getNextDailyOrderNumber();
    const dailyOrderNumber = dailyInfo.nextDailyNumber;
    const activeBusinessDate = dailyInfo.activeBusinessDate;
    const nextMain = getNextMainInvoiceNumber();
    const invoiceNumber = normalizeOrderInvoiceNumber(nextMain, undefined);

    const mealPrice = Number(mealType.price || 0);
    const mealNote = `تغذية عمال (${mealType.name}): ${employee.name} (${employee.employee_number})${
      override_reason ? ` - تجاوز: ${override_reason}` : ""
    }${notes ? ` - ${notes}` : ""}`;

    // Resolve safeId safely (nullable if no safe exists to avoid FK error)
    let effectiveSafeId: number | null = null;
    try {
      const firstSafe = db.prepare("SELECT id FROM safes LIMIT 1").get() as any;
      if (firstSafe?.id) effectiveSafeId = Number(firstSafe.id);
    } catch {}

    const { orderId, finalInv, logId } = db.transaction(() => {
      // 1. Create order record with order_type = 'staff_meal' and payment_method = 'complimentary'
      // Total is 0 (free duty meal) so no balance or debt is ever added to the employee account!
      const orderInsert = db
        .prepare(
          `
        INSERT INTO orders (
          invoice_number, daily_order_number, subtotal, discount, tax, total, payment_method,
          cash_amount, card_amount, customer_id, supplier_id, employee_id,
          user_id, note, order_type, safe_id, business_date, status, created_at
        ) VALUES (
          ?, ?, 0, 0, 0, 0, 'complimentary',
          0, 0, NULL, NULL, ?,
          ?, ?, 'staff_meal', ?, ?, 'completed', datetime('now','localtime')
        )
      `
        )
        .run(
          invoiceNumber,
          dailyOrderNumber,
          employee.id,
          user.id,
          mealNote,
          effectiveSafeId,
          activeBusinessDate
        );

      const newOrderId = Number(orderInsert.lastInsertRowid);
      const resolvedInv = normalizeOrderInvoiceNumber(invoiceNumber, newOrderId);
      if (resolvedInv !== invoiceNumber) {
        try {
          db.prepare("UPDATE orders SET invoice_number = ? WHERE id = ?").run(resolvedInv, newOrderId);
        } catch {}
      }

      // 2. Insert items (product_id = 0 satisfies order_items.product_id INTEGER NOT NULL; free value = 0)
      if (items && Array.isArray(items) && items.length > 0) {
        const insItem = db.prepare(`
          INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total, category_name)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const it of items) {
          const parsedPid = Number(it.productId ?? it.product_id ?? 0);
          insItem.run(
            newOrderId,
            Number.isFinite(parsedPid) && parsedPid > 0 ? parsedPid : 0,
            it.productName || it.product_name || it.name || mealType.name,
            Number(it.quantity || 1),
            0,
            0,
            "تغذية عمال"
          );
        }
      } else {
        db.prepare(
          `
          INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total, category_name)
          VALUES (?, 0, ?, 1, 0, 0, 'تغذية عمال')
        `
        ).run(newOrderId, mealType.name);
      }

      // 3. Insert into staff_meals_log
      const logInsert = db
        .prepare(
          `
        INSERT INTO staff_meals_log (
          meal_type_id, meal_type_name, employee_id, employee_name, employee_number,
          department_name, order_id, invoice_number, user_id, cashier_name,
          price, status, is_override, override_by, notes, created_at
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, 'completed', ?, ?, ?, datetime('now','localtime')
        )
      `
        )
        .run(
          mealType.id,
          mealType.name,
          employee.id,
          String(employee.name || "موظف"),
          String(employee.employee_number || employee.id),
          employee.department_name || employee.position || "عام",
          newOrderId,
          resolvedInv,
          user.id,
          String(user.name || user.username || "النظام"),
          mealPrice,
          usedOverride ? 1 : 0,
          usedOverride ? resolvedOverrideBy : null,
          override_reason ? `${override_reason}${notes ? ` | ${notes}` : ""}` : notes || null
        );

      return {
        orderId: newOrderId,
        finalInv: resolvedInv,
        logId: Number(logInsert.lastInsertRowid),
      };
    })();

    logAudit(
      user.id,
      user.name,
      "صرف تغذية عمال",
      `صرف ${mealType.name} للموظف [${employee.name}] (#${finalInv})${usedOverride ? ` — بتصريح من: ${resolvedOverrideBy}` : ""}`
    );

    const createdOrderRow = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as any;
    const createdItemsRaw = db.prepare("SELECT * FROM order_items WHERE order_id = ?").all(orderId) as any[];

    const formattedOrder = {
      id: createdOrderRow.id,
      invoiceNumber: finalInv,
      dailyOrderNumber,
      subtotal: 0,
      discount: 0,
      tax: 0,
      total: 0,
      paymentMethod: "complimentary",
      status: "completed",
      cashAmount: 0,
      cardAmount: 0,
      customerId: null,
      customerName: null,
      employeeId: employee.id,
      employeeName: employee.name,
      employeeNumber: employee.employee_number,
      mealTypeName: mealType.name,
      mealPrice,
      userId: user.id,
      userName: user.name,
      cashierName: user.name,
      note: mealNote,
      orderType: "staff_meal",
      tableNumber: null,
      createdAt: new Date().toISOString(),
      items: createdItemsRaw.map((i) => ({
        productId: i.product_id,
        productName: i.product_name,
        quantity: i.quantity,
        unitPrice: i.unit_price,
        total: i.total,
        categoryId: i.category_id ?? null,
        categoryName: i.category_name ?? "تغذية عمال",
      })),
    };

    res.status(201).json({
      success: true,
      message: `تم صرف ${mealType.name} للموظف (${employee.name}) بنجاح وطباعة الفاتورة`,
      logId,
      order: formattedOrder,
      mealType,
      employee: {
        id: employee.id,
        name: employee.name,
        employee_number: employee.employee_number,
        position: employee.position || employee.department_name || "موظف",
      },
    });
  } catch (err: any) {
    console.error("[staff-meals/record] Failed:", err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. GET STAFF MEALS REPORTS & ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────
router.get("/staff-meals/reports", (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const { startDate, endDate, employee_id, meal_type_id, search } = req.query as any;

  try {
    let whereSql = " WHERE 1=1";
    const params: any[] = [];

    if (startDate) {
      whereSql += " AND DATE(l.created_at) >= ?";
      params.push(startDate);
    }
    if (endDate) {
      whereSql += " AND DATE(l.created_at) <= ?";
      params.push(endDate);
    }
    if (employee_id) {
      whereSql += " AND l.employee_id = ?";
      params.push(employee_id);
    }
    if (meal_type_id && meal_type_id !== "all") {
      whereSql += " AND l.meal_type_id = ?";
      params.push(meal_type_id);
    }
    if (search && String(search).trim()) {
      whereSql += " AND (l.employee_name LIKE ? OR l.employee_number LIKE ? OR l.invoice_number LIKE ? OR l.meal_type_name LIKE ?)";
      const s = `%${String(search).trim()}%`;
      params.push(s, s, s, s);
    }

    const sql = `
      SELECT l.*, e.phone as employee_phone, COALESCE(NULLIF(l.department_name, ''), d.name, e.position, e.job_title, 'عام') as department_name
      FROM staff_meals_log l
      LEFT JOIN hr_employees e ON e.id = l.employee_id
      LEFT JOIN hr_departments d ON d.id = e.department_id
      ${whereSql}
      ORDER BY l.created_at DESC
    `;
    const rows = db.prepare(sql).all(...params) as any[];

    const todayLocal = getLocalDateStr();
    const todayCount =
      (
        db
          .prepare("SELECT COUNT(*) as c FROM staff_meals_log WHERE DATE(created_at) = ? AND status != 'cancelled'")
          .get(todayLocal) as any
      )?.c || 0;
    const monthCount =
      (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM staff_meals_log WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime') AND status != 'cancelled'"
          )
          .get() as any
      )?.c || 0;

    // Breakdown by meal type (filtered by active query params)
    const byType = db
      .prepare(
        `
      SELECT l.meal_type_name, COUNT(*) as count, COALESCE(SUM(l.price), 0) as total_val
      FROM staff_meals_log l
      LEFT JOIN hr_employees e ON e.id = l.employee_id
      ${whereSql} AND l.status != 'cancelled'
      GROUP BY l.meal_type_name
      ORDER BY count DESC
    `
      )
      .all(...params);

    // Top employees benefiting from meals (filtered by active query params)
    const topEmployees = db
      .prepare(
        `
      SELECT l.employee_name, l.employee_number, COUNT(*) as meal_count, COALESCE(SUM(l.price), 0) as ref_value
      FROM staff_meals_log l
      LEFT JOIN hr_employees e ON e.id = l.employee_id
      ${whereSql} AND l.status != 'cancelled'
      GROUP BY l.employee_id
      ORDER BY meal_count DESC
      LIMIT 15
    `
      )
      .all(...params);

    const totalRefValue = rows.reduce((s, r) => s + Number(r.price || 0), 0);
    const overrideCount = rows.filter((r) => Boolean(r.is_override)).length;

    res.json({
      records: rows,
      totalCount: rows.length,
      todayCount,
      monthCount,
      totalRefValue,
      overrideCount,
      byType,
      topEmployees,
    });
  } catch (err: any) {
    console.error("[staff-meals/reports] Failed:", err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
