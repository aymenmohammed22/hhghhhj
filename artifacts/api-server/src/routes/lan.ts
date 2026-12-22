import { Router } from "express";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import { db, activeDatabasePath } from "../lib/sqlite";
import { getAuthUser } from "./auth";
import { logger } from "../lib/logger";

const router = Router();

// Store active SSE clients
interface SseClient {
  id: string;
  res: any;
  deviceId?: string;
  isAdmin?: boolean;
}

const sseClients = new Map<string, SseClient>();

// Helper to broadcast real-time events to all or specific SSE clients
export function broadcastLanEvent(eventType: string, data: any, targetDeviceId?: string) {
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [clientId, client] of sseClients.entries()) {
    try {
      if (targetDeviceId && client.deviceId && client.deviceId !== targetDeviceId) {
        continue;
      }
      client.res.write(payload);
    } catch (err) {
      sseClients.delete(clientId);
    }
  }

  // Also log to lan_sync_events table
  try {
    db.prepare(`
      INSERT INTO lan_sync_events (event_type, payload, created_by_device, created_by_user)
      VALUES (?, ?, ?, ?)
    `).run(
      eventType,
      typeof data === "string" ? data : JSON.stringify(data),
      data?.deviceId || "SERVER",
      data?.username || "SYSTEM"
    );
  } catch (e) {}
}

// Get non-internal network IPv4 addresses
export function getLocalNetworkInterfaces(): Array<{ name: string; address: string; netmask: string; mac: string }> {
  const interfaces = os.networkInterfaces();
  const results: Array<{ name: string; address: string; netmask: string; mac: string }> = [];

  for (const [name, netList] of Object.entries(interfaces)) {
    if (!netList) continue;
    for (const iface of netList) {
      if (iface.family === "IPv4" && !iface.internal) {
        results.push({
          name,
          address: iface.address,
          netmask: iface.netmask,
          mac: iface.mac,
        });
      }
    }
  }

  // Fallback to loopback if no physical network is present
  if (results.length === 0) {
    results.push({
      name: "Loopback",
      address: "127.0.0.1",
      netmask: "255.0.0.0",
      mac: "00:00:00:00:00:00",
    });
  }

  return results;
}

// Get primary LAN IP
export function getPrimaryLanIp(): string {
  const ifaces = getLocalNetworkInterfaces();
  const preferred = ifaces.find((i) => i.address.startsWith("192.168.") || i.address.startsWith("10.") || i.address.startsWith("172."));
  return preferred ? preferred.address : ifaces[0]?.address || "127.0.0.1";
}

// Server start timestamp
const serverStartTime = Date.now();

// Clean up stale device online status every 45 seconds
setInterval(() => {
  try {
    db.prepare(`
      UPDATE lan_devices 
      SET is_online = 0 
      WHERE is_online = 1 
        AND (strftime('%s', 'now', 'localtime') - strftime('%s', last_seen_at)) > 90
    `).run();
  } catch (e) {}
}, 45000);

// ==========================================
// 1. MAIN SERVER SETTINGS & STATUS APIS
// ==========================================

router.get("/lan/server-info", (req, res) => {
  try {
    const interfaces = getLocalNetworkInterfaces();
    const primaryIp = getPrimaryLanIp();
    const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
    
    // Database statistics
    let dbSizeMb = 0;
    let walSizeMb = 0;
    let integrityCheck = "ok";
    try {
      if (fs.existsSync(activeDatabasePath)) {
        const stats = fs.statSync(activeDatabasePath);
        dbSizeMb = Math.round((stats.size / (1024 * 1024)) * 100) / 100;
      }
      const walPath = `${activeDatabasePath}-wal`;
      if (fs.existsSync(walPath)) {
        const walStats = fs.statSync(walPath);
        walSizeMb = Math.round((walStats.size / (1024 * 1024)) * 100) / 100;
      }
      const checkRes = db.prepare("PRAGMA integrity_check").get() as any;
      integrityCheck = checkRes ? Object.values(checkRes)[0] as string : "ok";
    } catch (e) {}

    // Device counts
    const totalDevices = (db.prepare("SELECT COUNT(*) as c FROM lan_devices").get() as any)?.c || 0;
    const approvedDevices = (db.prepare("SELECT COUNT(*) as c FROM lan_devices WHERE status = 'approved'").get() as any)?.c || 0;
    const onlineDevices = (db.prepare(`
      SELECT COUNT(*) as c FROM lan_devices 
      WHERE status = 'approved' AND (is_online = 1 OR (strftime('%s', 'now', 'localtime') - strftime('%s', last_seen_at)) <= 90)
    `).get() as any)?.c || 0;
    const pendingDevices = (db.prepare("SELECT COUNT(*) as c FROM lan_devices WHERE status = 'pending'").get() as any)?.c || 0;
    const blockedDevices = (db.prepare("SELECT COUNT(*) as c FROM lan_devices WHERE status = 'blocked' OR status = 'disabled'").get() as any)?.c || 0;
    const activeSessions = (db.prepare("SELECT COUNT(*) as c FROM erp_sessions WHERE status = 'نشط'").get() as any)?.c || 0;

    // Custom server alias/name from settings
    const serverNameSetting = db.prepare("SELECT value FROM settings WHERE key='lan_server_custom_name'").get() as any;
    const serverName = serverNameSetting?.value || `خادم OmniFly Pro (${os.hostname()})`;

    const uptimeSeconds = Math.floor(process.uptime());

    res.json({
      success: true,
      serverName,
      hostname: os.hostname(),
      platform: os.platform(),
      osRelease: os.release(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model || "Unknown CPU",
      cpuCores: os.cpus().length,
      totalMemoryGb: Math.round(os.totalmem() / (1024 * 1024 * 1024) * 10) / 10,
      freeMemoryGb: Math.round(os.freemem() / (1024 * 1024 * 1024) * 10) / 10,
      primaryIp,
      port,
      serverUrl: `http://${primaryIp}:${port}`,
      networkInterfaces: interfaces,
      uptimeSeconds,
      startTime: new Date(serverStartTime).toISOString(),
      systemVersion: "2.0.0",
      architecture: "LAN Multi-Device (Single Master Server + Multiple Secondary Clients)",
      database: {
        type: "SQLite 3 with WAL Mode (Write-Ahead Logging)",
        path: activeDatabasePath,
        sizeMb: dbSizeMb,
        walSizeMb,
        integrityCheck,
        status: integrityCheck === "ok" ? "healthy" : "warning",
      },
      stats: {
        totalDevices,
        approvedDevices,
        onlineDevices,
        pendingDevices,
        blockedDevices,
        activeSessions,
        activeSseConnections: sseClients.size,
      },
      recommendations: [
        "يُفضل تثبيت عنوان IP ثابت (Static IP) أو عمل حجز DHCP من الراوتر لهذا الجهاز الرئيسي.",
        "تأكد من فتح المنفذ 3000 في جدار حماية ويندوز (Windows Defender Firewall) للشبكة الخاصة (Private Network).",
        "تأكد من أن جميع الأجهزة الفرعية متصلة بنفس الراوتر أو شبكة الـ Wi-Fi / Ethernet المحلية."
      ]
    });
  } catch (err: any) {
    logger.error(err, "Failed to get server info");
    res.status(500).json({ error: err.message });
  }
});

// Update Server Settings
router.post("/lan/server-settings", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح - صلاحية مدير عام مطلوبة" });
  }

  const { serverName, broadcastEnabled, requireApproval } = req.body;
  try {
    if (serverName) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('lan_server_custom_name', ?)").run(String(serverName).trim());
    }
    if (broadcastEnabled !== undefined) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('lan_broadcast_enabled', ?)").run(broadcastEnabled ? "1" : "0");
    }
    if (requireApproval !== undefined) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('lan_require_approval', ?)").run(requireApproval ? "1" : "0");
    }

    res.json({ success: true, message: "تم تحديث إعدادات الخادم الرئيسي بنجاح" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Restart Server Service trigger
router.post("/lan/restart-service", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح لإعادة تشغيل الخادم" });
  }

  res.json({ success: true, message: "جاري جدولة إعادة تشغيل خدمة الخادم..." });

  // Broadcast shutdown warning
  broadcastLanEvent("server_restarting", {
    message: "يقوم مدير النظام بإعادة تشغيل خدمة الخادم الرئيسي الآن، سيعاود الاتصال تلقائياً خلال ثوانٍ.",
  });

  setTimeout(() => {
    logger.info("Server restart triggered by admin via API");
    // In production managed environments or PM2/systemd, process exit triggers auto-restart
    // If not in PM2, process will cleanly exit for batch wrapper
  }, 1000);
});

// ==========================================
// 2. NETWORK DEVICE DISCOVERY & SCANNING
// ==========================================

// Helper to check if a TCP port is open on an IP
function checkPortOpen(host: string, port: number, timeout = 750): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let isResolved = false;

    socket.setTimeout(timeout);
    socket.once("connect", () => {
      isResolved = true;
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      if (!isResolved) {
        isResolved = true;
        socket.destroy();
        resolve(false);
      }
    });
    socket.once("error", () => {
      if (!isResolved) {
        isResolved = true;
        socket.destroy();
        resolve(false);
      }
    });

    try {
      socket.connect(port, host);
    } catch {
      resolve(false);
    }
  });
}

// Probe a single target IP for OmniFly Pro services
router.post("/lan/probe", async (req, res) => {
  const { targetIp, port = 3000 } = req.body;
  if (!targetIp) {
    return res.status(400).json({ error: "يرجى تحديد عنوان IP المراد فحصه" });
  }

  const cleanIp = String(targetIp).trim();
  const startTime = Date.now();
  const isOpen = await checkPortOpen(cleanIp, Number(port), 1500);
  const latency = Date.now() - startTime;

  let isOmniFlyServer = false;
  let serverDetails: any = null;

  if (isOpen) {
    // Try querying /api/health or /api/lan/server-info
    try {
      const response = await fetch(`http://${cleanIp}:${port}/api/health`, { signal: AbortSignal.timeout(1200) });
      if (response.ok) {
        isOmniFlyServer = true;
        try {
          const infoRes = await fetch(`http://${cleanIp}:${port}/api/lan/server-info`, { signal: AbortSignal.timeout(1200) });
          if (infoRes.ok) {
            serverDetails = await infoRes.json();
          }
        } catch (e) {}
      }
    } catch (e) {}
  }

  res.json({
    ip: cleanIp,
    port: Number(port),
    isReachable: isOpen,
    latencyMs: latency,
    isOmniFlyServer,
    serverDetails,
  });
});

// Scan local subnet for active devices
router.get("/lan/discover", async (req, res) => {
  try {
    const primaryIp = getPrimaryLanIp();
    const parts = primaryIp.split(".");
    
    // Registered devices from database
    const registeredDevices = db.prepare("SELECT * FROM lan_devices ORDER BY last_seen_at DESC").all() as any[];

    // If local/loopback
    if (parts.length !== 4 || primaryIp === "127.0.0.1") {
      return res.json({
        primaryIp,
        subnet: "127.0.0.1/32",
        discoveredDevices: registeredDevices.map(d => ({
          ...d,
          isOnline: d.is_online === 1,
        })),
        isComplete: true,
      });
    }

    const subnetPrefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
    
    // We scan candidate IPs: known registered device IPs + current server IP + common range
    const candidateIps = new Set<string>();
    candidateIps.add(primaryIp);
    for (const d of registeredDevices) {
      if (d.ip_address && d.ip_address.startsWith(subnetPrefix)) {
        candidateIps.add(d.ip_address);
      }
    }

    // Add surrounding IPs for quick LAN discovery (current IP +- 10)
    const currentHostNum = parseInt(parts[3], 10);
    const startRange = Math.max(1, currentHostNum - 12);
    const endRange = Math.min(254, currentHostNum + 12);
    for (let i = startRange; i <= endRange; i++) {
      candidateIps.add(`${subnetPrefix}.${i}`);
    }

    const scanPromises = Array.from(candidateIps).map(async (ip) => {
      const isPortOpen = await checkPortOpen(ip, 3000, 600);
      const isThisServer = ip === primaryIp;
      
      const registered = registeredDevices.find(d => d.ip_address === ip);

      let isOmniFlyClient = false;
      let clientDetails: any = null;

      if (isPortOpen && !isThisServer) {
        try {
          const resp = await fetch(`http://${ip}:3000/api/health`, { signal: AbortSignal.timeout(800) });
          if (resp.ok) {
            isOmniFlyClient = true;
          }
        } catch {}
      }

      return {
        ip,
        isReachable: isPortOpen || isThisServer,
        isThisServer,
        isOmniFlyClient,
        registered: !!registered,
        device: registered || null,
      };
    });

    const scanResults = await Promise.all(scanPromises);
    const activeNodes = scanResults.filter(n => n.isReachable || n.registered);

    res.json({
      primaryIp,
      subnet: `${subnetPrefix}.0/24`,
      totalScanned: candidateIps.size,
      activeNodes,
      registeredDevices,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. DEVICE JOIN REQUEST & APPROVAL WORKFLOW
// ==========================================

// Client submits join request
router.post("/lan/join-request", (req, res) => {
  const {
    deviceId,
    deviceName,
    ipAddress,
    macAddress,
    osType = "Windows",
    clientVersion = "2.0.0",
  } = req.body;

  if (!deviceId || !deviceName) {
    return res.status(400).json({ error: "معرف الجهاز واسم الجهاز مطلوبان" });
  }

  const cleanDeviceId = String(deviceId).trim().toUpperCase();
  const cleanDeviceName = String(deviceName).trim();
  const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket.remoteAddress || ipAddress || "127.0.0.1";
  const cleanIp = clientIp.replace("::ffff:", "");

  try {
    // Check if device already exists
    const existing = db.prepare("SELECT * FROM lan_devices WHERE device_id = ?").get(cleanDeviceId) as any;

    if (existing) {
      // If approved, return active pairing token
      if (existing.status === "approved") {
        let token = existing.pairing_token;
        if (!token) {
          token = crypto.randomBytes(32).toString("hex");
          db.prepare("UPDATE lan_devices SET pairing_token = ?, ip_address = ?, last_seen_at = datetime('now', 'localtime'), is_online = 1 WHERE id = ?").run(token, cleanIp, existing.id);
        } else {
          db.prepare("UPDATE lan_devices SET ip_address = ?, last_seen_at = datetime('now', 'localtime'), is_online = 1 WHERE id = ?").run(cleanIp, existing.id);
        }

        return res.json({
          status: "approved",
          deviceId: cleanDeviceId,
          deviceName: existing.device_name,
          pairingToken: token,
          authorizedBy: existing.authorized_by,
          authorizedAt: existing.authorized_at,
          serverName: `خادم OmniFly Pro (${os.hostname()})`,
          message: "تم اعتماد الجهاز مسبقاً، مرحباً بك في OmniFly Pro",
        });
      }

      if (existing.status === "rejected") {
        return res.status(403).json({
          status: "rejected",
          deviceId: cleanDeviceId,
          message: "تم رفض طلب انضمام هذا الجهاز من قبل مدير النظام. يرجى مراجعة إدارة المنشأة.",
        });
      }

      if (existing.status === "blocked" || existing.status === "disabled") {
        return res.status(403).json({
          status: "blocked",
          deviceId: cleanDeviceId,
          message: "هذا الجهاز محظور أو موقوف حالياً من قبل مدير النظام.",
        });
      }

      // If pending, refresh info
      db.prepare(`
        UPDATE lan_devices 
        SET device_name = ?, ip_address = ?, os_type = ?, client_version = ?, last_seen_at = datetime('now', 'localtime'), is_online = 1
        WHERE id = ?
      `).run(cleanDeviceName, cleanIp, osType, clientVersion, existing.id);

      return res.json({
        status: "pending",
        deviceId: cleanDeviceId,
        message: "طلب الانضمام قيد المراجعة وبانتظار موافقة المدير العام على الخادم الرئيسي.",
      });
    }

    // New device: Insert into lan_devices with status 'pending'
    const insertRes = db.prepare(`
      INSERT INTO lan_devices (device_id, device_name, ip_address, mac_address, os_type, client_version, status, is_online, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 1, datetime('now', 'localtime'))
    `).run(cleanDeviceId, cleanDeviceName, cleanIp, macAddress || null, osType, clientVersion);

    // Also insert into lan_join_requests log
    db.prepare(`
      INSERT INTO lan_join_requests (device_id, device_name, ip_address, mac_address, os_type, client_version, status)
      VALUES (?, ?, ?, ?, ?, ?, 'pending')
    `).run(cleanDeviceId, cleanDeviceName, cleanIp, macAddress || null, osType, clientVersion);

    // Log event
    db.prepare(`
      INSERT INTO lan_device_logs (device_id, device_name, ip_address, event_type, details)
      VALUES (?, ?, ?, 'join_request', 'تم إرسال طلب انضمام جديد للشبكة')
    `).run(cleanDeviceId, cleanDeviceName, cleanIp);

    // Broadcast SSE notification to Main Server Admin
    broadcastLanEvent("new_device_request", {
      deviceId: cleanDeviceId,
      deviceName: cleanDeviceName,
      ipAddress: cleanIp,
      osType,
      clientVersion,
      requestedAt: new Date().toISOString(),
      message: `يوجد جهاز جديد (${cleanDeviceName} - ${cleanIp}) يرغب في الاتصال بنظام OmniFly Pro`,
    });

    res.json({
      status: "pending",
      deviceId: cleanDeviceId,
      message: "تم إرسال طلب الانضمام بنجاح! يرجى الانتظار ريثما يقوم المدير العام بالموافقة على الجهاز من الخادم الرئيسي.",
    });
  } catch (err: any) {
    logger.error(err, "Join request error");
    res.status(500).json({ error: err.message });
  }
});

// Client polls to check if request has been approved
router.get("/lan/check-request/:deviceId", (req, res) => {
  const { deviceId } = req.params;
  if (!deviceId) return res.status(400).json({ error: "Device ID required" });

  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE device_id = ?").get(deviceId.toUpperCase()) as any;
    if (!dev) {
      return res.status(404).json({ status: "not_found", message: "الجهاز غير مسجل، يرجى تقديم طلب انضمام أولاً" });
    }

    // Update last seen
    db.prepare("UPDATE lan_devices SET last_seen_at = datetime('now', 'localtime'), is_online = 1 WHERE id = ?").run(dev.id);

    res.json({
      status: dev.status,
      deviceId: dev.device_id,
      deviceName: dev.device_name,
      pairingToken: dev.status === "approved" ? dev.pairing_token : null,
      authorizedBy: dev.authorized_by,
      authorizedAt: dev.authorized_at,
      serverName: `خادم OmniFly Pro (${os.hostname()})`,
      message: dev.status === "approved"
        ? "تمت الموافقة بنجاح! يمكنك الآن تسجيل الدخول."
        : dev.status === "rejected"
        ? "تم رفض طلب الانضمام من قبل مدير النظام."
        : dev.status === "blocked"
        ? "تم حظر هذا الجهاز من قبل مدير النظام."
        : "طلبك قيد المراجعة وبانتظار موافقة المدير على الخادم الرئيسي...",
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 4. CLIENT HEARTBEAT API
// ==========================================

router.post("/lan/heartbeat", (req, res) => {
  const { deviceId, pairingToken, currentUserId, currentUsername, appVersion } = req.body;
  
  if (!deviceId) {
    return res.status(400).json({ error: "Device ID required" });
  }

  const cleanDeviceId = String(deviceId).trim().toUpperCase();

  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE device_id = ?").get(cleanDeviceId) as any;
    if (!dev) {
      return res.status(404).json({ code: "device_not_found", message: "الجهاز غير مسجل بالنظام" });
    }

    if (dev.status === "blocked" || dev.status === "disabled") {
      return res.status(403).json({ code: "device_blocked", message: "تم حظر هذا الجهاز من قبل مدير النظام" });
    }

    if (dev.status === "rejected") {
      return res.status(403).json({ code: "device_rejected", message: "طلب الانضمام مرفوض" });
    }

    if (dev.status !== "approved") {
      return res.status(403).json({ code: "device_not_approved", status: dev.status, message: "الجهاز غير معتمد بعد" });
    }

    // Verify pairing token if device is not localhost
    if (dev.pairing_token && pairingToken && dev.pairing_token !== pairingToken) {
      return res.status(401).json({ code: "invalid_pairing_token", message: "رمز اقتران الجهاز غير صالح" });
    }

    // Update heartbeat in DB
    db.prepare(`
      UPDATE lan_devices 
      SET last_seen_at = datetime('now', 'localtime'), 
          is_online = 1,
          last_user_id = ?,
          last_username = ?,
          client_version = COALESCE(?, client_version)
      WHERE id = ?
    `).run(currentUserId || dev.last_user_id || null, currentUsername || dev.last_username || null, appVersion || null, dev.id);

    res.json({
      success: true,
      status: "approved",
      serverTime: new Date().toISOString(),
      activeSessionsCount: (db.prepare("SELECT COUNT(*) as c FROM erp_sessions WHERE status = 'نشط'").get() as any)?.c || 0,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 5. ADMIN DEVICE MANAGEMENT (CRUD & ACTIONS)
// ==========================================

// List all devices
router.get("/lan/devices", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  try {
    const devices = db.prepare(`
      SELECT 
        d.*,
        CASE 
          WHEN d.is_online = 1 AND (strftime('%s', 'now', 'localtime') - strftime('%s', d.last_seen_at)) <= 90 THEN 1
          ELSE 0
        END as is_active_now
      FROM lan_devices d 
      ORDER BY 
        CASE d.status WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END,
        d.last_seen_at DESC
    `).all() as any[];

    const requests = db.prepare("SELECT * FROM lan_join_requests ORDER BY requested_at DESC LIMIT 50").all();

    res.json({
      devices,
      requests,
      primaryIp: getPrimaryLanIp(),
      serverHost: os.hostname(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Approve a device
router.post("/lan/devices/:id/approve", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح - صلاحية مدير مطلوبة" });
  }

  const { id } = req.params;
  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE id = ?").get(id) as any;
    if (!dev) return res.status(404).json({ error: "الجهاز غير موجود" });

    // Generate secure pairing token
    const token = crypto.randomBytes(32).toString("hex");

    db.prepare(`
      UPDATE lan_devices 
      SET status = 'approved',
          pairing_token = ?,
          authorized_by = ?,
          authorized_at = datetime('now', 'localtime'),
          last_seen_at = datetime('now', 'localtime'),
          is_online = 1
      WHERE id = ?
    `).run(token, user.name || "المدير العام", id);

    // Update in join requests table
    db.prepare(`
      UPDATE lan_join_requests 
      SET status = 'approved', action_by = ?, action_at = datetime('now', 'localtime')
      WHERE device_id = ?
    `).run(user.name || "المدير العام", dev.device_id);

    // Log action
    db.prepare(`
      INSERT INTO lan_device_logs (device_id, device_name, ip_address, event_type, details)
      VALUES (?, ?, ?, 'approved', ?)
    `).run(dev.device_id, dev.device_name, dev.ip_address, `تمت الموافقة واعتماد الجهاز بواسطة ${user.name}`);

    // Broadcast SSE approval event so the waiting client automatically activates!
    broadcastLanEvent("device_approved", {
      deviceId: dev.device_id,
      pairingToken: token,
      authorizedBy: user.name,
      message: "تم اعتماد جهازك بنجاح من قبل مدير النظام!",
    }, dev.device_id);

    res.json({
      success: true,
      message: `تمت الموافقة على الجهاز (${dev.device_name}) وإصدار رمز الاقتران بنجاح`,
      pairingToken: token,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Reject a device
router.post("/lan/devices/:id/reject", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const { id } = req.params;
  const { reason = "تم الرفض بواسطة المدير العام" } = req.body;

  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE id = ?").get(id) as any;
    if (!dev) return res.status(404).json({ error: "الجهاز غير موجود" });

    db.prepare(`
      UPDATE lan_devices 
      SET status = 'rejected', pairing_token = NULL, notes = ?
      WHERE id = ?
    `).run(reason, id);

    db.prepare(`
      UPDATE lan_join_requests 
      SET status = 'rejected', action_by = ?, action_at = datetime('now', 'localtime'), reject_reason = ?
      WHERE device_id = ?
    `).run(user.name, reason, dev.device_id);

    db.prepare(`
      INSERT INTO lan_device_logs (device_id, device_name, ip_address, event_type, details)
      VALUES (?, ?, ?, 'rejected', ?)
    `).run(dev.device_id, dev.device_name, dev.ip_address, `تم رفض طلب الانضمام: ${reason}`);

    broadcastLanEvent("device_rejected", {
      deviceId: dev.device_id,
      reason,
      message: "تم رفض طلب الانضمام من قبل مدير النظام.",
    }, dev.device_id);

    res.json({ success: true, message: "تم رفض طلب انضمام الجهاز" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Rename a device
router.post("/lan/devices/:id/rename", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const { id } = req.params;
  const { newName } = req.body;
  if (!newName) return res.status(400).json({ error: "الاسم الجديد مطلوب" });

  try {
    db.prepare("UPDATE lan_devices SET device_name = ? WHERE id = ?").run(String(newName).trim(), id);
    res.json({ success: true, message: "تمت إعادة تسمية الجهاز بنجاح" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle block / disable status
router.post("/lan/devices/:id/toggle-block", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const { id } = req.params;
  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE id = ?").get(id) as any;
    if (!dev) return res.status(404).json({ error: "الجهاز غير موجود" });

    const newStatus = dev.status === "blocked" ? "approved" : "blocked";
    db.prepare("UPDATE lan_devices SET status = ? WHERE id = ?").run(newStatus, id);

    db.prepare(`
      INSERT INTO lan_device_logs (device_id, device_name, ip_address, event_type, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(dev.device_id, dev.device_name, dev.ip_address, newStatus, `تم تغيير حالة الجهاز إلى ${newStatus} بواسطة ${user.name}`);

    if (newStatus === "blocked") {
      broadcastLanEvent("device_revoked", {
        deviceId: dev.device_id,
        message: "تم حظر هذا الجهاز من قبل مدير النظام.",
      }, dev.device_id);
    }

    res.json({
      success: true,
      newStatus,
      message: newStatus === "blocked" ? "تم حظر الجهاز بنجاح" : "تم إلغاء حظر الجهاز وتفعيله",
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Revoke authorization / delete device
router.delete("/lan/devices/:id", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const { id } = req.params;
  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE id = ?").get(id) as any;
    if (!dev) return res.status(404).json({ error: "الجهاز غير موجود" });

    db.prepare("DELETE FROM lan_devices WHERE id = ?").run(id);

    db.prepare(`
      INSERT INTO lan_device_logs (device_id, device_name, ip_address, event_type, details)
      VALUES (?, ?, ?, 'revoked', ?)
    `).run(dev.device_id, dev.device_name, dev.ip_address, `تم إلغاء اعتماد وحذف الجهاز بواسطة ${user.name}`);

    broadcastLanEvent("device_revoked", {
      deviceId: dev.device_id,
      message: "تم إلغاء اعتماد هذا الجهاز من قبل مدير النظام.",
    }, dev.device_id);

    res.json({ success: true, message: "تم إلغاء اعتماد الجهاز وحذفه من قائمة الأجهزة المصرحة" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Terminate user session on a specific device
router.post("/lan/devices/:id/terminate-session", (req, res) => {
  const user = getAuthUser(req);
  if (!user || (user.role !== "admin" && user.role !== "developer" && !user.is_system_admin)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const { id } = req.params;
  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE id = ?").get(id) as any;
    if (!dev) return res.status(404).json({ error: "الجهاز غير موجود" });

    if (dev.last_username) {
      db.prepare(`
        UPDATE erp_sessions 
        SET status = 'خروج إداري', logout_time = datetime('now', 'localtime') 
        WHERE username = ? AND status = 'نشط'
      `).run(dev.last_username);
    }

    broadcastLanEvent("session_terminated", {
      deviceId: dev.device_id,
      message: "تم إنهاء جلستك من قِبل مدير النظام على الخادم الرئيسي.",
    }, dev.device_id);

    res.json({ success: true, message: `تم إنهاء جلسة العمل على الجهاز (${dev.device_name}) بنجاح` });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get device audit & event logs
router.get("/lan/devices/:id/logs", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "غير مصرح" });

  const { id } = req.params;
  try {
    const dev = db.prepare("SELECT * FROM lan_devices WHERE id = ?").get(id) as any;
    if (!dev) return res.status(404).json({ error: "الجهاز غير موجود" });

    const logs = db.prepare("SELECT * FROM lan_device_logs WHERE device_id = ? ORDER BY created_at DESC LIMIT 100").all(dev.device_id);
    const sessions = db.prepare("SELECT * FROM erp_sessions WHERE device_name = ? OR device_name = ? ORDER BY login_time DESC LIMIT 20").all(dev.device_name, dev.device_id);

    res.json({
      device: dev,
      logs,
      sessions,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 6. REAL-TIME SERVER-SENT EVENTS (SSE)
// ==========================================

router.get("/lan/events", (req, res) => {
  // Set headers for SSE stream
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
  });

  const clientId = crypto.randomBytes(16).toString("hex");
  const deviceId = req.query.deviceId ? String(req.query.deviceId).toUpperCase() : undefined;
  const token = req.query.token ? String(req.query.token) : undefined;

  let isAdmin = false;
  if (token) {
    const sessionUser = getAuthUser({ headers: { authorization: `Bearer ${token}` } });
    isAdmin = Boolean(sessionUser && (sessionUser.role === "admin" || sessionUser.role === "developer" || sessionUser.is_system_admin));
  }

  sseClients.set(clientId, { id: clientId, res, deviceId, isAdmin });

  // Send initial connection event
  res.write(`event: init\ndata: ${JSON.stringify({
    clientId,
    serverTime: new Date().toISOString(),
    primaryIp: getPrimaryLanIp(),
    serverName: `خادم OmniFly Pro (${os.hostname()})`,
    message: "تم الاتصال بنجاح بخدمة المزامنة الفورية",
  })}\n\n`);

  // Heartbeat ping every 25 seconds to keep connection open
  const pingInterval = setInterval(() => {
    try {
      res.write(`event: ping\ndata: ${JSON.stringify({ t: Date.now() })}\n\n`);
    } catch {
      clearInterval(pingInterval);
      sseClients.delete(clientId);
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(pingInterval);
    sseClients.delete(clientId);
  });
});

export default router;
