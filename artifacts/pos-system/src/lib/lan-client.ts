/**
 * OmniFly Pro - LAN Client & Terminal Identity Manager
 * Handles persistent device ID, pairing token, server URL discovery, and Electron sync.
 */

export interface LanDeviceInfo {
  deviceId: string;
  deviceName: string;
  osType: string;
  clientVersion: string;
  serverUrl: string;
  pairingToken: string | null;
  status: "pending" | "approved" | "rejected" | "blocked" | "offline" | "connecting";
  isClientMode: boolean;
}

let _urlBootstrapped = false;

export function bootstrapClientParamsFromUrl() {
  if (_urlBootstrapped || typeof window === "undefined") return;
  _urlBootstrapped = true;
  try {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    if (mode === "client") {
      localStorage.setItem("omni_mode", "client");
    } else if (mode === "server" || mode === "master") {
      localStorage.setItem("omni_mode", "server");
    }

    const serverUrl = params.get("serverUrl") || params.get("masterUrl");
    if (serverUrl && serverUrl.trim()) {
      setStoredServerUrl(serverUrl.trim());
    }

    const deviceName = params.get("deviceName");
    if (deviceName && deviceName.trim()) {
      setClientDeviceName(deviceName.trim());
    }

    const pairingToken = params.get("pairingToken");
    if (pairingToken && pairingToken.trim()) {
      setStoredPairingToken(pairingToken.trim());
    }

    const pendingCode = params.get("pairingCode");
    if (pendingCode && pendingCode.trim()) {
      sessionStorage.setItem("omni_pending_pairing_code", pendingCode.trim());
    }
  } catch {}
}

export async function syncWithElectronLanConfig(): Promise<{
  isClient?: boolean;
  serverUrl?: string;
  deviceId?: string;
  deviceName?: string;
  pairingToken?: string;
} | null> {
  if (typeof window === "undefined") return null;
  const electron = (window as any).electronAPI;
  if (!electron || typeof electron.getLanConfig !== "function") return null;

  try {
    const cfg = await electron.getLanConfig();
    if (!cfg) return null;
    if (cfg.isClient) {
      localStorage.setItem("omni_mode", "client");
    }
    if (cfg.serverUrl) {
      localStorage.setItem("omni_lan_server_url", String(cfg.serverUrl).replace(/\/+$/, ""));
    }
    if (cfg.deviceId) {
      localStorage.setItem("omni_lan_device_id", String(cfg.deviceId));
    }
    if (cfg.deviceName) {
      localStorage.setItem("omni_lan_device_name", String(cfg.deviceName));
    }
    if (cfg.pairingToken) {
      localStorage.setItem("omni_lan_pairing_token", String(cfg.pairingToken));
    }
    return cfg;
  } catch {
    return null;
  }
}

export function getOrCreateClientDeviceId(): string {
  if (typeof window === "undefined") return "CLI-NODE-0001";
  bootstrapClientParamsFromUrl();

  let id = localStorage.getItem("omni_lan_device_id");
  if (!id) {
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const rand2 = Math.random().toString(36).substring(2, 6).toUpperCase();
    const platform = navigator.userAgent.includes("Windows")
      ? "WIN"
      : navigator.userAgent.includes("Mac")
      ? "MAC"
      : navigator.userAgent.includes("Linux")
      ? "LNX"
      : "DEV";
    id = `CLI-${platform}-${rand}-${rand2}`;
    localStorage.setItem("omni_lan_device_id", id);
  }
  return id;
}

export function setClientDeviceId(deviceId: string) {
  if (typeof window !== "undefined" && deviceId.trim()) {
    localStorage.setItem("omni_lan_device_id", deviceId.trim());
  }
}

export function getClientDeviceName(): string {
  if (typeof window === "undefined") return "جهاز فرعي";
  bootstrapClientParamsFromUrl();
  let name = localStorage.getItem("omni_lan_device_name");
  if (!name) {
    const isWin = navigator.userAgent.includes("Windows");
    name = isWin
      ? `جهاز ويندوز (${getOrCreateClientDeviceId().slice(-4)})`
      : `جهاز عميل (${getOrCreateClientDeviceId().slice(-4)})`;
    localStorage.setItem("omni_lan_device_name", name);
  }
  return name;
}

export function setClientDeviceName(name: string) {
  if (typeof window !== "undefined" && name.trim()) {
    localStorage.setItem("omni_lan_device_name", name.trim());
  }
}

export function getStoredServerUrl(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:3000";
  bootstrapClientParamsFromUrl();
  const stored = localStorage.getItem("omni_lan_server_url");
  if (stored && stored.trim()) return stored.trim();
  return window.location.origin;
}

export function setStoredServerUrl(url: string) {
  if (typeof window !== "undefined") {
    let clean = url.trim();
    if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
      clean = `http://${clean}`;
    }
    clean = clean.replace(/\/+$/, "");
    localStorage.setItem("omni_lan_server_url", clean);
    const electron = (window as any).electronAPI;
    if (electron && typeof electron.setLanConfig === "function") {
      electron.setLanConfig({ serverUrl: clean }).catch(() => {});
    }
  }
}

export function getStoredPairingToken(): string | null {
  if (typeof window === "undefined") return null;
  bootstrapClientParamsFromUrl();
  return localStorage.getItem("omni_lan_pairing_token");
}

export function setStoredPairingToken(token: string | null) {
  if (typeof window !== "undefined") {
    if (token) localStorage.setItem("omni_lan_pairing_token", token);
    else localStorage.removeItem("omni_lan_pairing_token");
    const electron = (window as any).electronAPI;
    if (electron && typeof electron.setLanConfig === "function") {
      electron.setLanConfig({ pairingToken: token || "" }).catch(() => {});
    }
  }
}

export function isExplicitClientMode(): boolean {
  if (typeof window === "undefined") return false;
  bootstrapClientParamsFromUrl();
  if (localStorage.getItem("omni_mode") === "client") return true;
  if (window.location.search.includes("mode=client")) return true;
  const host = window.location.hostname;
  if (
    host &&
    host !== "localhost" &&
    host !== "127.0.0.1" &&
    host !== "0.0.0.0" &&
    localStorage.getItem("omni_mode") !== "server"
  ) {
    // Accessing over LAN IP defaults to client mode unless explicitly master
    return true;
  }
  return false;
}

export function setExplicitClientMode(isClient: boolean) {
  if (typeof window !== "undefined") {
    localStorage.setItem("omni_mode", isClient ? "client" : "server");
  }
}

export function getClientRuntimeHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const isClient = isExplicitClientMode();
  const headers: Record<string, string> = {
    "X-Device-Id": isClient ? getOrCreateClientDeviceId() : "MASTER-SERVER",
    "X-Device-Mode": isClient ? "client" : "master",
  };
  const pairingToken = getStoredPairingToken();
  if (isClient && pairingToken) {
    headers["X-Pairing-Token"] = pairingToken;
  }
  return headers;
}
