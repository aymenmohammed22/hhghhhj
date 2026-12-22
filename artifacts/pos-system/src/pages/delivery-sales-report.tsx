import React, { useEffect, useMemo, useRef, useState } from "react";
import { AdminLayout } from "@/components/admin-layout";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useQuery } from "@tanstack/react-query";
import {
  Printer, Search, Truck, Users, ChevronDown, ChevronLeft,
  FileSpreadsheet, RotateCcw, Calendar, ArrowRight, PackageCheck,
  Maximize2, Minimize2, Eye, FileDown
} from "lucide-react";
import { PrintHeader } from "@/components/print-header";
import { ReportViewerModal } from "@/components/ReportViewerModal";
import { MasterReceiptSlip } from "@/components/receipt";
import { useSystemCurrency } from "@/lib/currency";
import {
  getThermalPrinterConfig,
  buildThermalMarginCssDeclarations,
  printA4Html,
  syncThermalPrinterSettingsCache,
} from "@/lib/printUtils";
import { format, startOfMonth } from "date-fns";
import { Link } from "wouter";

function getAuthHeaders(): HeadersInit {
  const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token") || "";
  return { Authorization: `Bearer ${token}` };
}

function fmt(n: number | null | undefined): string {
  const val = Number(n || 0);
  return val.toLocaleString("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDateTime(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "—", time: "—" };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { date: String(iso).slice(0, 10), time: String(iso).slice(11, 16) || "—" };
  return {
    date: d.toLocaleDateString("en-CA"),
    time: d.toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }),
  };
}

function paymentMethodLabel(pm: string): string {
  if (pm === "cash") return "نقدي";
  if (pm === "card" || pm === "bank") return "شبكة";
  if (pm === "credit") return "آجل";
  if (pm === "split" || pm === "mixed") return "مختلط (سابق)";
  return pm || "نقدي";
}

function escapeHtml(s: any): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export default function DeliverySalesReport() {
  const today = format(new Date(), "yyyy-MM-dd");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [deliveryEmployeeId, setDeliveryEmployeeId] = useState("all");
  const [cashierId, setCashierId] = useState("all");
  const [search, setSearch] = useState("");
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState<Record<number, boolean>>({});
  const [expandAll, setExpandAll] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const nativeFsEnteredRef = useRef(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerHtml, setViewerHtml] = useState("");
  const [viewerThermalHtml, setViewerThermalHtml] = useState("");
  const [viewerTitle, setViewerTitle] = useState("");
  const [selectedModalGroup, setSelectedModalGroup] = useState<{ kind: "driver" | "cashier"; key?: string; cashier_id?: number; title: string; summaryRow: any } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalCashierFilter, setModalCashierFilter] = useState("all");
  const [selectedOrderForPreview, setSelectedOrderForPreview] = useState<any | null>(null);
  const [orderPreviewOpen, setOrderPreviewOpen] = useState(false);

  const { data: settings } = useQuery<any>({
    queryKey: ["settings"],
    queryFn: async () => {
      const r = await fetch("/api/settings", { headers: getAuthHeaders() });
      const d = r.ok ? await r.json() : null;
      if (d && typeof window !== "undefined") {
        try {
          localStorage.setItem("pos_system_settings_v1", JSON.stringify(d));
        } catch {}
      }
      return d;
    },
  });

  const { data: printerSettings } = useQuery<any>({
    queryKey: ["printerSettings"],
    queryFn: async () => {
      const r = await fetch("/api/printer-settings", { headers: getAuthHeaders() });
      const d = r.ok ? await r.json() : null;
      if (d) syncThermalPrinterSettingsCache(d);
      return d;
    },
  });

  const { currency: systemCurrency } = useSystemCurrency();
  const businessName = settings?.businessName || "اسم النشاط التجاري";
  const currency = settings?.currency || systemCurrency;

  const enterFullscreen = async () => {
    setIsFullscreen(true);
    try {
      const docEl = document.documentElement as any;
      if (document.fullscreenEnabled && !document.fullscreenElement && typeof docEl?.requestFullscreen === "function") {
        await docEl.requestFullscreen();
        nativeFsEnteredRef.current = true;
      }
    } catch {
      nativeFsEnteredRef.current = false;
    }
  };

  const exitFullscreen = async () => {
    setIsFullscreen(false);
    nativeFsEnteredRef.current = false;
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
        await document.exitFullscreen();
      }
    } catch {}
  };

  useEffect(() => {
    if (!isFullscreen) {
      document.body.style.overflow = "";
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        exitFullscreen();
      }
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && nativeFsEnteredRef.current) {
        nativeFsEnteredRef.current = false;
        setIsFullscreen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [isFullscreen]);

  const { data, isLoading, refetch } = useQuery<any>({
    queryKey: ["deliverySalesReport", startDate, endDate, deliveryEmployeeId, cashierId, search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (startDate) params.append("startDate", startDate);
      if (endDate) params.append("endDate", endDate);
      if (deliveryEmployeeId && deliveryEmployeeId !== "all") params.append("deliveryEmployeeId", deliveryEmployeeId);
      if (cashierId && cashierId !== "all") params.append("cashierId", cashierId);
      if (search.trim()) params.append("search", search.trim());
      const r = await fetch(`/api/reports/delivery-sales?${params.toString()}`, { headers: getAuthHeaders() });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error || "تعذر تحميل تقرير مبيعات التوصيل");
      }
      return r.json();
    },
  });

  const summary = data?.summary || {
    invoice_count: 0,
    gross_sales: 0,
    subtotal: 0,
    discounts: 0,
    tax: 0,
    total_sales: 0,
    returns_total: 0,
    net_sales: 0,
    cash_total: 0,
    card_total: 0,
    credit_total: 0,
    linked_total: 0,
    unlinked_total: 0,
    linked_count: 0,
    unlinked_count: 0,
    drivers_count: 0,
    cashiers_count: 0,
  };

  const byDriver: any[] = Array.isArray(data?.by_driver) ? data.by_driver : [];
  const byCashier: any[] = Array.isArray(data?.by_cashier) ? data.by_cashier : [];
  const driversList: any[] = Array.isArray(data?.drivers_list) ? data.drivers_list : [];
  const cashiersList: any[] = Array.isArray(data?.cashiers_list) ? data.cashiers_list : [];
  const invoices: any[] = Array.isArray(data?.invoices) ? data.invoices : [];

  const toggleInvoice = (id: number) => {
    setExpandedInvoiceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleExpandAll = () => {
    const next = !expandAll;
    setExpandAll(next);
    const map: Record<number, boolean> = {};
    if (next) {
      invoices.forEach((inv) => {
        map[Number(inv.id)] = true;
      });
    }
    setExpandedInvoiceIds(map);
  };

  const setPresetToday = () => {
    const t = format(new Date(), "yyyy-MM-dd");
    setStartDate(t);
    setEndDate(t);
  };

  const setPresetMonth = () => {
    setStartDate(format(startOfMonth(new Date()), "yyyy-MM-dd"));
    setEndDate(format(new Date(), "yyyy-MM-dd"));
  };

  const selectedDriverName = useMemo(() => {
    if (deliveryEmployeeId === "all") return "الكل";
    if (deliveryEmployeeId === "linked") return "المربوطون بموظفين فقط";
    if (deliveryEmployeeId === "unlinked") return "غير مربوط بموظف";
    return driversList.find((d) => String(d.id) === deliveryEmployeeId)?.name || "موصل محدد";
  }, [deliveryEmployeeId, driversList]);

  const modalInvoices = useMemo(() => {
    if (!selectedModalGroup) return [];
    let list = invoices;
    if (selectedModalGroup.kind === "driver") {
      if (selectedModalGroup.key === "unlinked") {
        list = list.filter((inv) => !inv.is_linked);
      } else if (selectedModalGroup.summaryRow?.delivery_employee_id) {
        const dId = Number(selectedModalGroup.summaryRow.delivery_employee_id);
        list = list.filter((inv) => Number(inv.delivery_employee_id) === dId);
      }
      if (modalCashierFilter !== "all") {
        list = list.filter((inv) => String(inv.cashier_id) === modalCashierFilter);
      }
    } else if (selectedModalGroup.kind === "cashier") {
      list = list.filter((inv) => Number(inv.cashier_id) === Number(selectedModalGroup.cashier_id));
    }
    return list;
  }, [selectedModalGroup, invoices, modalCashierFilter]);

  const buildPrintableDocuments = () => {
    const cfg = getThermalPrinterConfig(printerSettings);
    const ew = cfg.effectivePaperWidth;
    const fs = cfg.fontSize;
    const marginDecls = buildThermalMarginCssDeclarations(cfg);
    const showLogo = settings?.logoUrl && settings?.printLogo !== false && settings?.printLogo !== "false";

    const driverSections = byDriver
      .map((drv) => {
        const cashierRows = (drv.by_cashier || [])
          .map(
            (c: any) => `
            <tr>
              <td>${escapeHtml(c.cashier_name)}</td>
              <td style="text-align:center">${c.invoice_count}</td>
              <td style="text-align:center">${fmt(c.total_sales)}</td>
              <td style="text-align:center;color:#be123c">${fmt(c.returns_total)}</td>
              <td style="text-align:center;font-weight:bold">${fmt(c.net_sales)}</td>
              <td style="text-align:center">${fmt(c.cash_total)}</td>
              <td style="text-align:center">${fmt(c.card_total)}</td>
              <td style="text-align:center">${fmt(c.credit_total)}</td>
            </tr>`
          )
          .join("");
        return `
          <div style="margin-bottom:14px;border:1px solid #cbd5e1;border-radius:6px;padding:8px;">
            <div style="font-weight:bold;font-size:13px;margin-bottom:6px;color:#0f172a;">
              ${escapeHtml(drv.driver_name)} — ${drv.invoice_count} فاتورة | الإجمالي: ${fmt(drv.total_sales)} | المرتجع: ${fmt(drv.returns_total)} | الصافي: ${fmt(drv.net_sales)} ${escapeHtml(currency)}
            </div>
            <table>
              <thead>
                <tr>
                  <th>الكاشير القاطع</th>
                  <th>عدد الفواتير</th>
                  <th>إجمالي المبيعات</th>
                  <th>المرتجعات</th>
                  <th>الصافي</th>
                  <th>نقدي</th>
                  <th>شبكة</th>
                  <th>آجل</th>
                </tr>
              </thead>
              <tbody>${cashierRows}</tbody>
            </table>
          </div>
        `;
      })
      .join("");

    const invoiceRows = invoices
      .map((inv) => {
        const dt = fmtDateTime(inv.created_at);
        const itemsHtml = (inv.items || [])
          .map(
            (it: any) =>
              `<div style="font-size:10px;color:#334155;">• ${escapeHtml(it.product_name)} × ${it.quantity} (${fmt(it.unit_price)}) = <b>${fmt(it.total)}</b></div>`
          )
          .join("");
        return `
          <tr>
            <td style="font-family:monospace;font-weight:bold">#${escapeHtml(inv.invoice_number)}</td>
            <td style="font-family:monospace">${escapeHtml(inv.business_date || dt.date)}<br/><span style="font-size:9px;color:#64748b">${escapeHtml(dt.time)}</span></td>
            <td>${escapeHtml(inv.cashier_name)}</td>
            <td>${escapeHtml(inv.delivery_employee_name || "غير مربوط")}</td>
            <td style="text-align:center">${escapeHtml(paymentMethodLabel(inv.payment_method))}</td>
            <td>${itemsHtml || "—"}</td>
            <td style="text-align:center">${fmt(inv.total)}</td>
            <td style="text-align:center;color:#be123c">${fmt(inv.returned_amount)}</td>
            <td style="text-align:center;font-weight:bold">${fmt(inv.net_total)}</td>
          </tr>
        `;
      })
      .join("");

    const a4Html = `<div data-doc-branded="true" style="font-family:'Tajawal',Tahoma,Arial,sans-serif;direction:rtl;color:#0f172a;font-size:11px;padding:12px;">
      <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:14px;">
        ${showLogo ? `<img src="${escapeHtml(settings.logoUrl)}" alt="Logo" style="max-height:56px;max-width:110px;object-fit:contain;margin:0 auto 4px auto;display:block;" />` : ""}
        <h1 style="font-size:20px;font-weight:900;margin:0 0 4px 0;">${escapeHtml(businessName)}</h1>
        ${(settings?.address || settings?.phone || settings?.taxNumber) ? `<div style="font-size:10px;color:#475569;margin-bottom:4px;">${escapeHtml([settings?.address, settings?.phone ? `هاتف: ${settings.phone}` : "", settings?.taxNumber ? `الرقم الضريبي: ${settings.taxNumber}` : ""].filter(Boolean).join(" • "))}</div>` : ""}
        <h2 style="font-size:15px;font-weight:bold;margin:0 0 3px 0;">تقرير مبيعات حساب التوصيل التفصيلي</h2>
        <div style="font-size:11px;color:#334155;">الفترة: ${escapeHtml(startDate)} إلى ${escapeHtml(endDate)} | حساب التوصيل: ${escapeHtml(selectedDriverName)}</div>
      </div>
      <div style="display:flex;gap:8px;justify-content:space-between;margin-bottom:14px;">
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center;"><div>إجمالي فواتير التوصيل</div><div style="font-size:14px;font-weight:bold;margin-top:2px;">${summary.invoice_count}</div></div>
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center;"><div>إجمالي المبيعات</div><div style="font-size:14px;font-weight:bold;margin-top:2px;">${fmt(summary.total_sales)} ${escapeHtml(currency)}</div></div>
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center;"><div>المربوط بالموصلين</div><div style="font-size:14px;font-weight:bold;margin-top:2px;">${fmt(summary.linked_total)} ${escapeHtml(currency)}</div></div>
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center;"><div>المرتجعات</div><div style="font-size:14px;font-weight:bold;margin-top:2px;color:#be123c;">${fmt(summary.returns_total)} ${escapeHtml(currency)}</div></div>
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center;"><div>صافي مبيعات التوصيل</div><div style="font-size:14px;font-weight:bold;margin-top:2px;color:#059669;">${fmt(summary.net_sales)} ${escapeHtml(currency)}</div></div>
      </div>
      <h3 style="font-size:13px;margin:12px 0 6px 0;border-bottom:2px solid #0f172a;padding-bottom:3px;">أولاً: التفصيل حسب الموصل (مقسم حسب الكاشير)</h3>
      ${driverSections || "<div>لا توجد بيانات</div>"}
      <h3 style="font-size:13px;margin:14px 0 6px 0;border-bottom:2px solid #0f172a;padding-bottom:3px;">ثانياً: جدول الفواتير التفصيلي بكامل المحتوى</h3>
      <table style="width:100%;border-collapse:collapse;font-size:11px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #cbd5e1;padding:5px;">رقم الفاتورة</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">التاريخ والوقت</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">الكاشير</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">الموصل / الكابتن</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">الدفع</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">تفاصيل ومحتوى الفاتورة</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">الإجمالي</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">المرتجع</th>
            <th style="border:1px solid #cbd5e1;padding:5px;">الصافي</th>
          </tr>
        </thead>
        <tbody>${invoiceRows || `<tr><td colspan="9" style="text-align:center;padding:8px;">لا توجد فواتير</td></tr>`}</tbody>
      </table>
    </div>`;

    const thermalHtml = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8" /><title>تقرير مبيعات التوصيل - ${cfg.paperWidth}mm</title><style>
      @page{size:${ew}mm auto;margin:0mm !important;}
      *{box-sizing:border-box !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}
      html,body{width:${ew}mm !important;max-width:${ew}mm !important;margin:0 !important;padding:0 !important;background:#fff !important;color:#000 !important;font-family:'Tajawal',Tahoma,Arial,sans-serif !important;direction:rtl !important;}
      .slip{${marginDecls}display:block !important;font-family:'Tajawal',Tahoma,Arial,sans-serif !important;color:#000 !important;}
      table{width:100% !important;border-collapse:collapse !important;table-layout:fixed !important;font-size:${Math.max(8.5, fs - 1)}px !important;}
      th,td{border:1px solid #000 !important;padding:2px !important;word-break:break-word !important;}
    </style></head><body><div class="slip">
      <div style="text-align:center;border-bottom:1.5px dashed #000;padding-bottom:4px;margin-bottom:6px;">
        <div style="font-size:${fs + 3}px;font-weight:900;">${escapeHtml(businessName)}</div>
        <div style="font-size:${fs + 1}px;font-weight:bold;">تقرير مبيعات حساب التوصيل التفصيلي</div>
        <div style="font-size:${Math.max(8.5, fs - 1)}px;">${escapeHtml(startDate)} إلى ${escapeHtml(endDate)}</div>
      </div>
      <div style="font-weight:900;border-bottom:1px solid #000;padding-bottom:4px;margin-bottom:5px;font-size:${fs}px;">
        <div style="display:flex;justify-content:space-between;"><span>الفواتير:</span><span>${summary.invoice_count}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>الإجمالي:</span><span>${fmt(summary.total_sales)} ${escapeHtml(currency)}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>المرتجع:</span><span>${fmt(summary.returns_total)} ${escapeHtml(currency)}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>الصافي:</span><span>${fmt(summary.net_sales)} ${escapeHtml(currency)}</span></div>
      </div>
      ${byDriver.map((drv) => `
        <div style="margin-bottom:6px;border-bottom:1px dashed #000;padding-bottom:3px;">
          <div style="display:flex;justify-content:space-between;font-weight:900;"><span>${escapeHtml(drv.driver_name)} (${drv.invoice_count})</span><span>${fmt(drv.net_sales)}</span></div>
          ${(drv.by_cashier || []).map((c: any) => `<div style="display:flex;justify-content:space-between;font-size:${Math.max(8, fs - 1.5)}px;padding-right:4px;"><span>• ${escapeHtml(c.cashier_name)} (${c.invoice_count})</span><span>${fmt(c.net_sales)}</span></div>`).join("")}
        </div>
      `).join("")}
      <table>
        <thead><tr><th style="text-align:right">الفاتورة / الكاشير</th><th style="text-align:center">الدفع</th><th style="text-align:left">الصافي</th></tr></thead>
        <tbody>
          ${invoices.slice(0, 80).map((inv) => `<tr>
            <td style="text-align:right"><b>#${escapeHtml(inv.invoice_number)}</b><br/><span style="font-size:${Math.max(8, fs - 2)}px">${escapeHtml(inv.cashier_name)}</span></td>
            <td style="text-align:center">${escapeHtml(paymentMethodLabel(inv.payment_method))}</td>
            <td style="text-align:left;font-weight:bold">${fmt(inv.net_total)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div></body></html>`;

    return { a4Html, thermalHtml };
  };

  const openFullscreenReportPreview = () => {
    const { a4Html, thermalHtml } = buildPrintableDocuments();
    setViewerHtml(a4Html);
    setViewerThermalHtml(thermalHtml);
    setViewerTitle(`تقرير مبيعات حساب التوصيل التفصيلي (${startDate} إلى ${endDate})`);
    setViewerOpen(true);
  };

  const handlePrint = () => {
    const { a4Html } = buildPrintableDocuments();
    printA4Html(a4Html, `تقرير مبيعات حساب التوصيل التفصيلي (${startDate} - ${endDate})`, {
      isThermal: false,
      fallbackToBrowserPrint: true,
    });
  };

  return (
    <AdminLayout>
      <div
        className={
          isFullscreen
            ? "fixed inset-0 z-[60] bg-slate-50 overflow-y-auto p-4 sm:p-6 space-y-5 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
            : "p-5 max-w-full mx-auto space-y-5"
        }
        dir="rtl"
      >
        {/* Fullscreen Top Sticky Control Bar */}
        {isFullscreen && (
          <div className="sticky top-0 z-30 bg-white/95 backdrop-blur border border-emerald-200 rounded-xl px-4 py-2.5 shadow-md flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-black text-slate-900 truncate">
                  استعراض تقرير مبيعات حساب التوصيل التفصيلي (شاشة كاملة)
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  الفترة: {startDate} إلى {endDate} • الموصل: {selectedDriverName} • عدد الفواتير: {summary.invoice_count}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleToggleExpandAll} className="gap-1.5 text-xs">
                <PackageCheck className="w-3.5 h-3.5" />
                {expandAll ? "طي جميع الفواتير" : "عرض محتوى الفواتير"}
              </Button>
              <Button type="button" size="sm" onClick={handlePrint} className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700">
                <Printer className="w-3.5 h-3.5" />
                طباعة التقرير
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={exitFullscreen}
                className="gap-1.5 text-xs font-bold"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                إغلاق الشاشة الكاملة (Esc)
              </Button>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="flex flex-wrap justify-between items-center gap-3 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-sm">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-800">تقرير مبيعات حساب التوصيل التفصيلي</h1>
              <p className="text-sm text-slate-500">
                عرض مبيعات التوصيل مفصلة لكل موصل ومقسمة حسب الكاشير القاطع للفاتورة، مع محتوى كل فاتورة والوقت والتاريخ والمرتجعات
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isFullscreen && (
              <Link href="/reports/cashier-statement">
                <Button variant="outline" className="gap-2 border-indigo-200 text-indigo-700 hover:bg-indigo-50">
                  <ArrowRight className="w-4 h-4" />
                  جرد ومطابقة الكاشير
                </Button>
              </Link>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={openFullscreenReportPreview}
              className="gap-2 border-purple-300 text-purple-800 bg-purple-50/70 hover:bg-purple-100 font-bold"
            >
              <FileDown className="w-4 h-4" />
              معاينة للطباعة / PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={isFullscreen ? exitFullscreen : enterFullscreen}
              className="gap-2 border-blue-300 text-blue-800 bg-blue-50/70 hover:bg-blue-100 font-bold"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              {isFullscreen ? "الخروج من الشاشة الكاملة" : "استعراض بشاشة كاملة"}
            </Button>
            <Button onClick={handlePrint} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
              <Printer className="w-4 h-4" />
              طباعة التقرير التفصيلي
            </Button>
          </div>
        </div>

        {/* Filters */}
        <Card className="print:hidden border-slate-200 shadow-sm">
          <CardContent className="p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">من تاريخ</label>
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">إلى تاريخ</label>
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">الموصل / الكابتن</label>
                <Select value={deliveryEmployeeId} onValueChange={setDeliveryEmployeeId}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="الكل" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">الكل (مربوط وغير مربوط)</SelectItem>
                    <SelectItem value="linked">المربوطون بموظف فقط</SelectItem>
                    <SelectItem value="unlinked">غير مربوط بموظف فقط</SelectItem>
                    {driversList.map((d) => (
                      <SelectItem key={d.id} value={String(d.id)}>
                        {d.name} {d.account_code ? `(${d.account_code})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">الكاشير القاطع</label>
                <Select value={cashierId} onValueChange={setCashierId}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="الكل" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">جميع الكاشيرات</SelectItem>
                    {cashiersList.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">بحث (رقم فاتورة / عميل / اسم)</label>
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث..."
                  className="h-9"
                />
              </div>
              <Button onClick={() => refetch()} className="gap-2 h-9 bg-slate-800 hover:bg-slate-900">
                <Search className="w-4 h-4" />
                عرض التقرير
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" variant="outline" onClick={setPresetToday} className="h-7 text-xs gap-1">
                <Calendar className="w-3 h-3" /> اليوم
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={setPresetMonth} className="h-7 text-xs gap-1">
                <Calendar className="w-3 h-3" /> هذا الشهر
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleToggleExpandAll}
                className="h-7 text-xs gap-1 mr-auto"
              >
                <PackageCheck className="w-3 h-3" />
                {expandAll ? "طي جميع الفواتير" : "عرض محتوى جميع الفواتير"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Printable Header */}
        <div className="hidden print:block mb-4">
          <PrintHeader
            documentTitle="تقرير مبيعات حساب التوصيل التفصيلي"
            dateStr={`من: ${startDate} إلى: ${endDate} | الموصل: ${selectedDriverName}`}
          />
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <Card className="border-slate-200">
            <CardContent className="p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">إجمالي مبيعات التوصيل</div>
              <div className="text-xl font-black font-mono text-slate-900 mt-1">{fmt(summary.total_sales)}</div>
              <div className="text-[10px] text-slate-500">{summary.invoice_count} فاتورة | {summary.cashiers_count} كاشير</div>
            </CardContent>
          </Card>
          <Card className="border-emerald-200 bg-emerald-50/40">
            <CardContent className="p-3.5">
              <div className="text-[11px] font-semibold text-emerald-800">مربوط بحساب الموصلين</div>
              <div className="text-xl font-black font-mono text-emerald-700 mt-1">{fmt(summary.linked_total)}</div>
              <div className="text-[10px] text-emerald-700">{summary.linked_count} فاتورة | {summary.drivers_count} موصل</div>
            </CardContent>
          </Card>
          <Card className="border-amber-200 bg-amber-50/40">
            <CardContent className="p-3.5">
              <div className="text-[11px] font-semibold text-amber-800">توصيل غير مربوط بموظف</div>
              <div className="text-xl font-black font-mono text-amber-700 mt-1">{fmt(summary.unlinked_total)}</div>
              <div className="text-[10px] text-amber-700">{summary.unlinked_count} فاتورة (محسوبة على الكاشير)</div>
            </CardContent>
          </Card>
          <Card className="border-rose-200 bg-rose-50/30">
            <CardContent className="p-3.5">
              <div className="text-[11px] font-semibold text-rose-800">مرتجعات التوصيل المعتمدة</div>
              <div className="text-xl font-black font-mono text-rose-600 mt-1">{fmt(summary.returns_total)}</div>
              <div className="text-[10px] text-rose-700">تُخصم من صافي حساب التوصيل</div>
            </CardContent>
          </Card>
          <Card className="border-indigo-300 bg-indigo-50/50">
            <CardContent className="p-3.5">
              <div className="text-[11px] font-bold text-indigo-900">صافي مبيعات التوصيل</div>
              <div className="text-xl font-black font-mono text-indigo-700 mt-1">{fmt(summary.net_sales)}</div>
              <div className="text-[10px] text-indigo-700">ن: {fmt(summary.cash_total)} | ش: {fmt(summary.card_total)} | آ: {fmt(summary.credit_total)}</div>
            </CardContent>
          </Card>
        </div>

        {/* Driver Summary (Matching Cashier Sales UI) */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="py-2.5 border-b bg-slate-50">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-700" />
              أولاً: مبيعات التوصيل حسب الموصل / الحساب (انقر لعرض الفواتير)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 border-b">
                <tr>
                  <th className="text-right p-3 font-semibold">الموصل / حساب التوصيل</th>
                  <th className="text-center p-3 font-semibold">الفواتير</th>
                  <th className="text-left p-3 font-semibold">إجمالي المبيعات</th>
                  <th className="text-left p-3 font-semibold text-emerald-700">صافي المبيعات</th>
                  <th className="text-left p-3 font-semibold">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-500">جاري تحميل بيانات التوصيل...</td></tr>
                ) : byDriver.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-500">لا توجد فواتير توصيل مسجلة في هذه الفترة</td></tr>
                ) : (
                  byDriver.map((drv) => (
                    <tr
                      key={drv.key}
                      className="hover:bg-muted/50 cursor-pointer transition-colors"
                      onClick={() => {
                        setModalCashierFilter("all");
                        setSelectedModalGroup({ kind: "driver", key: drv.key, title: drv.driver_name, summaryRow: drv });
                        setModalOpen(true);
                      }}
                    >
                      <td className="p-3 font-semibold flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">
                          {drv.driver_name?.charAt(0)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900">{drv.driver_name}</div>
                          <div className="text-xs text-muted-foreground">{drv.invoice_count || 0} فاتورة مسجلة (انقر لعرض الفواتير)</div>
                        </div>
                      </td>
                      <td className="p-3 text-center font-mono">{drv.invoice_count || 0}</td>
                      <td className="p-3 text-left font-bold font-mono text-slate-900">{fmt(drv.total_sales)} {currency}</td>
                      <td className="p-3 text-left font-bold font-mono text-emerald-600">{fmt(drv.net_sales)} {currency}</td>
                      <td className="p-3 text-left">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            setModalCashierFilter("all");
                            setSelectedModalGroup({ kind: "driver", key: drv.key, title: drv.driver_name, summaryRow: drv });
                            setModalOpen(true);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          عرض الفواتير
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Flat Cashier Breakdown (Matching Cashier Sales UI) */}
        {byCashier.length > 0 && (
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="py-2.5 border-b bg-slate-50">
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600" />
                ثانياً: ملخص مبيعات التوصيل حسب كل كاشير (انقر لعرض الفواتير)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="text-right p-3 font-semibold">المستخدم / الكاشير</th>
                    <th className="text-center p-3 font-semibold">الفواتير</th>
                    <th className="text-left p-3 font-semibold">إجمالي المبيعات</th>
                    <th className="text-left p-3 font-semibold text-emerald-700">صافي المبيعات</th>
                    <th className="text-left p-3 font-semibold">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {byCashier.map((c) => (
                    <tr
                      key={c.cashier_id}
                      className="hover:bg-muted/50 cursor-pointer transition-colors"
                      onClick={() => {
                        setModalCashierFilter("all");
                        setSelectedModalGroup({ kind: "cashier", cashier_id: c.cashier_id, title: c.cashier_name, summaryRow: c });
                        setModalOpen(true);
                      }}
                    >
                      <td className="p-3 font-semibold flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">
                          {c.cashier_name?.charAt(0)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900">{c.cashier_name}</div>
                          <div className="text-xs text-muted-foreground">{c.invoice_count || 0} فاتورة مسجلة (انقر لعرض الفواتير)</div>
                        </div>
                      </td>
                      <td className="p-3 text-center font-mono">{c.invoice_count || 0}</td>
                      <td className="p-3 text-left font-bold font-mono text-slate-900">{fmt(c.total_sales)} {currency}</td>
                      <td className="p-3 text-left font-bold font-mono text-emerald-600">{fmt(c.net_sales)} {currency}</td>
                      <td className="p-3 text-left">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            setModalCashierFilter("all");
                            setSelectedModalGroup({ kind: "cashier", cashier_id: c.cashier_id, title: c.cashier_name, summaryRow: c });
                            setModalOpen(true);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          عرض الفواتير
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {/* Detailed Expandable Invoices Table */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="py-2.5 border-b bg-slate-50 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-slate-700" />
              ثالثاً: سجل فواتير التوصيل التفصيلي (اضغط على أي فاتورة لعرض كامل محتوياتها وأصنافها)
            </CardTitle>
            <Badge variant="outline" className="font-mono text-xs">{invoices.length} فاتورة</Badge>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table className="min-w-max text-xs">
              <TableHeader className="bg-slate-100">
                <TableRow>
                  <TableHead className="w-8 print:hidden" />
                  <TableHead className="text-right">رقم الفاتورة</TableHead>
                  <TableHead className="text-right">التاريخ والوقت</TableHead>
                  <TableHead className="text-right">الكاشير الذي قطع</TableHead>
                  <TableHead className="text-right">الموصل / الكابتن</TableHead>
                  <TableHead className="text-center">طريقة الدفع</TableHead>
                  <TableHead className="text-center">الأصناف</TableHead>
                  <TableHead className="text-center">الإجمالي</TableHead>
                  <TableHead className="text-center">الخصم</TableHead>
                  <TableHead className="text-center">المرتجع</TableHead>
                  <TableHead className="text-center font-bold bg-slate-200/70">الصافي</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="text-center py-8 text-slate-400">
                      لا توجد فواتير توصيل مطابقة للفلتر المحدد
                    </TableCell>
                  </TableRow>
                ) : (
                  invoices.map((inv) => {
                    const isOpen = Boolean(expandedInvoiceIds[Number(inv.id)]);
                    const dt = fmtDateTime(inv.created_at);
                    return (
                      <React.Fragment key={inv.id}>
                        <TableRow
                          className={`cursor-pointer hover:bg-emerald-50/40 ${isOpen ? "bg-emerald-50/30" : ""}`}
                          onClick={() => toggleInvoice(Number(inv.id))}
                        >
                          <TableCell className="text-center print:hidden">
                            {isOpen ? (
                              <ChevronDown className="w-4 h-4 text-emerald-700 mx-auto" />
                            ) : (
                              <ChevronLeft className="w-4 h-4 text-slate-400 mx-auto" />
                            )}
                          </TableCell>
                          <TableCell className="font-mono font-bold text-indigo-700">
                            #{inv.invoice_number}
                            {inv.daily_order_number ? (
                              <span className="text-[10px] text-slate-400 block">يومي: #{inv.daily_order_number}</span>
                            ) : null}
                          </TableCell>
                          <TableCell className="font-mono text-[11px]">
                            <div className="font-semibold text-slate-800">{inv.business_date || dt.date}</div>
                            <div className="text-[10px] text-slate-500">{dt.time}</div>
                          </TableCell>
                          <TableCell className="font-semibold text-slate-800">{inv.cashier_name}</TableCell>
                          <TableCell>
                            {inv.is_linked ? (
                              <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 text-[10px]">
                                {inv.delivery_employee_name}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="border-amber-300 text-amber-800 bg-amber-50 text-[10px]">
                                غير مربوط (على الكاشير)
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge variant="outline" className="text-[10px]">
                              {paymentMethodLabel(inv.payment_method)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-center font-mono">{inv.items?.length || 0}</TableCell>
                          <TableCell className="text-center font-mono font-semibold">{fmt(inv.total)}</TableCell>
                          <TableCell className="text-center font-mono text-amber-700">{inv.discount > 0 ? fmt(inv.discount) : "—"}</TableCell>
                          <TableCell className="text-center font-mono text-rose-600">{inv.returned_amount > 0 ? fmt(inv.returned_amount) : "—"}</TableCell>
                          <TableCell className="text-center font-mono font-black text-emerald-800 bg-slate-50">{fmt(inv.net_total)}</TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow className="bg-slate-50/90 hover:bg-slate-50/90">
                            <TableCell colSpan={11} className="p-3">
                              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b pb-2">
                                  <div className="font-bold text-slate-800">
                                    محتويات الفاتورة #{inv.invoice_number} — قطعها الكاشير: <span className="text-indigo-700">{inv.cashier_name}</span>
                                    {inv.customer_name ? ` | العميل: ${inv.customer_name}` : ""}
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    {inv.business_date || dt.date} — {dt.time}
                                  </div>
                                </div>

                                <Table className="text-xs border">
                                  <TableHeader className="bg-slate-100">
                                    <TableRow>
                                      <TableHead className="text-right">الصنف</TableHead>
                                      <TableHead className="text-right">التصنيف</TableHead>
                                      <TableHead className="text-center">الكمية</TableHead>
                                      <TableHead className="text-center">سعر الوحدة</TableHead>
                                      <TableHead className="text-center">الإجمالي</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {(inv.items || []).map((it: any, idx: number) => (
                                      <TableRow key={idx}>
                                        <TableCell className="font-semibold">{it.product_name}</TableCell>
                                        <TableCell className="text-slate-500">{it.category_name || "—"}</TableCell>
                                        <TableCell className="text-center font-mono">{it.quantity}</TableCell>
                                        <TableCell className="text-center font-mono">{fmt(it.unit_price)}</TableCell>
                                        <TableCell className="text-center font-mono font-bold">{fmt(it.total)}</TableCell>
                                      </TableRow>
                                    ))}
                                  </TableBody>
                                </Table>

                                {inv.note && (
                                  <div className="text-[11px] text-slate-600 bg-slate-50 border rounded px-2.5 py-1.5">
                                    <span className="font-bold">ملاحظة:</span> {inv.note}
                                  </div>
                                )}

                                {Array.isArray(inv.returns) && inv.returns.length > 0 && (
                                  <div className="bg-rose-50/70 border border-rose-200 rounded p-2 text-xs space-y-1">
                                    <div className="font-bold text-rose-800 flex items-center gap-1.5">
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      مرتجعات معتمدة على هذه الفاتورة:
                                    </div>
                                    {inv.returns.map((rr: any) => (
                                      <div key={rr.id} className="flex flex-wrap justify-between gap-2 text-rose-900">
                                        <span>مرتجع #{rr.return_number} {rr.reason ? `— ${rr.reason}` : ""}</span>
                                        <span className="font-mono font-bold">-{fmt(rr.total_refund)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                <div className="flex flex-wrap justify-end gap-4 text-xs pt-1 border-t">
                                  <span>الفرعي: <b className="font-mono">{fmt(inv.subtotal)}</b></span>
                                  <span>الضريبة: <b className="font-mono">{fmt(inv.tax)}</b></span>
                                  <span>الخصم: <b className="font-mono text-amber-700">{fmt(inv.discount)}</b></span>
                                  <span>الإجمالي: <b className="font-mono">{fmt(inv.total)}</b></span>
                                  {inv.returned_amount > 0 && (
                                    <span>المرتجع: <b className="font-mono text-rose-700">-{fmt(inv.returned_amount)}</b></span>
                                  )}
                                  <span className="text-emerald-800">الصافي: <b className="font-mono">{fmt(inv.net_total)}</b></span>
                                </div>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Invoices Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center justify-between gap-2">
              <span>🚚 فواتير التوصيل: <span className="text-primary">{selectedModalGroup?.title}</span></span>
              <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={() => { setModalOpen(false); openFullscreenReportPreview(); }}>
                <Maximize2 className="w-3.5 h-3.5" /> معاينة بشاشة كاملة / PDF
              </Button>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            {selectedModalGroup?.kind === "driver" && Array.isArray(selectedModalGroup.summaryRow?.by_cashier) && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setModalCashierFilter("all")}
                  className={`px-2.5 py-1 rounded text-xs font-bold border ${modalCashierFilter === "all" ? "bg-primary text-white border-primary" : "bg-white"}`}
                >
                  الكل ({selectedModalGroup.summaryRow.invoice_count})
                </button>
                {selectedModalGroup.summaryRow.by_cashier.map((c: any) => (
                  <button
                    key={c.cashier_id}
                    type="button"
                    onClick={() => setModalCashierFilter(String(c.cashier_id))}
                    className={`px-2.5 py-1 rounded text-xs font-bold border ${modalCashierFilter === String(c.cashier_id) ? "bg-primary text-white border-primary" : "bg-white"}`}
                  >
                    {c.cashier_name} ({c.invoice_count} فاتورة • {fmt(c.net_sales)} {currency})
                  </button>
                ))}
              </div>
            )}
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-100 border-b font-bold">
                  <tr>
                    <th className="p-2.5">رقم الفاتورة</th>
                    <th className="p-2.5">الكاشير</th>
                    <th className="p-2.5">التاريخ والوقت</th>
                    <th className="p-2.5 text-left">الصافي ({currency})</th>
                    <th className="p-2.5 text-center">معاينة</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {modalInvoices.map((inv: any) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="p-2.5 font-mono font-bold text-blue-600">#{inv.invoice_number}</td>
                      <td className="p-2.5">{inv.cashier_name}</td>
                      <td className="p-2.5 font-mono text-xs">{inv.business_date || String(inv.created_at || "").slice(0, 10)} {String(inv.created_at || "").slice(11, 16)}</td>
                      <td className="p-2.5 text-left font-bold font-mono text-emerald-700">{fmt(inv.net_total)}</td>
                      <td className="p-2.5 text-center">
                        <Button
                          size="sm"
                          className="h-7 text-xs gap-1"
                          onClick={() => {
                            setSelectedOrderForPreview({
                              id: inv.id,
                              invoiceNumber: inv.invoice_number,
                              dailyOrderNumber: inv.daily_order_number,
                              orderType: "delivery",
                              paymentMethod: inv.payment_method,
                              subtotal: inv.subtotal,
                              discount: inv.discount,
                              tax: inv.tax,
                              total: inv.total,
                              customerName: inv.customer_name,
                              deliveryEmployeeName: inv.delivery_employee_name,
                              cashierName: inv.cashier_name,
                              note: inv.note,
                              createdAt: inv.created_at,
                              items: (inv.items || []).map((it: any) => ({
                                productId: it.product_id,
                                productName: it.product_name,
                                quantity: it.quantity,
                                unitPrice: it.unit_price,
                                total: it.total,
                                categoryName: it.category_name,
                              })),
                            });
                            setOrderPreviewOpen(true);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" /> معاينة الفاتورة
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={orderPreviewOpen} onOpenChange={setOrderPreviewOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-center">معاينة محتوى الفاتورة التفصيلي</DialogTitle>
          </DialogHeader>
          {selectedOrderForPreview && (
            <div className="bg-white p-2 rounded border shadow-inner">
              <div id="delivery-order-preview-slip">
                <MasterReceiptSlip order={selectedOrderForPreview} settings={{ ...(settings || {}), ...(printerSettings || {}) }} cashierName={selectedOrderForPreview?.cashierName} />
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const slipNode = document.getElementById("delivery-order-preview-slip");
                    if (!slipNode) return;
                    const cfg = getThermalPrinterConfig(printerSettings);
                    const ew = cfg.effectivePaperWidth;
                    const origin = window.location.origin;
                    const headStyles: string[] = [];
                    document.querySelectorAll('link[rel="stylesheet"], style').forEach(node => {
                      if (node.tagName === "LINK") {
                        const href = node.getAttribute("href");
                        if (href) {
                          const absHref = href.startsWith("/") ? `${origin}${href}` : href;
                          headStyles.push(`<link rel="stylesheet" href="${absHref}" />`);
                        }
                      } else {
                        headStyles.push(`<style>${node.textContent || ""}</style>`);
                      }
                    });
                    const marginDecls = buildThermalMarginCssDeclarations(cfg);
                    const normalizedSlip = slipNode.innerHTML.replace(
                      /(<img[^>]*\ssrc=["'])(\/[^"']+)(["'])/gi,
                      (_m, p1, p2, p3) => `${p1}${origin}${p2}${p3}`
                    );
                    const invoiceLabel = selectedOrderForPreview.invoiceNumber || selectedOrderForPreview.id;
                    const docHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><base href="${origin}/" /><title>فاتورة #${invoiceLabel}</title>${headStyles.join("\n")}<style>@page{size:${ew}mm auto;margin:0mm !important;}html,body{width:${ew}mm !important;max-width:${ew}mm !important;margin:0 !important;padding:0 !important;background:#fff !important;color:#000 !important;}.receipt-slip,.receipt-slip-alt,.receipt-slip-shape3{${marginDecls}}</style></head><body dir="rtl">${normalizedSlip}</body></html>`;
                    printA4Html(docHtml, `فاتورة #${invoiceLabel}`, { isThermal: true, fallbackToBrowserPrint: true });
                  }}
                >
                  <Printer className="w-3.5 h-3.5 ml-1" />
                  طباعة الفاتورة
                </Button>
                <Button size="sm" onClick={() => setOrderPreviewOpen(false)}>إغلاق</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ReportViewerModal
        isOpen={viewerOpen}
        onClose={() => setViewerOpen(false)}
        htmlContent={viewerHtml}
        thermalHtmlContent={viewerThermalHtml}
        title={viewerTitle}
      />
    </AdminLayout>
  );
}
