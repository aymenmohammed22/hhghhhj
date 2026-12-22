import { Router } from "express";
import crypto from "node:crypto";
import { db } from "../lib/sqlite";
import { getAuthUser } from "./auth";
import { isAdminRole, checkUserScreenPermission } from "../lib/permissions";
import { broadcastLanEvent } from "../lib/lan-events";
import { listOsPrintersDetailed } from "../services/print-engine";

const router = Router();

// Ensure extended columns exist on department_print_configs (additive, safe for existing DBs)
function ensureDeptPrintColumns() {
  try {
    const cols = db.prepare("PRAGMA table_info(department_print_configs)").all() as { name: string }[];
    const existing = new Set(cols.map((c) => c.name));
    const additions: Array<[string, string]> = [
      ["primary_printer_id", "INTEGER"],
      ["fallback_printer_id", "INTEGER"],
      ["backup_printer_name", "TEXT"],
      ["show_prices", "INTEGER NOT NULL DEFAULT 0"],
      ["floor_location", "TEXT"],
      ["paper_size", "TEXT DEFAULT '80mm'"],
      ["paper_source", "TEXT DEFAULT 'Auto Select'"],
      ["orientation", "TEXT DEFAULT 'portrait'"],
      ["printer_status", "TEXT"],
      ["printer_type", "TEXT"],
      ["printer_where", "TEXT"],
      ["printer_comment", "TEXT"],
      ["is_favorite", "INTEGER NOT NULL DEFAULT 0"],
      ["created_by_user_id", "INTEGER"],
      ["created_by_name", "TEXT"],
      ["updated_by_user_id", "INTEGER"],
      ["updated_by_name", "TEXT"],
      ["updated_at", "TEXT"],
    ];
    for (const [col, def] of additions) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE department_print_configs ADD COLUMN ${col} ${def}`);
      }
    }
  } catch (err) {
    console.warn("ensureDeptPrintColumns notice:", err);
  }
}
ensureDeptPrintColumns();

function ensureReceiptCopyColumns() {
  try {
    const cols = db.prepare("PRAGMA table_info(receipt_copy_configs)").all() as { name: string }[];
    const existing = new Set(cols.map((c) => c.name));
    const additions: Array<[string, string]> = [
      ["printer_name", "TEXT"],
      ["primary_printer_id", "INTEGER"],
      ["fallback_printer_id", "INTEGER"],
      ["backup_printer_name", "TEXT"],
      ["paper_size", "TEXT DEFAULT '80mm'"],
      ["paper_source", "TEXT DEFAULT 'Auto Select'"],
      ["orientation", "TEXT DEFAULT 'portrait'"],
      ["printer_status", "TEXT"],
      ["printer_type", "TEXT"],
      ["printer_where", "TEXT"],
      ["printer_comment", "TEXT"],
      ["copies", "INTEGER NOT NULL DEFAULT 1"],
      ["is_favorite", "INTEGER NOT NULL DEFAULT 0"],
      ["created_by_user_id", "INTEGER"],
      ["created_by_name", "TEXT"],
      ["updated_by_user_id", "INTEGER"],
      ["updated_by_name", "TEXT"],
      ["updated_at", "TEXT"],
    ];
    for (const [col, def] of additions) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE receipt_copy_configs ADD COLUMN ${col} ${def}`);
      }
    }

    // Seed default invoice copies if table is currently empty
    const cntRow = db.prepare("SELECT COUNT(*) as c FROM receipt_copy_configs").get() as { c: number };
    if (!cntRow || cntRow.c === 0) {
      const ts = nowLocal();
      const insert = db.prepare(
        `INSERT INTO receipt_copy_configs (
          copy_number, label, enabled, copies, paper_size, paper_source, orientation,
          printer_status, is_favorite, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name, updated_at
        ) VALUES (?, ?, ?, 1, '80mm', 'Auto Select', 'portrait', 'Ready', ?, 1, 'مدير النظام', 1, 'مدير النظام', ?)`
      );
      insert.run(1, "نسخة العميل / المسافر", 1, 1, ts);
      insert.run(2, "نسخة الكاشير / نقطة البيع", 1, 0, ts);
      insert.run(3, "نسخة الإدارة المالية والمحاسبة", 0, 0, ts);
      insert.run(4, "نسخة الأرشيف", 0, 0, ts);
    }
  } catch (err) {
    console.warn("ensureReceiptCopyColumns notice:", err);
  }
}
ensureReceiptCopyColumns();

function requireAdmin(req: any, res: any): any | null {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
    return null;
  }
  const roleLower = String(user.role || "").trim().toLowerCase();
  if (
    isAdminRole(user.role) ||
    user.username === "admin" ||
    Boolean(Number(user.is_system_admin)) ||
    roleLower === "print_manager" ||
    roleLower === "supervisor" ||
    user.role === "مسؤول الطباعة" ||
    user.role === "مشرف" ||
    checkUserScreenPermission(user, [117, 118, 116, 60], "can_edit")
  ) {
    return user;
  }
  res.status(403).json({ error: "غير مصرح بتعديل إعدادات الطباعة" });
  return null;
}

function nowLocal(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function resolveOrCreateNetworkPrinter(input: {
  primaryPrinterId?: number | null;
  printerName?: string | null;
  printerWhere?: string | null;
  printerType?: string | null;
  paperSize?: string | null;
  printerComment?: string | null;
  categoryId?: number | null;
}): { id: number | null; name: string | null } {
  try {
    if (input.primaryPrinterId) {
      const p = db.prepare("SELECT * FROM network_printers WHERE id = ?").get(Number(input.primaryPrinterId)) as any;
      if (p) {
        if (input.categoryId && !p.department_id) {
          db.prepare("UPDATE network_printers SET department_id = ?, updated_at = datetime('now', 'localtime') WHERE id = ?").run(
            Number(input.categoryId),
            p.id
          );
        }
        return { id: p.id, name: p.printer_name };
      }
    }

    const cleanName = String(input.printerName || "").trim();
    if (!cleanName) return { id: null, name: null };

    const existing = db
      .prepare("SELECT * FROM network_printers WHERE lower(printer_name) = lower(?) OR lower(ip_or_path) = lower(?) LIMIT 1")
      .get(cleanName, String(input.printerWhere || cleanName).trim()) as any;
    if (existing) {
      if (input.categoryId && !existing.department_id) {
        db.prepare("UPDATE network_printers SET department_id = ?, updated_at = datetime('now', 'localtime') WHERE id = ?").run(
          Number(input.categoryId),
          existing.id
        );
      }
      return { id: existing.id, name: existing.printer_name };
    }

    // Auto-register OS/network printer so central print-engine routes department invoices strictly to it
    const whereStr = String(input.printerWhere || cleanName).trim();
    const isIp = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(whereStr);
    const ipHost = isIp ? whereStr.split(":")[0] : whereStr;
    const ipPort = isIp && whereStr.includes(":") ? Number(whereStr.split(":")[1]) || 9100 : 9100;
    const isShared = whereStr.startsWith("\\\\");
    const isUsb = whereStr.toUpperCase().startsWith("USB");
    const connectionType = isIp ? "network_tcp" : isShared ? "windows_shared" : isUsb ? "usb_host" : "system";
    const protocol = isIp ? "escpos_tcp" : process.platform === "win32" ? "windows_spooler" : "cups_lp";
    const paperSize = String(input.paperSize || "80mm").trim() || "80mm";
    const width = paperSize.includes("58") ? 58 : paperSize.toLowerCase().includes("a4") ? 210 : 80;
    const code = `PRT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const ins = db
      .prepare(
        `INSERT INTO network_printers (
          printer_code, printer_name, ip_or_path, port, connection_type, protocol,
          driver, paper_size, printer_width, department_id, role, status, is_active, is_default, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'kitchen', 'online', 1, 0, ?)`
      )
      .run(
        code,
        cleanName,
        ipHost,
        ipPort,
        connectionType,
        protocol,
        String(input.printerType || "System Printer Driver").trim(),
        paperSize,
        width,
        input.categoryId ? Number(input.categoryId) : null,
        input.printerComment || "تم الربط تلقائياً من إعداد طابعات الأقسام والمجموعات"
      );

    broadcastLanEvent("printer_registry_changed", { action: "created", printerId: Number(ins.lastInsertRowid) });
    return { id: Number(ins.lastInsertRowid), name: cleanName };
  } catch {
    return { id: null, name: input.printerName ? String(input.printerName).trim() : null };
  }
}

// ---- Available Printers (OS + LAN/Switch Network Registry) ----

router.get("/print-config/available-printers", (_req, res) => {
  const merged: any[] = [];
  const seen = new Set<string>();

  try {
    const dbPrinters = db
      .prepare("SELECT * FROM network_printers ORDER BY is_default DESC, id ASC")
      .all() as any[];
    for (const p of dbPrinters) {
      const key = String(p.printer_name || "").toLowerCase();
      seen.add(key);
      if (p.ip_or_path) seen.add(String(p.ip_or_path).toLowerCase());
      merged.push({
        id: p.id,
        name: p.printer_name,
        ipOrPath: p.ip_or_path,
        port: p.port ?? 9100,
        connectionType: p.connection_type || "network_tcp",
        protocol: p.protocol || "escpos_tcp",
        driver: p.driver || "ESC/POS",
        status: p.is_active ? (p.status || "online") : "disabled",
        statusLabel: p.is_active ? (p.status === "offline" ? "غير متصلة" : "Ready / جاهزة") : "معطلة",
        type: p.driver || (p.connection_type === "network_tcp" ? "Network TCP Printer" : "System Printer"),
        where: p.connection_type === "network_tcp" ? `${p.ip_or_path}:${p.port ?? 9100}` : p.ip_or_path,
        comment: p.notes || (p.floor_location ? `الموقع: ${p.floor_location}` : ""),
        paperSize: p.paper_size || "80mm",
        source: "registered",
        registeredId: p.id,
        departmentId: p.department_id ?? null,
        floorLocation: p.floor_location ?? null,
      });
    }
  } catch {}

  try {
    const osPrinters = listOsPrintersDetailed();
    for (const p of osPrinters) {
      const key = String(p.name || "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        id: null,
        name: p.name,
        ipOrPath: p.shared && p.shareName ? `\\\\${p.shareName}` : p.name,
        port: 9100,
        connectionType: p.type,
        protocol: process.platform === "win32" ? "windows_spooler" : "cups_lp",
        driver: p.driver,
        status: p.status === "offline" ? "offline" : "online",
        statusLabel: p.status === "offline" ? "Offline / غير متصلة" : "Ready / جاهزة",
        type: p.driver || "System Printer Driver",
        where: p.portName || p.name,
        comment: p.shared ? `طابعة مشاركة عبر الشبكة (${p.shareName || p.name})` : "معرّفة في نظام التشغيل",
        paperSize: "80mm",
        source: "os",
        registeredId: null,
      });
    }
  } catch {}

  res.json(merged);
});

// ---- Receipt Copy Configs (نسخ الفاتورة) ----

function formatReceiptCopy(r: any) {
  return {
    id: r.id,
    copyNumber: Number(r.copy_number ?? 1),
    label: r.label,
    enabled: Boolean(r.enabled),
    printerName: r.printer_name ?? r.primary_printer_name ?? null,
    primaryPrinterId: r.primary_printer_id ?? null,
    fallbackPrinterId: r.fallback_printer_id ?? null,
    backupPrinterName: r.backup_printer_name ?? null,
    copies: Number(r.copies ?? 1),
    paperSize: r.paper_size || "80mm",
    paperSource: r.paper_source || "Auto Select",
    orientation: r.orientation === "landscape" ? "landscape" : "portrait",
    printerStatus: r.printer_status || r.net_status || "Ready",
    printerType: r.printer_type || r.net_driver || null,
    printerWhere: r.printer_where || r.net_ip_or_path || null,
    printerComment: r.printer_comment || r.net_notes || null,
    isFavorite: Boolean(r.is_favorite),
    createdByUserId: r.created_by_user_id ?? null,
    createdByName: r.created_by_name ?? null,
    updatedByUserId: r.updated_by_user_id ?? r.created_by_user_id ?? null,
    updatedByName: r.updated_by_name ?? r.created_by_name ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

const RECEIPT_COPY_SELECT = `
  SELECT rc.*,
         np.printer_name as primary_printer_name,
         np.status as net_status,
         np.driver as net_driver,
         np.ip_or_path as net_ip_or_path,
         np.notes as net_notes
  FROM receipt_copy_configs rc
  LEFT JOIN network_printers np ON np.id = rc.primary_printer_id
`;

router.get("/print-config/receipt-copies", (_req, res) => {
  try {
    const rows = db
      .prepare(`${RECEIPT_COPY_SELECT} ORDER BY rc.is_favorite DESC, rc.copy_number ASC, rc.id ASC`)
      .all() as any[];
    res.json(rows.map(formatReceiptCopy));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/print-config/receipt-copies", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;
  const {
    copyNumber,
    label,
    enabled = true,
    printerName = null,
    primaryPrinterId = null,
    fallbackPrinterId = null,
    backupPrinterName = null,
    copies = 1,
    paperSize = "80mm",
    paperSource = "Auto Select",
    orientation = "portrait",
    printerStatus = "Ready",
    printerType = null,
    printerWhere = null,
    printerComment = null,
    isFavorite = false,
  } = req.body || {};

  if (!copyNumber || !String(label || "").trim()) {
    res.status(400).json({ error: "يرجى إدخال رقم واسم نسخة الفاتورة" });
    return;
  }

  try {
    const resolved = printerName || primaryPrinterId
      ? resolveOrCreateNetworkPrinter({
          primaryPrinterId: primaryPrinterId ? Number(primaryPrinterId) : null,
          printerName,
          printerWhere,
          printerType,
          paperSize,
          printerComment,
        })
      : { id: null, name: null };

    const ts = nowLocal();
    const r = db
      .prepare(
        `INSERT INTO receipt_copy_configs (
          copy_number, label, enabled, printer_name, primary_printer_id,
          fallback_printer_id, backup_printer_name, copies, paper_size, paper_source,
          orientation, printer_status, printer_type, printer_where, printer_comment,
          is_favorite, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        Number(copyNumber),
        String(label).trim(),
        enabled !== false ? 1 : 0,
        resolved.name ?? (printerName ? String(printerName).trim() : null),
        resolved.id,
        fallbackPrinterId ? Number(fallbackPrinterId) : null,
        backupPrinterName ?? null,
        Math.max(1, Number(copies) || 1),
        paperSize || "80mm",
        paperSource || "Auto Select",
        orientation === "landscape" ? "landscape" : "portrait",
        printerStatus || "Ready",
        printerType || null,
        printerWhere || null,
        printerComment || null,
        isFavorite ? 1 : 0,
        user.id ?? null,
        user.name || user.username || "مدير النظام",
        user.id ?? null,
        user.name || user.username || "مدير النظام",
        ts
      );
    const row = db.prepare(`${RECEIPT_COPY_SELECT} WHERE rc.id=?`).get(r.lastInsertRowid) as any;
    broadcastLanEvent("routing_updated", { type: "receipt_copy", copyId: row?.id });
    res.status(201).json(formatReceiptCopy(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/print-config/receipt-copies/:id", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;
  const existing = db.prepare("SELECT * FROM receipt_copy_configs WHERE id=?").get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: "نسخة الفاتورة غير موجودة" });
    return;
  }

  const {
    copyNumber,
    label,
    enabled,
    printerName,
    primaryPrinterId,
    fallbackPrinterId,
    backupPrinterName,
    copies,
    paperSize,
    paperSource,
    orientation,
    printerStatus,
    printerType,
    printerWhere,
    printerComment,
    isFavorite,
  } = req.body || {};

  try {
    const nextPrinterName = printerName !== undefined ? printerName : existing.printer_name;
    const nextPaperSize = paperSize !== undefined ? paperSize : existing.paper_size;
    const nextWhere = printerWhere !== undefined ? printerWhere : existing.printer_where;
    const nextType = printerType !== undefined ? printerType : existing.printer_type;
    const nextComment = printerComment !== undefined ? printerComment : existing.printer_comment;

    const shouldResolvePrinter =
      printerName !== undefined || primaryPrinterId !== undefined || printerWhere !== undefined;

    const resolved = shouldResolvePrinter
      ? nextPrinterName || primaryPrinterId
        ? resolveOrCreateNetworkPrinter({
            primaryPrinterId: primaryPrinterId !== undefined ? (primaryPrinterId ? Number(primaryPrinterId) : null) : null,
            printerName: nextPrinterName,
            printerWhere: nextWhere,
            printerType: nextType,
            paperSize: nextPaperSize,
            printerComment: nextComment,
          })
        : { id: null, name: null }
      : { id: existing.primary_printer_id, name: existing.printer_name };

    const ts = nowLocal();
    db.prepare(
      `UPDATE receipt_copy_configs SET
        copy_number = ?,
        label = ?,
        enabled = ?,
        printer_name = ?,
        primary_printer_id = ?,
        fallback_printer_id = ?,
        backup_printer_name = ?,
        copies = ?,
        paper_size = ?,
        paper_source = ?,
        orientation = ?,
        printer_status = ?,
        printer_type = ?,
        printer_where = ?,
        printer_comment = ?,
        is_favorite = ?,
        updated_by_user_id = ?,
        updated_by_name = ?,
        updated_at = ?
      WHERE id = ?`
    ).run(
      copyNumber !== undefined ? Number(copyNumber) : existing.copy_number,
      label !== undefined ? String(label).trim() : existing.label,
      enabled !== undefined ? (enabled ? 1 : 0) : existing.enabled,
      resolved.name ?? (nextPrinterName ? String(nextPrinterName).trim() : null),
      resolved.id,
      fallbackPrinterId !== undefined ? (fallbackPrinterId ? Number(fallbackPrinterId) : null) : existing.fallback_printer_id,
      backupPrinterName !== undefined ? backupPrinterName : existing.backup_printer_name,
      copies !== undefined ? Math.max(1, Number(copies) || 1) : (existing.copies ?? 1),
      nextPaperSize || "80mm",
      paperSource !== undefined ? (paperSource || "Auto Select") : (existing.paper_source || "Auto Select"),
      orientation !== undefined ? (orientation === "landscape" ? "landscape" : "portrait") : (existing.orientation || "portrait"),
      printerStatus !== undefined ? printerStatus : existing.printer_status,
      nextType ?? null,
      nextWhere ?? null,
      nextComment ?? null,
      isFavorite !== undefined ? (isFavorite ? 1 : 0) : (existing.is_favorite || 0),
      user.id ?? null,
      user.name || user.username || "مدير النظام",
      ts,
      req.params.id
    );
    const row = db.prepare(`${RECEIPT_COPY_SELECT} WHERE rc.id=?`).get(req.params.id) as any;
    broadcastLanEvent("routing_updated", { type: "receipt_copy", copyId: row?.id });
    res.json(formatReceiptCopy(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/print-config/receipt-copies/:id/favorite", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;
  try {
    const existing = db.prepare("SELECT id, is_favorite FROM receipt_copy_configs WHERE id = ?").get(req.params.id) as any;
    if (!existing) {
      res.status(404).json({ error: "نسخة الفاتورة غير موجودة" });
      return;
    }
    const nextFav = existing.is_favorite ? 0 : 1;
    db.prepare(
      "UPDATE receipt_copy_configs SET is_favorite = ?, updated_by_user_id = ?, updated_by_name = ?, updated_at = ? WHERE id = ?"
    ).run(nextFav, user.id ?? null, user.name || user.username || "مدير النظام", nowLocal(), req.params.id);
    const row = db.prepare(`${RECEIPT_COPY_SELECT} WHERE rc.id=?`).get(req.params.id) as any;
    res.json(formatReceiptCopy(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/print-config/receipt-copies/:id", (req, res) => {
  if (!requireAdmin(req, res)) return;
  db.prepare("DELETE FROM receipt_copy_configs WHERE id=?").run(req.params.id);
  broadcastLanEvent("routing_updated", { type: "receipt_copy", action: "deleted", copyId: Number(req.params.id) });
  res.status(204).send();
});

// ---- Department Print Configs (إعداد طابعات الأقسام والمجموعات) ----

function formatDeptConfig(r: any) {
  return {
    id: r.id,
    categoryId: r.category_id,
    categoryName: r.category_name ?? null,
    printerName: r.printer_name ?? r.primary_printer_name ?? null,
    primaryPrinterId: r.primary_printer_id ?? null,
    fallbackPrinterId: r.fallback_printer_id ?? null,
    backupPrinterName: r.backup_printer_name ?? null,
    copies: Number(r.copies ?? 1),
    enabled: r.enabled !== 0,
    printOrder: Number(r.print_order ?? 0),
    showPrices: Boolean(r.show_prices),
    floorLocation: r.floor_location ?? null,
    paperSize: r.paper_size || "80mm",
    paperSource: r.paper_source || "Auto Select",
    orientation: r.orientation || "portrait",
    printerStatus: r.printer_status || r.net_status || "Ready",
    printerType: r.printer_type || r.net_driver || null,
    printerWhere: r.printer_where || r.net_ip_or_path || null,
    printerComment: r.printer_comment || r.net_notes || null,
    isFavorite: Boolean(r.is_favorite),
    createdByUserId: r.created_by_user_id ?? null,
    createdByName: r.created_by_name ?? null,
    updatedByUserId: r.updated_by_user_id ?? r.created_by_user_id ?? null,
    updatedByName: r.updated_by_name ?? r.created_by_name ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

const DEPT_CONFIG_SELECT = `
  SELECT d.*,
         c.name as category_name,
         np.printer_name as primary_printer_name,
         np.status as net_status,
         np.driver as net_driver,
         np.ip_or_path as net_ip_or_path,
         np.notes as net_notes
  FROM department_print_configs d
  LEFT JOIN categories c ON c.id = d.category_id
  LEFT JOIN network_printers np ON np.id = d.primary_printer_id
`;

router.get("/print-config/departments", (_req, res) => {
  try {
    const rows = db
      .prepare(`${DEPT_CONFIG_SELECT} ORDER BY d.is_favorite DESC, d.print_order ASC, d.id ASC`)
      .all() as any[];
    res.json(rows.map(formatDeptConfig));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/print-config/departments", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;

  const {
    categoryId,
    printerName,
    primaryPrinterId,
    fallbackPrinterId,
    backupPrinterName,
    copies = 1,
    enabled = true,
    printOrder = 0,
    showPrices = false,
    floorLocation = null,
    paperSize = "80mm",
    paperSource = "Auto Select",
    orientation = "portrait",
    printerStatus = "Ready",
    printerType = null,
    printerWhere = null,
    printerComment = null,
    isFavorite = false,
  } = req.body || {};

  const catIdNum = categoryId ? Number(categoryId) : null;
  if (!catIdNum) {
    res.status(400).json({ error: "يرجى تحديد رقم/اسم المجموعة (القسم)" });
    return;
  }

  const cat = db.prepare("SELECT id, name FROM categories WHERE id = ?").get(catIdNum) as any;
  if (!cat) {
    res.status(404).json({ error: `المجموعة / القسم رقم (${catIdNum}) غير موجود` });
    return;
  }

  const dup = db
    .prepare("SELECT id FROM department_print_configs WHERE category_id = ?")
    .get(catIdNum) as any;
  if (dup) {
    res.status(409).json({
      error: `القسم "${cat.name}" مضاف مسبقاً في إعدادات الطابعات. استخدم زر «تعديل - F7» لتحديث طابعته.`,
    });
    return;
  }

  try {
    const resolved = resolveOrCreateNetworkPrinter({
      primaryPrinterId: primaryPrinterId ? Number(primaryPrinterId) : null,
      printerName,
      printerWhere,
      printerType,
      paperSize,
      printerComment,
      categoryId: catIdNum,
    });

    const ts = nowLocal();
    const r = db
      .prepare(
        `INSERT INTO department_print_configs (
          category_id, printer_name, primary_printer_id, fallback_printer_id, backup_printer_name,
          copies, enabled, print_order, show_prices, floor_location,
          paper_size, paper_source, orientation, printer_status, printer_type, printer_where, printer_comment,
          is_favorite, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        catIdNum,
        resolved.name ?? (printerName ? String(printerName).trim() : null),
        resolved.id,
        fallbackPrinterId ? Number(fallbackPrinterId) : null,
        backupPrinterName ?? null,
        Math.max(1, Number(copies) || 1),
        enabled !== false ? 1 : 0,
        Number(printOrder) || catIdNum,
        showPrices ? 1 : 0,
        floorLocation || null,
        paperSize || "80mm",
        paperSource || "Auto Select",
        orientation === "landscape" ? "landscape" : "portrait",
        printerStatus || "Ready",
        printerType || null,
        printerWhere || null,
        printerComment || null,
        isFavorite ? 1 : 0,
        user.id ?? null,
        user.name || user.username || "مدير النظام",
        user.id ?? null,
        user.name || user.username || "مدير النظام",
        ts
      );

    const row = db.prepare(`${DEPT_CONFIG_SELECT} WHERE d.id=?`).get(r.lastInsertRowid) as any;

    broadcastLanEvent("routing_updated", {
      categoryId: catIdNum,
      categoryName: cat.name,
      primaryPrinterName: row?.printer_name || null,
    });

    res.status(201).json(formatDeptConfig(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/print-config/departments/:id", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;

  const existing = db.prepare("SELECT * FROM department_print_configs WHERE id = ?").get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: "السجل غير موجود" });
    return;
  }

  const {
    categoryId,
    printerName,
    primaryPrinterId,
    fallbackPrinterId,
    backupPrinterName,
    copies,
    enabled,
    printOrder,
    showPrices,
    floorLocation,
    paperSize,
    paperSource,
    orientation,
    printerStatus,
    printerType,
    printerWhere,
    printerComment,
    isFavorite,
  } = req.body || {};

  const nextCatId = categoryId !== undefined ? (categoryId ? Number(categoryId) : null) : existing.category_id;
  if (nextCatId && nextCatId !== existing.category_id) {
    const dup = db
      .prepare("SELECT id FROM department_print_configs WHERE category_id = ? AND id != ?")
      .get(nextCatId, req.params.id) as any;
    if (dup) {
      res.status(409).json({ error: "يوجد إعداد طابعة مسجل مسبقاً لهذا القسم" });
      return;
    }
  }

  try {
    const nextPrinterName = printerName !== undefined ? printerName : existing.printer_name;
    const nextPaperSize = paperSize !== undefined ? paperSize : existing.paper_size;
    const nextWhere = printerWhere !== undefined ? printerWhere : existing.printer_where;
    const nextType = printerType !== undefined ? printerType : existing.printer_type;
    const nextComment = printerComment !== undefined ? printerComment : existing.printer_comment;

    const shouldResolvePrinter =
      printerName !== undefined || primaryPrinterId !== undefined || printerWhere !== undefined;

    const resolved = shouldResolvePrinter
      ? resolveOrCreateNetworkPrinter({
          primaryPrinterId: primaryPrinterId !== undefined ? (primaryPrinterId ? Number(primaryPrinterId) : null) : null,
          printerName: nextPrinterName,
          printerWhere: nextWhere,
          printerType: nextType,
          paperSize: nextPaperSize,
          printerComment: nextComment,
          categoryId: nextCatId,
        })
      : { id: existing.primary_printer_id, name: existing.printer_name };

    const ts = nowLocal();
    db.prepare(
      `UPDATE department_print_configs SET
        category_id = ?,
        printer_name = ?,
        primary_printer_id = ?,
        fallback_printer_id = ?,
        backup_printer_name = ?,
        copies = ?,
        enabled = ?,
        print_order = ?,
        show_prices = ?,
        floor_location = ?,
        paper_size = ?,
        paper_source = ?,
        orientation = ?,
        printer_status = ?,
        printer_type = ?,
        printer_where = ?,
        printer_comment = ?,
        is_favorite = ?,
        updated_by_user_id = ?,
        updated_by_name = ?,
        updated_at = ?
      WHERE id = ?`
    ).run(
      nextCatId,
      resolved.name ?? (nextPrinterName ? String(nextPrinterName).trim() : null),
      resolved.id,
      fallbackPrinterId !== undefined ? (fallbackPrinterId ? Number(fallbackPrinterId) : null) : existing.fallback_printer_id,
      backupPrinterName !== undefined ? backupPrinterName : existing.backup_printer_name,
      copies !== undefined ? Math.max(1, Number(copies) || 1) : existing.copies,
      enabled !== undefined ? (enabled ? 1 : 0) : existing.enabled,
      printOrder !== undefined ? Number(printOrder) || 0 : existing.print_order,
      showPrices !== undefined ? (showPrices ? 1 : 0) : existing.show_prices,
      floorLocation !== undefined ? floorLocation : existing.floor_location,
      nextPaperSize || "80mm",
      paperSource !== undefined ? (paperSource || "Auto Select") : (existing.paper_source || "Auto Select"),
      orientation !== undefined ? (orientation === "landscape" ? "landscape" : "portrait") : (existing.orientation || "portrait"),
      printerStatus !== undefined ? printerStatus : existing.printer_status,
      nextType ?? null,
      nextWhere ?? null,
      nextComment ?? null,
      isFavorite !== undefined ? (isFavorite ? 1 : 0) : (existing.is_favorite || 0),
      user.id ?? null,
      user.name || user.username || "مدير النظام",
      ts,
      req.params.id
    );

    const row = db.prepare(`${DEPT_CONFIG_SELECT} WHERE d.id=?`).get(req.params.id) as any;

    broadcastLanEvent("routing_updated", {
      categoryId: nextCatId,
      categoryName: row?.category_name || null,
      primaryPrinterName: row?.printer_name || null,
    });

    res.json(formatDeptConfig(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/print-config/departments/:id/favorite", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;
  try {
    const existing = db.prepare("SELECT id, is_favorite FROM department_print_configs WHERE id = ?").get(req.params.id) as any;
    if (!existing) {
      res.status(404).json({ error: "السجل غير موجود" });
      return;
    }
    const nextFav = existing.is_favorite ? 0 : 1;
    db.prepare("UPDATE department_print_configs SET is_favorite = ?, updated_by_user_id = ?, updated_by_name = ?, updated_at = ? WHERE id = ?").run(
      nextFav,
      user.id ?? null,
      user.name || user.username || "مدير النظام",
      nowLocal(),
      req.params.id
    );
    const row = db.prepare(`${DEPT_CONFIG_SELECT} WHERE d.id=?`).get(req.params.id) as any;
    res.json(formatDeptConfig(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/print-config/departments/:id", (req, res) => {
  const user = requireAdmin(req, res);
  if (!user) return;
  const existing = db.prepare("SELECT category_id FROM department_print_configs WHERE id=?").get(req.params.id) as any;
  db.prepare("DELETE FROM department_print_configs WHERE id=?").run(req.params.id);
  broadcastLanEvent("routing_updated", { categoryId: existing?.category_id ?? null, action: "deleted" });
  res.status(204).send();
});

export default router;
