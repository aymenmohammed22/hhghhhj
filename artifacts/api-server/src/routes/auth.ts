import { Router } from "express";
import { db, verifyPassword, hashPassword, createSession, getSessionUser, deleteSession } from "../lib/sqlite";
import { logger } from "../lib/logger";
import os from "node:os";
import crypto from "node:crypto";

const router = Router();

export function toBool(v: any): boolean {
  if (v === null || v === undefined || v === "" || v === false || v === "false" || v === 0 || v === "0") return false;
  if (v === true || v === "true" || v === 1 || v === "1") return true;
  const num = Number(v);
  if (!isNaN(num)) {
    return num !== 0;
  }
  return Boolean(v);
}

export function getSystemCandidateDeviceIds(): string[] {
  const ids = new Set<string>();
  try {
    const saved = db.prepare("SELECT value FROM settings WHERE key='system_device_hwid'").get() as { value?: string } | undefined;
    if (saved?.value && saved.value.trim().startsWith("HW-")) {
      ids.add(saved.value.trim().toUpperCase());
    }
  } catch {}
  try {
    const cpus = os.cpus() || [];
    const cpuModel = cpus[0]?.model || "GENERIC-CPU";
    const cpuCount = cpus.length;
    const totalMem = Math.round(os.totalmem() / (1024 * 1024 * 1024));
    const platform = os.platform();
    const arch = os.arch();
    const hostname = os.hostname();

    const interfaces = os.networkInterfaces();
    const macList: string[] = [];
    for (const name of Object.keys(interfaces).sort()) {
      const iface = interfaces[name];
      if (iface) {
        for (const ip of iface) {
          if (!ip.internal && ip.mac && ip.mac !== "00:00:00:00:00:00" && ip.mac !== "ff:ff:ff:ff:ff:ff") {
            macList.push(ip.mac.toUpperCase());
          }
        }
      }
    }

    const rawId = `HWID|${platform}|${arch}|${hostname}|${cpuModel}|${cpuCount}|${totalMem}GB|${macList.sort().join(",")}`;
    const hash = crypto.createHash("sha256").update(rawId).digest("hex").toUpperCase();
    ids.add(`HW-${hash.substring(0, 4)}-${hash.substring(4, 8)}-${hash.substring(8, 12)}`);

    const stableRaw = `HWID-STABLE|${platform}|${arch}|${hostname}|${cpuModel}|${cpuCount}|${totalMem}GB`;
    const stableHash = crypto.createHash("sha256").update(stableRaw).digest("hex").toUpperCase();
    ids.add(`HW-${stableHash.substring(0, 4)}-${stableHash.substring(4, 8)}-${stableHash.substring(8, 12)}`);
  } catch {}

  if (ids.size === 0) {
    ids.add("HW-OMNI-DEV-0001");
  }
  return Array.from(ids);
}

export function getSystemDeviceId(): string {
  const candidates = getSystemCandidateDeviceIds();
  const primary = candidates[0] || "HW-OMNI-DEV-0001";
  try {
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('system_device_hwid', ?)").run(primary);
  } catch {}
  return primary;
}

export const CURRENT_SYSTEM_VERSION = "1.1.0";

export interface LicenseStatusResult {
  blocked: boolean;
  code?: "license_required" | "license_expired" | "license_suspended" | "version_upgrade_required" | "device_unauthorized" | "device_blocked";
  deviceId: string;
  licenseType?: "cloud" | "desktop";
  reason?: string;
  clientName?: string;
  expiresAt?: string;
  remainingDays?: number;
  isWarning?: boolean;
  warningMessage?: string;
  targetVersion?: string;
  currentVersion?: string;
  devicesLimit?: number;
  activeDevicesCount?: number;
}

function ensureLicenseSchemaInAuth() {
  try {
    const cols = (db.prepare("PRAGMA table_info(licenses)").all() as Array<{ name: string }>) || [];
    const hasCol = (name: string) => cols.some(c => c.name.toLowerCase() === name.toLowerCase());

    if (!hasCol("devices_limit")) db.exec("ALTER TABLE licenses ADD COLUMN devices_limit INTEGER DEFAULT 1");
    if (!hasCol("status")) db.exec("ALTER TABLE licenses ADD COLUMN status TEXT DEFAULT 'active'");
    if (!hasCol("target_version")) db.exec("ALTER TABLE licenses ADD COLUMN target_version TEXT DEFAULT '2.0.0'");
    if (!hasCol("license_type")) db.exec("ALTER TABLE licenses ADD COLUMN license_type TEXT DEFAULT 'desktop'");
    if (!hasCol("type")) {
      try { db.exec("ALTER TABLE licenses ADD COLUMN type TEXT DEFAULT 'desktop'"); } catch (e) {}
    }
    if (!hasCol("notes")) db.exec("ALTER TABLE licenses ADD COLUMN notes TEXT DEFAULT ''");
    if (!hasCol("device_id")) db.exec("ALTER TABLE licenses ADD COLUMN device_id TEXT DEFAULT ''");
    if (!hasCol("client_name")) db.exec("ALTER TABLE licenses ADD COLUMN client_name TEXT DEFAULT 'مؤسسة أومني سيستم للتجارة والمبيعات'");

    try { db.exec("UPDATE licenses SET type='desktop' WHERE type IS NULL OR type=''"); } catch (e) {}
    try { db.exec("UPDATE licenses SET license_type='desktop' WHERE license_type IS NULL OR license_type=''"); } catch (e) {}

    const devCols = (db.prepare("PRAGMA table_info(license_devices)").all() as Array<{ name: string }>) || [];
    const hasDevCol = (name: string) => devCols.some(c => c.name.toLowerCase() === name.toLowerCase());

    if (!hasDevCol("device_name")) db.exec("ALTER TABLE license_devices ADD COLUMN device_name TEXT");
    if (!hasDevCol("authorized_by")) db.exec("ALTER TABLE license_devices ADD COLUMN authorized_by TEXT DEFAULT 'مطور النظام'");
    if (!hasDevCol("status")) db.exec("ALTER TABLE license_devices ADD COLUMN status TEXT DEFAULT 'authorized'");
    if (!hasDevCol("registered_at")) db.exec("ALTER TABLE license_devices ADD COLUMN registered_at TEXT");
    if (!hasDevCol("last_active")) db.exec("ALTER TABLE license_devices ADD COLUMN last_active TEXT DEFAULT (datetime('now', 'localtime'))");
  } catch {}
}

export function checkLicenseStatus(deviceId?: string): LicenseStatusResult {
  try {
    ensureLicenseSchemaInAuth();
    const sysDevs = getSystemCandidateDeviceIds();
    const currentDevice = (deviceId ? String(deviceId).trim().toUpperCase() : sysDevs[0]) || sysDevs[0];
    const candidateDevs = Array.from(new Set([currentDevice, ...sysDevs].filter(Boolean)));

    const activeLicenses = db.prepare("SELECT * FROM licenses WHERE active=1 AND (status IS NULL OR status='active') ORDER BY id DESC").all() as any[];
    if (!activeLicenses || activeLicenses.length === 0) {
      return {
        blocked: true,
        code: "license_suspended",
        deviceId: currentDevice,
        currentVersion: CURRENT_SYSTEM_VERSION,
        reason: "تم إلغاء أو تعليق ترخيص النظام، أو لا يوجد ترخيص نشط لهذا الجهاز. يرجى التواصل مع مطور النظام لتفعيل وترخيص الاستخدام."
      };
    }

    // Filter unexpired licenses
    const validUnexpired = activeLicenses.filter(candidateLic => {
      if (!candidateLic.expires_at) return false;
      const expDateObj = new Date(`${candidateLic.expires_at}T23:59:59`);
      return !isNaN(expDateObj.getTime()) && expDateObj.getTime() >= Date.now();
    });

    if (validUnexpired.length === 0) {
      const expiredLic = activeLicenses[0];
      return {
        blocked: true,
        code: "license_expired",
        deviceId: currentDevice,
        clientName: expiredLic?.client_name,
        expiresAt: expiredLic?.expires_at,
        licenseType: expiredLic?.license_type || "cloud",
        currentVersion: CURRENT_SYSTEM_VERSION,
        reason: `انتهت فترة صلاحية ترخيص النظام الممنوحة لهذا العميل (${expiredLic?.expires_at}). يرجى التواصل مع المطور لتجديد وتمديد الترخيص.`
      };
    }

    // Pick the best active unexpired license for this machine (prefer one that explicitly authorizes this device or is cloud)
    let lic = validUnexpired[0];
    for (const candidateLic of validUnexpired) {
      const isCloud = !candidateLic.license_type || candidateLic.license_type === "cloud" || candidateLic.license_type === "سحابي";
      if (isCloud) {
        lic = candidateLic;
        break;
      }
      const devRows = db.prepare("SELECT * FROM license_devices WHERE license_id=?").all(candidateLic.id) as any[];
      const matchedDev = devRows.find(d => candidateDevs.includes(String(d.device_id || "").trim().toUpperCase()) && d.status !== "blocked" && d.status !== "disabled");
      if (matchedDev) {
        lic = candidateLic;
        break;
      }
    }

    const expireDate = new Date(`${lic.expires_at}T23:59:59`);
    const currentDate = new Date();
    
    const diffTime = expireDate.getTime() - currentDate.getTime();
    const diffDays = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

    if (diffTime < 0) {
      return { 
        blocked: true, 
        code: "license_expired",
        deviceId: currentDevice,
        clientName: lic.client_name,
        expiresAt: lic.expires_at,
        licenseType: lic.license_type || "cloud",
        currentVersion: CURRENT_SYSTEM_VERSION,
        reason: `انتهت فترة صلاحية ترخيص النظام الممنوحة لهذا العميل (${lic.expires_at}). يرجى التواصل مع المطور لتجديد وتمديد الترخيص.`
      };
    }

    // Version validation check:
    if (lic.target_version && lic.target_version !== "*" && lic.target_version !== CURRENT_SYSTEM_VERSION) {
      return {
        blocked: true,
        code: "version_upgrade_required",
        deviceId: currentDevice,
        clientName: lic.client_name,
        expiresAt: lic.expires_at,
        licenseType: lic.license_type || "cloud",
        targetVersion: lic.target_version,
        currentVersion: CURRENT_SYSTEM_VERSION,
        reason: `تم تثبيت وتحديث إصدار جديد من النظام (v${CURRENT_SYSTEM_VERSION}) بينما الترخيص السابق مخصص للنسخة (v${lic.target_version}). لا يُسمح بتشغيل النظام بعد التحديث إلا بعد اعتماد وترخيص الإصدار الجديد من قِبل المطور.`
      };
    }

    const activeDevicesCount = (db.prepare("SELECT COUNT(*) as c FROM license_devices WHERE license_id=? AND (status IS NULL OR status='authorized' OR status='active')").get(lic.id) as { c: number })?.c || 1;

    const isWarning = diffDays <= 15 && diffDays > 0;
    const warningMessage = isWarning
      ? `تنبيه: متبقي ${diffDays} يوم فقط على انتهاء ترخيص هذا الجهاز (${lic.expires_at}). يرجى سرعة التواصل مع إدارة ومطور النظام لتجديد الترخيص قبل موعد التوقف.`
      : undefined;

    // CLOUD LICENSE SUPPORT:
    const isCloudLicense = !lic.license_type || lic.license_type === "cloud" || lic.license_type === "سحابي";
    if (isCloudLicense) {
      return {
        blocked: false,
        deviceId: currentDevice,
        licenseType: "cloud",
        clientName: lic.client_name,
        expiresAt: lic.expires_at,
        remainingDays: diffDays,
        isWarning,
        warningMessage,
        targetVersion: lic.target_version || CURRENT_SYSTEM_VERSION,
        currentVersion: CURRENT_SYSTEM_VERSION,
        devicesLimit: lic.devices_limit || 999,
        activeDevicesCount
      };
    }

    // Physical Device Authorization Check for Desktop / Offline mode:
    const allLicenseDevices = db.prepare("SELECT * FROM license_devices WHERE license_id=?").all(lic.id) as any[];
    let deviceCheck = allLicenseDevices.find(d => candidateDevs.includes(String(d.device_id || "").trim().toUpperCase()) || d.device_id === "*");

    if (!deviceCheck) {
      return { 
        blocked: true, 
        code: "device_unauthorized",
        deviceId: currentDevice,
        licenseType: "desktop",
        clientName: lic.client_name,
        expiresAt: lic.expires_at,
        remainingDays: diffDays,
        currentVersion: CURRENT_SYSTEM_VERSION,
        reason: `هذا الجهاز (بصمة الجهاز: ${currentDevice}) غير مرخص له بتشغيل النظام. يُمنع منعاً باتاً تشغيل النظام على جهاز غير مرخص بدون ترخيص معتمد من المطور.`
      };
    }

    if (deviceCheck.status === 'blocked' || deviceCheck.status === 'disabled') {
      return {
        blocked: true,
        code: "device_blocked",
        deviceId: currentDevice,
        licenseType: "desktop",
        clientName: lic.client_name,
        expiresAt: lic.expires_at,
        remainingDays: diffDays,
        currentVersion: CURRENT_SYSTEM_VERSION,
        reason: `تم حظر هذا الجهاز (${currentDevice}) من قِبل المطور. يرجى التواصل مع المطور لفك الحظر.`
      };
    }

    // Update last active
    try {
      db.prepare("UPDATE license_devices SET last_active = datetime('now', 'localtime') WHERE id = ?").run(deviceCheck.id);
    } catch (e) {}

    return { 
      blocked: false,
      deviceId: currentDevice,
      licenseType: "desktop",
      clientName: lic.client_name,
      expiresAt: lic.expires_at,
      remainingDays: diffDays,
      isWarning,
      warningMessage,
      targetVersion: lic.target_version || CURRENT_SYSTEM_VERSION,
      currentVersion: CURRENT_SYSTEM_VERSION,
      devicesLimit: lic.devices_limit,
      activeDevicesCount
    };
  } catch (e) {
    return {
      blocked: true,
      code: "license_required",
      deviceId: getSystemDeviceId(),
      currentVersion: CURRENT_SYSTEM_VERSION,
      reason: "خطأ في فحص ترخيص النظام. يرجى التواصل مع مطور النظام."
    };
  }
}

export function formatAuthUser(u: any) {
  const isAdmin = u.role === "admin" || u.role === "developer" || u.role === "general_manager" || u.role === "مدير" || u.role === "مدير عام" || u.role === "مدير عام النظام" || u.role === "مدير عام الشركة" || u.username === "admin" || u.username === "developer" || toBool(u.is_system_admin);
  let posOnly = isAdmin ? false : (u.perm_pos_only !== undefined && u.perm_pos_only !== null ? toBool(u.perm_pos_only) : (u.role === "cashier" || u.role === "كاشير"));
  if (!isAdmin && u.id) {
    try {
      const nonPosScreen = db.prepare("SELECT 1 FROM user_screen_permissions WHERE user_id=? AND screen_number NOT IN (60, 66, 900) AND (can_check=1 OR can_view=1) LIMIT 1").get(u.id);
      if (nonPosScreen) {
        posOnly = false;
      }
    } catch (e) {}
  }
  return {
    id: u.id,
    user_number: u.user_number ?? u.id,
    username: u.username,
    name: u.name,
    name_en: u.name_en || "",
    role: u.role,
    group_id: u.group_id ?? null,
    active: toBool(u.active) && !toBool(u.is_suspended),
    is_system_admin: isAdmin,
    is_cashier: toBool(u.is_cashier || u.role === "cashier" || u.role === "كاشير"),
    is_pos_user: toBool(u.is_pos_user || u.role === "cashier" || u.role === "كاشير"),
    perm_pos_only: posOnly,
    can_discount: isAdmin ? true : toBool(u.can_discount !== undefined && u.can_discount !== null ? u.can_discount : (u.perm_pos_discount ?? false)),
    allow_meal_deduction: (u.allow_meal_deduction !== undefined && u.allow_meal_deduction !== null)
      ? toBool(u.allow_meal_deduction)
      : ((u.perm_pos_employee_invoice !== undefined && u.perm_pos_employee_invoice !== null)
          ? toBool(u.perm_pos_employee_invoice)
          : (isAdmin ? true : false)),
    perm_pos_employee_invoice: (u.perm_pos_employee_invoice !== undefined && u.perm_pos_employee_invoice !== null)
      ? toBool(u.perm_pos_employee_invoice)
      : ((u.allow_meal_deduction !== undefined && u.allow_meal_deduction !== null)
          ? toBool(u.allow_meal_deduction)
          : (isAdmin ? true : false)),
    perm_pos_add_product: (u.perm_pos_add_product !== undefined && u.perm_pos_add_product !== null)
      ? toBool(u.perm_pos_add_product)
      : (isAdmin ? true : false),
    perm_pos_add_category: (u.perm_pos_add_category !== undefined && u.perm_pos_add_category !== null)
      ? toBool(u.perm_pos_add_category)
      : (isAdmin ? true : false),
    perm_pos_staff_meals: (u.perm_pos_staff_meals !== undefined && u.perm_pos_staff_meals !== null)
      ? toBool(u.perm_pos_staff_meals)
      : true,
    perm_pos_delivery: (u.perm_pos_delivery !== undefined && u.perm_pos_delivery !== null) ? toBool(u.perm_pos_delivery) : true,
    delivery_employee_id: u.delivery_employee_id ? Number(u.delivery_employee_id) : null,
    delivery_employee_name: (() => {
      if (!u.delivery_employee_id) return null;
      try {
        const emp = db.prepare("SELECT name FROM hr_employees WHERE id = ?").get(Number(u.delivery_employee_id)) as any;
        return emp?.name || null;
      } catch {
        return null;
      }
    })(),
    perm_pos_dinein: (u.perm_pos_dinein !== undefined && u.perm_pos_dinein !== null) ? toBool(u.perm_pos_dinein) : true,
    perm_pos_takeaway: (u.perm_pos_takeaway !== undefined && u.perm_pos_takeaway !== null) ? toBool(u.perm_pos_takeaway) : true,
    perm_pos_credit: (u.perm_pos_credit !== undefined && u.perm_pos_credit !== null) ? toBool(u.perm_pos_credit) : true,
    perm_pos_cash: (u.perm_pos_cash !== undefined && u.perm_pos_cash !== null) ? toBool(u.perm_pos_cash) : true,
    perm_pos_card: (u.perm_pos_card !== undefined && u.perm_pos_card !== null) ? toBool(u.perm_pos_card) : true,
    perm_pos_mixed: (u.perm_pos_mixed !== undefined && u.perm_pos_mixed !== null) ? toBool(u.perm_pos_mixed) : true,
    perm_create_invoice: isAdmin ? true : (u.perm_create_invoice !== undefined ? toBool(u.perm_create_invoice) : true),
    perm_edit_invoice: isAdmin ? true : (u.perm_edit_invoice !== undefined ? toBool(u.perm_edit_invoice) : true),
    perm_cancel_invoice: isAdmin ? true : (u.perm_cancel_invoice !== undefined ? toBool(u.perm_cancel_invoice) : false),
    perm_return: isAdmin ? true : (u.perm_return !== undefined ? toBool(u.perm_return) : true),
    perm_view_prices: isAdmin ? true : (u.perm_view_prices !== undefined ? toBool(u.perm_view_prices) : true),
    perm_view_profits: isAdmin ? true : (u.perm_view_profits !== undefined ? toBool(u.perm_view_profits) : false),
    perm_edit_stock: isAdmin ? true : (u.perm_edit_stock !== undefined ? toBool(u.perm_edit_stock) : false),
    perm_stocktake: isAdmin ? true : (u.perm_stocktake !== undefined ? toBool(u.perm_stocktake) : false),
    perm_edit_entries: isAdmin ? true : (u.perm_edit_entries !== undefined ? toBool(u.perm_edit_entries) : false),
    perm_close_periods: isAdmin ? true : (u.perm_close_periods !== undefined ? toBool(u.perm_close_periods) : false),
    perm_view_salaries: isAdmin ? true : (u.perm_view_salaries !== undefined ? toBool(u.perm_view_salaries) : false),
    perm_last_invoice_reprint: u.perm_last_invoice_reprint && String(u.perm_last_invoice_reprint).trim() !== ""
      ? String(u.perm_last_invoice_reprint).trim()
      : "all",
    default_branch_id: u.default_branch_id || u.branch_id || 1,
    default_safe_id: u.default_safe_id || null,
    default_screen: u.default_screen || (posOnly ? "pos" : "dashboard"),
    department: u.department || "الإدارة العامة",
    job_title: u.job_title || (u.role === "cashier" || u.role === "كاشير" ? "كاشير ونقطة بيع" : (u.role === "accountant" || u.role === "محاسب" ? "محاسب مالي" : (isAdmin ? "مدير عام النظام" : "موظف نظام")))
  };
}

export function getAuthUser(req: any) {
  try {
    const auth = req.headers?.authorization;
    if (auth?.startsWith("Bearer ")) {
      const token = auth.slice(7).trim();
      if (token) {
        const userId = getSessionUser(token);
        if (userId) {
          const user = db.prepare("SELECT * FROM users WHERE id=?").get(userId) as any;
          if (user) {
            const isDev = user.role === "developer" || user.username?.toLowerCase() === "developer";
            if (isDev) return user;
            const isSuspended = user.is_suspended === 1 || user.is_suspended === "1" || user.is_suspended === true || user.is_suspended === "true";
            const isActive = user.active === 1 || user.active === "1" || user.active === true || user.active === "true" || user.active === undefined || user.active === null;
            if (isActive && !isSuspended) return user;
          }
        }
      }
    }

    return null;
  } catch (e) {
    return null;
  }
}

router.post("/auth/login", (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      res.status(400).json({ error: "يرجى إدخال اسم المستخدم وكلمة المرور" });
      return;
    }

    const cleanUsername = String(username).trim();
    const isDevLoginAttempt = cleanUsername.toLowerCase() === "developer";

    // 1. Special Handling & Guarantee for System Developer:
    // Developer account ALWAYS bypasses license check on ANY device (licensed, unlicensed, expired, or blocked)
    if (isDevLoginAttempt) {
      let devUser = db.prepare("SELECT * FROM users WHERE LOWER(TRIM(username))='developer'").get() as any;
      const isDevPassDefault = password === "dev123";
      let isPassValid = false;

      if (devUser) {
        isPassValid = isDevPassDefault || verifyPassword(password, devUser.password_hash);
      } else {
        isPassValid = isDevPassDefault;
      }

      if (!isPassValid) {
        res.status(401).json({ 
          error: "كلمة المرور غير صحيحة لحساب المطور", 
          code: "invalid_password" 
        });
        return;
      }

      // Ensure developer user exists with full privileges in database
      if (!devUser) {
        const devHash = hashPassword("dev123");
        const r = db.prepare(`
          INSERT INTO users (
            username, password_hash, name, role, active, is_suspended, can_discount,
            perm_create_invoice, perm_edit_invoice, perm_cancel_invoice, perm_return,
            perm_view_prices, perm_view_profits, perm_edit_stock, perm_stocktake,
            perm_edit_entries, perm_close_periods, perm_view_salaries, is_system_admin
          ) VALUES (
            'developer', ?, 'مطور النظام (Developer)', 'developer', 1, 0, 1,
            1, 1, 1, 1,
            1, 1, 1, 1,
            1, 1, 1, 1
          )
        `).run(devHash);
        devUser = db.prepare("SELECT * FROM users WHERE id=?").get(r.lastInsertRowid) as any;
      } else {
        // Ensure active and un-suspended
        db.prepare("UPDATE users SET active=1, is_suspended=0, role='developer' WHERE id=?").run(devUser.id);
        devUser.active = 1;
        devUser.is_suspended = 0;
        devUser.role = "developer";
      }

      // Auto-authorize current device for developer
      try {
        let lic = db.prepare("SELECT * FROM licenses WHERE active=1 ORDER BY id DESC LIMIT 1").get() as any;
        if (lic) {
          const currentDevice = getSystemDeviceId();
          const deviceCheck = db.prepare("SELECT * FROM license_devices WHERE license_id=? AND device_id=?").get(lic.id, currentDevice);
          if (!deviceCheck) {
            db.prepare(`
              INSERT INTO license_devices (license_id, device_id, device_name, authorized_by, status, last_active)
              VALUES (?, ?, ?, 'مطور النظام (تسجيل مباشر)', 'authorized', datetime('now', 'localtime'))
            `).run(lic.id, currentDevice, `جهاز المطور الرئيسي (${os.hostname()})`);
          } else {
            db.prepare("UPDATE license_devices SET status='authorized', last_active=datetime('now', 'localtime') WHERE id=?").run(deviceCheck.id);
          }
        }
      } catch (e) {
        console.error("Developer device auto-auth error:", e);
      }

      const token = createSession(devUser.id);
      const deviceName = req.body.device_name || os.hostname() || "DEV-CLIENT";
      try {
        db.prepare(`
          INSERT INTO erp_sessions (user_id, username, device_name, login_time, status, branch_id, language, created_by, created_at)
          VALUES (?, ?, ?, datetime('now', 'localtime'), 'نشط', 1, 'عربي', ?, datetime('now', 'localtime'))
        `).run(devUser.id, devUser.name, deviceName, devUser.name);
      } catch (err) {}

      res.json({
        token,
        user: formatAuthUser(devUser),
      });
      return;
    }

    // 2. Lookup standard user in database first
    let user = db.prepare(`
      SELECT * FROM users 
      WHERE LOWER(TRIM(username)) = LOWER(TRIM(?)) 
         OR TRIM(username) = TRIM(?)
    `).get(cleanUsername, cleanUsername) as any;

    if (!user) {
      user = db.prepare(`
        SELECT * FROM users 
        WHERE CAST(user_number AS TEXT) = TRIM(?)
      `).get(cleanUsername) as any;
    }

    if (!user) {
      user = db.prepare(`
        SELECT * FROM users 
        WHERE CAST(id AS TEXT) = TRIM(?) AND LENGTH(TRIM(?)) <= 4
      `).get(cleanUsername, cleanUsername) as any;
    }

    if (!user) {
      res.status(401).json({ 
        error: "اسم المستخدم غير مسجل أو غير موجود في النظام", 
        code: "user_not_found" 
      });
      return;
    }

    const ok = verifyPassword(password, user.password_hash);
    if (!ok) {
      res.status(401).json({ 
        error: "كلمة المرور غير صحيحة", 
        code: "invalid_password" 
      });
      return;
    }

    const isSuspended = toBool(user.is_suspended);
    const isActive = toBool(user.active);
    if (!isActive || isSuspended) {
      res.status(403).json({ 
        success: false,
        accountSuspended: true,
        error: "هذا الحساب معطل أو موقوف إدارياً. يرجى مراجعة إدارة النظام", 
        message: "هذا الحساب معطل أو موقوف إدارياً. يرجى مراجعة إدارة النظام", 
        code: "account_suspended" 
      });
      return;
    }

    if (user.group_id) {
      try {
        const grp = db.prepare("SELECT * FROM user_groups WHERE id=?").get(user.group_id) as any;
        if (grp && grp.is_suspended) {
          res.status(403).json({ 
            success: false,
            groupSuspended: true,
            error: `مجموعة المستخدمين (${grp.name_ar}) المرتبط بها هذا الحساب موقوفة حالياً. السبب: ${grp.suspended_reason || "إيقاف إداري"}`,
            message: `مجموعة المستخدمين (${grp.name_ar}) المرتبط بها هذا الحساب موقوفة حالياً. السبب: ${grp.suspended_reason || "إيقاف إداري"}`,
            code: "group_suspended"
          });
          return;
        }
      } catch {}
    }

    const isDevUser = user.role === "developer" || user.username?.toLowerCase() === "developer";
    if (!isDevUser) {
      const licenseStatus = checkLicenseStatus();
      if (licenseStatus.blocked) {
        const code = licenseStatus.code || "license_blocked";
        let alertTitle = "تنبيه ترخيص استخدام النظام";
        let alertType = "expired";
        if (code === "license_expired") {
          alertTitle = "تنبيه: انتهاء فترة ترخيص استخدام النظام";
          alertType = "expired";
        } else if (code === "license_suspended" || code === "no_active_license") {
          alertTitle = "تنبيه: ترخيص استخدام النظام متوقف أو ملغي";
          alertType = "expired";
        } else if (code === "device_unauthorized" || code === "device_blocked" || code === "no_authorized_devices") {
          alertTitle = "تحذير: هذا الجهاز غير مرخص لاستخدام النظام";
          alertType = "unauthorized";
        } else if (code === "version_upgrade_required") {
          alertTitle = "تنبيه: يلزم ترخيص الإصدار الجديد للنظام";
          alertType = "version_upgrade";
        }

        const alertMessage = licenseStatus.reason || "تم انتهاء فترة صلاحية ترخيص استخدام النظام أو أن هذا الجهاز غير مرخص للاستخدام. يرجى التواصل مع إدارة ومطور النظام لتفعيل وترخيص الاستخدام.";

        res.status(403).json({
          success: false,
          licenseBlocked: true,
          isLicenseAlert: true,
          code,
          modalType: alertType,
          title: alertTitle,
          message: alertMessage,
          error: alertMessage,
          deviceId: licenseStatus.deviceId,
          clientName: licenseStatus.clientName,
          expiresAt: licenseStatus.expiresAt,
          licenseType: licenseStatus.licenseType,
          targetVersion: licenseStatus.targetVersion,
          currentVersion: licenseStatus.currentVersion
        });
        return;
      }
    }

    const token = createSession(user.id);
    const deviceName = req.body.device_name || os.hostname() || (req.headers["user-agent"] ? req.headers["user-agent"].split(" ")[0] : "DESKTOP-CLIENT");
    const branchId = user.branch_id || user.default_branch_id || 1;
    const userLang = user.language || "عربي";
    try {
      db.prepare(`
        INSERT INTO erp_sessions (user_id, username, device_name, login_time, status, branch_id, language, created_by, created_at)
        VALUES (?, ?, ?, datetime('now', 'localtime'), 'نشط', ?, ?, ?, datetime('now', 'localtime'))
      `).run(user.id, user.name, deviceName, branchId, userLang, user.name);
    } catch (err) {
      console.error("Failed to log erp session:", err);
    }

    res.json({
      token,
      user: formatAuthUser(user),
    });
  } catch (err: any) {
    logger.error({ err, stack: err?.stack }, "Critical error during login");
    if (!res.headersSent) {
      res.status(500).json({ error: "خطأ داخلي أثناء تسجيل الدخول: " + (err?.message || "Internal error") });
    }
  }
});

router.get("/auth/me", (req, res) => {
  const user = getAuthUser(req);
  if (!user) { res.status(401).json({ error: "غير مصرح" }); return; }

  const isDev = user.username?.toLowerCase() === "developer" || user.role === "developer";
  if (!isDev) {
    const licenseStatus = checkLicenseStatus();
    if (licenseStatus.blocked) {
      res.status(403).json({
        licenseBlocked: true,
        isLicenseAlert: true,
        error: licenseStatus.reason || "تم انتهاء فترة ترخيص استخدام النظام أو الجهاز غير مرخص. يرجى التواصل مع المطور لتمديد الترخيص.",
        code: licenseStatus.code || "license_blocked",
        message: licenseStatus.reason || "تم انتهاء فترة ترخيص استخدام النظام أو الجهاز غير مرخص. يرجى التواصل مع المطور لتمديد الترخيص."
      });
      return;
    }
  }

  res.json(formatAuthUser(user));
});

router.post("/auth/logout", (req, res) => {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) {
    const token = auth.slice(7);
    const userId = getSessionUser(token);
    if (userId) {
      const user = db.prepare("SELECT name FROM users WHERE id=?").get(userId) as any;
      if (user) {
        try {
          db.prepare(`
            UPDATE erp_sessions 
            SET status = 'خروج', logout_time = datetime('now', 'localtime') 
            WHERE username = ? AND status = 'نشط'
          `).run(user.name);
        } catch (err) {
          console.error("Failed to log erp session logout:", err);
        }
      }
    }
    deleteSession(token);
  }
  res.json({ ok: true });
});

router.post("/auth/change-password", (req, res) => {
  logger.info({ body: { ...req.body, oldPassword: "***", currentPassword: "***", newPassword: "***" } }, "Password change request received");
  try {
    const { username, oldPassword, currentPassword, newPassword } = req.body;
    const passwordToCheck = currentPassword || oldPassword;
    
    if (!passwordToCheck || !newPassword) {
      return res.status(400).json({ error: "الرجاء إدخال كلمة المرور الحالية وكلمة المرور الجديدة" });
    }

    if (String(newPassword).trim().length < 3) {
      return res.status(400).json({ error: "كلمة المرور الجديدة يجب أن تكون 3 أحرف على الأقل" });
    }

    let fullUser: any = null;

    // Prioritize username specified in request body (especially from /login interface)
    if (username && String(username).trim().length > 0) {
      const cleanUsername = String(username).trim();
      fullUser = db.prepare("SELECT * FROM users WHERE LOWER(TRIM(username))=LOWER(TRIM(?))").get(cleanUsername) as any;
      if (!fullUser) {
        return res.status(404).json({ error: `اسم المستخدم (${cleanUsername}) غير موجود بالنظام` });
      }
    } else {
      // Fallback to active logged-in session user if username not provided
      const user = getAuthUser(req);
      if (user?.id) {
        fullUser = db.prepare("SELECT * FROM users WHERE id=?").get(user.id) as any;
      }
    }

    if (!fullUser) {
      return res.status(401).json({ error: "يرجى تحديد اسم المستخدم أو تسجيل الدخول أولاً" });
    }

    if (!fullUser.active) {
      return res.status(403).json({ error: "هذا الحساب معطل حالياً. يرجى التواصل مع مسؤول النظام." });
    }

    const ok = verifyPassword(String(passwordToCheck), fullUser.password_hash);
    if (!ok) {
      return res.status(400).json({ error: "كلمة المرور الحالية غير صحيحة" });
    }

    const newHash = hashPassword(String(newPassword).trim());
    db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(newHash, fullUser.id);

    logger.info({ userId: fullUser.id, username: fullUser.username }, "Password changed successfully");
    res.json({ ok: true, message: "تم تغيير كلمة السر بنجاح. يمكنك الآن تسجيل الدخول بها." });
  } catch (error: any) {
    logger.error({ err: error, stack: error.stack }, "Critical error during password change");
    if (!res.headersSent) {
      res.status(500).json({ error: "حدث خطأ داخلي أثناء تغيير كلمة السر: " + error.message });
    }
  }
});

router.post("/auth/verify-supervisor", (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "يرجى إدخال اسم المستخدم وكلمة المرور للمدير / المشرف" });
    }
    const user = db.prepare("SELECT * FROM users WHERE (username=? OR name=?) AND active=1").get(username, username) as any;
    const supervisorRoles = ["admin", "developer", "accountant", "general_manager", "مدير", "مدير عام", "مدير عام النظام", "مدير عام الشركة"];
    if (!user || (!supervisorRoles.includes(String(user.role || "").trim()) && !toBool(user.is_system_admin) && user.username !== "admin" && user.username !== "developer")) {
      return res.status(403).json({ error: "المستخدم ليس لديه صلاحية مدير أو مشرف لمنح الإذن" });
    }
    const ok = verifyPassword(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: "كلمة المرور غير صحيحة" });
    }
    res.json({ ok: true, id: user.id, name: user.name, role: user.role });
  } catch (error: any) {
    res.status(500).json({ error: "حدث خطأ أثناء التحقق من الصلاحية: " + error.message });
  }
});

export default router;
