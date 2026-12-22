import net from "node:net";
import os, { platform, tmpdir } from "node:os";
import crypto, { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { writeFileSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import { db } from "../lib/sqlite";
import { broadcastLanEvent } from "../lib/lan-events";
import { logger } from "../lib/logger";

const ORDER_TYPE_LABELS: Record<string, string> = {
  "dine-in": "محلي",
  takeaway: "سفري",
  delivery: "توصيل",
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "نقداً",
  card: "بطاقة / شبكة",
  split: "دفع مختلط",
  mixed: "دفع مختلط",
  credit: "آجل",
  bank: "تحويل بنكي",
};

export interface NetworkPrinterRecord {
  id: number;
  printer_code: string;
  printer_name: string;
  ip_or_path: string;
  port: number;
  connection_type: "network_tcp" | "usb_host" | "windows_shared" | "system";
  protocol: "escpos_tcp" | "windows_spooler" | "electron_silent" | "cups_lp";
  driver: string;
  paper_size: string;
  printer_width: number;
  department_id: number | null;
  floor_location: string | null;
  role: string;
  status: "online" | "offline" | "error" | "disabled";
  is_active: number;
  is_default: number;
  fallback_printer_id: number | null;
  last_successful_print: string | null;
  last_error: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export function getPrimaryLanIpLocal(): string {
  const interfaces = os.networkInterfaces();
  const candidates: string[] = [];
  for (const netList of Object.values(interfaces)) {
    if (!netList) continue;
    for (const iface of netList) {
      if (iface.family === "IPv4" && !iface.internal) {
        candidates.push(iface.address);
      }
    }
  }
  const preferred = candidates.find(
    (ip) => ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172.")
  );
  return preferred || candidates[0] || "127.0.0.1";
}

function getPrinterSettingsRow() {
  const row = db.prepare("SELECT * FROM printer_settings WHERE id = 1").get() as any;
  return {
    paperWidth: row?.paper_width ?? 80,
    leftMargin: row?.left_margin ?? 1,
    rightMargin: row?.right_margin ?? 1,
    topMargin: row?.top_margin ?? 1,
    bottomMargin: row?.bottom_margin ?? 1,
    fontSize: row?.font_size ?? 11,
    lineSpacing: row?.line_spacing ?? 2,
    charactersPerLine: row?.characters_per_line ?? 48,
    mainPrinterName: row?.main_printer_name ?? null,
  };
}

function getGeneralSettingsMap() {
  const rows = db.prepare("SELECT key, value FROM settings").all() as {
    key: string;
    value: string;
  }[];
  const map: Record<string, any> = {};
  for (const r of rows) {
    if (r.value === "true") map[r.key] = true;
    else if (r.value === "false") map[r.key] = false;
    else if (r.value === "null" || r.value === "") map[r.key] = null;
    else if (!isNaN(Number(r.value)) && r.value !== "") map[r.key] = Number(r.value);
    else map[r.key] = r.value;
  }
  let kotShowPrices = false;
  try {
    const cfgRow = db
      .prepare("SELECT value FROM lan_server_config WHERE key='kot_show_prices'")
      .get() as any;
    if (cfgRow?.value === "1" || cfgRow?.value === "true") kotShowPrices = true;
  } catch {}
  return {
    businessName: map["businessName"] ?? "OmniFly Pro",
    address: map["address"] ?? null,
    phone: map["phone"] ?? null,
    taxRate: map["taxRate"] ?? 15,
    currency: map["currency"] ?? "ريال",
    receiptMessage: map["receiptMessage"] ?? "شكراً لزيارتكم",
    masterCopiesCount: Math.max(1, Number(map["masterCopiesCount"] ?? 1)),
    kotShowPrices,
  };
}

function parseDateSafe(dStr?: string | null): Date {
  if (!dStr) return new Date();
  const norm = String(dStr).trim().replace(" ", "T");
  const d = new Date(norm);
  return isNaN(d.getTime()) ? new Date() : d;
}

export function formatReceiptHeaderLine(char: string, width: number): string {
  return char.repeat(Math.max(16, Math.min(width, 64)));
}

/**
 * Generates formatted Customer Receipt text (ALWAYS shows prices, totals, taxes, payment details).
 */
export function buildCustomerReceiptPayload(
  order: any,
  items: any[],
  sourceDeviceName?: string | null
): { text: string; structured: any } {
  const gs = getGeneralSettingsMap();
  const ps = getPrinterSettingsRow();
  const w = Math.max(32, Math.min(Number(ps.charactersPerLine || 42), 56));
  const center = (s: string) => {
    const str = String(s || "");
    if (str.length >= w) return str;
    return " ".repeat(Math.floor((w - str.length) / 2)) + str;
  };
  const invNum = String(order.invoice_number || order.invoiceNumber || order.id);
  const dailyNum = Number(order.daily_order_number || order.dailyOrderNumber || order.id);
  const dt = parseDateSafe(order.created_at || order.createdAt);
  const dateStr = `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}/${dt.getFullYear()} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;

  const lines: string[] = [];
  lines.push(center(gs.businessName));
  if (gs.address) lines.push(center(gs.address));
  lines.push(formatReceiptHeaderLine("=", w));
  lines.push(center("فاتورة الزبون / Customer Receipt"));
  lines.push(center(`فاتورة #${invNum} | طلب يومي #${dailyNum}`));
  lines.push(formatReceiptHeaderLine("-", w));
  lines.push(`التاريخ: ${dateStr}`);
  lines.push(`نوع الطلب: ${ORDER_TYPE_LABELS[order.order_type || order.orderType || "dine-in"] || "محلي"}`);
  if (order.table_number || order.tableNumber) {
    lines.push(`الطاولة: ${order.table_number || order.tableNumber}`);
  }
  lines.push(`الكاشير: ${order.user_name || order.userName || "كاشير"}`);
  if (sourceDeviceName) lines.push(`الجهاز: ${sourceDeviceName}`);
  if (order.customer_name || order.customerName) {
    lines.push(`العميل: ${order.customer_name || order.customerName}`);
  }
  lines.push(formatReceiptHeaderLine("-", w));
  lines.push("الصنف | الكمية | السعر | الإجمالي");
  lines.push(formatReceiptHeaderLine("-", w));

  for (const item of items) {
    const name = item.product_name || item.productName || "صنف";
    const qty = Number(item.quantity || 1);
    const unitPrice = Number(item.unit_price ?? item.unitPrice ?? 0);
    const lineTotal = Number(item.total ?? qty * unitPrice);
    lines.push(`${name}  x${qty}  (${unitPrice.toFixed(2)}) = ${lineTotal.toFixed(2)}`);
  }

  lines.push(formatReceiptHeaderLine("-", w));
  const subtotal = Number(order.subtotal ?? 0);
  const discount = Number(order.discount ?? 0);
  const tax = Number(order.tax ?? 0);
  const total = Number(order.total ?? 0);
  const pm = PAYMENT_METHOD_LABELS[order.payment_method || order.paymentMethod || "cash"] || "نقداً";

  lines.push(`المجموع الفرعي: ${subtotal.toFixed(2)} ${gs.currency}`);
  if (discount > 0) lines.push(`الخصم: -${discount.toFixed(2)} ${gs.currency}`);
  if (tax > 0) lines.push(`الضريبة: ${tax.toFixed(2)} ${gs.currency}`);
  lines.push(`الإجمالي النهائي: ${total.toFixed(2)} ${gs.currency}`);
  lines.push(`طريقة الدفع: ${pm}`);
  if (order.note) lines.push(`ملاحظات: ${order.note}`);
  lines.push(formatReceiptHeaderLine("=", w));
  if (gs.receiptMessage) lines.push(center(gs.receiptMessage));
  if (gs.phone) lines.push(center(gs.phone));
  lines.push("\n\n\n");

  return {
    text: lines.join("\n"),
    structured: {
      receiptType: "customer",
      businessName: gs.businessName,
      invoiceNumber: invNum,
      dailyOrderNumber: dailyNum,
      orderType: order.order_type || order.orderType || "dine-in",
      tableNumber: order.table_number || order.tableNumber || null,
      cashierName: order.user_name || order.userName || "كاشير",
      sourceDeviceName: sourceDeviceName || null,
      customerName: order.customer_name || order.customerName || null,
      createdAt: dt.toISOString(),
      showPrices: true,
      items: items.map((i) => ({
        name: i.product_name || i.productName,
        quantity: Number(i.quantity || 1),
        unitPrice: Number(i.unit_price ?? i.unitPrice ?? 0),
        total: Number(i.total ?? 0),
      })),
      subtotal,
      discount,
      tax,
      total,
      paymentMethod: order.payment_method || order.paymentMethod || "cash",
      currency: gs.currency,
      note: order.note || null,
    },
  };
}

/**
 * Generates formatted Kitchen / Department Ticket (KOT) text.
 * Hides prices by default unless explicitly enabled for that department or global KOT config.
 */
export function buildDepartmentKotPayload(
  order: any,
  deptName: string,
  items: any[],
  showPrices = false,
  sourceDeviceName?: string | null
): { text: string; structured: any } {
  const gs = getGeneralSettingsMap();
  const ps = getPrinterSettingsRow();
  const w = Math.max(28, Math.min(Number(ps.charactersPerLine || 38), 52));
  const center = (s: string) => {
    const str = String(s || "");
    if (str.length >= w) return str;
    return " ".repeat(Math.floor((w - str.length) / 2)) + str;
  };
  const invNum = String(order.invoice_number || order.invoiceNumber || order.id);
  const dailyNum = Number(order.daily_order_number || order.dailyOrderNumber || order.id);
  const dt = parseDateSafe(order.created_at || order.createdAt);
  const timeStr = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}:${String(dt.getSeconds()).padStart(2, "0")}`;

  const lines: string[] = [];
  lines.push(formatReceiptHeaderLine("=", w));
  lines.push(center(`تذكرة تحضير قسم: ${deptName}`));
  lines.push(center(`طلب يومي #${dailyNum}  |  فاتورة #${invNum}`));
  lines.push(formatReceiptHeaderLine("-", w));
  lines.push(`الوقت: ${timeStr}`);
  lines.push(`النوع: ${ORDER_TYPE_LABELS[order.order_type || order.orderType || "dine-in"] || "محلي"}`);
  if (order.table_number || order.tableNumber) {
    lines.push(`الطاولة: ${order.table_number || order.tableNumber}`);
  }
  lines.push(`الكاشير: ${order.user_name || order.userName || "كاشير"}`);
  if (sourceDeviceName) lines.push(`نقطة البيع: ${sourceDeviceName}`);
  lines.push(formatReceiptHeaderLine("=", w));

  for (const item of items) {
    const name = item.product_name || item.productName || "صنف";
    const qty = Number(item.quantity || 1);
    if (showPrices) {
      const price = Number(item.unit_price ?? item.unitPrice ?? 0);
      lines.push(`[ x${qty} ] ${name}  —  ${(price * qty).toFixed(2)} ${gs.currency}`);
    } else {
      lines.push(`[ x${qty} ] ${name}`);
    }
    if (item.note) {
      lines.push(`   * ملاحظة: ${item.note}`);
    }
  }

  lines.push(formatReceiptHeaderLine("-", w));
  if (order.note) {
    lines.push(`ملاحظات التحضير: ${order.note}`);
    lines.push(formatReceiptHeaderLine("-", w));
  }
  lines.push("\n\n\n");

  return {
    text: lines.join("\n"),
    structured: {
      receiptType: "kot",
      departmentName: deptName,
      invoiceNumber: invNum,
      dailyOrderNumber: dailyNum,
      orderType: order.order_type || order.orderType || "dine-in",
      tableNumber: order.table_number || order.tableNumber || null,
      cashierName: order.user_name || order.userName || "كاشير",
      sourceDeviceName: sourceDeviceName || null,
      createdAt: dt.toISOString(),
      showPrices: Boolean(showPrices),
      items: items.map((i) => ({
        name: i.product_name || i.productName,
        quantity: Number(i.quantity || 1),
        note: i.note || null,
        ...(showPrices
          ? {
              unitPrice: Number(i.unit_price ?? i.unitPrice ?? 0),
              total: Number(i.total ?? 0),
            }
          : {}),
      })),
      note: order.note || null,
      currency: gs.currency,
    },
  };
}

export function probeTcpPort(
  host: string,
  port: number,
  timeoutMs = 900
): Promise<{ reachable: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (reachable: boolean, error?: string) => {
      if (done) return;
      done = true;
      try {
        socket.destroy();
      } catch {}
      resolve({ reachable, latencyMs: Date.now() - start, error });
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false, "انتهت مهلة الاتصال بمنفذ الطابعة TCP"));
    socket.once("error", (err: any) => finish(false, err?.message || "تعذر الاتصال بالطابعة"));
    try {
      socket.connect(port, host);
    } catch (e: any) {
      finish(false, e?.message || "عنوان الطابعة غير صالح");
    }
  });
}

export async function probePrinterRecord(printer: NetworkPrinterRecord): Promise<{
  status: "online" | "offline" | "disabled";
  latencyMs: number;
  error?: string;
}> {
  if (!printer.is_active) {
    db.prepare("UPDATE network_printers SET status='disabled', updated_at=datetime('now','localtime') WHERE id=?").run(
      printer.id
    );
    return { status: "disabled", latencyMs: 0 };
  }

  if (printer.connection_type === "network_tcp" || printer.protocol === "escpos_tcp") {
    const parsed = parseHostPort(printer.ip_or_path, printer.port || 9100);
    const probe = await probeTcpPort(parsed.host, parsed.port, 1200);
    const newStatus = probe.reachable ? "online" : "offline";
    db.prepare(
      "UPDATE network_printers SET status=?, last_error=?, updated_at=datetime('now','localtime') WHERE id=?"
    ).run(newStatus, probe.reachable ? null : probe.error || "غير متصلة", printer.id);
    return { status: newStatus, latencyMs: probe.latencyMs, error: probe.error };
  }

  // System / Windows Shared / USB Host: check OS printer queue list if available
  const osPrinters = listOsPrintersDetailed();
  if (osPrinters.length > 0) {
    const found = osPrinters.find(
      (p) =>
        p.name.toLowerCase() === printer.ip_or_path.toLowerCase() ||
        p.name.toLowerCase() === printer.printer_name.toLowerCase()
    );
    const newStatus = found ? (found.status === "offline" ? "offline" : "online") : "offline";
    const errMsg = found
      ? newStatus === "offline"
        ? "الطابعة في وضع غير متصل في نظام التشغيل"
        : null
      : "لم يتم العثور على الطابعة في تعريفات النظام";
    db.prepare(
      "UPDATE network_printers SET status=?, last_error=?, updated_at=datetime('now','localtime') WHERE id=?"
    ).run(newStatus, errMsg, printer.id);
    return { status: newStatus, latencyMs: 5, error: errMsg || undefined };
  }

  // Fallback on headless Linux without CUPS
  return { status: printer.status === "offline" ? "offline" : "online", latencyMs: 1 };
}

function parseHostPort(ipOrPath: string, defaultPort = 9100): { host: string; port: number } {
  const trimmed = String(ipOrPath || "").trim();
  const m = trimmed.match(/^([^:\s]+):(\d+)$/);
  if (m) {
    return { host: m[1], port: Number(m[2]) || defaultPort };
  }
  return { host: trimmed, port: Number(defaultPort) || 9100 };
}

export interface DiscoveredPrinterInfo {
  name: string;
  ipOrPath: string;
  port: number;
  connectionType: "network_tcp" | "usb_host" | "windows_shared" | "system";
  protocol: "escpos_tcp" | "windows_spooler" | "cups_lp";
  driver: string;
  source: string;
  status: "online" | "offline" | "unknown";
  alreadyRegistered: boolean;
  registeredId?: number;
}

export function listOsPrintersDetailed(): Array<{
  name: string;
  portName: string;
  driver: string;
  shared: boolean;
  shareName?: string;
  type: "windows_shared" | "usb_host" | "network_tcp" | "system";
  status: "online" | "offline" | "unknown";
}> {
  const osType = platform();
  try {
    if (osType === "win32") {
      const cmd = `powershell -NoProfile -Command "Get-Printer | Select-Object Name,DriverName,PortName,Shared,ShareName,PrinterStatus | ConvertTo-Json -Compress"`;
      const out = execSync(cmd, { timeout: 6000, encoding: "utf8" }).trim();
      if (!out) return [];
      const parsed = JSON.parse(out);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list
        .filter((p) => p && p.Name)
        .map((p) => {
          const portName = String(p.PortName || "");
          const isTcp = /^\d{1,3}(\.\d{1,3}){3}/.test(portName) || portName.toLowerCase().includes("ip_");
          const isUsb = portName.toUpperCase().startsWith("USB");
          const isShared = Boolean(p.Shared) || String(p.Name).startsWith("\\\\");
          const pType: "windows_shared" | "usb_host" | "network_tcp" | "system" = isShared
            ? "windows_shared"
            : isTcp
            ? "network_tcp"
            : isUsb
            ? "usb_host"
            : "system";
          const stLower = String(p.PrinterStatus || "").toLowerCase();
          return {
            name: String(p.Name),
            portName,
            driver: String(p.DriverName || "Windows Printer Driver"),
            shared: Boolean(p.Shared),
            shareName: p.ShareName ? String(p.ShareName) : undefined,
            type: pType,
            status: stLower.includes("offline") || stLower === "7" ? "offline" : "online",
          };
        });
    } else {
      const out = execSync("lpstat -p 2>/dev/null || lpstat -a 2>/dev/null || echo ''", {
        timeout: 4000,
        encoding: "utf8",
        shell: "/bin/bash",
      });
      return out
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const m = line.match(/^(?:printer\s+)?(\S+)/i);
          const name = m ? m[1] : "";
          const offline = /disabled|offline/i.test(line);
          return {
            name,
            portName: "CUPS",
            driver: "CUPS/System",
            shared: false,
            type: "system" as const,
            status: offline ? ("offline" as const) : ("online" as const),
          };
        })
        .filter((x) => x.name && x.name !== "No" && x.name !== "lpstat:");
    }
  } catch {
    return [];
  }
}

export async function discoverAllPrinters(subnetOverride?: string): Promise<{
  osPlatform: string;
  primaryIp: string;
  discovered: DiscoveredPrinterInfo[];
}> {
  const existing = db.prepare("SELECT id, printer_name, ip_or_path FROM network_printers").all() as any[];
  const findExisting = (ipOrPath: string, name: string) =>
    existing.find(
      (e) =>
        String(e.ip_or_path).toLowerCase() === String(ipOrPath).toLowerCase() ||
        String(e.printer_name).toLowerCase() === String(name).toLowerCase()
    );

  const results: DiscoveredPrinterInfo[] = [];

  // 1. OS / Windows / CUPS installed printers
  const osPrinters = listOsPrintersDetailed();
  for (const p of osPrinters) {
    const matched = findExisting(p.name, p.name);
    results.push({
      name: p.name,
      ipOrPath: p.shared && p.shareName ? `\\\\${os.hostname()}\\${p.shareName}` : p.name,
      port: 9100,
      connectionType: p.type,
      protocol: platform() === "win32" ? "windows_spooler" : "cups_lp",
      driver: p.driver,
      source: platform() === "win32" ? "Windows Print Spooler" : "CUPS System Printers",
      status: p.status,
      alreadyRegistered: Boolean(matched),
      registeredId: matched?.id,
    });
  }

  // 2. TCP port 9100 LAN scan
  const primaryIp = getPrimaryLanIpLocal();
  const candidateIps = new Set<string>();
  const baseSubnet = subnetOverride
    ? subnetOverride.replace(/\.0\/\d+$/, "").replace(/\.\*$/, "")
    : primaryIp !== "127.0.0.1"
    ? primaryIp.split(".").slice(0, 3).join(".")
    : "";

  if (baseSubnet && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(baseSubnet)) {
    // Scan targeted range 1..254 in parallel chunks (fast 450ms timeout)
    for (let i = 1; i <= 254; i++) {
      candidateIps.add(`${baseSubnet}.${i}`);
    }
  }

  // Also check any already registered TCP printer IPs
  for (const e of existing) {
    const parsed = parseHostPort(e.ip_or_path);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.host)) {
      candidateIps.add(parsed.host);
    }
  }

  const ipsArr = Array.from(candidateIps);
  const chunkSize = 48;
  for (let i = 0; i < ipsArr.length; i += chunkSize) {
    const batch = ipsArr.slice(i, i + chunkSize);
    const probes = await Promise.all(
      batch.map(async (ip) => {
        const res = await probeTcpPort(ip, 9100, 450);
        return { ip, ...res };
      })
    );
    for (const p of probes) {
      if (p.reachable) {
        const matched = findExisting(p.ip, `Printer ${p.ip}`);
        results.push({
          name: matched?.printer_name || `Network Thermal Printer (${p.ip})`,
          ipOrPath: p.ip,
          port: 9100,
          connectionType: "network_tcp",
          protocol: "escpos_tcp",
          driver: "ESC/POS Raw TCP",
          source: `LAN Port 9100 (${p.latencyMs}ms)`,
          status: "online",
          alreadyRegistered: Boolean(matched),
          registeredId: matched?.id,
        });
      }
    }
  }

  return {
    osPlatform: platform(),
    primaryIp,
    discovered: results,
  };
}

function sendViaTcpSocket(
  host: string,
  port: number,
  content: string,
  copies: number
): Promise<{ deliveryConfirmation: "tcp_ack" }> {
  return new Promise((resolve, reject) => {
    let sent = 0;
    const escInit = "\x1B\x40"; // ESC @ Initialize
    const cutCommand = "\x1D\x56\x42\x00"; // GS V B 0 Partial cut
    const body = content.startsWith(escInit) ? content : escInit + content;
    const finalPayload = body.endsWith(cutCommand) ? body : body + "\n\n" + cutCommand;

    function nextCopy() {
      if (sent >= Math.max(1, copies)) {
        resolve({ deliveryConfirmation: "tcp_ack" });
        return;
      }
      const socket = new net.Socket();
      let settled = false;
      const fail = (err: any) => {
        if (settled) return;
        settled = true;
        try {
          socket.destroy();
        } catch {}
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      socket.setTimeout(5000);
      socket.once("timeout", () => fail(new Error(`انتهت مهلة الإرسال إلى طابعة الشبكة ${host}:${port}`)));
      socket.once("error", fail);
      socket.connect(port, host, () => {
        socket.write(Buffer.from(finalPayload, "utf8"), (writeErr) => {
          if (writeErr) {
            fail(writeErr);
            return;
          }
          socket.end();
        });
      });
      socket.once("close", (hadError) => {
        if (settled || hadError) return;
        settled = true;
        sent++;
        nextCopy();
      });
    }
    nextCopy();
  });
}

function sendViaOsSpooler(
  printerTarget: string,
  content: string,
  copies: number
): { deliveryConfirmation: "sent_to_spooler" } {
  const osType = platform();
  const tmpFile = join(tmpdir(), `omnifly-print-${randomBytes(6).toString("hex")}.txt`);
  try {
    writeFileSync(tmpFile, "\ufeff" + content, { encoding: "utf8" });
    const target = (printerTarget || "").trim();
    for (let i = 0; i < Math.max(1, copies); i++) {
      if (osType === "win32") {
        const escapedPath = tmpFile.replace(/'/g, "''");
        if (target) {
          const escapedPrinter = target.replace(/'/g, "''");
          execSync(
            `powershell -NoProfile -Command "$ErrorActionPreference = 'Stop'; Get-Content -LiteralPath '${escapedPath}' -Raw -Encoding utf8 | Out-Printer -Name '${escapedPrinter}'"`,
            { timeout: 10000 }
          );
        } else {
          execSync(
            `powershell -NoProfile -Command "$ErrorActionPreference = 'Stop'; Get-Content -LiteralPath '${escapedPath}' -Raw -Encoding utf8 | Out-Printer"`,
            { timeout: 10000 }
          );
        }
      } else {
        if (target) {
          execSync(`lp -d "${target.replace(/"/g, '\\"')}" "${tmpFile}"`, {
            timeout: 10000,
            shell: "/bin/bash",
          });
        } else {
          execSync(`lp "${tmpFile}"`, { timeout: 10000, shell: "/bin/bash" });
        }
      }
    }
    return { deliveryConfirmation: "sent_to_spooler" };
  } finally {
    try {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    } catch {}
  }
}

export async function executeRawPrintToPrinter(
  printer: NetworkPrinterRecord | null,
  fallbackTargetName: string,
  content: string,
  copies: number
): Promise<{
  protocol: string;
  deliveryConfirmation: "tcp_ack" | "sent_to_spooler";
}> {
  if (printer) {
    if (!printer.is_active || printer.status === "disabled") {
      throw new Error(`الطابعة (${printer.printer_name}) معطلة حالياً`);
    }
    if (printer.connection_type === "network_tcp" || printer.protocol === "escpos_tcp") {
      const { host, port } = parseHostPort(printer.ip_or_path, printer.port || 9100);
      const r = await sendViaTcpSocket(host, port, content, copies);
      return { protocol: "escpos_tcp", deliveryConfirmation: r.deliveryConfirmation };
    }
    const r = sendViaOsSpooler(printer.ip_or_path || printer.printer_name, content, copies);
    return {
      protocol: platform() === "win32" ? "windows_spooler" : "cups_lp",
      deliveryConfirmation: r.deliveryConfirmation,
    };
  }

  // Unregistered target fallback (legacy IP or OS printer name)
  const ipMatch = (fallbackTargetName || "").trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/);
  if (ipMatch) {
    const r = await sendViaTcpSocket(ipMatch[1], Number(ipMatch[2] || 9100), content, copies);
    return { protocol: "escpos_tcp", deliveryConfirmation: r.deliveryConfirmation };
  }
  const r = sendViaOsSpooler(fallbackTargetName || "", content, copies);
  return {
    protocol: platform() === "win32" ? "windows_spooler" : "cups_lp",
    deliveryConfirmation: r.deliveryConfirmation,
  };
}

function getPrinterByIdOrName(printerId?: number | null, printerName?: string | null): NetworkPrinterRecord | null {
  if (printerId) {
    const row = db.prepare("SELECT * FROM network_printers WHERE id = ?").get(printerId) as NetworkPrinterRecord | undefined;
    if (row) return row;
  }
  if (printerName && String(printerName).trim()) {
    const clean = String(printerName).trim();
    const row = db
      .prepare("SELECT * FROM network_printers WHERE printer_name = ? OR ip_or_path = ? OR printer_code = ? LIMIT 1")
      .get(clean, clean, clean) as NetworkPrinterRecord | undefined;
    if (row) return row;
  }
  return null;
}

export interface DispatchOrderOptions {
  sourceDeviceId?: string | null;
  sourceDeviceName?: string | null;
  issuingPrinterId?: number | null;
  issuingPrinterName?: string | null;
  userId?: number | null;
  userName?: string | null;
  skipCustomerReceipt?: boolean;
  reprintReason?: string | null;
}

export async function dispatchOrderToCentralQueue(
  orderId: number,
  options: DispatchOrderOptions = {}
) {
  const order = db
    .prepare(
      `SELECT o.*, u.name as user_name, c.name as customer_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.id = ?`
    )
    .get(orderId) as any;

  if (!order) {
    throw new Error(`الطلب رقم ${orderId} غير موجود في قاعدة البيانات المركزية`);
  }

  const items = db
    .prepare(
      `SELECT oi.*, COALESCE(oi.category_id, p.category_id) as category_id, COALESCE(oi.category_name, c.name) as category_name
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN categories c ON c.id = COALESCE(oi.category_id, p.category_id)
       WHERE oi.order_id = ?`
    )
    .all(orderId) as any[];

  const gs = getGeneralSettingsMap();
  const ps = getPrinterSettingsRow();

  // Resolve Source Device details if provided
  let sourceDevice: any = null;
  if (options.sourceDeviceId) {
    sourceDevice = db
      .prepare("SELECT * FROM lan_devices WHERE device_id = ?")
      .get(String(options.sourceDeviceId).toUpperCase()) as any;
  }
  const sourceDeviceName =
    options.sourceDeviceName || sourceDevice?.device_name || options.sourceDeviceId || "الجهاز الرئيسي";

  // 1. Resolve Customer Receipt printer (only for issuing cashier terminal, NEVER sent to department printers)
  let customerPrinter: NetworkPrinterRecord | null = getPrinterByIdOrName(
    options.issuingPrinterId ?? sourceDevice?.assigned_printer_id,
    options.issuingPrinterName ?? sourceDevice?.assigned_printer_name
  );
  if (!customerPrinter) {
    customerPrinter =
      (db
        .prepare("SELECT * FROM network_printers WHERE is_active=1 AND (is_default=1 OR role='cashier') ORDER BY is_default DESC, id ASC LIMIT 1")
        .get() as NetworkPrinterRecord | undefined) || null;
  }
  const fallbackCashierPrinterName =
    customerPrinter?.printer_name ||
    options.issuingPrinterName ||
    sourceDevice?.assigned_printer_name ||
    ps.mainPrinterName ||
    null;

  const createdJobIds: number[] = [];
  const warnings: Array<{ type: string; departmentId: number | null; departmentName: string; message: string }> = [];

  const insertJobStmt = db.prepare(`
    INSERT OR IGNORE INTO print_jobs (
      job_uuid, idempotency_key, order_id, invoice_number, daily_order_number,
      receipt_type, department_id, department_name, printer_id, printer_name,
      original_printer_id, fallback_used, source_device_id, source_device_name,
      cashier_id, cashier_name, payload_text, payload_json, copies,
      status, delivery_confirmation, last_error, reprint_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Enqueue Customer Receipt
  if (!options.skipCustomerReceipt) {
    const custPayload = buildCustomerReceiptPayload(order, items, sourceDeviceName);
    const copiesCount = gs.masterCopiesCount || 1;
    const idempKey = `order:${orderId}:customer`;
    const missingCustPrinter = !customerPrinter && !fallbackCashierPrinterName;

    const r = insertJobStmt.run(
      crypto.randomUUID(),
      idempKey,
      orderId,
      String(order.invoice_number || orderId),
      Number(order.daily_order_number || orderId),
      "customer",
      null,
      "فاتورة الزبون",
      customerPrinter?.id ?? null,
      fallbackCashierPrinterName || "غير معينة (بانتظار تعيين طابعة كاشير)",
      customerPrinter?.id ?? null,
      0,
      options.sourceDeviceId || null,
      sourceDeviceName,
      options.userId ?? order.user_id ?? null,
      options.userName || order.user_name || "كاشير",
      custPayload.text,
      JSON.stringify(custPayload.structured),
      copiesCount,
      missingCustPrinter ? "Waiting for Printer" : "Pending",
      "queued",
      missingCustPrinter ? "لا توجد طابعة كاشير معينة لهذا الجهاز" : null,
      options.reprintReason || null
    );
    if (r.lastInsertRowid && r.changes > 0) {
      createdJobIds.push(Number(r.lastInsertRowid));
    } else {
      const existingJob = db.prepare("SELECT id FROM print_jobs WHERE idempotency_key=?").get(idempKey) as any;
      if (existingJob?.id) createdJobIds.push(existingJob.id);
    }

    if (missingCustPrinter) {
      warnings.push({
        type: "missing_cashier_printer",
        departmentId: null,
        departmentName: "فاتورة الزبون",
        message: "لا توجد طابعة كاشير معينة لهذا الجهاز، تم حفظ الطلب في قائمة الانتظار.",
      });
    }
  }

  // 2. Group order items strictly by category_id -> Department KOT routing
  const deptConfigs = db
    .prepare(
      `SELECT d.*, c.name as category_name
       FROM department_print_configs d
       LEFT JOIN categories c ON c.id = d.category_id
       ORDER BY d.print_order ASC`
    )
    .all() as any[];

  const grouped = new Map<string, { categoryId: number | null; categoryName: string; items: any[]; printOrder: number }>();
  for (const item of items) {
    const catId = item.category_id ?? null;
    const key = catId !== null ? String(catId) : "__uncategorized__";
    if (!grouped.has(key)) {
      const cfg = deptConfigs.find((d) => d.category_id === catId);
      grouped.set(key, {
        categoryId: catId,
        categoryName: item.category_name || cfg?.category_name || "قسم عام",
        items: [],
        printOrder: cfg?.print_order ?? 999,
      });
    }
    grouped.get(key)!.items.push(item);
  }

  const orderedGroups = Array.from(grouped.values()).sort((a, b) => a.printOrder - b.printOrder);

  for (const grp of orderedGroups) {
    const cfg = deptConfigs.find((d) => d.category_id === grp.categoryId);
    if (cfg && cfg.enabled === 0) continue; // Department explicitly disabled

    // Look up printer via primary_printer_id -> printer_name -> network_printers.department_id
    let primaryPrinter: NetworkPrinterRecord | null = getPrinterByIdOrName(
      cfg?.primary_printer_id,
      cfg?.printer_name
    );
    if (!primaryPrinter && grp.categoryId !== null) {
      primaryPrinter =
        (db
          .prepare("SELECT * FROM network_printers WHERE department_id = ? AND is_active = 1 ORDER BY id ASC LIMIT 1")
          .get(grp.categoryId) as NetworkPrinterRecord | undefined) || null;
    }

    // Check fallback printer configured for this department if primary is missing/disabled
    let deptFallbackPrinter: NetworkPrinterRecord | null = getPrinterByIdOrName(
      cfg?.fallback_printer_id ?? primaryPrinter?.fallback_printer_id,
      cfg?.backup_printer_name
    );

    const hasExplicitPrinterName = Boolean(cfg?.printer_name && String(cfg.printer_name).trim());
    let targetPrinter = primaryPrinter;
    let fallbackUsed = 0;

    if (!targetPrinter && !hasExplicitPrinterName && deptFallbackPrinter) {
      targetPrinter = deptFallbackPrinter;
      fallbackUsed = 1;
    }

    const noPrinterAssigned = !targetPrinter && !hasExplicitPrinterName;
    const targetPrinterName =
      targetPrinter?.printer_name ||
      (hasExplicitPrinterName ? String(cfg.printer_name).trim() : null) ||
      `غير معينة للقسم (${grp.categoryName})`;

    const showPrices = Boolean(cfg?.show_prices) || gs.kotShowPrices;
    const kotPayload = buildDepartmentKotPayload(
      order,
      grp.categoryName,
      grp.items,
      showPrices,
      sourceDeviceName
    );
    const idempKey = `order:${orderId}:kot:dept:${grp.categoryId ?? "none"}`;

    const r = insertJobStmt.run(
      crypto.randomUUID(),
      idempKey,
      orderId,
      String(order.invoice_number || orderId),
      Number(order.daily_order_number || orderId),
      "kot",
      grp.categoryId,
      grp.categoryName,
      targetPrinter?.id ?? null,
      targetPrinterName,
      primaryPrinter?.id ?? targetPrinter?.id ?? null,
      fallbackUsed,
      options.sourceDeviceId || null,
      sourceDeviceName,
      options.userId ?? order.user_id ?? null,
      options.userName || order.user_name || "كاشير",
      kotPayload.text,
      JSON.stringify(kotPayload.structured),
      cfg?.copies ?? 1,
      noPrinterAssigned ? "Waiting for Printer" : "Pending",
      "queued",
      noPrinterAssigned ? `لا توجد طابعة مخصصة لقسم (${grp.categoryName}) — يرجى تعيين طابعة من إعدادات الطابعات` : null,
      options.reprintReason || null
    );

    if (r.lastInsertRowid && r.changes > 0) {
      createdJobIds.push(Number(r.lastInsertRowid));
    } else {
      const existingJob = db.prepare("SELECT id FROM print_jobs WHERE idempotency_key=?").get(idempKey) as any;
      if (existingJob?.id) createdJobIds.push(existingJob.id);
    }

    if (noPrinterAssigned) {
      const alertMsg = `تنبيه: لا توجد طابعة مخصصة لقسم "${grp.categoryName}". تم حفظ تذكرة القسم في قائمة الانتظار دون فقدان الطلب.`;
      warnings.push({
        type: "missing_dept_printer",
        departmentId: grp.categoryId,
        departmentName: grp.categoryName,
        message: alertMsg,
      });
      broadcastLanEvent("missing_dept_printer_alert", {
        orderId,
        invoiceNumber: order.invoice_number,
        departmentId: grp.categoryId,
        departmentName: grp.categoryName,
        message: alertMsg,
      });
    }
  }

  // Trigger immediate processing pass so valid jobs print right away
  await processPendingPrintJobsNow(createdJobIds);

  const jobs = createdJobIds.length
    ? (db
        .prepare(`SELECT * FROM print_jobs WHERE id IN (${createdJobIds.map(() => "?").join(",")}) ORDER BY id ASC`)
        .all(...createdJobIds) as any[])
    : [];

  return {
    orderId,
    invoiceNumber: String(order.invoice_number || orderId),
    dailyOrderNumber: Number(order.daily_order_number || orderId),
    jobs: jobs.map(formatPrintJobRow),
    warnings,
  };
}

export function formatPrintJobRow(r: any) {
  let payloadJson = null;
  try {
    if (r.payload_json) payloadJson = JSON.parse(r.payload_json);
  } catch {}
  return {
    id: r.id,
    jobUuid: r.job_uuid,
    idempotencyKey: r.idempotency_key,
    orderId: r.order_id,
    invoiceNumber: r.invoice_number,
    dailyOrderNumber: r.daily_order_number,
    receiptType: r.receipt_type,
    departmentId: r.department_id,
    departmentName: r.department_name,
    printerId: r.printer_id,
    printerName: r.printer_name,
    originalPrinterId: r.original_printer_id,
    fallbackUsed: Boolean(r.fallback_used),
    sourceDeviceId: r.source_device_id,
    sourceDeviceName: r.source_device_name,
    cashierId: r.cashier_id,
    cashierName: r.cashier_name,
    payloadText: r.payload_text,
    payloadJson,
    copies: r.copies,
    status: r.status,
    deliveryConfirmation: r.delivery_confirmation,
    attemptsCount: r.attempts_count,
    maxAttempts: r.max_attempts,
    lastError: r.last_error,
    reprintReason: r.reprint_reason,
    reprintOfJobId: r.reprint_of_job_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    completedAt: r.completed_at,
  };
}

function recordLegacyPrintLog(job: any, status: "success" | "failed") {
  try {
    db.prepare(`
      INSERT INTO print_log (
        order_id, invoice_number, receipt_type, department_name, printer_name,
        user_id, user_name, copies, status, reprint_reason, reprint_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      job.order_id,
      job.invoice_number,
      job.receipt_type === "customer" ? "master" : "department",
      job.department_name || "عام",
      job.printer_name || "الطابعة الافتراضية",
      job.cashier_id || 1,
      job.cashier_name || "كاشير",
      job.copies || 1,
      status,
      job.reprint_reason || null,
      job.reprint_of_job_id ? 1 : 0
    );
  } catch {}
}

let isWorkerRunning = false;

async function processSinglePrintJob(job: any) {
  // Claim atomically
  const claim = db
    .prepare(
      `UPDATE print_jobs SET status = 'Processing', updated_at = datetime('now', 'localtime')
       WHERE id = ? AND status IN ('Pending', 'Waiting for Printer')`
    )
    .run(job.id);
  if (claim.changes === 0) return;

  const attemptNo = Number(job.attempts_count || 0) + 1;
  const startedAt = Date.now();

  let printer = getPrinterByIdOrName(job.printer_id, job.printer_name);

  // Check if job genuinely has no assigned printer yet
  const isUnassignedPlaceholder =
    !printer &&
    (!job.printer_name || String(job.printer_name).startsWith("غير معينة"));

  if (isUnassignedPlaceholder) {
    // Check if admin assigned a printer to that department in the meantime!
    if (job.receipt_type === "kot" && job.department_id) {
      const cfg = db
        .prepare("SELECT * FROM department_print_configs WHERE category_id = ?")
        .get(job.department_id) as any;
      const newlyAssigned = getPrinterByIdOrName(cfg?.primary_printer_id, cfg?.printer_name);
      if (newlyAssigned && newlyAssigned.is_active) {
        printer = newlyAssigned;
        db.prepare("UPDATE print_jobs SET printer_id=?, printer_name=? WHERE id=?").run(
          newlyAssigned.id,
          newlyAssigned.printer_name,
          job.id
        );
      }
    }
    if (!printer) {
      db.prepare(
        `UPDATE print_jobs SET status = 'Waiting for Printer', updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(job.id);
      return;
    }
  }

  let execSuccess = false;
  let deliveryConf: "tcp_ack" | "sent_to_spooler" = "sent_to_spooler";
  let protocolUsed = printer?.protocol || "system";
  let errMsg = "";
  let actualPrinter = printer;
  let usedFallback = Boolean(job.fallback_used);

  try {
    const res = await executeRawPrintToPrinter(
      printer,
      job.printer_name || "",
      job.payload_text,
      job.copies || 1
    );
    execSuccess = true;
    deliveryConf = res.deliveryConfirmation;
    protocolUsed = res.protocol;
  } catch (primaryErr: any) {
    errMsg = primaryErr?.message || "فشل الاتصال بالطابعة";

    // Mark primary printer offline if network failure
    if (printer) {
      db.prepare(
        "UPDATE network_printers SET status='offline', last_error=?, updated_at=datetime('now','localtime') WHERE id=?"
      ).run(errMsg, printer.id);
      broadcastLanEvent("printer_status_changed", {
        printerId: printer.id,
        printerName: printer.printer_name,
        status: "offline",
        error: errMsg,
      });
    }

    // Attempt Automatic Failover to Fallback Printer
    let fallbackPrinter: NetworkPrinterRecord | null = null;
    if (job.department_id) {
      const deptCfg = db
        .prepare("SELECT fallback_printer_id, backup_printer_name FROM department_print_configs WHERE category_id = ?")
        .get(job.department_id) as any;
      fallbackPrinter = getPrinterByIdOrName(deptCfg?.fallback_printer_id, deptCfg?.backup_printer_name);
    }
    if (!fallbackPrinter && printer?.fallback_printer_id) {
      fallbackPrinter = getPrinterByIdOrName(printer.fallback_printer_id, null);
    }

    if (fallbackPrinter && fallbackPrinter.id !== printer?.id && fallbackPrinter.is_active) {
      try {
        const fbRes = await executeRawPrintToPrinter(
          fallbackPrinter,
          fallbackPrinter.printer_name,
          job.payload_text,
          job.copies || 1
        );
        execSuccess = true;
        usedFallback = true;
        actualPrinter = fallbackPrinter;
        deliveryConf = fbRes.deliveryConfirmation;
        protocolUsed = fbRes.protocol;
        errMsg = `تم التحويل تلقائياً إلى الطابعة الاحتياطية (${fallbackPrinter.printer_name}) بعد تعذر (${printer?.printer_name || job.printer_name})`;

        broadcastLanEvent("printer_failover", {
          jobId: job.id,
          orderId: job.order_id,
          invoiceNumber: job.invoice_number,
          originalPrinter: printer?.printer_name || job.printer_name,
          fallbackPrinter: fallbackPrinter.printer_name,
          message: errMsg,
        });
      } catch (fbErr: any) {
        errMsg = `فشلت الطابعة الأساسية (${errMsg}) والاحتياطية (${fbErr?.message || "خطأ"})`;
      }
    }
  }

  const durationMs = Date.now() - startedAt;

  db.prepare(`
    INSERT INTO print_job_attempts (
      job_id, attempt_number, printer_id, printer_name, protocol,
      status, delivery_confirmation, error_message, duration_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    job.id,
    attemptNo,
    actualPrinter?.id ?? null,
    actualPrinter?.printer_name ?? job.printer_name,
    protocolUsed,
    execSuccess ? "success" : "failed",
    execSuccess ? deliveryConf : "unconfirmed",
    execSuccess && usedFallback ? errMsg : execSuccess ? null : errMsg,
    durationMs
  );

  if (execSuccess) {
    db.prepare(`
      UPDATE print_jobs
      SET status = 'Printed',
          delivery_confirmation = ?,
          printer_id = COALESCE(?, printer_id),
          printer_name = COALESCE(?, printer_name),
          fallback_used = ?,
          attempts_count = ?,
          last_error = ?,
          completed_at = datetime('now', 'localtime'),
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      deliveryConf,
      actualPrinter?.id ?? null,
      actualPrinter?.printer_name ?? null,
      usedFallback ? 1 : 0,
      attemptNo,
      usedFallback ? errMsg : null,
      job.id
    );

    if (actualPrinter) {
      db.prepare(
        "UPDATE network_printers SET status='online', last_error=NULL, last_successful_print=datetime('now','localtime'), updated_at=datetime('now','localtime') WHERE id=?"
      ).run(actualPrinter.id);
    }
    recordLegacyPrintLog(
      { ...job, printer_name: actualPrinter?.printer_name ?? job.printer_name },
      "success"
    );
    broadcastLanEvent("print_job_updated", {
      jobId: job.id,
      orderId: job.order_id,
      status: "Printed",
      printerName: actualPrinter?.printer_name ?? job.printer_name,
      fallbackUsed: usedFallback,
    });
  } else {
    const reachedMax = attemptNo >= Number(job.max_attempts || 5);
    const nextStatus = reachedMax ? "Failed" : "Waiting for Printer";

    db.prepare(`
      UPDATE print_jobs
      SET status = ?,
          delivery_confirmation = 'unconfirmed',
          attempts_count = ?,
          last_error = ?,
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(nextStatus, attemptNo, errMsg, job.id);

    if (reachedMax) {
      recordLegacyPrintLog(job, "failed");
    }

    broadcastLanEvent("print_job_updated", {
      jobId: job.id,
      orderId: job.order_id,
      status: nextStatus,
      printerName: job.printer_name,
      error: errMsg,
    });
  }
}

export async function processPendingPrintJobsNow(onlyJobIds?: number[]) {
  if (isWorkerRunning && !onlyJobIds?.length) return;
  const wasRunning = isWorkerRunning;
  isWorkerRunning = true;
  try {
    let jobs: any[];
    if (onlyJobIds && onlyJobIds.length > 0) {
      const ph = onlyJobIds.map(() => "?").join(",");
      jobs = db
        .prepare(
          `SELECT * FROM print_jobs WHERE id IN (${ph}) AND status IN ('Pending', 'Waiting for Printer') ORDER BY id ASC`
        )
        .all(...onlyJobIds) as any[];
    } else {
      jobs = db
        .prepare(
          `SELECT * FROM print_jobs
           WHERE status = 'Pending'
              OR (status = 'Waiting for Printer' AND attempts_count < max_attempts AND (strftime('%s','now','localtime') - strftime('%s', updated_at)) >= 12)
           ORDER BY id ASC
           LIMIT 25`
        )
        .all() as any[];
    }

    for (const job of jobs) {
      await processSinglePrintJob(job);
    }
  } catch (err) {
    logger.error(err, "Print queue worker error");
  } finally {
    if (!wasRunning) isWorkerRunning = false;
  }
}

let workerTimer: NodeJS.Timeout | null = null;

export function startCentralPrintEngineWorker() {
  // Recover any jobs left in Processing state due to unclean crash/restart
  try {
    const recovered = db
      .prepare(
        `UPDATE print_jobs SET status = 'Pending', updated_at = datetime('now', 'localtime') WHERE status = 'Processing'`
      )
      .run();
    if (recovered.changes > 0) {
      logger.info({ count: recovered.changes }, "Recovered interrupted print jobs after restart");
    }
  } catch {}

  // Kick off immediately
  setTimeout(() => {
    void processPendingPrintJobsNow();
  }, 500);

  if (!workerTimer) {
    workerTimer = setInterval(() => {
      void processPendingPrintJobsNow();
    }, 5000);
    workerTimer.unref();
  }
}
