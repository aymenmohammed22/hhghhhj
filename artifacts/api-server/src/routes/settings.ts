import { Router } from "express";
import { db } from "../lib/sqlite";
import { getAuthUser } from "./auth";
import {
  getBusinessDayConfig,
  getBusinessDayStatus,
  invalidateBusinessDayConfigCache,
} from "../lib/business-day";
import { getNextPosInvoiceNumber } from "./orders";
import { isAdminRole, checkUserScreenPermission } from "../lib/permissions";

const router = Router();

const STRING_SETTING_KEYS = new Set([
  "businessName",
  "address",
  "phone",
  "taxNumber",
  "currency",
  "receiptMessage",
  "logoUrl",
  "systemLogoUrl",
  "businessDayCutoffTime",
  "socialFacebookUrl",
  "socialWhatsappUrl",
  "socialInstagramUrl",
  "socialTelegramUrl",
  "socialYoutubeUrl",
  "socialTwitterUrl",
]);

function getSettingsObj() {
  const rows = db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[];
  const map: Record<string, any> = {};
  for (const r of rows) {
    if (r.value === "null" || r.value === "") map[r.key] = null;
    else if (STRING_SETTING_KEYS.has(r.key)) map[r.key] = r.value;
    else if (r.value === "true") map[r.key] = true;
    else if (r.value === "false") map[r.key] = false;
    else if (!isNaN(Number(r.value)) && r.value !== "") map[r.key] = Number(r.value);
    else map[r.key] = r.value;
  }
  let docRow = null;
  try {
    docRow = db.prepare("SELECT company_name, logo_url FROM document_print_settings WHERE id = 1").get() as any;
  } catch {}

  const logoUrlVal = map["logoUrl"] && map["logoUrl"] !== "null" ? map["logoUrl"] : docRow?.logo_url ?? null;
  const businessNameVal = map["businessName"] && map["businessName"] !== "مطعمي" ? map["businessName"] : docRow?.company_name || map["businessName"] || "وكالة السفريات والسياحة ERP";

  let defaultCurrency = "YER";
  try {
    const localCur = db.prepare("SELECT symbol, name FROM currencies WHERE type = 'local' AND active = 1 ORDER BY id ASC LIMIT 1").get() as any;
    if (localCur) {
      defaultCurrency = localCur.symbol || localCur.name || "YER";
    }
  } catch {}

  return {
    businessName: businessNameVal,
    address: map["address"] ?? null,
    phone: map["phone"] ?? null,
    taxNumber: map["taxNumber"] ?? null,
    taxRate: map["taxRate"] ?? 15,
    currency: map["currency"] ?? defaultCurrency,
    receiptMessage: map["receiptMessage"] ?? null,
    printLogo: map["printLogo"] ?? true,
    printQr: map["printQr"] ?? false,
    showCashier: map["showCashier"] ?? true,
    showCustomer: map["showCustomer"] ?? true,
    allowCashierDiscount: map["allowCashierDiscount"] ?? false,
    allowPosDelivery: map["allowPosDelivery"] ?? true,
    allowPosDineIn: map["allowPosDineIn"] ?? true,
    allowPosTakeout: map["allowPosTakeout"] ?? true,
    allowPosCash: map["allowPosCash"] ?? true,
    allowPosCard: map["allowPosCard"] ?? true,
    allowPosMixed: map["allowPosMixed"] ?? true,
    allowPosCredit: map["allowPosCredit"] ?? true,
    showLastInvoiceReprintButtons: map["showLastInvoiceReprintButtons"] ?? "all",
    // Receipt format
    receiptPaperSize: map["receiptPaperSize"] ?? "80mm",
    receiptStyle: map["receiptStyle"] ?? 1,
    useAlternativeReceiptStyle: map["useAlternativeReceiptStyle"] ?? false,
    altHideLogo: map["altHideLogo"] ?? true,
    altHideTaxHeader: map["altHideTaxHeader"] ?? true,
    altShowAddressInFooter: map["altShowAddressInFooter"] ?? true,
    altShowPhonesInFooterBox: map["altShowPhonesInFooterBox"] ?? true,
    altCompactDeptSlip: map["altCompactDeptSlip"] ?? true,
    altShowBigDailyNumber: map["altShowBigDailyNumber"] ?? true,
    altCompactSpacing: map["altCompactSpacing"] ?? true,
    altApplyToDepartment: map["altApplyToDepartment"] ?? true,
    altDailyOrderNumberSize: map["altDailyOrderNumberSize"] ?? "3xl",
    showOrderNumber: map["showOrderNumber"] ?? true,
    showDailyOrderNumber: map["showDailyOrderNumber"] !== false,
    showMainInvoiceNumber: map["showMainInvoiceNumber"] !== false,
    showTableNumber: map["showTableNumber"] ?? true,
    showDateTime: map["showDateTime"] ?? true,
    showBarcode: map["showBarcode"] ?? false,
    showOrderType: map["showOrderType"] ?? true,
    showTax: map["showTax"] ?? true,
    applyTaxToEmployeeMeals: map["applyTaxToEmployeeMeals"] === true || map["applyTaxToEmployeeMeals"] === "true",
    applyTaxToCustomers: map["applyTaxToCustomers"] !== false && map["applyTaxToCustomers"] !== "false",
    applyTaxToSuppliers: map["applyTaxToSuppliers"] === true || map["applyTaxToSuppliers"] === "true",
    showDiscount: map["showDiscount"] ?? true,
    showNotes: map["showNotes"] ?? true,
    // Print behavior
    printMode: map["printMode"] ?? "browser",
    autoSilentPrint: map["autoSilentPrint"] !== false,
    autoPrintTrigger: map["autoPrintTrigger"] ?? "print_button",
    maxReprintCount: map["maxReprintCount"] ?? 3,
    masterCopiesCount: map["masterCopiesCount"] ?? 1,
    deliveryCopiesCount: map["deliveryCopiesCount"] !== undefined && map["deliveryCopiesCount"] !== null
      ? Math.max(1, Number(map["deliveryCopiesCount"]) || 1)
      : 2,
    logoUrl: logoUrlVal,
    systemLogoUrl: map["systemLogoUrl"] ?? null,

    // Business Day Rollover & Cutoff Time Settings
    businessDayCutoffEnabled: map["businessDayCutoffEnabled"] !== false,
    businessDayCutoffTime: map["businessDayCutoffTime"] ?? "03:00",
    businessDayRolloverHour: map["businessDayRolloverHour"] !== undefined ? Number(map["businessDayRolloverHour"]) : 3,
    applyCutoffToAccounting: map["applyCutoffToAccounting"] !== false,
    applyCutoffToTravel: map["applyCutoffToTravel"] !== false,
    applyCutoffToTravelServices: map["applyCutoffToTravelServices"] !== false,
    applyCutoffToSales: map["applyCutoffToSales"] !== false,
    applyCutoffToPurchases: map["applyCutoffToPurchases"] !== false,
    applyCutoffToHR: map["applyCutoffToHR"] !== false,

    // Developer-controlled Social Links on /login Top Bar
    socialFacebookEnabled: map["socialFacebookEnabled"] !== false,
    socialFacebookUrl: map["socialFacebookUrl"] ?? "",
    socialWhatsappEnabled: map["socialWhatsappEnabled"] !== false,
    socialWhatsappUrl: map["socialWhatsappUrl"] ?? "",
    socialInstagramEnabled: map["socialInstagramEnabled"] !== false,
    socialInstagramUrl: map["socialInstagramUrl"] ?? "",
    socialTelegramEnabled: map["socialTelegramEnabled"] !== false,
    socialTelegramUrl: map["socialTelegramUrl"] ?? "",
    socialYoutubeEnabled: map["socialYoutubeEnabled"] !== false,
    socialYoutubeUrl: map["socialYoutubeUrl"] ?? "",
    socialTwitterEnabled: map["socialTwitterEnabled"] !== false,
    socialTwitterUrl: map["socialTwitterUrl"] ?? "",
  };
}

router.get("/settings", (_req, res) => {
  res.json(getSettingsObj());
});

router.get("/settings/business-day", (_req, res) => {
  const status = getBusinessDayStatus();
  const posCounter = getNextPosInvoiceNumber();
  res.json({
    ...status,
    posInvoiceCounter: posCounter,
    nextInvoiceNumber: posCounter.nextInvoiceNumber,
    todayInvoicesCount: posCounter.todayCount,
  });
});

router.put("/settings", (req, res) => {
  try {
    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
      return;
    }
    const allowed =
      isAdminRole(user.role) ||
      user.role === "accountant" ||
      user.username === "admin" ||
      Boolean(Number(user.is_system_admin)) ||
      checkUserScreenPermission(user, [116, 120], "can_edit");
    if (!allowed) {
      res.status(403).json({ error: "غير مصرح" });
      return;
    }
    const isDeveloperUser =
      String(user.role || "").trim().toLowerCase() === "developer" &&
      String(user.username || "").trim().toLowerCase() === "developer";
    const upsert = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)");
    let updates = req.body as Record<string, any>;
    if (updates && updates.data && typeof updates.data === "object") {
      updates = updates.data;
    }
    if (updates && typeof updates === "object") {
      const currentSettings = getSettingsObj() as Record<string, any>;
      const entries = Object.entries(updates);
      const isRestrictedDevKey = (key: string) => {
        const lower = key.trim().toLowerCase();
        return lower === "systemlogourl" || lower.startsWith("social");
      };

      if (!isDeveloperUser) {
        const restrictedEntries = entries.filter(([k]) => isRestrictedDevKey(k));
        if (restrictedEntries.length > 0) {
          const hasOnlyRestrictedKeys = restrictedEntries.length === entries.length;
          const triesToModifyRestrictedValue = restrictedEntries.some(([k, v]) => {
            const currentVal = currentSettings[k];
            const normalizedNew = v === null || v === undefined ? null : v;
            const normalizedCur = currentVal === null || currentVal === undefined ? null : currentVal;
            return JSON.stringify(normalizedNew) !== JSON.stringify(normalizedCur);
          });
          if (hasOnlyRestrictedKeys || triesToModifyRestrictedValue) {
            res.status(403).json({
              error: "التحكم بأيقونات التواصل الاجتماعي والشعار الرئيسي خاص بحساب المطور فقط ولا يُسمح لبقية الحسابات بتعديلها"
            });
            return;
          }
        }
      }

      for (const [k, v] of entries) {
        if (isRestrictedDevKey(k) && !isDeveloperUser) {
          continue;
        }
        const strVal = v === null || v === undefined ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v);
        upsert.run(k, strVal);

        // Sync with document_print_settings table
        if (k === "logoUrl" && v) {
          try {
            db.prepare("UPDATE document_print_settings SET logo_url = ? WHERE id = 1").run(String(v));
          } catch {}
        }
        if (k === "businessName" && v) {
          try {
            db.prepare("UPDATE document_print_settings SET company_name = ? WHERE id = 1").run(String(v));
          } catch {}
        }
        if (k === "currency" && v) {
          try {
            const curVal = String(v).trim();
            const matched = db.prepare("SELECT * FROM currencies WHERE symbol = ? COLLATE NOCASE OR name = ? COLLATE NOCASE LIMIT 1").get(curVal, curVal) as any;
            if (matched) {
              const canonicalCurrency = String(matched.symbol || matched.name).trim();
              upsert.run("currency", canonicalCurrency);
              db.prepare("UPDATE currencies SET type = 'foreign' WHERE type = 'local'").run();
              db.prepare("UPDATE currencies SET type = 'local', exchange_rate = 1.0, active = 1 WHERE id = ?").run(matched.id);
              db.prepare("UPDATE safes SET currency = ? WHERE id = 1 OR name = 'الصندوق الرئيسي'").run(canonicalCurrency);
            } else {
              db.prepare("UPDATE safes SET currency = ? WHERE id = 1 OR name = 'الصندوق الرئيسي'").run(curVal);
            }
          } catch (cErr) {
            console.error("Error syncing local currency:", cErr);
          }
        }
      }
      invalidateBusinessDayConfigCache();
    }
    res.json(getSettingsObj());
  } catch (err: any) {
    console.error("Error updating settings:", err);
    res.status(500).json({ error: "حدث خطأ أثناء حفظ الإعدادات", message: err?.message });
  }
});

router.post("/settings/reset-invoice-counter", (req, res) => {
  try {
    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
      return;
    }
    const allowed =
      isAdminRole(user.role) ||
      user.username === "admin" ||
      Boolean(Number(user.is_system_admin)) ||
      checkUserScreenPermission(user, [116, 120], "can_edit");
    if (!allowed) {
      res.status(403).json({ error: "غير مصرح" });
      return;
    }
    const maxRow = db.prepare("SELECT MAX(id) as max_id FROM orders").get() as { max_id?: number | null };
    const currentMax = maxRow?.max_id || 0;
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('invoice_counter_offset', ?)").run(String(currentMax));
    res.json({ success: true, message: "تم تصفير عداد الفواتير بنجاح ليبدأ من رقم 1", offset: currentMax });
  } catch (err: any) {
    console.error("Error resetting invoice counter:", err);
    res.status(500).json({ error: "فشل تصفير عداد الفواتير", message: err?.message });
  }
});

router.post("/settings/clear-demo-data", (req, res) => {
  try {
    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({ error: "انتهت الجلسة أو غير مصرح" });
      return;
    }
    const allowed =
      isAdminRole(user.role) ||
      user.username === "admin" ||
      Boolean(Number(user.is_system_admin)) ||
      checkUserScreenPermission(user, [116, 120], "can_edit");
    if (!allowed) {
      res.status(403).json({ error: "غير مصرح" });
      return;
    }

    db.transaction(() => {
      const tablesToClear = [
        "order_items", "orders",
        "return_items", "returns", "sales_returns",
        "purchase_order_items", "purchase_orders",
        "purchase_invoice_items", "purchase_invoices",
        "purchase_request_items", "purchase_requests",
        "vouchers", "expenses",
        "journal_entry_lines", "journal_entries",
        "stock_movements", "inventory_movements",
        "meal_deductions", "staff_meals",
        "travel_bookings", "travel_visas", "travel_hotels", "travel_bus_bookings",
        "travel_insurances", "travel_quotations", "travel_invoices",
        "inventory_sales_invoices",
        "products", "categories", "customers", "suppliers", "hr_employees"
      ];
      for (const t of tablesToClear) {
        try {
          db.prepare(`DELETE FROM ${t}`).run();
        } catch {}
      }

      try { db.prepare("UPDATE safes SET balance = 0").run(); } catch {}
      try { db.prepare("UPDATE bank_accounts SET balance = 0").run(); } catch {}
      try { db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('invoice_counter_offset', '0')").run(); } catch {}
    })();

    res.json({ success: true, message: "تم مسح جميع البيانات الوهمية والتجريبية وتصفير الأرصدة بنجاح لتجهيز النظام للإنتاج التشغيلي" });
  } catch (err: any) {
    console.error("Error clearing demo data:", err);
    res.status(500).json({ error: "فشل حذف البيانات الوهمية", message: err?.message });
  }
});

export default router;
