import { db } from "./sqlite";
import { recordAuditLog } from "../routes/audit";

export const ADMIN_ROLES = new Set([
  "admin",
  "developer",
  "general_manager",
  "restaurant_manager",
  "branch_manager",
  "cashier_supervisor",
  "مدير",
  "مدير عام",
  "مدير عام النظام",
  "مدير عام الشركة",
  "مدير المطعم",
  "مدير الفرع",
  "مشرف كاشير",
]);

export function hasCentralPrivilege(
  user: any,
  extras: string[] = []
): boolean {
  if (!user) return false;
  if (user.is_system_admin === 1 || user.is_system_admin === true) return true;
  if (user.username === "admin" || user.username === "developer") return true;
  const role = String(user.role || "").trim().toLowerCase();
  if (ADMIN_ROLES.has(role) || ADMIN_ROLES.has(String(user.role || "").trim())) {
    return true;
  }
  const extraSet = new Set(extras.map((e) => e.toLowerCase()));
  if (extraSet.has(role)) return true;
  return false;
}

export function getLanConfigMap(): Record<string, string> {
  const map: Record<string, string> = {};
  try {
    const rows = db.prepare("SELECT key, value FROM lan_server_config").all() as {
      key: string;
      value: string;
    }[];
    for (const r of rows) {
      map[r.key] = r.value;
    }
  } catch {}
  return map;
}

export function getLanConfigNumber(key: string, fallback: number): number {
  const map = getLanConfigMap();
  const v = Number(map[key]);
  return !isNaN(v) && v > 0 ? v : fallback;
}

export function getClientIp(req: any): string {
  const forwarded = req.headers?.["x-forwarded-for"];
  const raw =
    (typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : null) ||
    req.socket?.remoteAddress ||
    req.ip ||
    "127.0.0.1";
  return String(raw).replace("::ffff:", "");
}

export function isLoopbackIp(ip: string): boolean {
  return (
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip === "localhost" ||
    ip === "::ffff:127.0.0.1"
  );
}

export interface ClientGateResult {
  allowed: boolean;
  status?: number;
  code?: string;
  error?: string;
  device?: any;
}

/**
 * Verifies whether a LAN Client request is authorized to transact against Master.
 * - Localhost Master requests (when not explicitly marked X-Device-Mode: client) are allowed.
 * - Client Mode requests OR remote requests when `require_registered_clients = 1` must present an approved, enabled device_id.
 */
export function verifyClientDeviceGate(req: any): ClientGateResult {
  const deviceMode = String(req.headers?.["x-device-mode"] || "").trim().toLowerCase();
  const headerDeviceId = String(req.headers?.["x-device-id"] || "").trim().toUpperCase();
  const pairingToken = String(req.headers?.["x-pairing-token"] || "").trim();
  const clientIp = getClientIp(req);
  const cfg = getLanConfigMap();
  const requireRegistered = cfg["require_registered_clients"] !== "0";

  const isExplicitClient = deviceMode === "client" || (Boolean(headerDeviceId) && headerDeviceId !== "MASTER-SERVER");
  const isRemoteNonLocal = !isLoopbackIp(clientIp);

  if (!isExplicitClient && (!requireRegistered || !isRemoteNonLocal)) {
    return { allowed: true };
  }

  // Developer bypass allowed on login only if specifically requested via explicit check outside,
  // but for POS/order operations any client terminal must be registered and enabled.
  if (!headerDeviceId) {
    if (!requireRegistered) {
      return { allowed: true };
    }
    return {
      allowed: false,
      status: 403,
      code: "device_not_registered",
      error: "هذا الجهاز غير مسجل في الجهاز الرئيسي. يرجى ربط الجهاز باستخدام رمز الربط أولاً.",
    };
  }

  const dev = db
    .prepare("SELECT * FROM lan_devices WHERE device_id = ?")
    .get(headerDeviceId) as any;

  if (!dev) {
    return {
      allowed: false,
      status: 403,
      code: "device_not_registered",
      error: `الجهاز (${headerDeviceId}) غير مسجل في الجهاز الرئيسي أو تم إلغاء ربطه.`,
    };
  }

  if (dev.status === "blocked" || dev.status === "disabled") {
    return {
      allowed: false,
      status: 403,
      code: "device_disabled",
      error: "تم إيقاف أو تعطيل هذا الجهاز من قِبل مدير النظام على الجهاز الرئيسي.",
    };
  }

  if (dev.status === "rejected") {
    return {
      allowed: false,
      status: 403,
      code: "device_rejected",
      error: "تم رفض انضمام هذا الجهاز من الجهاز الرئيسي.",
    };
  }

  if (dev.status !== "approved") {
    return {
      allowed: false,
      status: 403,
      code: "device_not_approved",
      error: "الجهاز بانتظار الاعتماد من الجهاز الرئيسي.",
    };
  }

  if (pairingToken && dev.pairing_token && dev.pairing_token !== pairingToken) {
    return {
      allowed: false,
      status: 401,
      code: "invalid_pairing_token",
      error: "رمز ربط الجهاز غير صالح أو انتهت صلاحيته. يرجى إعادة ربط الجهاز.",
    };
  }

  // Refresh device last_seen passively on authorized transactions
  try {
    db.prepare(
      "UPDATE lan_devices SET last_seen_at = datetime('now', 'localtime'), is_online = 1, app_status = 'running', ip_address = COALESCE(?, ip_address) WHERE id = ?"
    ).run(clientIp, dev.id);
  } catch {}

  return { allowed: true, device: dev };
}

export function logServerLifecycle(
  eventType: "start" | "stop" | "restart" | "config_change" | "heartbeat_sweep",
  details: string,
  actorName = "SYSTEM",
  port?: number,
  hostIp?: string
) {
  try {
    const cfg = getLanConfigMap();
    db.prepare(`
      INSERT INTO server_lifecycle_logs (event_type, mode, port, host_ip, details, actor_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      eventType,
      cfg["server_mode"] || "central_server",
      port ?? Number(process.env.PORT || cfg["internal_port"] || 3000),
      hostIp || null,
      details,
      actorName
    );
  } catch {}
}

export function auditCentralAction(
  req: any,
  user: any,
  action: string,
  actionType: "create" | "update" | "delete" | "approve" | "print" | "reissue" | "void",
  entityType: string,
  entityId: number | null,
  details: string,
  oldData?: any,
  newData?: any
) {
  recordAuditLog({
    userId: user?.id ?? null,
    userName: user?.name || user?.username || "النظام",
    action,
    actionType,
    entityType,
    entityId,
    deviceName: String(req?.headers?.["x-device-id"] || "MASTER-SERVER"),
    ipAddress: req ? getClientIp(req) : "127.0.0.1",
    oldData,
    newData,
    details,
  });
}
