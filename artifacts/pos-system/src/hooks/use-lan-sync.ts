import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth-provider";
import {
  getOrCreateClientDeviceId,
  getClientDeviceName,
  setClientDeviceName,
  getStoredServerUrl,
  getStoredPairingToken,
  setStoredPairingToken,
  setExplicitClientMode,
  isExplicitClientMode,
  syncWithElectronLanConfig,
} from "@/lib/lan-client";

export type LanConnectionState =
  | "connected"
  | "connecting"
  | "server_offline"
  | "network_unavailable"
  | "authentication_required"
  | "device_not_approved"
  | "device_revoked"
  | "rejected"
  | "connection_lost";

export interface LanServerInfo {
  serverName: string;
  serverMode?: string;
  primaryIp: string;
  staticIpHint?: string;
  port: number;
  serverUrl: string;
  hostname: string;
  uptimeSeconds: number;
  startTime?: string;
  systemVersion: string;
  autoStartWindows?: boolean;
  requireRegisteredClients?: boolean;
  allowStandaloneOffline?: boolean;
  kotShowPrices?: boolean;
  heartbeatTimeoutSec?: number;
  heartbeatIntervalSec?: number;
  database: {
    type: string;
    status: string;
    sizeMb: number;
    integrityCheck?: string;
  };
  stats: {
    totalDevices: number;
    approvedDevices: number;
    onlineDevices: number;
    pendingDevices: number;
  };
  printEngine?: {
    totalPrinters: number;
    onlinePrinters: number;
    pendingJobs: number;
    waitingJobs: number;
    failedJobs: number;
    unconfiguredDepartments: number;
  };
}

export interface JoinRequestNotification {
  deviceId: string;
  deviceName: string;
  ipAddress: string;
  osType?: string;
  clientVersion?: string;
  requestedAt: string;
  message?: string;
}

export interface PrintAlertNotification {
  id: string;
  type: "missing_dept_printer" | "failover" | "failed" | "restarted";
  title: string;
  message: string;
  createdAt: string;
}

interface LanSyncContextValue {
  connectionState: LanConnectionState;
  serverInfo: LanServerInfo | null;
  lastConnectedAt: Date | null;
  deviceId: string;
  deviceName: string;
  serverUrl: string;
  isMainServer: boolean;
  reconnectedNotice: boolean;
  pendingJoinRequest: JoinRequestNotification | null;
  lastPrintAlert: PrintAlertNotification | null;
  clearPendingJoinRequest: () => void;
  clearPrintAlert: () => void;
  recheckConnection: () => Promise<void>;
  submitJoinRequest: () => Promise<any>;
  redeemPairingCode: (pairingCode: string, customName?: string) => Promise<any>;
}

const LanSyncContext = createContext<LanSyncContextValue | null>(null);

export function LanSyncProvider({ children }: { children: React.ReactNode }) {
  const value = useLanSyncInternal();
  return React.createElement(LanSyncContext.Provider, { value }, children);
}

export function useLanSync(): LanSyncContextValue {
  const ctx = useContext(LanSyncContext);
  if (!ctx) {
    throw new Error("useLanSync must be used within LanSyncProvider");
  }
  return ctx;
}

function useLanSyncInternal(): LanSyncContextValue {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [connectionState, setConnectionState] = useState<LanConnectionState>("connecting");
  const [serverInfo, setServerInfo] = useState<LanServerInfo | null>(null);
  const [lastConnectedAt, setLastConnectedAt] = useState<Date | null>(() => {
    if (typeof window === "undefined") return null;
    const saved = localStorage.getItem("omni_last_connected_at");
    return saved ? new Date(saved) : null;
  });
  const [pendingJoinRequest, setPendingJoinRequest] = useState<JoinRequestNotification | null>(null);
  const [lastPrintAlert, setLastPrintAlert] = useState<PrintAlertNotification | null>(null);
  const [isMainServer, setIsMainServer] = useState<boolean>(() => !isExplicitClientMode());
  const [reconnectedNotice, setReconnectedNotice] = useState(false);

  const [deviceId, setDeviceId] = useState(() => getOrCreateClientDeviceId());
  const [deviceName, setDeviceNameState] = useState(() => getClientDeviceName());
  const [serverUrl, setServerUrlState] = useState(() => getStoredServerUrl());
  const [heartbeatIntervalMs, setHeartbeatIntervalMs] = useState<number>(15000);

  const sseRef = useRef<EventSource | null>(null);
  const heartbeatTimerRef = useRef<any>(null);
  const reconnectTimerRef = useRef<any>(null);
  const prevStateRef = useRef<LanConnectionState>("connecting");
  const failCountRef = useRef<number>(0);

  // Sync Electron config once on mount
  useEffect(() => {
    syncWithElectronLanConfig().then((cfg) => {
      if (cfg) {
        if (cfg.deviceId) setDeviceId(cfg.deviceId);
        if (cfg.deviceName) setDeviceNameState(cfg.deviceName);
        if (cfg.serverUrl) setServerUrlState(cfg.serverUrl);
        if (cfg.isClient !== undefined) setIsMainServer(!cfg.isClient);
      }
    });
  }, []);

  const markConnected = useCallback(() => {
    const now = new Date();
    setLastConnectedAt(now);
    failCountRef.current = 0;
    if (typeof window !== "undefined") {
      localStorage.setItem("omni_last_connected_at", now.toISOString());
    }
    if (
      prevStateRef.current === "server_offline" ||
      prevStateRef.current === "connection_lost"
    ) {
      setReconnectedNotice(true);
      setTimeout(() => setReconnectedNotice(false), 6000);
    }
    prevStateRef.current = "connected";
    setConnectionState("connected");
  }, []);

  const setOfflineOrLost = useCallback((next: LanConnectionState) => {
    if (!isExplicitClientMode()) {
      prevStateRef.current = "connected";
      setConnectionState("connected");
      return;
    }
    prevStateRef.current = next;
    setConnectionState(next);
  }, []);

  const redeemPairingCode = useCallback(
    async (pairingCode: string, customName?: string) => {
      const targetUrl = getStoredServerUrl();
      const dId = getOrCreateClientDeviceId();
      const dName = (customName && customName.trim()) || getClientDeviceName();
      if (customName && customName.trim()) {
        setClientDeviceName(customName.trim());
        setDeviceNameState(customName.trim());
      }
      try {
        const res = await fetch(`${targetUrl}/api/lan/pair`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pairingCode: pairingCode.trim().toUpperCase(),
            deviceId: dId,
            deviceName: dName,
            osType: navigator.userAgent.includes("Windows") ? "Windows" : navigator.platform || "Desktop",
            clientVersion: "2.0.0",
          }),
        });
        const data = await res.json();
        if (res.ok && (data.success || data.ok)) {
          setExplicitClientMode(true);
          setIsMainServer(false);
          if (data.pairingToken) {
            setStoredPairingToken(data.pairingToken);
          }
          const resolvedName = data.deviceName || data.device?.device_name;
          if (resolvedName) {
            setClientDeviceName(resolvedName);
            setDeviceNameState(resolvedName);
          }
          markConnected();
          return { success: true, ...data };
        }
        return { success: false, message: data.error || data.message || "رمز الربط غير صالح أو منتهي الصلاحية" };
      } catch {
        setOfflineOrLost("server_offline");
        return {
          success: false,
          message: "تعذر الاتصال بالجهاز الرئيسي. يرجى التأكد من تشغيل الجهاز الرئيسي واتصاله بالشبكة المحلية، ثم إعادة المحاولة.",
        };
      }
    },
    [markConnected, setOfflineOrLost]
  );

  // Check server health & registration state
  const checkConnection = useCallback(async () => {
    const activeUrl = getStoredServerUrl();
    const activeDeviceId = getOrCreateClientDeviceId();
    const activeDeviceName = getClientDeviceName();
    setServerUrlState(activeUrl);
    setDeviceId(activeDeviceId);
    setDeviceNameState(activeDeviceName);

    const isClientEnv = isExplicitClientMode();
    setIsMainServer(!isClientEnv);

    if (!isClientEnv) {
      markConnected();
      return;
    }

    try {
      // If URL had an automatic pairingCode, redeem it automatically
      const pendingCode = typeof window !== "undefined" ? sessionStorage.getItem("omni_pending_pairing_code") : null;
      if (pendingCode) {
        sessionStorage.removeItem("omni_pending_pairing_code");
        const pairRes = await redeemPairingCode(pendingCode, activeDeviceName);
        if (pairRes.success) return;
      }

      // Verify device status on Master Server
      const checkRes = await fetch(
        `${activeUrl}/api/lan/check-request/${encodeURIComponent(activeDeviceId)}`
      ).catch(() => null);

      if (!checkRes) {
        setOfflineOrLost("connection_lost");
        return;
      }

      if (checkRes.ok) {
        const checkData = await checkRes.json();
        if (checkData.status === "approved" && checkData.isEnabled !== false) {
          if (checkData.pairingToken) {
            setStoredPairingToken(checkData.pairingToken);
          }
          markConnected();
        } else if (checkData.status === "pending") {
          prevStateRef.current = "device_not_approved";
          setConnectionState("device_not_approved");
        } else if (checkData.status === "rejected") {
          prevStateRef.current = "rejected";
          setConnectionState("rejected");
        } else {
          // blocked or disabled
          prevStateRef.current = "device_revoked";
          setConnectionState("device_revoked");
        }
      } else if (checkRes.status === 404) {
        prevStateRef.current = "device_not_approved";
        setConnectionState("device_not_approved");
      } else {
        setOfflineOrLost("server_offline");
      }
    } catch {
      setOfflineOrLost("server_offline");
    }
  }, [connectionState, lastConnectedAt, markConnected, redeemPairingCode, setOfflineOrLost]);

  const submitJoinRequest = useCallback(async () => {
    const activeUrl = getStoredServerUrl();
    const activeDeviceId = getOrCreateClientDeviceId();
    const activeDeviceName = getClientDeviceName();
    try {
      setConnectionState("connecting");
      const res = await fetch(`${activeUrl}/api/lan/join-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: activeDeviceId,
          deviceName: activeDeviceName,
          osType: navigator.userAgent.includes("Windows") ? "Windows" : navigator.platform || "Desktop",
          clientVersion: "2.0.0",
        }),
      });

      const data = await res.json();
      if (res.ok) {
        if (data.status === "approved") {
          if (data.pairingToken) setStoredPairingToken(data.pairingToken);
          markConnected();
        } else {
          setConnectionState("device_not_approved");
        }
        return { success: true, ...data };
      } else {
        if (data.status === "rejected") setConnectionState("rejected");
        else if (data.status === "blocked" || data.status === "disabled") setConnectionState("device_revoked");
        return { success: false, ...data };
      }
    } catch (err: any) {
      setOfflineOrLost("server_offline");
      return { success: false, message: err.message };
    }
  }, [markConnected, setOfflineOrLost]);

  // Send periodic heartbeat
  const sendHeartbeat = useCallback(async () => {
    const activeUrl = getStoredServerUrl();
    const activeDeviceId = getOrCreateClientDeviceId();
    const isClientEnv = isExplicitClientMode();
    const token = getStoredPairingToken();

    // Only send client heartbeat or health check if Master is up
    try {
      if (!isClientEnv) {
        markConnected();
        return;
      }

      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${activeUrl}/api/lan/heartbeat`, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: activeDeviceId,
          pairingToken: token,
          currentUserId: user?.id,
          currentUsername: user?.name || user?.username,
          appVersion: "2.0.0",
          appStatus: "active",
        }),
      });
      clearTimeout(t);

      if (res.ok) {
        markConnected();
      } else if (res.status === 403 || res.status === 404) {
        const body = await res.json().catch(() => ({}));
        if (body.code === "device_blocked" || body.code === "device_disabled" || body.code === "device_revoked") {
          prevStateRef.current = "device_revoked";
          setConnectionState("device_revoked");
        } else if (body.code === "device_rejected") {
          prevStateRef.current = "rejected";
          setConnectionState("rejected");
        } else {
          prevStateRef.current = "device_not_approved";
          setConnectionState("device_not_approved");
        }
      }
    } catch {
      failCountRef.current += 1;
      if (isClientEnv && (failCountRef.current >= 1 || connectionState === "connected")) {
        setOfflineOrLost("connection_lost");
      }
    }
  }, [connectionState, markConnected, setOfflineOrLost, user]);

  // Initial connection check + heartbeat timer
  useEffect(() => {
    checkConnection();
  }, [checkConnection]);

  useEffect(() => {
    if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
    heartbeatTimerRef.current = setInterval(() => {
      sendHeartbeat();
    }, heartbeatIntervalMs);

    return () => {
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
    };
  }, [heartbeatIntervalMs, sendHeartbeat]);

  // Fast 5-second auto-reconnect recovery poll when offline or connection lost
  useEffect(() => {
    if (reconnectTimerRef.current) clearInterval(reconnectTimerRef.current);
    if (
      connectionState === "server_offline" ||
      connectionState === "connection_lost" ||
      connectionState === "device_not_approved"
    ) {
      reconnectTimerRef.current = setInterval(() => {
        checkConnection();
      }, 5000);
    }
    return () => {
      if (reconnectTimerRef.current) clearInterval(reconnectTimerRef.current);
    };
  }, [connectionState, checkConnection]);

  // Real-time SSE channel
  useEffect(() => {
    const activeUrl = getStoredServerUrl();
    const token =
      typeof window !== "undefined"
        ? sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token")
        : "";
    const isClientEnv = isExplicitClientMode();
    const sseUrl = `${activeUrl}/api/lan/events?deviceId=${encodeURIComponent(
      isClientEnv ? deviceId : "MASTER-SERVER"
    )}&token=${encodeURIComponent(token || "")}`;

    try {
      const es = new EventSource(sseUrl);
      sseRef.current = es;

      es.addEventListener("new_device_request", (e) => {
        try {
          const data = JSON.parse(e.data);
          setPendingJoinRequest(data);
        } catch {}
      });

      es.addEventListener("device_approved", (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.deviceId === deviceId) {
            if (data.pairingToken) setStoredPairingToken(data.pairingToken);
            markConnected();
          }
          queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
        } catch {}
      });

      es.addEventListener("device_revoked", (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.deviceId === deviceId && isClientEnv) {
            setStoredPairingToken(null);
            prevStateRef.current = "device_revoked";
            setConnectionState("device_revoked");
          }
          queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
        } catch {}
      });

      es.addEventListener("device_updated", () => {
        queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
      });

      es.addEventListener("server_restarting", () => {
        if (isClientEnv) {
          setOfflineOrLost("connection_lost");
        }
        setLastPrintAlert({
          id: `srv_${Date.now()}`,
          type: "restarted",
          title: "إعادة تشغيل خدمة الخادم",
          message: "جاري إعادة تشغيل خدمة الجهاز الرئيسي، سيتم استعادة الاتصال تلقائياً.",
          createdAt: new Date().toISOString(),
        });
      });

      es.addEventListener("order_created", () => {
        queryClient.invalidateQueries({ queryKey: ["orders"] });
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        queryClient.invalidateQueries({ queryKey: ["reports"] });
      });

      es.addEventListener("stock_updated", () => {
        queryClient.invalidateQueries({ queryKey: ["products"] });
        queryClient.invalidateQueries({ queryKey: ["inventory"] });
      });

      es.addEventListener("customer_updated", () => {
        queryClient.invalidateQueries({ queryKey: ["customers"] });
      });

      es.addEventListener("print_job_updated", () => {
        queryClient.invalidateQueries({ queryKey: ["central-print-queue"] });
        queryClient.invalidateQueries({ queryKey: ["central-printers-overview"] });
        queryClient.invalidateQueries({ queryKey: ["printLogs"] });
      });

      es.addEventListener("printer_status_changed", () => {
        queryClient.invalidateQueries({ queryKey: ["central-printers-list"] });
        queryClient.invalidateQueries({ queryKey: ["central-printers-overview"] });
      });

      es.addEventListener("printer_failover", (e) => {
        try {
          const d = JSON.parse(e.data);
          setLastPrintAlert({
            id: `fo_${Date.now()}`,
            type: "failover",
            title: "تحويل تلقائي لطابعة احتياطية",
            message: `تم تحويل طباعة الفاتورة #${d.invoiceNumber} (${d.departmentName || ""}) إلى الطابعة البديلة (${d.toPrinterName}).`,
            createdAt: new Date().toISOString(),
          });
        } catch {}
      });

      es.addEventListener("missing_dept_printer_alert", (e) => {
        try {
          const d = JSON.parse(e.data);
          setLastPrintAlert({
            id: `miss_${Date.now()}`,
            type: "missing_dept_printer",
            title: "تنبيه: قسم بدون طابعة مخصصة",
            message: `القسم "${d.departmentName}" في الطلب #${d.invoiceNumber} ليس له طابعة مرتبطة. تم حفظ الطلب في قائمة انتظار الطباعة.`,
            createdAt: new Date().toISOString(),
          });
          queryClient.invalidateQueries({ queryKey: ["central-print-queue"] });
          queryClient.invalidateQueries({ queryKey: ["central-printers-overview"] });
        } catch {}
      });
    } catch {}

    return () => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };
  }, [deviceId, markConnected, queryClient, serverUrl, setOfflineOrLost]);

  return {
    connectionState,
    serverInfo,
    lastConnectedAt,
    deviceId,
    deviceName,
    serverUrl,
    isMainServer,
    reconnectedNotice,
    pendingJoinRequest,
    lastPrintAlert,
    clearPendingJoinRequest: () => setPendingJoinRequest(null),
    clearPrintAlert: () => setLastPrintAlert(null),
    recheckConnection: checkConnection,
    submitJoinRequest,
    redeemPairingCode,
  };
}
