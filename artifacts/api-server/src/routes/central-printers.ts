import { Router } from "express";
import crypto from "node:crypto";
import { db } from "../lib/sqlite";
import { getAuthUser } from "./auth";
import {
  auditCentralAction,
  hasCentralPrivilege,
  verifyClientDeviceGate,
} from "../lib/lan-security";
import { broadcastLanEvent } from "../lib/lan-events";
import {
  buildCustomerReceiptPayload,
  buildDepartmentKotPayload,
  discoverAllPrinters,
  dispatchOrderToCentralQueue,
  executeRawPrintToPrinter,
  formatPrintJobRow,
  NetworkPrinterRecord,
  probePrinterRecord,
  processPendingPrintJobsNow,
} from "../services/print-engine";

const router = Router();

const PRINTER_MANAGER_EXTRAS = ["print_manager", "مسؤول الطباعة", "supervisor", "مشرف"];

function requirePrintAdmin(req: any, res: any): any | null {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: "غير مصرح - يرجى تسجيل الدخول" });
    return null;
  }
  if (!hasCentralPrivilege(user, PRINTER_MANAGER_EXTRAS)) {
    res.status(403).json({
      error: "صلاحية غير كافية: لا يُسمح للكاشير بتعديل الطابعات المركزية أو توجيه الأقسام أو إدارة قائمة الانتظار.",
    });
    return null;
  }
  return user;
}

function formatPrinterRow(r: any) {
  return {
    id: r.id,
    printerCode: r.printer_code,
    printerName: r.printer_name,
    ipOrPath: r.ip_or_path,
    port: r.port ?? 9100,
    connectionType: r.connection_type,
    protocol: r.protocol,
    driver: r.driver,
    paperSize: r.paper_size,
    printerWidth: r.printer_width ?? 80,
    departmentId: r.department_id ?? null,
    departmentName: r.department_name ?? null,
    floorLocation: r.floor_location ?? null,
    role: r.role ?? "general",
    status: r.is_active ? (r.status || "online") : "disabled",
    isActive: Boolean(r.is_active),
    isDefault: Boolean(r.is_default),
    fallbackPrinterId: r.fallback_printer_id ?? null,
    fallbackPrinterName: r.fallback_printer_name ?? null,
    lastSuccessfulPrint: r.last_successful_print ?? null,
    lastError: r.last_error ?? null,
    notes: r.notes ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// ==========================================
// 1. UNIFIED CONTROL OVERVIEW
// ==========================================

router.get("/central-printers/overview", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  try {
    const printers = db
      .prepare("SELECT id, status, is_active, department_id FROM network_printers")
      .all() as any[];
    const devices = db
      .prepare(
        `SELECT id, status, is_online,
           CASE WHEN is_online = 1 AND (strftime('%s','now','localtime') - strftime('%s', last_seen_at)) <= 90 THEN 1 ELSE 0 END as active_now
         FROM lan_devices`
      )
      .all() as any[];

    const queueStats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'Processing' THEN 1 ELSE 0 END) as processing,
          SUM(CASE WHEN status = 'Waiting for Printer' THEN 1 ELSE 0 END) as waiting,
          SUM(CASE WHEN status = 'Printed' THEN 1 ELSE 0 END) as printed,
          SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
          SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) as cancelled,
          COUNT(*) as total
         FROM print_jobs`
      )
      .get() as any;

    const categories = db
      .prepare("SELECT id, name FROM categories WHERE is_active = 1 AND deleted_at IS NULL")
      .all() as any[];
    const configs = db.prepare("SELECT * FROM department_print_configs").all() as any[];
    const unconfiguredDepts = categories.filter((c) => {
      const cfg = configs.find((d) => d.category_id === c.id);
      if (cfg && cfg.enabled === 0) return false;
      return !cfg || (!cfg.primary_printer_id && !cfg.printer_name);
    });

    const recentLifecycle = db
      .prepare("SELECT * FROM server_lifecycle_logs ORDER BY id DESC LIMIT 10")
      .all();

    res.json({
      printers: {
        total: printers.length,
        online: printers.filter((p) => p.is_active && p.status === "online").length,
        offline: printers.filter((p) => p.is_active && (p.status === "offline" || p.status === "error")).length,
        disabled: printers.filter((p) => !p.is_active || p.status === "disabled").length,
      },
      devices: {
        total: devices.length,
        approved: devices.filter((d) => d.status === "approved").length,
        online: devices.filter((d) => d.status === "approved" && d.active_now === 1).length,
        offline: devices.filter((d) => d.status === "approved" && d.active_now === 0).length,
        pending: devices.filter((d) => d.status === "pending").length,
        blocked: devices.filter((d) => d.status === "blocked" || d.status === "disabled").length,
      },
      queue: {
        pending: Number(queueStats?.pending || 0),
        processing: Number(queueStats?.processing || 0),
        waiting: Number(queueStats?.waiting || 0),
        printed: Number(queueStats?.printed || 0),
        failed: Number(queueStats?.failed || 0),
        cancelled: Number(queueStats?.cancelled || 0),
        total: Number(queueStats?.total || 0),
      },
      unconfiguredDepartments: unconfiguredDepts,
      recentLifecycle,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. PRINTER DISCOVERY & REGISTRY CRUD
// ==========================================

router.get("/central-printers", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  try {
    const rows = db
      .prepare(
        `SELECT np.*, c.name as department_name, fp.printer_name as fallback_printer_name
         FROM network_printers np
         LEFT JOIN categories c ON c.id = np.department_id
         LEFT JOIN network_printers fp ON fp.id = np.fallback_printer_id
         ORDER BY np.is_default DESC, np.id ASC`
      )
      .all() as any[];
    res.json(rows.map(formatPrinterRow));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/central-printers/discover", async (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  try {
    const subnet = req.body?.subnet ? String(req.body.subnet).trim() : undefined;
    const result = await discoverAllPrinters(subnet);
    res.json({ success: true, discoveredCount: result.discovered?.length ?? 0, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/central-printers", (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const {
    printerName,
    ipOrPath,
    port = 9100,
    connectionType = "network_tcp",
    protocol,
    driver = "ESC/POS",
    paperSize = "80mm",
    printerWidth = 80,
    departmentId = null,
    floorLocation = null,
    role = "general",
    isActive = true,
    isDefault = false,
    fallbackPrinterId = null,
    notes = null,
  } = req.body;

  if (!printerName || !ipOrPath) {
    return res.status(400).json({ error: "اسم الطابعة وعنوان IP أو المسار مطلوبان" });
  }

  const effectiveProtocol =
    protocol ||
    (connectionType === "network_tcp"
      ? "escpos_tcp"
      : connectionType === "windows_shared" || connectionType === "usb_host"
      ? "windows_spooler"
      : "cups_lp");

  const code = `PRT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  try {
    if (isDefault) {
      db.prepare("UPDATE network_printers SET is_default = 0").run();
    }

    const r = db
      .prepare(
        `INSERT INTO network_printers (
          printer_code, printer_name, ip_or_path, port, connection_type, protocol,
          driver, paper_size, printer_width, department_id, floor_location, role,
          status, is_active, is_default, fallback_printer_id, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        String(printerName).trim(),
        String(ipOrPath).trim(),
        Number(port) || 9100,
        connectionType,
        effectiveProtocol,
        driver,
        paperSize,
        Number(printerWidth) || (paperSize === "58mm" ? 58 : 80),
        departmentId ? Number(departmentId) : null,
        floorLocation || null,
        role,
        isActive ? "online" : "disabled",
        isActive ? 1 : 0,
        isDefault ? 1 : 0,
        fallbackPrinterId ? Number(fallbackPrinterId) : null,
        notes || null
      );

    const created = db
      .prepare(
        `SELECT np.*, c.name as department_name, fp.printer_name as fallback_printer_name
         FROM network_printers np
         LEFT JOIN categories c ON c.id = np.department_id
         LEFT JOIN network_printers fp ON fp.id = np.fallback_printer_id
         WHERE np.id = ?`
      )
      .get(r.lastInsertRowid) as any;

    auditCentralAction(
      req,
      user,
      "إضافة طابعة شبكية مركزية",
      "create",
      "network_printer",
      created.id,
      `تمت إضافة الطابعة (${created.printer_name}) - ${created.ip_or_path}:${created.port} [${created.connection_type}]`,
      null,
      created
    );

    broadcastLanEvent("printer_registry_changed", { action: "created", printerId: created.id });
    res.status(201).json(formatPrinterRow(created));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/central-printers/:id", (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const { id } = req.params;
  const existing = db.prepare("SELECT * FROM network_printers WHERE id = ?").get(id) as any;
  if (!existing) return res.status(404).json({ error: "الطابعة غير موجودة" });

  const {
    printerName,
    ipOrPath,
    port,
    connectionType,
    protocol,
    driver,
    paperSize,
    printerWidth,
    departmentId,
    floorLocation,
    role,
    isActive,
    isDefault,
    fallbackPrinterId,
    notes,
  } = req.body;

  try {
    if (isDefault) {
      db.prepare("UPDATE network_printers SET is_default = 0 WHERE id != ?").run(id);
    }

    const nextActive = isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active;
    const nextStatus = nextActive
      ? existing.status === "disabled"
        ? "online"
        : existing.status
      : "disabled";

    db.prepare(
      `UPDATE network_printers SET
        printer_name = COALESCE(?, printer_name),
        ip_or_path = COALESCE(?, ip_or_path),
        port = COALESCE(?, port),
        connection_type = COALESCE(?, connection_type),
        protocol = COALESCE(?, protocol),
        driver = COALESCE(?, driver),
        paper_size = COALESCE(?, paper_size),
        printer_width = COALESCE(?, printer_width),
        department_id = ?,
        floor_location = ?,
        role = COALESCE(?, role),
        status = ?,
        is_active = ?,
        is_default = COALESCE(?, is_default),
        fallback_printer_id = ?,
        notes = ?,
        updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(
      printerName !== undefined ? String(printerName).trim() : null,
      ipOrPath !== undefined ? String(ipOrPath).trim() : null,
      port !== undefined ? Number(port) : null,
      connectionType ?? null,
      protocol ?? null,
      driver ?? null,
      paperSize ?? null,
      printerWidth !== undefined ? Number(printerWidth) : null,
      departmentId !== undefined ? (departmentId ? Number(departmentId) : null) : existing.department_id,
      floorLocation !== undefined ? floorLocation : existing.floor_location,
      role ?? null,
      nextStatus,
      nextActive,
      isDefault !== undefined ? (isDefault ? 1 : 0) : null,
      fallbackPrinterId !== undefined
        ? fallbackPrinterId && Number(fallbackPrinterId) !== Number(id)
          ? Number(fallbackPrinterId)
          : null
        : existing.fallback_printer_id,
      notes !== undefined ? notes : existing.notes,
      id
    );

    const updated = db
      .prepare(
        `SELECT np.*, c.name as department_name, fp.printer_name as fallback_printer_name
         FROM network_printers np
         LEFT JOIN categories c ON c.id = np.department_id
         LEFT JOIN network_printers fp ON fp.id = np.fallback_printer_id
         WHERE np.id = ?`
      )
      .get(id) as any;

    auditCentralAction(
      req,
      user,
      "تعديل بيانات طابعة شبكية",
      "update",
      "network_printer",
      Number(id),
      `تم تحديث إعدادات الطابعة (${updated.printer_name})`,
      existing,
      updated
    );

    broadcastLanEvent("printer_registry_changed", { action: "updated", printerId: Number(id) });
    res.json(formatPrinterRow(updated));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/central-printers/:id", (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const { id } = req.params;
  const force = req.query.force === "true" || req.query.force === "1";

  try {
    const existing = db.prepare("SELECT * FROM network_printers WHERE id = ?").get(id) as any;
    if (!existing) return res.status(404).json({ error: "الطابعة غير موجودة" });

    // Dependency checks
    const deptRefs = db
      .prepare(
        `SELECT d.id, c.name as category_name
         FROM department_print_configs d
         LEFT JOIN categories c ON c.id = d.category_id
         WHERE d.primary_printer_id = ? OR d.fallback_printer_id = ?`
      )
      .all(id, id) as any[];
    const pendingJobsCount =
      (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM print_jobs WHERE printer_id = ? AND status IN ('Pending','Processing','Waiting for Printer')"
          )
          .get(id) as any
      )?.c || 0;
    const deviceRefs = db
      .prepare("SELECT id, device_name FROM lan_devices WHERE assigned_printer_id = ?")
      .all(id) as any[];

    if (!force && (deptRefs.length > 0 || pendingJobsCount > 0 || deviceRefs.length > 0)) {
      return res.status(409).json({
        error: "لا يمكن حذف الطابعة لأنها مرتبطة بأقسام أو أجهزة كاشير أو مهام طباعة قيد الانتظار.",
        requiresConfirmation: true,
        dependencies: {
          departments: deptRefs.map((d) => d.category_name || `قسم #${d.id}`),
          pendingJobsCount,
          devices: deviceRefs.map((d) => d.device_name),
        },
      });
    }

    // Clear references cleanly when forced
    db.prepare("UPDATE department_print_configs SET primary_printer_id = NULL, printer_name = NULL WHERE primary_printer_id = ?").run(id);
    db.prepare("UPDATE department_print_configs SET fallback_printer_id = NULL, backup_printer_name = NULL WHERE fallback_printer_id = ?").run(id);
    db.prepare("UPDATE lan_devices SET assigned_printer_id = NULL, assigned_printer_name = NULL WHERE assigned_printer_id = ?").run(id);
    db.prepare("UPDATE network_printers SET fallback_printer_id = NULL WHERE fallback_printer_id = ?").run(id);
    db.prepare("DELETE FROM network_printers WHERE id = ?").run(id);

    auditCentralAction(
      req,
      user,
      "حذف طابعة شبكية",
      "delete",
      "network_printer",
      Number(id),
      `تم حذف الطابعة (${existing.printer_name}) - ${existing.ip_or_path}`,
      existing,
      null
    );

    broadcastLanEvent("printer_registry_changed", { action: "deleted", printerId: Number(id) });
    res.json({ success: true, message: "تم حذف الطابعة وتحديث الارتباطات بنجاح" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/central-printers/:id/health-check", async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  const printer = db
    .prepare("SELECT * FROM network_printers WHERE id = ?")
    .get(req.params.id) as NetworkPrinterRecord | undefined;
  if (!printer) return res.status(404).json({ error: "الطابعة غير موجودة" });

  try {
    const check = await probePrinterRecord(printer);
    res.json({
      success: true,
      printerId: printer.id,
      printerName: printer.printer_name,
      ...check,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/central-printers/:id/test-print", async (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const printer = db
    .prepare("SELECT * FROM network_printers WHERE id = ?")
    .get(req.params.id) as NetworkPrinterRecord | undefined;
  if (!printer) return res.status(404).json({ error: "الطابعة غير موجودة" });

  const nowStr = new Date().toLocaleString("ar-EG");
  const testContent = [
    "========================================",
    "        OmniFly Pro - اختبار طباعة      ",
    "========================================",
    `الطابعة: ${printer.printer_name}`,
    `الكود: ${printer.printer_code}`,
    `العنوان/المسار: ${printer.ip_or_path}:${printer.port}`,
    `نوع الاتصال: ${printer.connection_type}`,
    `البروتوكول: ${printer.protocol}`,
    `الموقع: ${printer.floor_location || "غير محدد"}`,
    `المستخدم: ${user.name}`,
    `التوقيت: ${nowStr}`,
    "----------------------------------------",
    "   تم إرسال صفحة الاختبار من الخادم الرئيسي",
    "========================================",
    "\n\n",
  ].join("\n");

  const startedAt = Date.now();
  try {
    const execRes = await executeRawPrintToPrinter(printer, printer.printer_name, testContent, 1);
    db.prepare(
      "UPDATE network_printers SET status='online', last_error=NULL, last_successful_print=datetime('now','localtime'), updated_at=datetime('now','localtime') WHERE id=?"
    ).run(printer.id);

    const r = db
      .prepare(
        `INSERT INTO print_jobs (
          job_uuid, idempotency_key, order_id, invoice_number, daily_order_number,
          receipt_type, department_name, printer_id, printer_name, cashier_id, cashier_name,
          payload_text, copies, status, delivery_confirmation, attempts_count, completed_at
        ) VALUES (?, ?, 0, 'TEST', 0, 'test', 'اختبار النظام', ?, ?, ?, ?, ?, 1, 'Printed', ?, 1, datetime('now','localtime'))`
      )
      .run(
        crypto.randomUUID(),
        `test:${printer.id}:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`,
        printer.id,
        printer.printer_name,
        user.id,
        user.name,
        testContent,
        execRes.deliveryConfirmation
      );

    db.prepare(
      `INSERT INTO print_job_attempts (job_id, attempt_number, printer_id, printer_name, protocol, status, delivery_confirmation, duration_ms)
       VALUES (?, 1, ?, ?, ?, 'success', ?, ?)`
    ).run(
      r.lastInsertRowid,
      printer.id,
      printer.printer_name,
      execRes.protocol,
      execRes.deliveryConfirmation,
      Date.now() - startedAt
    );

    res.json({
      success: true,
      message: `تم إرسال صفحة الاختبار إلى (${printer.printer_name}) بنجاح (${execRes.deliveryConfirmation})`,
      deliveryConfirmation: execRes.deliveryConfirmation,
      protocol: execRes.protocol,
    });
  } catch (err: any) {
    db.prepare(
      "UPDATE network_printers SET status='offline', last_error=?, updated_at=datetime('now','localtime') WHERE id=?"
    ).run(err.message, printer.id);

    res.status(502).json({
      success: false,
      error: `فشلت طباعة الاختبار على (${printer.printer_name}): ${err.message}`,
    });
  }
});

router.get("/central-printers/:id/preview", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  const printer = db.prepare("SELECT * FROM network_printers WHERE id = ?").get(req.params.id) as any;
  if (!printer) return res.status(404).json({ error: "الطابعة غير موجودة" });

  const sampleOrder = {
    id: 1001,
    invoice_number: "1001",
    daily_order_number: 12,
    order_type: "dine-in",
    table_number: "5",
    user_name: user.name || "كاشير تجريبي",
    customer_name: "عميل المعاينة",
    subtotal: 95,
    discount: 0,
    tax: 14.25,
    total: 109.25,
    payment_method: "cash",
    note: "بدون بصل - تجهيز سريع",
    created_at: new Date().toISOString(),
  };
  const sampleItems = [
    { product_name: "برجر دجاج مشوي", quantity: 2, unit_price: 30, total: 60 },
    { product_name: "بطاطس مقلية عائلي", quantity: 1, unit_price: 20, total: 20 },
    { product_name: "عصير برتقال طازج", quantity: 1, unit_price: 15, total: 15 },
  ];

  const customerPreview = buildCustomerReceiptPayload(sampleOrder, sampleItems, "POS-01");
  const kotPreview = buildDepartmentKotPayload(
    sampleOrder,
    printer.role === "bar" ? "العصائر والمشروبات" : "المطبخ الساخن",
    sampleItems,
    false,
    "POS-01"
  );

  res.json({
    printer: formatPrinterRow(printer),
    customerReceiptPreview: customerPreview,
    kotPreview,
  });
});

// ==========================================
// 3. DEPARTMENT PRINTER ROUTING CONFIG
// ==========================================

router.get("/central-printers/routing", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  try {
    const categories = db
      .prepare("SELECT * FROM categories WHERE is_active = 1 AND deleted_at IS NULL ORDER BY id ASC")
      .all() as any[];
    const configs = db.prepare("SELECT * FROM department_print_configs").all() as any[];
    const printers = db.prepare("SELECT * FROM network_printers").all() as any[];

    const routing = categories.map((cat) => {
      const cfg = configs.find((d) => d.category_id === cat.id);
      const primaryPrinter = cfg?.primary_printer_id
        ? printers.find((p) => p.id === cfg.primary_printer_id)
        : cfg?.printer_name
        ? printers.find((p) => p.printer_name === cfg.printer_name)
        : printers.find((p) => p.department_id === cat.id);
      const fallbackPrinter = cfg?.fallback_printer_id
        ? printers.find((p) => p.id === cfg.fallback_printer_id)
        : cfg?.backup_printer_name
        ? printers.find((p) => p.printer_name === cfg.backup_printer_name)
        : null;

      const hasPrimary = Boolean(primaryPrinter || (cfg?.printer_name && cfg.printer_name.trim()));
      const enabled = cfg ? cfg.enabled !== 0 : true;

      return {
        categoryId: cat.id,
        categoryName: cat.name,
        configId: cfg?.id ?? null,
        primaryPrinterId: primaryPrinter?.id ?? cfg?.primary_printer_id ?? null,
        primaryPrinterName: primaryPrinter?.printer_name ?? cfg?.printer_name ?? null,
        primaryPrinterStatus: primaryPrinter
          ? primaryPrinter.is_active
            ? primaryPrinter.status
            : "disabled"
          : null,
        fallbackPrinterId: fallbackPrinter?.id ?? cfg?.fallback_printer_id ?? null,
        fallbackPrinterName: fallbackPrinter?.printer_name ?? cfg?.backup_printer_name ?? null,
        copies: cfg?.copies ?? 1,
        enabled,
        showPrices: Boolean(cfg?.show_prices),
        floorLocation: cfg?.floor_location ?? primaryPrinter?.floor_location ?? null,
        printOrder: cfg?.print_order ?? cat.id,
        isConfigured: hasPrimary,
        warning: enabled && !hasPrimary ? `قسم "${cat.name}" غير مربوط بطابعة محددة` : null,
      };
    });

    res.json({
      routing,
      unconfiguredCount: routing.filter((r) => r.warning !== null).length,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/central-printers/routing/:categoryId", (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const categoryId = Number(req.params.categoryId);
  const cat = db.prepare("SELECT * FROM categories WHERE id = ?").get(categoryId) as any;
  if (!cat) return res.status(404).json({ error: "القسم غير موجود" });

  const {
    primaryPrinterId,
    fallbackPrinterId,
    copies = 1,
    enabled = true,
    showPrices = false,
    floorLocation = null,
    printOrder,
  } = req.body;

  try {
    const primaryPrinter = primaryPrinterId
      ? (db.prepare("SELECT * FROM network_printers WHERE id = ?").get(primaryPrinterId) as any)
      : null;
    const fallbackPrinter = fallbackPrinterId
      ? (db.prepare("SELECT * FROM network_printers WHERE id = ?").get(fallbackPrinterId) as any)
      : null;

    const existing = db
      .prepare("SELECT * FROM department_print_configs WHERE category_id = ?")
      .get(categoryId) as any;

    if (existing) {
      db.prepare(
        `UPDATE department_print_configs
         SET printer_name = ?, primary_printer_id = ?, fallback_printer_id = ?,
             backup_printer_name = ?, copies = ?, enabled = ?, show_prices = ?,
             floor_location = ?, print_order = COALESCE(?, print_order),
             updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(
        primaryPrinter?.printer_name ?? (req.body.printerName || null),
        primaryPrinter?.id ?? null,
        fallbackPrinter?.id ?? null,
        fallbackPrinter?.printer_name ?? null,
        Math.max(1, Number(copies) || 1),
        enabled ? 1 : 0,
        showPrices ? 1 : 0,
        floorLocation ?? null,
        printOrder !== undefined ? Number(printOrder) : null,
        existing.id
      );
    } else {
      db.prepare(
        `INSERT INTO department_print_configs (
          category_id, printer_name, primary_printer_id, fallback_printer_id,
          backup_printer_name, copies, enabled, show_prices, floor_location, print_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`
      ).run(
        categoryId,
        primaryPrinter?.printer_name ?? (req.body.printerName || null),
        primaryPrinter?.id ?? null,
        fallbackPrinter?.id ?? null,
        fallbackPrinter?.printer_name ?? null,
        Math.max(1, Number(copies) || 1),
        enabled ? 1 : 0,
        showPrices ? 1 : 0,
        floorLocation ?? null,
        printOrder !== undefined ? Number(printOrder) : categoryId
      );
    }

    // Keep reverse department_id helpful if newly set
    if (primaryPrinter?.id && !primaryPrinter.department_id) {
      db.prepare("UPDATE network_printers SET department_id = ? WHERE id = ?").run(
        categoryId,
        primaryPrinter.id
      );
    }

    auditCentralAction(
      req,
      user,
      "تحديث توجيه طابعة قسم",
      "update",
      "department_routing",
      categoryId,
      `توجيه قسم (${cat.name}) إلى الطابعة الأساسية (${primaryPrinter?.printer_name || "بدون"}) والاحتياطية (${fallbackPrinter?.printer_name || "بدون"})`,
      existing || null,
      { categoryId, primaryPrinterId, fallbackPrinterId, copies, enabled, showPrices }
    );

    broadcastLanEvent("routing_updated", {
      categoryId,
      categoryName: cat.name,
      primaryPrinterName: primaryPrinter?.printer_name || null,
    });

    res.json({
      success: true,
      message: `تم تحديث توجيه الطباعة لقسم (${cat.name}) بنجاح وتطبيقه على الطلبات الجديدة فوراً`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 4. DISPATCH & PERSISTENT PRINT QUEUE
// ==========================================

router.post("/central-printers/dispatch-order", async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  const gate = verifyClientDeviceGate(req);
  if (!gate.allowed) {
    return res.status(gate.status || 403).json({ error: gate.error, code: gate.code });
  }

  const { orderId, sourceDeviceId, sourceDeviceName, issuingPrinterId, issuingPrinterName, skipCustomerReceipt } =
    req.body;
  if (!orderId) return res.status(400).json({ error: "رقم الطلب orderId مطلوب" });

  try {
    const result = await dispatchOrderToCentralQueue(Number(orderId), {
      sourceDeviceId: sourceDeviceId || gate.device?.device_id || req.headers["x-device-id"] || null,
      sourceDeviceName: sourceDeviceName || gate.device?.device_name || null,
      issuingPrinterId: issuingPrinterId ? Number(issuingPrinterId) : gate.device?.assigned_printer_id,
      issuingPrinterName: issuingPrinterName || gate.device?.assigned_printer_name,
      userId: user.id,
      userName: user.name,
      skipCustomerReceipt: Boolean(skipCustomerReceipt),
    });

    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/central-printers/queue", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  try {
    const {
      status,
      receiptType,
      departmentId,
      printerId,
      deviceId,
      search,
      startDate,
      endDate,
      limit = 150,
    } = req.query;

    let sql = `SELECT * FROM print_jobs WHERE 1=1`;
    const params: any[] = [];

    if (status && status !== "all") {
      sql += " AND status = ?";
      params.push(status);
    }
    if (receiptType && receiptType !== "all") {
      sql += " AND receipt_type = ?";
      params.push(receiptType);
    }
    if (departmentId && departmentId !== "all") {
      sql += " AND department_id = ?";
      params.push(Number(departmentId));
    }
    if (printerId && printerId !== "all") {
      sql += " AND printer_id = ?";
      params.push(Number(printerId));
    }
    if (deviceId && deviceId !== "all") {
      sql += " AND source_device_id = ?";
      params.push(String(deviceId).toUpperCase());
    }
    if (startDate) {
      sql += " AND date(created_at) >= ?";
      params.push(startDate);
    }
    if (endDate) {
      sql += " AND date(created_at) <= ?";
      params.push(endDate);
    }
    if (search) {
      const s = `%${String(search).trim()}%`;
      sql += " AND (invoice_number LIKE ? OR department_name LIKE ? OR printer_name LIKE ? OR cashier_name LIKE ? OR source_device_name LIKE ?)";
      params.push(s, s, s, s, s);
    }

    sql += ` ORDER BY id DESC LIMIT ${Math.min(Number(limit) || 150, 500)}`;

    const rows = db.prepare(sql).all(...params) as any[];
    const stats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'Processing' THEN 1 ELSE 0 END) as processing,
          SUM(CASE WHEN status = 'Waiting for Printer' THEN 1 ELSE 0 END) as waiting,
          SUM(CASE WHEN status = 'Printed' THEN 1 ELSE 0 END) as printed,
          SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
          SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) as cancelled
         FROM print_jobs`
      )
      .get() as any;

    res.json({
      jobs: rows.map(formatPrintJobRow),
      stats: {
        pending: Number(stats?.pending || 0),
        processing: Number(stats?.processing || 0),
        waiting: Number(stats?.waiting || 0),
        printed: Number(stats?.printed || 0),
        failed: Number(stats?.failed || 0),
        cancelled: Number(stats?.cancelled || 0),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/central-printers/queue/:id/attempts", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  try {
    const attempts = db
      .prepare("SELECT * FROM print_job_attempts WHERE job_id = ? ORDER BY attempt_number ASC, id ASC")
      .all(req.params.id);
    res.json({ attempts });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/central-printers/queue/:id/retry", async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  const jobId = Number(req.params.id);
  const job = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;
  if (!job) return res.status(404).json({ error: "مهمة الطباعة غير موجودة" });

  if (job.status === "Cancelled") {
    return res.status(400).json({ error: "لا يمكن إعادة محاولة مهمة طباعة ملغاة" });
  }

  db.prepare(
    `UPDATE print_jobs
     SET status = 'Pending',
         max_attempts = MAX(max_attempts, attempts_count + 3),
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(jobId);

  await processPendingPrintJobsNow([jobId]);
  const updated = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;

  auditCentralAction(
    req,
    user,
    "إعادة محاولة مهمة طباعة",
    "print",
    "print_job",
    jobId,
    `إعادة محاولة طباعة فاتورة #${job.invoice_number} (${job.department_name}) على ${updated.printer_name} -> النتيجة: ${updated.status}`
  );

  res.json({ success: true, job: formatPrintJobRow(updated) });
});

router.post("/central-printers/queue/:id/reassign", async (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const jobId = Number(req.params.id);
  const { targetPrinterId } = req.body;
  if (!targetPrinterId) return res.status(400).json({ error: "يجب تحديد الطابعة المستهدفة" });

  const job = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;
  if (!job) return res.status(404).json({ error: "مهمة الطباعة غير موجودة" });

  const printer = db
    .prepare("SELECT * FROM network_printers WHERE id = ?")
    .get(Number(targetPrinterId)) as any;
  if (!printer) return res.status(404).json({ error: "الطابعة المختارة غير موجودة" });

  const oldPrinterName = job.printer_name;

  db.prepare(
    `UPDATE print_jobs
     SET printer_id = ?,
         printer_name = ?,
         original_printer_id = COALESCE(original_printer_id, ?),
         fallback_used = 1,
         status = 'Pending',
         max_attempts = MAX(max_attempts, attempts_count + 3),
         last_error = ?,
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(
    printer.id,
    printer.printer_name,
    job.printer_id,
    `تمت إعادة التوجيه يدوياً بواسطة ${user.name} إلى (${printer.printer_name})`,
    jobId
  );

  await processPendingPrintJobsNow([jobId]);
  const updated = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;

  auditCentralAction(
    req,
    user,
    "إعادة توجيه مهمة طباعة لطابعة أخرى",
    "update",
    "print_job",
    jobId,
    `تحويل مهمة طباعة فاتورة #${job.invoice_number} من (${oldPrinterName}) إلى (${printer.printer_name})`,
    { printerId: job.printer_id, printerName: oldPrinterName },
    { printerId: printer.id, printerName: printer.printer_name }
  );

  res.json({ success: true, job: formatPrintJobRow(updated) });
});

router.post("/central-printers/queue/:id/cancel", (req, res) => {
  const user = requirePrintAdmin(req, res);
  if (!user) return;

  const jobId = Number(req.params.id);
  const { reason = "إلغاء إداري" } = req.body || {};
  const job = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;
  if (!job) return res.status(404).json({ error: "مهمة الطباعة غير موجودة" });

  if (job.status === "Printed") {
    return res.status(400).json({ error: "المهمة تمت طباعتها بالفعل ولا يمكن إلغاؤها" });
  }

  db.prepare(
    `UPDATE print_jobs
     SET status = 'Cancelled',
         last_error = ?,
         completed_at = datetime('now', 'localtime'),
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(`ملغاة بواسطة ${user.name}: ${reason}`, jobId);

  auditCentralAction(
    req,
    user,
    "إلغاء مهمة طباعة",
    "void",
    "print_job",
    jobId,
    `إلغاء مهمة طباعة فاتورة #${job.invoice_number} (${job.department_name}) - السبب: ${reason}`
  );

  broadcastLanEvent("print_job_updated", { jobId, status: "Cancelled" });
  const updated = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;
  res.json({ success: true, job: formatPrintJobRow(updated) });
});

router.post("/central-printers/queue/:id/reprint", async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  const jobId = Number(req.params.id);
  const { reason, targetPrinterId } = req.body || {};
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: "يجب إدخال سبب إعادة الطباعة لتسجيله في سجل الرقابة" });
  }

  const orig = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as any;
  if (!orig) return res.status(404).json({ error: "مهمة الطباعة الأصلية غير موجودة" });

  const targetPrinter = targetPrinterId
    ? (db.prepare("SELECT * FROM network_printers WHERE id = ?").get(Number(targetPrinterId)) as any)
    : null;

  const reprintIdemp = `reprint:${jobId}:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`;
  const headerPrefix = `*** إعادة طباعة (${String(reason).trim()}) ***\n`;

  const r = db
    .prepare(
      `INSERT INTO print_jobs (
        job_uuid, idempotency_key, order_id, invoice_number, daily_order_number,
        receipt_type, department_id, department_name, printer_id, printer_name,
        source_device_id, source_device_name, cashier_id, cashier_name,
        payload_text, payload_json, copies, status, delivery_confirmation,
        reprint_reason, reprint_of_job_id
      ) VALUES (?, ?, ?, ?, ?, 'reprint', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'Pending', 'queued', ?, ?)`
    )
    .run(
      crypto.randomUUID(),
      reprintIdemp,
      orig.order_id,
      orig.invoice_number,
      orig.daily_order_number,
      orig.department_id,
      orig.department_name,
      targetPrinter?.id ?? orig.printer_id,
      targetPrinter?.printer_name ?? orig.printer_name,
      String(req.headers["x-device-id"] || orig.source_device_id || "MASTER-SERVER"),
      orig.source_device_name,
      user.id,
      user.name,
      headerPrefix + orig.payload_text,
      orig.payload_json,
      String(reason).trim(),
      orig.id
    );

  const newJobId = Number(r.lastInsertRowid);
  await processPendingPrintJobsNow([newJobId]);
  const created = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(newJobId) as any;

  auditCentralAction(
    req,
    user,
    "إعادة طباعة فاتورة/تذكرة من الطابور المركزي",
    "reissue",
    "print_job",
    newJobId,
    `إعادة طباعة فاتورة #${orig.invoice_number} (${orig.department_name}) - السبب: ${String(reason).trim()}`
  );

  res.status(201).json({ success: true, job: formatPrintJobRow(created) });
});

export default router;
