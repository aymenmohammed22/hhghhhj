import { Router } from "express";
import { execFile, execFileSync, execSync } from "node:child_process";
import { promisify } from "node:util";
import { platform, tmpdir } from "node:os";
import { writeFileSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import net from "node:net";
import { db, getLocalCurrencyCode } from "../lib/sqlite";
import { getAuthUser } from "./auth";

const execFileAsync = promisify(execFile);
const router = Router();

const ORDER_TYPE_LABELS: Record<string, string> = {
  "dine-in": "محلي",
  "takeout": "سفري",
  "takeaway": "سفري",
  "delivery": "توصيل",
  "staff_meal": "تغذية عمال",
};

function normalizePrinterTarget(name?: string | null): string {
  const s = String(name || "").trim();
  if (!s || s === "__window__" || s === "default" || s === "الافتراضية") {
    return "";
  }
  return s;
}

function getPrinterSettings() {
  const row = db.prepare("SELECT * FROM printer_settings WHERE id = 1").get() as any;
  if (!row) {
    return {
      paperWidth: 80,
      leftMargin: 1,
      rightMargin: 1,
      topMargin: 1,
      bottomMargin: 1,
      fontSize: 11,
      lineSpacing: 2,
      charactersPerLine: 48,
      mainPrinterName: null
    };
  }
  return {
    paperWidth: row.paper_width,
    leftMargin: row.left_margin,
    rightMargin: row.right_margin,
    topMargin: row.top_margin,
    bottomMargin: row.bottom_margin,
    fontSize: row.font_size,
    lineSpacing: row.line_spacing,
    charactersPerLine: row.characters_per_line,
    mainPrinterName: row.main_printer_name ?? null
  };
}

function getGeneralSettings() {
  const rows = db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[];
  const map: Record<string, any> = {};
  for (const r of rows) {
    if (r.value === "true") map[r.key] = true;
    else if (r.value === "false") map[r.key] = false;
    else if (r.value === "null" || r.value === "") map[r.key] = null;
    else if (!isNaN(Number(r.value)) && r.value !== "") map[r.key] = Number(r.value);
    else map[r.key] = r.value;
  }
  return {
    businessName: map["businessName"] ?? "مطعمي",
    address: map["address"] ?? null,
    phone: map["phone"] ?? null,
    taxNumber: map["taxNumber"] ?? null,
    taxRate: map["taxRate"] ?? 15,
    currency: map["currency"] ?? getLocalCurrencyCode(),
    receiptMessage: map["receiptMessage"] ?? null,
    printLogo: map["printLogo"] ?? true,
    printQr: map["printQr"] ?? false,
    showCashier: map["showCashier"] ?? true,
    showCustomer: map["showCustomer"] ?? true,
    receiptPaperSize: map["receiptPaperSize"] ?? "80mm",
    showOrderNumber: map["showOrderNumber"] ?? true,
    showDailyOrderNumber: map["showDailyOrderNumber"] ?? true,
    showMainInvoiceNumber: map["showMainInvoiceNumber"] ?? true,
    showTableNumber: map["showTableNumber"] ?? true,
    showDateTime: map["showDateTime"] ?? true,
    showBarcode: map["showBarcode"] ?? false,
    showOrderType: map["showOrderType"] ?? true,
    showTax: map["showTax"] ?? true,
    showDiscount: map["showDiscount"] ?? true,
    showNotes: map["showNotes"] ?? true,
    autoPrintTrigger: map["autoPrintTrigger"] ?? "print_button",
    autoSilentPrint: map["autoSilentPrint"] !== false,
    maxReprintCount: map["maxReprintCount"] ?? 3,
    masterCopiesCount: map["masterCopiesCount"] ?? 1,
    logoUrl: map["logoUrl"] ?? null,
  };
}

function getDepartmentConfigs() {
  const rows = db.prepare(`
    SELECT d.*, c.name as category_name
    FROM department_print_configs d
    LEFT JOIN categories c ON c.id = d.category_id
    ORDER BY d.print_order
  `).all() as any[];
  return rows.map(r => ({
    id: r.id,
    categoryId: r.category_id,
    printerName: r.printer_name ?? null,
    copies: r.copies ?? 1,
    enabled: r.enabled !== 0,
    printOrder: r.print_order ?? 0,
    categoryName: r.category_name ?? "قسم",
  }));
}

function getBackendDeptGroups(order: any, deptConfigs: any[]) {
  const categoryMap = new Map<number | string, {
    categoryId: number | null;
    categoryName: string | null;
    items: any[];
    printOrder: number;
  }>();

  for (const item of order.items ?? []) {
    const key = item.categoryId ?? (item.categoryName ? `name_${item.categoryName}` : "__no_category__");
    if (!categoryMap.has(key)) {
      const config = deptConfigs.find(d =>
        (item.categoryId != null && d.categoryId === item.categoryId) ||
        (item.categoryName && d.categoryName && d.categoryName.trim() === String(item.categoryName).trim())
      );
      categoryMap.set(key, {
        categoryId: item.categoryId ?? null,
        categoryName: item.categoryName ?? config?.categoryName ?? "قسم",
        items: [],
        printOrder: config?.printOrder ?? 999,
      });
    }
    categoryMap.get(key)!.items.push(item);
  }

  return Array.from(categoryMap.values())
    .filter(g => g.items.length > 0)
    .sort((a, b) => a.printOrder - b.printOrder)
    .map(g => {
      const config = deptConfigs.find(d =>
        (g.categoryId != null && d.categoryId === g.categoryId) ||
        (g.categoryName && d.categoryName && d.categoryName.trim() === String(g.categoryName).trim())
      );
      return {
        dept: {
          id: config?.id ?? (g.categoryId ?? 0),
          categoryId: g.categoryId,
          categoryName: g.categoryName ?? "قسم",
          printerName: config?.printerName ?? null,
          copies: config?.copies ?? 1,
          enabled: config ? config.enabled : true,
          printOrder: g.printOrder,
        },
        items: g.items,
      };
    });
}

function parseOrderDate(dateStr: string | undefined | null): Date {
  if (!dateStr) return new Date();
  let s = String(dateStr).trim();
  if (s.includes(" ")) s = s.replace(" ", "T");
  if (!s.endsWith("Z") && !s.match(/[+-]\d{2}:\d{2}$/)) s += "Z";
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
}

function extractStaffMealMeta(order: any) {
  const note = typeof order?.note === "string" ? order.note : "";
  const isStaffMeal = order?.orderType === "staff_meal" || Boolean(order?.mealTypeName) || note.includes("تغذية عمال");
  const mealTypeName =
    order?.mealTypeName ||
    note.match(/تغذية عمال\s*\(([^)]+)\)/)?.[1]?.trim() ||
    "";
  const employeeName =
    order?.employeeName ||
    order?.employee_name ||
    note.match(/تغذية عمال\s*\([^)]+\)\s*:\s*([^(]+?)(?:\s*\(|$)/)?.[1]?.trim() ||
    "";
  const employeeNumber =
    order?.employeeNumber ||
    order?.employee_number ||
    note.match(/تغذية عمال\s*\([^)]+\)\s*:\s*[^(]+\(([^)]+)\)/)?.[1]?.trim() ||
    "";
  return { isStaffMeal, mealTypeName, employeeName, employeeNumber };
}

function generateReceiptText(order: any, settings: any, cashierName: string, printerSettings?: any): string {
  const lines: string[] = [];
  const w = Number(printerSettings?.charactersPerLine || settings?.charactersPerLine || 40);
  const line = (ch: string) => ch.repeat(w);

  const leftMarginSpaces = Math.max(0, Math.floor((printerSettings?.leftMargin ?? 1) / 1.5));
  const padLeft = " ".repeat(leftMarginSpaces);

  const center = (s: string) => {
    if (s.length >= w) return s;
    const padLen = Math.floor((w - s.length) / 2);
    return " ".repeat(padLen) + s;
  };
  const rawInv = String(order.invoiceNumber || order.id || "1").replace(/[^\d]/g, "");
  const cleanInvoiceNumber = rawInv && Number(rawInv) > 0 ? String(parseInt(rawInv, 10)) : String(order.id || 1);
  const dailyNum = order.dailyOrderNumber ?? order.daily_order_number ?? cleanInvoiceNumber;
  const staffMeal = extractStaffMealMeta(order);

  const topMarginVal = printerSettings?.topMargin !== undefined ? Number(printerSettings.topMargin) : 1;
  const topMarginLines = topMarginVal > 0 ? Math.floor(topMarginVal / 2) : 0;
  for (let i = 0; i < topMarginLines; i++) {
    lines.push("");
  }

  lines.push(center(settings?.businessName ?? "المطعم"));
  if (settings?.address) lines.push(center(settings.address));
  if (settings?.taxNumber) lines.push(center(`الرقم الضريبي: ${settings.taxNumber}`));
  lines.push(line("."));
  lines.push(center(staffMeal.isStaffMeal ? "إيصال تغذية عمال" : "فاتورة خاصة بالزبون"));
  lines.push(center(`طلب يومي: ${dailyNum}  |  فاتورة: #${cleanInvoiceNumber}`));
  lines.push(line("."));

  const d = order.createdAt ? parseOrderDate(order.createdAt) : new Date();
  const dateStr = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  lines.push(`التاريخ: ${dateStr}  ${timeStr}`);
  lines.push(`نوع الطلب: ${ORDER_TYPE_LABELS[order.orderType ?? "dine-in"] ?? "محلي"}`);
  if (order.tableNumber) lines.push(`الطاولة: ${order.tableNumber}`);
  if (staffMeal.isStaffMeal && staffMeal.employeeName) {
    lines.push(`الموظف: ${staffMeal.employeeName}${staffMeal.employeeNumber ? ` (#${staffMeal.employeeNumber})` : ""}`);
  }
  const customerName = order.customerName || order.customer_name || order.partyName;
  const supplierName = order.supplierName || order.supplier_name;
  if (customerName) lines.push(`العميل: ${customerName}`);
  if (supplierName) lines.push(`المورد: ${supplierName}`);
  lines.push(line("-"));

  const priceW = Math.max(8, Math.floor(w * 0.25));
  const qtyW = Math.max(4, Math.floor(w * 0.15));
  const nameW = Math.max(8, w - priceW - qtyW);

  lines.push(`${"الصنف".padEnd(nameW)}${"الكمية".padStart(qtyW)}${"السعر".padStart(priceW)}`);
  lines.push(line("-"));
  for (const item of order.items ?? []) {
    const name = String(item.productName || item.product?.name || "").substring(0, Math.max(5, nameW - 1)).padEnd(nameW);
    const qty = String(item.quantity).padStart(qtyW);
    const price = String((item.unitPrice || item.price || 0).toLocaleString()).padStart(priceW);
    lines.push(`${name}${qty}${price}`);
  }
  lines.push(line("-"));

  if (Number(order.discount || 0) > 0) {
    lines.push(`الخصم: ${Number(order.discount).toFixed(2)} ${settings?.currency ?? getLocalCurrencyCode()}`.padStart(w));
  }
  if (Number(order.tax || 0) > 0) {
    lines.push(`الضريبة: ${Number(order.tax).toFixed(2)} ${settings?.currency ?? getLocalCurrencyCode()}`.padStart(w));
  }
  const totalStr = `الإجمالي: ${Number(order.total || 0).toFixed(2)} ${settings?.currency ?? getLocalCurrencyCode()}`;
  lines.push(totalStr.padStart(w));
  lines.push(line("="));
  if (cashierName) lines.push(center(cashierName));
  if (order.note) lines.push(`ملاحظات: ${order.note}`);
  lines.push(line("-"));
  lines.push(center(settings?.receiptMessage || "شكراً لزيارتكم"));
  if (settings?.phone) lines.push(center(settings.phone));

  lines.push(line("-"));
  lines.push(center("✄ - - - - - - - - - - - - - - - - ✄"));
  lines.push(line("-"));

  const bottomMarginVal = printerSettings?.bottomMargin !== undefined ? Number(printerSettings.bottomMargin) : 1;
  const bottomMarginLines = bottomMarginVal <= 0 ? 1 : Math.max(1, Math.round(bottomMarginVal));
  for (let i = 0; i < bottomMarginLines; i++) {
    lines.push("");
  }

  return lines.map(l => l ? padLeft + l : l).join("\n");
}

function generateDeptReceiptText(order: any, dept: any, items: any[], settings: any, printerSettings?: any): string {
  const lines: string[] = [];
  const w = Number(printerSettings?.charactersPerLine || settings?.charactersPerLine || 32);
  const line = (ch: string) => ch.repeat(w);

  const leftMarginSpaces = Math.max(0, Math.floor((printerSettings?.leftMargin ?? 1) / 1.5));
  const padLeft = " ".repeat(leftMarginSpaces);

  const center = (s: string) => {
    if (s.length >= w) return s;
    const padLen = Math.floor((w - s.length) / 2);
    return " ".repeat(padLen) + s;
  };
  const rawInv = String(order.invoiceNumber || order.id || "1").replace(/[^\d]/g, "");
  const cleanInvoiceNumber = rawInv && Number(rawInv) > 0 ? String(parseInt(rawInv, 10)) : String(order.id || 1);
  const dailyNum = order.dailyOrderNumber ?? order.daily_order_number ?? cleanInvoiceNumber;

  const topMarginVal = printerSettings?.topMargin !== undefined ? Number(printerSettings.topMargin) : 1;
  const topMarginLines = topMarginVal > 0 ? Math.floor(topMarginVal / 2) : 0;
  for (let i = 0; i < topMarginLines; i++) {
    lines.push("");
  }

  lines.push(center(settings?.businessName ?? "المطعم"));
  lines.push(center(`قسم: ${dept.categoryName}`));
  lines.push(line("."));
  lines.push(center(`طلب يومي: ${dailyNum}  |  أمر صرف: #${cleanInvoiceNumber}`));
  lines.push(line("-"));

  const d = order.createdAt ? parseOrderDate(order.createdAt) : new Date();
  const dateStr = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  lines.push(`التاريخ: ${dateStr} ${timeStr}`);
  lines.push(`نوع الطلب: ${ORDER_TYPE_LABELS[order.orderType ?? "dine-in"] ?? "محلي"}`);
  if (order.tableNumber) lines.push(`الطاولة: ${order.tableNumber}`);
  lines.push(line("="));

  const qtyW = Math.max(4, Math.floor(w * 0.15));
  const nameW = Math.max(8, w - qtyW);

  for (const item of items) {
    const name = String(item.productName || item.product?.name || "").substring(0, Math.max(5, nameW - 1)).padEnd(nameW);
    const qty = `x${item.quantity}`.padStart(qtyW);
    lines.push(`${name}${qty}`);
  }
  lines.push(line("="));
  if (order.note) lines.push(`ملاحظات: ${order.note}`);

  lines.push(line("-"));
  lines.push(center("✄ - - - - - - - - - - - - - - - - ✄"));
  lines.push(line("-"));

  const bottomMarginVal = printerSettings?.bottomMargin !== undefined ? Number(printerSettings.bottomMargin) : 1;
  const bottomMarginLines = bottomMarginVal <= 0 ? 1 : Math.max(1, Math.round(bottomMarginVal));
  for (let i = 0; i < bottomMarginLines; i++) {
    lines.push("");
  }

  return lines.map(l => l ? padLeft + l : l).join("\n");
}

function encodePowerShell(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

let cachedWinChromiumPath: string | null | undefined = undefined;
function findWindowsChromiumExe(): string | null {
  if (cachedWinChromiumPath !== undefined) return cachedWinChromiumPath;
  if (platform() !== "win32") {
    cachedWinChromiumPath = null;
    return null;
  }
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of candidates) {
    try {
      if (existsSync(p)) {
        cachedWinChromiumPath = p;
        return p;
      }
    } catch {}
  }
  cachedWinChromiumPath = null;
  return null;
}

async function printPngSilentlyWindows(pngPath: string, printerName: string, copies: number): Promise<void> {
  const cleanPrinter = normalizePrinterTarget(printerName);
  const safeCopies = Math.max(1, Math.min(10, Math.round(Number(copies) || 1)));

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$imgPath = $env:OMNI_PRINT_PNG
$targetPrinter = $env:OMNI_PRINT_TARGET
$copies = [int]$env:OMNI_PRINT_COPIES

if (-not (Test-Path -LiteralPath $imgPath)) {
  throw "Rendered receipt image not found."
}

$rawBmp = [System.Drawing.Bitmap]::FromFile($imgPath)
try {
  $w = $rawBmp.Width
  $h = $rawBmp.Height
  $lastInkY = 0
  for ($y = $h - 1; $y -ge 0; $y -= 2) {
    $rowHasInk = $false
    for ($x = 0; $x -lt $w; $x += 4) {
      $px = $rawBmp.GetPixel($x, $y)
      if ($px.R -lt 246 -or $px.G -lt 246 -or $px.B -lt 246) {
        $rowHasInk = $true
        break
      }
    }
    if ($rowHasInk) {
      $lastInkY = [Math]::Min($h, $y + 18)
      break
    }
  }
  if ($lastInkY -lt 40) { $lastInkY = [Math]::Min($h, 400) }

  $cropRect = New-Object System.Drawing.Rectangle(0, 0, $w, $lastInkY)
  $croppedBmp = $rawBmp.Clone($cropRect, $rawBmp.PixelFormat)
  try {
    $doc = New-Object System.Drawing.Printing.PrintDocument
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
    $doc.PrinterSettings.Copies = [int16]$copies

    if (-not [string]::IsNullOrWhiteSpace($targetPrinter)) {
      $matched = $null
      foreach ($installed in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) {
        if ($installed -eq $targetPrinter) { $matched = $installed; break }
      }
      if (-not $matched) {
        foreach ($installed in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) {
          if ($installed.ToLower().Contains($targetPrinter.ToLower())) { $matched = $installed; break }
        }
      }
      if ($matched) {
        $doc.PrinterSettings.PrinterName = $matched
      }
    }

    if (-not $doc.PrinterSettings.IsValid) {
      throw "No valid Windows printer installed or printer is offline."
    }

    $doc.add_PrintPage({
      param($sender, $e)
      $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $e.Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $destW = $e.PageBounds.Width
      $destH = [int][Math]::Round($croppedBmp.Height * ($destW / [double]$croppedBmp.Width))
      $e.Graphics.DrawImage($croppedBmp, 0, 0, $destW, $destH)
      $e.HasMorePages = $false
    })

    $doc.Print()
    $doc.Dispose()
  } finally {
    $croppedBmp.Dispose()
  }
} finally {
  $rawBmp.Dispose()
}
`;

  await execFileAsync(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShell(psScript)],
    {
      timeout: 15000,
      windowsHide: true,
      env: {
        ...process.env,
        OMNI_PRINT_PNG: pngPath,
        OMNI_PRINT_TARGET: cleanPrinter,
        OMNI_PRINT_COPIES: String(safeCopies),
      },
    }
  );
}

async function printHtmlSilentlyWindows(
  html: string,
  printerName: string,
  copies: number,
  paperWidthMm: number
): Promise<boolean> {
  const exe = findWindowsChromiumExe();
  if (!exe) return false;

  const id = randomBytes(6).toString("hex");
  const tmpHtml = join(tmpdir(), `omni-html-${id}.html`);
  const tmpPng = join(tmpdir(), `omni-shot-${id}.png`);
  try {
    writeFileSync(tmpHtml, html, "utf8");
    const widthMm = paperWidthMm > 0 ? paperWidthMm : 72.1;
    const viewportW = Math.max(240, Math.round(widthMm * 3.78));
    await execFileAsync(
      exe,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--allow-file-access-from-files",
        "--hide-scrollbars",
        "--force-device-scale-factor=2",
        `--window-size=${viewportW},2400`,
        `--screenshot=${tmpPng}`,
        pathToFileURL(tmpHtml).href,
      ],
      { timeout: 10000, windowsHide: true }
    );
    if (!existsSync(tmpPng)) return false;
    await printPngSilentlyWindows(tmpPng, printerName, copies);
    return true;
  } finally {
    try { if (existsSync(tmpHtml)) unlinkSync(tmpHtml); } catch {}
    try { if (existsSync(tmpPng)) unlinkSync(tmpPng); } catch {}
  }
}

async function printDirect(printerName: string, content: string, copies: number): Promise<void> {
  const targetPrinter = normalizePrinterTarget(printerName);
  if (!targetPrinter) {
    printViaSystem("", content, copies);
    return;
  }
  const ipPortMatch = targetPrinter.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/);
  if (ipPortMatch) {
    const host = ipPortMatch[1];
    const port = ipPortMatch[2] ? parseInt(ipPortMatch[2], 10) : 9100;
    await printViaTcp(host, port, content, copies);
  } else {
    printViaSystem(targetPrinter, content, copies);
  }
}

function listPrinters(): string[] {
  const os = platform();
  try {
    if (os === "win32") {
      const ps = "Get-Printer | Select-Object -ExpandProperty Name";
      const out = execFileSync(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(ps)],
        { timeout: 5000, encoding: "utf8", windowsHide: true }
      );
      return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    } else {
      const out = execSync("lpstat -a 2>/dev/null || lpstat -p 2>/dev/null || echo ''", {
        timeout: 5000,
        encoding: "utf8",
        shell: "/bin/bash",
      });
      return out
        .split(/\r?\n/)
        .map(line => {
          const match = line.match(/^(\S+)/);
          return match ? match[1] : "";
        })
        .filter(Boolean);
    }
  } catch {
    return [];
  }
}

function printViaSystem(printerName: string, content: string, copies: number): void {
  const os = platform();
  const tmpFile = join(tmpdir(), `pos-receipt-${randomBytes(6).toString("hex")}.txt`);
  try {
    writeFileSync(tmpFile, "\ufeff" + content, { encoding: "utf8" });

    const targetPrinter = normalizePrinterTarget(printerName);
    const safeCopies = Math.max(1, Math.min(10, Math.round(Number(copies) || 1)));

    for (let i = 0; i < safeCopies; i++) {
      if (os === "win32") {
        const ps = `
$ErrorActionPreference = 'Stop'
$raw = Get-Content -LiteralPath $env:OMNI_PRINT_TXT -Raw -Encoding utf8
if (-not [string]::IsNullOrWhiteSpace($env:OMNI_PRINT_TARGET)) {
  $raw | Out-Printer -Name $env:OMNI_PRINT_TARGET
} else {
  $raw | Out-Printer
}
`;
        try {
          execFileSync(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShell(ps)],
            {
              timeout: 10000,
              windowsHide: true,
              env: {
                ...process.env,
                OMNI_PRINT_TXT: tmpFile,
                OMNI_PRINT_TARGET: targetPrinter,
              },
            }
          );
        } catch (pwErr: any) {
          console.error("PowerShell printing failed, trying legacy fallback:", pwErr);
          if (targetPrinter) {
            try {
              execFileSync("print", [`/D:${targetPrinter}`, tmpFile], { timeout: 10000, windowsHide: true });
            } catch (legacyErr: any) {
              throw new Error(`PowerShell print failed (${pwErr.message}) and legacy fallback failed (${legacyErr.message})`);
            }
          } else {
            throw new Error(`PowerShell print failed: ${pwErr.message}`);
          }
        }
      } else {
        try {
          const args = targetPrinter ? ["-d", targetPrinter, tmpFile] : [tmpFile];
          execFileSync("lp", args, { timeout: 10000 });
        } catch (linuxErr: any) {
          const errMsg = linuxErr?.message || "";
          if (errMsg.includes("not found") || errMsg.includes("command not found") || errMsg.includes("ENOENT")) {
            throw new Error(`نظام الطباعة (lp) غير متوفر على هذا الجهاز (لا توجد طابعة محلية متصلة).`);
          } else {
            throw new Error(`فشلت الطباعة عبر النظام: ${errMsg}`);
          }
        }
      }
    }
  } finally {
    try { if (existsSync(tmpFile)) unlinkSync(tmpFile); } catch {}
  }
}

function printViaTcp(host: string, port: number, content: string, copies: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let sent = 0;
    const cutCommand = "\x1D\x56\x42\x00";
    const contentWithCut = content.endsWith(cutCommand) ? content : content + "\n\n" + cutCommand;

    function sendCopy() {
      if (sent >= copies) { resolve(); return; }
      const client = new net.Socket();
      client.connect(port, host, () => {
        client.write(Buffer.from(contentWithCut, "utf8"), () => {
          client.end();
        });
      });
      client.on("close", () => { sent++; sendCopy(); });
      client.on("error", reject);
      client.setTimeout(8000, () => { client.destroy(); reject(new Error("TCP print timeout")); });
    }
    sendCopy();
  });
}

router.get(["/printers/list", "/printers"], (_req, res) => {
  const printers = listPrinters();
  res.json(printers);
});

router.post("/printers/print-direct", async (req, res) => {
  const { printerName, content, copies = 1 } = req.body as {
    printerName?: string | null;
    content: string;
    copies?: number;
  };

  if (!content) {
    res.status(400).json({ ok: false, message: "content is required" });
    return;
  }

  try {
    await printDirect(printerName ?? "", content, copies);
    res.json({ ok: true, message: "تمت الطباعة بنجاح" });
  } catch (err: any) {
    res.json({ ok: false, message: err?.message ?? "فشلت الطباعة" });
  }
});

router.post("/printers/print", async (req, res) => {
  const { printerName, content, copies = 1 } = req.body as {
    printerName?: string | null;
    content: string;
    copies?: number;
  };

  if (!content) {
    res.status(400).json({ ok: false, message: "content is required" });
    return;
  }

  try {
    await printDirect(printerName ?? "", content, copies);
    res.json({ ok: true, message: "تمت الطباعة بنجاح" });
  } catch (err: any) {
    res.json({ ok: false, message: err?.message ?? "فشلت الطباعة" });
  }
});

/**
 * Backend silent HTML printer: prints styled thermal HTML receipts directly via Windows Print Spooler
 * (or headless Chromium + StandardPrintController / TCP 9100 / fallback order text) with ZERO confirmation dialog.
 */
router.post("/printers/silent-print-html", async (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) {
    res.status(401).json({ ok: false, error: "غير مصرح" });
    return;
  }

  const body = req.body || {};
  const paperWidth = Number(body.paperWidth || getPrinterSettings().paperWidth || 80);
  const rawJobs: Array<{ printerName?: string; html?: string; title?: string; copies?: number }> =
    Array.isArray(body.jobs) && body.jobs.length > 0
      ? body.jobs
      : body.html
      ? [{ printerName: body.printerName, html: body.html, title: body.title, copies: body.copies || 1 }]
      : [];

  if (rawJobs.length === 0 && !body.order) {
    res.status(400).json({ ok: false, message: "لا توجد بيانات طباعة" });
    return;
  }

  const os = platform();
  const installedPrinters = listPrinters();

  // Check if any job routes to a direct IP network printer (TCP 9100)
  const hasAnyTcp = rawJobs.some(j => /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.test(normalizePrinterTarget(j.printerName)));
  if (os !== "win32" && installedPrinters.length === 0 && !hasAnyTcp) {
    res.json({
      ok: false,
      reason: "no_local_printer",
      message: "لا توجد طابعة محلية متصلة بالخادم للطباعة الصامتة",
    });
    return;
  }

  const printerSettings = getPrinterSettings();
  const generalSettings = getGeneralSettings();
  const defaultMainPrinter = normalizePrinterTarget(printerSettings.mainPrinterName);
  const results: Array<{ printerName: string; ok: boolean; via: string; error?: string }> = [];
  let allOk = true;

  for (const job of rawJobs) {
    const targetPrinter = normalizePrinterTarget(job.printerName) || defaultMainPrinter;
    const copies = Math.max(1, Number(job.copies || 1));

    // 1) Network IP raw thermal printer (TCP 9100)
    const ipMatch = targetPrinter.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/);
    if (ipMatch && body.order) {
      try {
        const textContent = generateReceiptText(body.order, generalSettings, authUser.name, printerSettings);
        await printViaTcp(ipMatch[1], ipMatch[2] ? parseInt(ipMatch[2], 10) : 9100, textContent, copies);
        results.push({ printerName: targetPrinter, ok: true, via: "tcp9100" });
        continue;
      } catch (err: any) {
        allOk = false;
        results.push({ printerName: targetPrinter, ok: false, via: "tcp9100", error: err?.message });
        continue;
      }
    }

    // 2) Windows silent graphical HTML printing (Headless Edge/Chrome -> StandardPrintController PrintDocument)
    if (os === "win32" && job.html) {
      try {
        const printedGraphics = await printHtmlSilentlyWindows(job.html, targetPrinter, copies, paperWidth);
        if (printedGraphics) {
          results.push({ printerName: targetPrinter || "Default", ok: true, via: "windows-html-silent" });
          continue;
        }
      } catch (err: any) {
        console.warn("Windows HTML silent print failed, trying order spooler fallback:", err?.message || err);
      }
    }

    // 3) Fallback: silent OS text spooler if order payload was included
    if (body.order) {
      try {
        const textContent = generateReceiptText(body.order, generalSettings, authUser.name, printerSettings);
        await printDirect(targetPrinter, textContent, copies);
        results.push({ printerName: targetPrinter || "Default", ok: true, via: "system-spooler" });
        continue;
      } catch (err: any) {
        allOk = false;
        results.push({ printerName: targetPrinter || "Default", ok: false, via: "system-spooler", error: err?.message });
        continue;
      }
    }

    allOk = false;
    results.push({
      printerName: targetPrinter || "Default",
      ok: false,
      via: "none",
      error: "تعذر تنفيذ الطباعة الصامتة على الخادم",
    });
  }

  res.json({
    ok: allOk,
    results,
    reason: allOk ? undefined : "print_failed",
    message: allOk ? "تمت الطباعة الصامتة عبر الخادم بنجاح" : (results.find(r => r.error)?.error || "تعذر إكمال الطباعة الصامتة"),
  });
});

router.post("/printers/electron-print", async (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) {
    res.status(401).json({ error: "غير مصرح" });
    return;
  }

  const { order } = req.body as { order: any };
  if (!order) {
    res.status(400).json({ ok: false, message: "بيانات الطلب مطلوبة" });
    return;
  }

  try {
    const printerSettings = getPrinterSettings();
    const generalSettings = getGeneralSettings();
    const deptConfigs = getDepartmentConfigs();

    const deptGroups = getBackendDeptGroups(order, deptConfigs);

    const printJobs: {
      printerName: string;
      content: string;
      copies: number;
      log: {
        orderId: number;
        invoiceNumber: string;
        receiptType: "master" | "department";
        departmentName: string;
        printerName: string;
      };
    }[] = [];

    const mainPrinter = normalizePrinterTarget(printerSettings.mainPrinterName);
    const copiesCount = generalSettings.masterCopiesCount ?? 1;

    const masterText = generateReceiptText(order, generalSettings, authUser.name, printerSettings);
    for (let i = 0; i < copiesCount; i++) {
      const copyLabel = `نسخة ${i + 1}`;
      printJobs.push({
        printerName: mainPrinter,
        content: masterText,
        copies: 1,
        log: {
          orderId: order.id,
          invoiceNumber: order.invoiceNumber,
          receiptType: "master",
          departmentName: copyLabel,
          printerName: mainPrinter || "الطابعة الافتراضية",
        },
      });
    }

    for (const { dept, items } of deptGroups) {
      if (!items.length) continue;
      if (dept.enabled === false) continue;
      const targetPrinter = normalizePrinterTarget(dept.printerName) || mainPrinter;
      const deptText = generateDeptReceiptText(order, dept, items, generalSettings, printerSettings);
      printJobs.push({
        printerName: targetPrinter,
        content: deptText,
        copies: dept.copies || 1,
        log: {
          orderId: order.id,
          invoiceNumber: order.invoiceNumber,
          receiptType: "department",
          departmentName: dept.categoryName ?? "قسم",
          printerName: targetPrinter || "الطابعة الافتراضية",
        },
      });
    }

    const results: any[] = [];
    let overallSuccess = true;

    for (const job of printJobs) {
      let printSuccess = false;
      let attempts = 0;
      const maxAttempts = 2;
      let lastError = "";

      while (attempts < maxAttempts && !printSuccess) {
        attempts++;
        try {
          await printDirect(job.printerName, job.content, job.copies);
          printSuccess = true;
        } catch (err: any) {
          lastError = err?.message ?? "خطأ غير معروف";
          console.error(`Attempt ${attempts} failed for printer ${job.printerName}:`, err);
          if (attempts < maxAttempts) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      }

      const status = printSuccess ? "success" : "failed";
      if (!printSuccess) {
        overallSuccess = false;
      }

      results.push({
        printerName: job.printerName,
        departmentName: job.log.departmentName,
        receiptType: job.log.receiptType,
        status,
        error: printSuccess ? null : lastError,
      });

      try {
        db.prepare(`
          INSERT INTO print_log (order_id, invoice_number, receipt_type, department_name, printer_name, user_id, copies, status, reprint_reason, reprint_count)
          VALUES (?,?,?,?,?,?,?,?,?,?)
        `).run(
          job.log.orderId,
          job.log.invoiceNumber,
          job.log.receiptType,
          job.log.departmentName,
          job.log.printerName,
          authUser.id,
          job.copies,
          status,
          null,
          0,
        );
      } catch (logErr) {
        console.error("Failed to insert print log into DB:", logErr);
      }

      await new Promise((r) => setTimeout(r, 60));
    }

    res.json({
      ok: overallSuccess,
      results,
    });
  } catch (err: any) {
    console.error("Error during background silent printing:", err);
    res.status(500).json({
      ok: false,
      message: err?.message ?? "حدث خطأ غير متوقع أثناء الطباعة الخلفية",
    });
  }
});

export default router;
