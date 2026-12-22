import React, { useEffect, useMemo, useRef, useState } from "react";
import { AdminLayout } from "@/components/admin-layout";
import { useGetSalesReport, useGetPrintersList } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from "recharts";
import { Printer, Download, TrendingUp, ShoppingBag, Users, Tag, Maximize2, FileDown, Eye, RotateCcw, Utensils, Search, Truck, ChevronDown, ChevronLeft } from "lucide-react";
import { useLocation } from "wouter";
import { ReportViewerModal } from "@/components/ReportViewerModal";
import { saveA4PdfToFile, getThermalPrinterConfig, buildThermalMarginCssDeclarations, getThermalSlipInlineStyle, printA4Html, syncThermalPrinterSettingsCache } from "@/lib/printUtils";
import { MasterReceiptSlip } from "@/components/receipt";
import { useSystemCurrency } from "@/lib/currency";

const COLORS = ["#1e3a5f", "#3b82f6", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6", "#ef4444", "#06b6d4"];

type Tab = "sales" | "cashier" | "delivery_sales" | "warehouse_sales" | "product" | "category" | "payment" | "purchases" | "inventory" | "expenses" | "shifts" | "tax" | "waste" | "staff_meals";

const TAB_LABELS: Record<Tab, string> = {
  sales: "المبيعات اليومية",
  cashier: "مبيعات نقطة المبيعات (الكاشير)",
  delivery_sales: "مبيعات حساب التوصيل التفصيلي",
  warehouse_sales: "مبيعات فواتير المبيعات المخزنية",
  product: "بالمنتج",
  category: "بالفئة",
  payment: "بطريقة الدفع",
  purchases: "المشتريات والموردون",
  inventory: "تقييم المخزون",
  expenses: "المصروفات التشغيلية",
  shifts: "المناوبات وتصفيات الصندوق",
  tax: "الإقرار الضريبي (VAT)",
  waste: "الهدر والتالف",
  staff_meals: "تغذية العمال",
};

function fetchWithAuth<T>(url: string): Promise<T> {
  const token = (typeof window !== "undefined" ? (sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token")) : "") ?? "";
  return fetch(url, { headers: { Authorization: `Bearer ${token}` } }).then(async r => {
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${r.status}`);
    }
    return r.json();
  });
}

function fmt(n: number) { return Number(n ?? 0).toLocaleString("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

export default function Reports() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const localToday = `${year}-${month}-${day}`;
  const localStartOfMonth = `${year}-${month}-01`;

  const [startDate, setStartDate] = useState(localStartOfMonth);
  const [endDate, setEndDate] = useState(localToday);

  const setTodayFilter = () => {
    setStartDate(localToday);
    setEndDate(localToday);
  };
  const setMonthFilter = () => {
    setStartDate(localStartOfMonth);
    setEndDate(localToday);
  };
  const setAllTimeFilter = () => {
    setStartDate("2026-01-01");
    setEndDate("2030-12-31");
  };
  const [location] = useLocation();
  const [groupBy, setGroupBy] = useState<"day" | "month" | "year">("day");
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window !== "undefined") {
      const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
      if (t && t in TAB_LABELS) return t;
    }
    return "sales";
  });

  useEffect(() => {
    const syncTab = () => {
      const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
      if (t && t in TAB_LABELS) {
        setTab(t);
      }
    };
    syncTab();
    window.addEventListener("popstate", syncTab);
    return () => window.removeEventListener("popstate", syncTab);
  }, [location]);

  const [showPrintDlg, setShowPrintDlg] = useState(false);
  const [selectedPrinter, setSelectedPrinter] = useState("__window__");
  const [printPaperFormat, setPrintPaperFormat] = useState<"80mm" | "a4">("a4");
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerHtml, setViewerHtml] = useState("");
  const [viewerThermalHtml, setViewerThermalHtml] = useState("");
  const [viewerTitle, setViewerTitle] = useState("");
  const printRef = useRef<HTMLDivElement>(null);
  const thermalPrintRef = useRef<HTMLDivElement>(null);
  const a4PrintRef = useRef<HTMLDivElement>(null);

  const [selectedCashier, setSelectedCashier] = useState<any | null>(null);
  const [cashierOrdersModalOpen, setCashierOrdersModalOpen] = useState(false);
  const [selectedOrderForPreview, setSelectedOrderForPreview] = useState<any | null>(null);
  const [orderPreviewModalOpen, setOrderPreviewModalOpen] = useState(false);

  // Delivery sales tab states
  const [deliveryDriverFilter, setDeliveryDriverFilter] = useState<string>("all");
  const [deliveryCashierFilter, setDeliveryCashierFilter] = useState<string>("all");
  const [deliverySearch, setDeliverySearch] = useState<string>("");
  const [selectedDeliveryAccount, setSelectedDeliveryAccount] = useState<{
    kind: "driver" | "cashier";
    key?: string;
    cashier_id?: number;
    title: string;
    subtitle?: string;
    summaryRow: any;
  } | null>(null);
  const [deliveryOrdersModalOpen, setDeliveryOrdersModalOpen] = useState(false);
  const [deliveryModalCashierFilter, setDeliveryModalCashierFilter] = useState<string>("all");
  const [expandedDeliveryInvoiceIds, setExpandedDeliveryInvoiceIds] = useState<Record<number, boolean>>({});

  const { data: cashierOrders = [], isLoading: isCashierOrdersLoading } = useQuery<any[]>({
    queryKey: ["cashier-orders", selectedCashier?.userId, startDate, endDate],
    queryFn: () => fetchWithAuth(`/api/orders?userId=${selectedCashier?.userId}&startDate=${startDate}&endDate=${endDate}`),
    enabled: Boolean(selectedCashier?.userId && cashierOrdersModalOpen)
  });

  const buildThermalReportDocumentHtml = (innerBodyHtml: string, cfg: ReturnType<typeof getThermalPrinterConfig>, docTitle: string) => {
    const ew = cfg.effectivePaperWidth;
    const fs = cfg.fontSize;
    const marginDecls = buildThermalMarginCssDeclarations(cfg);
    return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8" />
  <title>${docTitle}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&family=Tajawal:wght@500;700;800;900&display=swap');
    @page { size: ${ew}mm auto; margin: 0mm !important; }
    * { box-sizing: border-box !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body {
      width: ${ew}mm !important;
      max-width: ${ew}mm !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      font-family: 'Tajawal', Tahoma, Arial, sans-serif !important;
      direction: rtl !important;
      overflow: visible !important;
    }
    .report-paper-frame {
      width: ${ew}mm !important;
      max-width: ${ew}mm !important;
      margin: 0 !important;
      padding: 0 !important;
      display: flow-root !important;
      background: #ffffff !important;
    }
    .report-thermal-slip {
      ${marginDecls}
      display: block !important;
      font-family: 'Tajawal', Tahoma, Arial, sans-serif !important;
      color: #000000 !important;
      direction: rtl !important;
      text-align: right !important;
      background: #ffffff !important;
    }
    .report-thermal-slip table {
      width: 100% !important;
      border-collapse: collapse !important;
      table-layout: fixed !important;
      font-size: ${Math.max(8.5, fs - 1)}px !important;
    }
    .report-thermal-slip th, .report-thermal-slip td {
      border: 1px solid #000000 !important;
      padding: 2.5px 2px !important;
      word-break: break-word !important;
      overflow-wrap: break-word !important;
    }
    .report-thermal-slip th { font-weight: 900 !important; background: #f1f5f9 !important; }
    .report-thermal-slip h1 { font-size: ${fs + 3}px !important; margin: 0 0 2px 0 !important; }
    .report-thermal-slip h2 { font-size: ${fs + 1}px !important; margin: 0 0 2px 0 !important; }
    .report-thermal-slip p { font-size: ${Math.max(8, fs - 1)}px !important; }
  </style>
</head>
<body>
  <div class="report-paper-frame">
    <div class="report-thermal-slip">${innerBodyHtml}</div>
  </div>
</body>
</html>`;
  };

  const getReportHtmlContent = () => {
    if (a4PrintRef.current) {
      return a4PrintRef.current.innerHTML;
    }
    if (printRef.current) {
      return printRef.current.innerHTML;
    }
    return `<div style="text-align: center; padding: 20px;"><h3>تقرير ${TAB_LABELS[tab]}</h3><p>الفترة من ${startDate} إلى ${endDate}</p></div>`;
  };

  const getReportThermalDocument = () => {
    const cfg = getThermalPrinterConfig(printerSettings);
    const rawInner = thermalPrintRef.current?.innerHTML || `<div style="text-align:center;"><h3>تقرير ${TAB_LABELS[tab]}</h3><p>${startDate} - ${endDate}</p></div>`;
    return buildThermalReportDocumentHtml(rawInner, cfg, `تقرير ${TAB_LABELS[tab]} - ${cfg.paperWidth}mm`);
  };

  const handleFullscreenPreview = () => {
    setViewerHtml(getReportHtmlContent());
    setViewerThermalHtml(getReportThermalDocument());
    setViewerTitle(`معاينة تقرير ${TAB_LABELS[tab]} (${startDate} إلى ${endDate})`);
    setViewerOpen(true);
  };

  const handleExportPdf = () => {
    setViewerHtml(getReportHtmlContent());
    setViewerThermalHtml(getReportThermalDocument());
    setViewerTitle(`تقرير_${TAB_LABELS[tab]}_${startDate}_${endDate}`);
    setViewerOpen(true);
  };

  const dateParams = `?startDate=${startDate}&endDate=${endDate}`;
  const { data: rawSalesRows = [], isLoading: isSalesLoading } = useGetSalesReport({ startDate, endDate, groupBy });
  const salesRows = Array.isArray(rawSalesRows) ? rawSalesRows : [];

  const { data: rawCashierRows = [] } = useQuery<any[]>({ queryKey: ["reports-cashier", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/by-cashier${dateParams}`) });
  const cashierRows = Array.isArray(rawCashierRows) ? rawCashierRows : [];

  const { data: rawWarehouseSalesRows = [] } = useQuery<any[]>({ queryKey: ["reports-warehouse-sales", startDate, endDate], queryFn: () => fetchWithAuth(`/api/warehouse-invoices`) });
  const warehouseSalesRows = Array.isArray(rawWarehouseSalesRows) ? rawWarehouseSalesRows : [];

  const { data: rawProductRows = [] } = useQuery<any[]>({ queryKey: ["reports-product", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/by-product${dateParams}`) });
  const productRows = Array.isArray(rawProductRows) ? rawProductRows : [];

  const { data: rawCategoryRows = [] } = useQuery<any[]>({ queryKey: ["reports-category", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/by-category${dateParams}`) });
  const categoryRows = Array.isArray(rawCategoryRows) ? rawCategoryRows : [];

  const { data: rawPaymentRows = [] } = useQuery<any[]>({ queryKey: ["reports-payment", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/by-payment${dateParams}`) });
  const paymentRows = Array.isArray(rawPaymentRows) ? rawPaymentRows : [];
  const { data: settings } = useQuery<any>({
    queryKey: ["settings"],
    queryFn: async () => {
      const data = await fetchWithAuth<any>("/api/settings");
      if (data && typeof window !== "undefined") {
        try {
          localStorage.setItem("pos_system_settings_v1", JSON.stringify(data));
        } catch {}
      }
      return data;
    },
  });
  const { data: printerSettings } = useQuery<any>({
    queryKey: ["printerSettings"],
    queryFn: async () => {
      const data = await fetchWithAuth("/api/printer-settings");
      if (data) syncThermalPrinterSettingsCache(data);
      return data;
    }
  });

  useEffect(() => {
    if (printerSettings?.mainPrinterName && selectedPrinter === "__window__") {
      // Keep default selection synchronized when user configures a main printer in settings
      setSelectedPrinter(printerSettings.mainPrinterName);
    }
  }, [printerSettings?.mainPrinterName]);

  const { currency: systemCurrency } = useSystemCurrency();
  const businessName = settings?.businessName || "اسم النشاط التجاري";
  const currency = settings?.currency || systemCurrency;
  
  const { data: purchasesData } = useQuery<any>({ queryKey: ["reports-purchases", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/purchases${dateParams}`) });
  const { data: inventoryData } = useQuery<any>({ queryKey: ["reports-inventory"], queryFn: () => fetchWithAuth(`/api/reports/inventory`) });
  const { data: expensesData } = useQuery<any>({ queryKey: ["reports-expenses", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/expenses${dateParams}`) });
  const { data: shiftsData } = useQuery<any>({ queryKey: ["reports-shifts", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/shifts${dateParams}`) });
  const { data: taxData } = useQuery<any>({ queryKey: ["reports-tax", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/tax${dateParams}`) });
  const { data: wasteData } = useQuery<any>({ queryKey: ["reports-waste", startDate, endDate], queryFn: () => fetchWithAuth(`/api/reports/waste${dateParams}`) });

  const { data: deliverySalesData, isLoading: isDeliverySalesLoading } = useQuery<any>({
    queryKey: ["reports-delivery-sales", startDate, endDate, deliveryDriverFilter, deliveryCashierFilter, deliverySearch],
    queryFn: () => {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      if (deliveryDriverFilter && deliveryDriverFilter !== "all") sp.set("deliveryEmployeeId", deliveryDriverFilter);
      if (deliveryCashierFilter && deliveryCashierFilter !== "all") sp.set("cashierId", deliveryCashierFilter);
      if (deliverySearch.trim()) sp.set("search", deliverySearch.trim());
      return fetchWithAuth(`/api/reports/delivery-sales?${sp.toString()}`);
    },
  });

  const deliverySummary = deliverySalesData?.summary || {
    invoice_count: 0,
    gross_sales: 0,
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
  const deliveryByDriver: any[] = Array.isArray(deliverySalesData?.by_driver) ? deliverySalesData.by_driver : [];
  const deliveryByCashier: any[] = Array.isArray(deliverySalesData?.by_cashier) ? deliverySalesData.by_cashier : [];
  const deliveryDriversList: any[] = Array.isArray(deliverySalesData?.drivers_list) ? deliverySalesData.drivers_list : [];
  const deliveryCashiersList: any[] = Array.isArray(deliverySalesData?.cashiers_list) ? deliverySalesData.cashiers_list : [];
  const deliveryInvoices: any[] = Array.isArray(deliverySalesData?.invoices) ? deliverySalesData.invoices : [];

  const modalDeliveryInvoices = useMemo(() => {
    if (!selectedDeliveryAccount) return [];
    let list = deliveryInvoices;
    if (selectedDeliveryAccount.kind === "driver") {
      if (selectedDeliveryAccount.key === "unlinked") {
        list = list.filter((inv) => !inv.is_linked);
      } else if (selectedDeliveryAccount.summaryRow?.delivery_employee_id) {
        const dId = Number(selectedDeliveryAccount.summaryRow.delivery_employee_id);
        list = list.filter((inv) => Number(inv.delivery_employee_id) === dId);
      }
      if (deliveryModalCashierFilter !== "all") {
        list = list.filter((inv) => String(inv.cashier_id) === deliveryModalCashierFilter);
      }
    } else if (selectedDeliveryAccount.kind === "cashier") {
      list = list.filter((inv) => Number(inv.cashier_id) === Number(selectedDeliveryAccount.cashier_id));
    }
    return list;
  }, [selectedDeliveryAccount, deliveryInvoices, deliveryModalCashierFilter]);

  const [staffMealTypeFilter, setStaffMealTypeFilter] = useState<string>("all");
  const [staffMealSearch, setStaffMealSearch] = useState<string>("");

  const { data: staffMealTypesList = [] } = useQuery<any[]>({
    queryKey: ["staff-meal-types-report"],
    queryFn: () => fetchWithAuth("/api/staff-meals/types"),
  });

  const { data: staffMealsData } = useQuery<any>({
    queryKey: ["reports-staff-meals", startDate, endDate, staffMealTypeFilter, staffMealSearch],
    queryFn: () => {
      const sp = new URLSearchParams({ startDate, endDate });
      if (staffMealTypeFilter && staffMealTypeFilter !== "all") sp.set("meal_type_id", staffMealTypeFilter);
      if (staffMealSearch.trim()) sp.set("search", staffMealSearch.trim());
      return fetchWithAuth(`/api/staff-meals/reports?${sp.toString()}`);
    },
  });

  const { data: printers = [] } = useGetPrintersList();

  const totalNetSales = (salesRows || []).reduce((s, r) => s + r.total, 0);
  const totalGrossSales = (salesRows || []).reduce((s, r) => s + (r.gross_total ?? r.total), 0);
  const totalReturnsAmount = (salesRows || []).reduce((s, r) => s + (r.returnsTotal ?? 0), 0);
  const totalOrders = (salesRows || []).reduce((s, r) => s + r.orders, 0);
  const totalDiscount = (salesRows || []).reduce((s, r) => s + ((r as any).discount ?? 0), 0);
  const totalTax = (salesRows || []).reduce((s, r) => s + ((r as any).tax ?? 0), 0);

  // Category totals
  const categoryTotalOrders = (categoryRows || []).reduce((s, r: any) => s + (r.orderCount || 0), 0);
  const categoryTotalQty = (categoryRows || []).reduce((s, r: any) => s + (r.totalQty || 0), 0);
  const categoryTotalRevenue = (categoryRows || []).reduce((s, r: any) => s + (r.totalRevenue || 0), 0);

  // Cashier totals
  const cashierTotalOrders = (cashierRows || []).reduce((s, r: any) => s + (r.orders || 0), 0);
  const cashierGrossTotal = (cashierRows || []).reduce((s, r: any) => s + (r.grossTotal ?? r.total), 0);
  const cashierTotalReturns = (cashierRows || []).reduce((s, r: any) => s + (r.returnsTotal || 0), 0);
  const cashierNetTotal = (cashierRows || []).reduce((s, r: any) => s + (r.total || 0), 0);
  const cashierTotalCash = (cashierRows || []).reduce((s, r: any) => s + (r.cashNetTotal ?? r.cashTotal ?? 0), 0);
  const cashierTotalDiscount = (cashierRows || []).reduce((s, r: any) => s + (r.discount || 0), 0);
  const cashierTotalTax = (cashierRows || []).reduce((s, r: any) => s + (r.tax || 0), 0);

  // Payment totals
  const paymentTotalOrders = (paymentRows || []).reduce((s, r: any) => s + (r.orders || 0), 0);
  const paymentGrossTotal = (paymentRows || []).reduce((s, r: any) => s + (r.grossTotal ?? r.total), 0);
  const paymentReturnsTotal = (paymentRows || []).reduce((s, r: any) => s + (r.returnsTotal || 0), 0);
  const paymentNetTotal = (paymentRows || []).reduce((s, r: any) => s + (r.total || 0), 0);

  // Product totals
  const productTotalQty = (productRows || []).reduce((s, r: any) => s + (r.totalQty || 0), 0);
  const productTotalOrders = (productRows || []).reduce((s, r: any) => s + (r.orderCount || 0), 0);
  const productTotalRevenue = (productRows || []).reduce((s, r: any) => s + (r.totalRevenue || 0), 0);
  const productTotalProfit = (productRows || []).reduce((s, r: any) => s + (r.totalProfit || 0), 0);
  const productTotalCashRevenue = (productRows || []).reduce((s, r: any) => s + (r.netCashRevenue || r.cashRevenue || 0), 0);

  const handlePrint = async () => {
    const cfg = getThermalPrinterConfig(printerSettings);
    const electron = (window as any).electronAPI;
    const autoSilentEnabled = (settings as any)?.autoSilentPrint !== false;
    const explicitPrinter = selectedPrinter !== "__window__" ? selectedPrinter : (printPaperFormat === "80mm" ? (cfg.mainPrinterName || "") : "");

    if (electron && typeof electron.printHtml === "function" && (autoSilentEnabled || selectedPrinter !== "__window__")) {
      const docTitle = `تقرير_${TAB_LABELS[tab]}_${startDate}_${endDate}`;
      const targetHtml = printPaperFormat === "80mm"
        ? getReportThermalDocument()
        : `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8" /><title>${docTitle}</title><style>@page{size:A4 portrait;margin:10mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}body{font-family:'Tajawal',Tahoma,Arial,sans-serif;margin:0;padding:0;background:#fff;color:#000;direction:rtl;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #cbd5e1;padding:6px 8px;}</style></head><body>${getReportHtmlContent()}</body></html>`;
      setShowPrintDlg(false);
      try {
        const res = await electron.printHtml({
          html: targetHtml,
          title: docTitle,
          silent: true,
          printerName: explicitPrinter,
          deviceName: explicitPrinter,
        });
        if (res?.success) return;
        if (autoSilentEnabled) return;
      } catch {}
    }

    const styleId = "__report-dynamic-print__";
    document.getElementById(styleId)?.remove();

    if (printPaperFormat === "80mm") {
      const ew = cfg.effectivePaperWidth;
      const fs = cfg.fontSize;
      const marginDecls = buildThermalMarginCssDeclarations(cfg);
      document.documentElement.style.setProperty("--pos-paper-width", `${ew}mm`);

      const el = document.createElement("style");
      el.id = styleId;
      el.textContent = `
        @page { size: ${ew}mm auto; margin: 0mm !important; }
        @media print {
          html, body {
            width: ${ew}mm !important;
            max-width: ${ew}mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          body * { visibility: hidden !important; }
          .hidden-print-container, .hidden-print-container *, #report-print-area, #report-print-area * {
            visibility: visible !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .hidden-print-container {
            display: flow-root !important;
            position: static !important;
            width: ${ew}mm !important;
            max-width: ${ew}mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            box-sizing: border-box !important;
            overflow: visible !important;
          }
          #report-print-area.report-thermal-slip {
            ${marginDecls}
            display: block !important;
            position: static !important;
            font-family: 'Tajawal', Tahoma, Arial, sans-serif !important;
            direction: rtl !important;
            text-align: right !important;
            background: #ffffff !important;
          }
          #report-print-area.report-thermal-slip table {
            font-size: ${Math.max(8.5, fs - 1)}px !important;
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            box-sizing: border-box !important;
          }
          #report-print-area.report-thermal-slip th, #report-print-area.report-thermal-slip td {
            border: 1px solid #000000 !important;
            padding: 2.5px 2px !important;
            word-break: break-word !important;
            overflow-wrap: break-word !important;
            box-sizing: border-box !important;
          }
          #report-print-area.report-thermal-slip th {
            font-weight: 900 !important;
            background: #f1f5f9 !important;
          }
          #report-print-area.report-thermal-slip h1 { font-size: ${fs + 3}px !important; margin: 0 0 2px 0 !important; }
          #report-print-area.report-thermal-slip h2 { font-size: ${fs + 1}px !important; margin: 0 0 2px 0 !important; }
          #report-print-area.report-thermal-slip p { font-size: ${Math.max(8, fs - 1)}px !important; }
        }
      `;
      document.head.appendChild(el);
    } else {
      const el = document.createElement("style");
      el.id = styleId;
      el.textContent = `
        @page { size: A4 portrait; margin: 10mm; }
        @media print {
          body * { visibility: hidden !important; }
          .hidden-print-container, .hidden-print-container *, #report-print-area-a4, #report-print-area-a4 * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .hidden-print-container, #report-print-area-a4 {
            display: block !important;
            position: static !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
          }
        }
      `;
      document.head.appendChild(el);
    }

    setShowPrintDlg(false);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        setTimeout(() => {
          document.getElementById(styleId)?.remove();
        }, 1200);
      });
    });
  };

  const paymentLabel = (m: string) => m === "cash" ? "نقداً" : m === "card" ? "شبكة" : m === "mixed" ? "مختلط" : m;
  const activeThermalCfg = getThermalPrinterConfig(printerSettings);
  const thermalSlipStyle = getThermalSlipInlineStyle(activeThermalCfg);

  return (
    <AdminLayout>
      {/* Hidden print area */}
      <div className="hidden-print-container" ref={printRef}>
        <div
          ref={thermalPrintRef}
          style={{ display: printPaperFormat === "80mm" ? "block" : "none" }}
        >
          <div id="report-print-area" className="report-thermal-slip" style={{ ...thermalSlipStyle, fontFamily: "Tahoma, Arial, sans-serif", direction: "rtl", color: "#000" }}>
            {/* Thermal Receipt Format */}
            <div style={{ textAlign: "center", marginBottom: "8px" }}>
              <h1 style={{ fontSize: "16px", fontWeight: "900", margin: "0 0 4px 0" }}>{businessName}</h1>
              <h2 style={{ fontSize: "12px", fontWeight: "bold", margin: "0 0 2px 0" }}>تقرير المبيعات: {TAB_LABELS[tab]}</h2>
              <p style={{ fontSize: "10px", margin: "0 0 4px 0", color: "#333" }}>الفترة: {startDate} إلى {endDate}</p>
              <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            </div>

            {tab === "sales" && (
              <div style={{ fontSize: "11px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", borderBottom: "1px dashed #000", paddingBottom: "2px" }}>
                  <span>الفترة</span>
                  <span>الفواتير</span>
                  <span>الصافي</span>
                </div>
                {salesRows.map((r, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", margin: "4px 0" }}>
                    <span>{r.period}</span>
                    <span>{r.orders}</span>
                    <span style={{ fontWeight: "bold" }}>{fmt(r.total)}</span>
                  </div>
                ))}
                <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                  <span>الإجمالي الكلي</span>
                  <span>{totalOrders}</span>
                  <span>{fmt(totalNetSales)} {currency}</span>
                </div>
              </div>
            )}

            {tab === "cashier" && (
              <div style={{ fontSize: "11px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", borderBottom: "1px dashed #000", paddingBottom: "2px" }}>
                  <span>اسم الكاشير</span>
                  <span>الكلي / النقدي فقط</span>
                </div>
                {cashierRows.map((r: any, i) => (
                  <div key={i} style={{ margin: "4px 0", borderBottom: "1px dotted #ccc", paddingBottom: "3px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                      <span>{r.userName}</span>
                      <span>{fmt(r.total)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: "#333" }}>
                      <span>نقدي فقط:</span>
                      <span>{fmt(r.cashNetTotal ?? r.cashTotal)}</span>
                    </div>
                  </div>
                ))}
                <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                  <span>إجمالي الكلي:</span>
                  <span>{fmt(cashierNetTotal)} {currency}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                  <span>إجمالي النقدي فقط:</span>
                  <span>{fmt(cashierTotalCash)} {currency}</span>
                </div>
              </div>
            )}

            {tab === "delivery_sales" && (
              <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                <div style={{ borderBottom: "1.5px solid #000", paddingBottom: "4px", marginBottom: "6px", fontWeight: "900" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>عدد الفواتير:</span>
                    <span>{deliverySummary.invoice_count} فاتورة</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>الإجمالي الكلي:</span>
                    <span>{fmt(deliverySummary.total_sales)} {currency}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>المربوط / غير المربوط:</span>
                    <span>{fmt(deliverySummary.linked_total)} / {fmt(deliverySummary.unlinked_total)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#b91c1c" }}>
                    <span>المرتجعات:</span>
                    <span>{fmt(deliverySummary.returns_total)} {currency}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px" }}>
                    <span>صافي التوصيل:</span>
                    <span>{fmt(deliverySummary.net_sales)} {currency}</span>
                  </div>
                </div>

                {deliveryByDriver.map((drv: any) => (
                  <div key={drv.key} style={{ marginBottom: "8px", borderBottom: "1px dashed #000", paddingBottom: "4px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "900", marginBottom: "2px" }}>
                      <span>{drv.driver_name} ({drv.invoice_count})</span>
                      <span>{fmt(drv.net_sales)} {currency}</span>
                    </div>
                    {(drv.by_cashier || []).map((c: any) => (
                      <div key={`${drv.key}-${c.cashier_id}`} style={{ display: "flex", justifyContent: "space-between", fontSize: "9.5px", paddingRight: "6px" }}>
                        <span>• {c.cashier_name} ({c.invoice_count})</span>
                        <span>{fmt(c.net_sales)}</span>
                      </div>
                    ))}
                  </div>
                ))}

                {deliveryByDriver.length === 0 && (
                  <div style={{ textAlign: "center", padding: "8px", color: "#555" }}>
                    لا توجد فواتير توصيل مسجلة في هذه الفترة
                  </div>
                )}

                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "9.5px", marginTop: "6px" }}>
                  <thead>
                    <tr>
                      <th style={{ border: "1px solid #000", padding: "2px", textAlign: "right" }}>الفاتورة / الكاشير</th>
                      <th style={{ border: "1px solid #000", padding: "2px", textAlign: "center" }}>الدفع</th>
                      <th style={{ border: "1px solid #000", padding: "2px", textAlign: "left" }}>الصافي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveryInvoices.slice(0, 80).map((inv: any) => (
                      <tr key={`del-th-${inv.id}`}>
                        <td style={{ border: "1px solid #000", padding: "2px", textAlign: "right" }}>
                          <div style={{ fontWeight: "900" }}>#{inv.invoice_number}</div>
                          <div style={{ fontSize: "8.5px" }}>{inv.cashier_name} | {String(inv.created_at || "").slice(11, 16)}</div>
                        </td>
                        <td style={{ border: "1px solid #000", padding: "2px", textAlign: "center" }}>
                          {inv.payment_method === "card" ? "شبكة" : inv.payment_method === "credit" ? "آجل" : "نقدي"}
                        </td>
                        <td style={{ border: "1px solid #000", padding: "2px", textAlign: "left", fontWeight: "900" }}>
                          {fmt(inv.net_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === "category" && (
              <div style={{ fontSize: "11px", width: "100%", color: "#000" }}>
                {categoryRows.map((cat: any, catIdx: number) => {
                  const items = (cat.items && cat.items.length > 0)
                    ? cat.items
                    : (productRows || []).filter((p: any) => 
                        (cat.categoryId && p.categoryId === cat.categoryId) || 
                        (cat.categoryName && p.categoryName === cat.categoryName)
                      );
                  return (
                    <div key={`cat-therm-${cat.categoryId || ''}-${cat.categoryName || ''}-${catIdx}`} style={{ marginBottom: "10px" }}>
                      {/* اسم الفئة / القسم: بخط عريض وبدون أي خلفية لونية (شفافة) لضمان عدم التشويه في الطابعات الحرارية */}
                      <div style={{ 
                        fontSize: "13px", 
                        fontWeight: "900", 
                        color: "#000", 
                        background: "transparent", 
                        padding: "3px 0", 
                        borderBottom: "1.5px solid #000",
                        marginBottom: "4px"
                      }}>
                        اسم الفئة / القسم: {cat.categoryName}
                      </div>

                      {/* جدول مخطط بتصميم عصري وأنيق يحتوي على 3 أعمدة فقط للتوافق التام مع الطابعات الحرارية */}
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10.5px", marginBottom: "4px" }}>
                        <thead>
                          <tr>
                            <th style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "right", fontWeight: "900", width: "50%", background: "transparent" }}>اسم المنتج</th>
                            <th style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center", fontWeight: "900", width: "22%", background: "transparent" }}>عدد المبيعات</th>
                            <th style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "left", fontWeight: "900", width: "28%", background: "transparent" }}>إجمالي المبيعات</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((it: any, itIdx: number) => (
                            <tr key={`cat-item-${itIdx}`}>
                              <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700", wordBreak: "break-word" }}>{it.productName}</td>
                              <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", fontWeight: "700" }}>{it.totalQty}</td>
                              <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>{fmt(it.totalRevenue)}</td>
                            </tr>
                          ))}
                          {items.length === 0 && (
                            <tr>
                              <td colSpan={3} style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center", color: "#555" }}>
                                لا توجد منتجات مباعة في هذا القسم
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>

                      {/* إجمالي قسم / فئة في نهاية كل قسم بخط عريض */}
                      <div style={{ 
                        display: "flex", 
                        justifyContent: "space-between", 
                        alignItems: "center", 
                        borderTop: "1.5px solid #000", 
                        borderBottom: "1.5px solid #000", 
                        padding: "3px 2px", 
                        fontWeight: "900", 
                        fontSize: "11px",
                        margin: "3px 0 8px 0"
                      }}>
                        <span>إجمالي قسم / فئة:</span>
                        <span>{cat.totalQty} مبيعات</span>
                        <span>{fmt(cat.totalRevenue)} {currency}</span>
                      </div>
                    </div>
                  );
                })}

                {/* الإجمالي الكلي لجميع الفئات والأقسام في نهاية الفاتورة الواحدة المتصلة */}
                <div style={{ 
                  borderTop: "2px solid #000", 
                  borderBottom: "2px solid #000", 
                  padding: "6px 2px", 
                  marginTop: "8px", 
                  fontWeight: "900", 
                  fontSize: "11.5px" 
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "3px" }}>
                    <span>الإجمالي الكلي لجميع الفئات:</span>
                    <span>{fmt(categoryTotalRevenue)} {currency}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800" }}>
                    <span>إجمالي عدد الفواتير: {categoryTotalOrders}</span>
                    <span>إجمالي الكميات المباعة: {categoryTotalQty}</span>
                  </div>
                </div>
              </div>
            )}

            {tab === "product" && (
              <div style={{ fontSize: "11px", width: "100%", color: "#000" }}>
                {/* جدول مخطط بتصميم عصري وأنيق يحتوي على 3 أعمدة فقط للتوافق التام مع الطابعات الحرارية */}
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10.5px", marginBottom: "4px" }}>
                  <thead>
                    <tr>
                      <th style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "right", fontWeight: "900", width: "50%", background: "transparent" }}>اسم المنتج</th>
                      <th style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "center", fontWeight: "900", width: "22%", background: "transparent" }}>عدد المبيعات</th>
                      <th style={{ border: "1px solid #000", padding: "4px 2px", textAlign: "left", fontWeight: "900", width: "28%", background: "transparent" }}>إجمالي المبيعات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productRows.map((r: any, i) => (
                      <tr key={`thermal-prod-${i}`}>
                        <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700", wordBreak: "break-word" }}>{r.productName}</td>
                        <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", fontWeight: "700" }}>{r.totalQty}</td>
                        <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>{fmt(r.totalRevenue)}</td>
                      </tr>
                    ))}
                    {productRows.length === 0 && (
                      <tr>
                        <td colSpan={3} style={{ border: "1px solid #000", padding: "6px 2px", textAlign: "center", color: "#555" }}>
                          لا توجد مبيعات منتجات مسجلة
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {/* الإجمالي الكلي وإجمالي المبلغ النقدي بدون المرتجعات والفواتير الأجل */}
                <div style={{ 
                  borderTop: "2px solid #000", 
                  borderBottom: "2px solid #000", 
                  padding: "6px 2px", 
                  marginTop: "6px", 
                  fontWeight: "900", 
                  fontSize: "11px" 
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "3px" }}>
                    <span>إجمالي المبلغ الكلي النقدي (بدون المرتجعات والأجل):</span>
                    <span>{fmt(productTotalCashRevenue)} {currency}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "3px" }}>
                    <span>الإجمالي الكلي (مع كل شيء):</span>
                    <span>{fmt(productTotalRevenue)} {currency}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800", borderTop: "1px dashed #000", paddingTop: "3px" }}>
                    <span>عدد الأصناف: {productRows.length}</span>
                    <span>إجمالي الكمية: {productTotalQty}</span>
                    <span>عدد الفواتير: {productTotalOrders}</span>
                  </div>
                </div>
              </div>
            )}

            {tab === "staff_meals" && (
              <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", borderBottom: "1px dashed #000", paddingBottom: "4px", marginBottom: "4px" }}>
                  <span>إجمالي الوجبات: {staffMealsData?.totalCount || 0}</span>
                  <span>اليوم: {staffMealsData?.todayCount || 0}</span>
                  <span>تجاوز: {staffMealsData?.overrideCount || 0}</span>
                </div>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "6px" }}>
                  <thead>
                    <tr>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right" }}>الموظف</th>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center" }}>الوجبة</th>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left" }}>الوقت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(staffMealsData?.records || []).slice(0, 60).map((r: any, i: number) => (
                      <tr key={`sm-th-${i}`}>
                        <td style={{ border: "1px solid #000", padding: "2px", fontWeight: "bold" }}>{r.employee_name}</td>
                        <td style={{ border: "1px solid #000", padding: "2px", textAlign: "center" }}>{r.meal_type_name}</td>
                        <td style={{ border: "1px solid #000", padding: "2px", textAlign: "left" }}>{String(r.created_at || "").slice(0, 16)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ textAlign: "center", fontSize: "9.5px", fontWeight: "bold", borderTop: "1px solid #000", paddingTop: "3px" }}>
                  وجبات مجانية — لا تضاف لحسابات الموظفين
                </div>
              </div>
            )}

            {tab === "warehouse_sales" && (() => {
              const filteredWhSales = (Array.isArray(warehouseSalesRows) ? warehouseSalesRows : []).filter((inv: any) => {
                const d = (inv.invoice_date || inv.created_at || "").slice(0, 10);
                return (!startDate || d >= startDate) && (!endDate || d <= endDate);
              });
              const whTotalAmount = filteredWhSales.reduce((s: number, inv: any) => s + (inv.net_amount ?? inv.total_amount ?? 0), 0);
              return (
                <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                    <thead>
                      <tr>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "42%", background: "#f5f5f5", fontWeight: "900" }}>الفاتورة / العميل</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "26%", background: "#f5f5f5", fontWeight: "900" }}>طريقة الدفع</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "32%", background: "#f5f5f5", fontWeight: "900" }}>الصافي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredWhSales.map((inv: any, i: number) => (
                        <tr key={`wh-therm-${inv.id || i}`}>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "right", wordBreak: "break-word" }}>
                            <div style={{ fontWeight: "900" }}>#{inv.invoice_number || inv.id}</div>
                            <div style={{ fontSize: "9px", color: "#333" }}>{inv.customer_name || "عميل عام"}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "center", fontSize: "9.5px", fontWeight: "700" }}>
                            <div>{inv.payment_method === "credit" ? "آجل" : inv.payment_method === "card" ? "شبكة" : "نقداً"}</div>
                            <div style={{ fontSize: "8.5px", color: "#555" }}>{(inv.invoice_date || inv.created_at || "").slice(5, 10)}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "left", fontWeight: "900" }}>
                            {fmt(inv.net_amount ?? inv.total_amount ?? 0)}
                          </td>
                        </tr>
                      ))}
                      {filteredWhSales.length === 0 && (
                        <tr>
                          <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                            لا توجد فواتير مبيعات مخزنية في هذه الفترة
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                      <span>إجمالي صافي المبيعات المخزنية:</span>
                      <span>{fmt(whTotalAmount)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800" }}>
                      <span>عدد فواتير المستودع:</span>
                      <span>{filteredWhSales.length} فاتورة</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {tab === "payment" && (
              <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                  <thead>
                    <tr>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "42%", background: "#f5f5f5", fontWeight: "900" }}>طريقة الدفع</th>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "24%", background: "#f5f5f5", fontWeight: "900" }}>الفواتير</th>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "34%", background: "#f5f5f5", fontWeight: "900" }}>الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentRows.map((r: any, i: number) => (
                      <tr key={`pay-therm-${r.paymentMethod || i}`}>
                        <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700" }}>
                          {paymentLabel(r.paymentMethod)}
                        </td>
                        <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", fontWeight: "700" }}>
                          {r.orders}
                        </td>
                        <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>
                          {fmt(r.total)}
                        </td>
                      </tr>
                    ))}
                    {paymentRows.length === 0 && (
                      <tr>
                        <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                          لا توجد عمليات دفع مسجلة
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                    <span>إجمالي المقبوضات:</span>
                    <span>{fmt(paymentNetTotal)} {currency}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800" }}>
                    <span>إجمالي عدد الفواتير:</span>
                    <span>{paymentTotalOrders} فاتورة</span>
                  </div>
                </div>
              </div>
            )}

            {tab === "purchases" && (() => {
              const purchRows = purchasesData?.rows || [];
              const totalAmount = purchasesData?.totalAmount ?? purchRows.reduce((s: number, r: any) => s + (r.total || 0), 0);
              const paidAmount = purchasesData?.paidAmount ?? purchRows.reduce((s: number, r: any) => s + (r.paidAmount || 0), 0);
              const remainingAmount = purchasesData?.remainingAmount ?? purchRows.reduce((s: number, r: any) => s + (r.remainingAmount || 0), 0);
              return (
                <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                    <thead>
                      <tr>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "45%", background: "#f5f5f5", fontWeight: "900" }}>الفاتورة / المورد</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "25%", background: "#f5f5f5", fontWeight: "900" }}>الإجمالي</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "30%", background: "#f5f5f5", fontWeight: "900" }}>المتبقي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchRows.map((r: any, i: number) => (
                        <tr key={`purch-therm-${i}`}>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "right", wordBreak: "break-word" }}>
                            <div style={{ fontWeight: "900" }}>#{r.invoiceNumber}</div>
                            <div style={{ fontSize: "9px", color: "#333" }}>{r.supplierName || "مورد عام"}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "center", fontWeight: "700" }}>
                            <div>{fmt(r.total)}</div>
                            <div style={{ fontSize: "8.5px", color: "#059669" }}>مدفوع: {fmt(r.paidAmount)}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "left", fontWeight: "900", color: (r.remainingAmount > 0 ? "#b91c1c" : "#000") }}>
                            {fmt(r.remainingAmount)}
                          </td>
                        </tr>
                      ))}
                      {purchRows.length === 0 && (
                        <tr>
                          <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                            لا توجد فواتير مشتريات مسجلة
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                      <span>إجمالي المشتريات:</span>
                      <span>{fmt(totalAmount)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: "#059669", marginBottom: "2px" }}>
                      <span>إجمالي المسدد للموردين:</span>
                      <span>{fmt(paidAmount)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: "#b91c1c", borderTop: "1px dashed #000", paddingTop: "2px" }}>
                      <span>إجمالي المتبقي (الآجل):</span>
                      <span>{fmt(remainingAmount)} {currency}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {tab === "inventory" && (() => {
              const products = inventoryData?.products || [];
              const totalValuation = inventoryData?.totalValuation ?? products.reduce((s: number, p: any) => s + (Number(p.totalCostValuation) || 0), 0);
              const totalStock = products.reduce((s: number, p: any) => s + (Number(p.stock) || 0), 0);
              return (
                <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                    <thead>
                      <tr>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "46%", background: "#f5f5f5", fontWeight: "900" }}>الصنف / الفئة</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "20%", background: "#f5f5f5", fontWeight: "900" }}>الرصيد</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "34%", background: "#f5f5f5", fontWeight: "900" }}>إجمالي القيمة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p: any, i: number) => (
                        <tr key={`inv-therm-${i}`}>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "right", wordBreak: "break-word" }}>
                            <div style={{ fontWeight: "900" }}>{p.name}</div>
                            {p.categoryName && <div style={{ fontSize: "8.5px", color: "#555" }}>{p.categoryName}</div>}
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "center", fontWeight: "700" }}>
                            {p.stock}
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "left", fontWeight: "900" }}>
                            {fmt(p.totalCostValuation)}
                          </td>
                        </tr>
                      ))}
                      {products.length === 0 && (
                        <tr>
                          <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                            لا توجد أصناف في المستودع
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                      <span>إجمالي تقييم المخزون بالتكلفة:</span>
                      <span>{fmt(totalValuation)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800" }}>
                      <span>عدد الأصناف: {products.length} صنف</span>
                      <span>إجمالي الكمية: {totalStock}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {tab === "expenses" && (() => {
              const categories = expensesData?.categories || [];
              const totalExpenses = expensesData?.totalExpenses ?? categories.reduce((s: number, c: any) => s + (c.totalAmount || 0), 0);
              const totalCount = expensesData?.totalTransactions ?? categories.reduce((s: number, c: any) => s + (c.count || 0), 0);
              return (
                <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                    <thead>
                      <tr>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "48%", background: "#f5f5f5", fontWeight: "900" }}>بند المصروف</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "20%", background: "#f5f5f5", fontWeight: "900" }}>السندات</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "32%", background: "#f5f5f5", fontWeight: "900" }}>المبلغ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categories.map((c: any, i: number) => (
                        <tr key={`exp-therm-${i}`}>
                          <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "900" }}>
                            {c.category}
                          </td>
                          <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", fontWeight: "700" }}>
                            {c.count}
                          </td>
                          <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>
                            {fmt(c.totalAmount)}
                          </td>
                        </tr>
                      ))}
                      {categories.length === 0 && (
                        <tr>
                          <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                            لا توجد مصروفات مسجلة في هذه الفترة
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                      <span>إجمالي المصروفات التشغيلية:</span>
                      <span>{fmt(totalExpenses)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800" }}>
                      <span>إجمالي عدد السندات:</span>
                      <span>{totalCount} سند صرف</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {tab === "shifts" && (() => {
              const shifts = shiftsData?.shifts || [];
              const totalCash = shifts.reduce((s: number, sh: any) => s + (sh.cash_sales || 0), 0);
              const totalActual = shifts.reduce((s: number, sh: any) => s + (sh.actual_cash || 0), 0);
              const totalVar = shifts.reduce((s: number, sh: any) => s + (sh.variance || 0), 0);
              return (
                <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "9.5px", marginBottom: "4px" }}>
                    <thead>
                      <tr>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "40%", background: "#f5f5f5", fontWeight: "900" }}>الكاشير</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "30%", background: "#f5f5f5", fontWeight: "900" }}>المبيعات النقدية</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "30%", background: "#f5f5f5", fontWeight: "900" }}>الفارق (عجز/فائض)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shifts.map((s: any, i: number) => (
                        <tr key={`shift-therm-${i}`}>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "right" }}>
                            <div style={{ fontWeight: "900" }}>{s.cashierName || "كاشير"}</div>
                            <div style={{ fontSize: "8.5px", color: "#555" }}>افتتاح: {fmt(s.opening_balance)}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "center", fontWeight: "700" }}>
                            <div>{fmt(s.cash_sales)}</div>
                            <div style={{ fontSize: "8.5px", color: "#555" }}>فعلي: {fmt(s.actual_cash)}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "left", fontWeight: "900", color: (s.variance < 0 ? "#b91c1c" : s.variance > 0 ? "#059669" : "#000") }}>
                            {fmt(s.variance)}
                          </td>
                        </tr>
                      ))}
                      {shifts.length === 0 && (
                        <tr>
                          <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                            لا توجد تصفيات مناوبات مسجلة
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                      <span>إجمالي المبيعات النقدية للمناوبات:</span>
                      <span>{fmt(totalCash)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", marginBottom: "2px" }}>
                      <span>إجمالي النقد الفعلي بالصناديق:</span>
                      <span>{fmt(totalActual)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: (totalVar < 0 ? "#b91c1c" : totalVar > 0 ? "#059669" : "#000"), borderTop: "1px dashed #000", paddingTop: "2px" }}>
                      <span>صافي الفارق الكلي:</span>
                      <span>{fmt(totalVar)} {currency}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {tab === "tax" && (
              <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                  <thead>
                    <tr>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "62%", background: "#f5f5f5", fontWeight: "900" }}>بيان الإقرار الضريبي</th>
                      <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "38%", background: "#f5f5f5", fontWeight: "900" }}>القيمة ({currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700" }}>المبيعات الخاضعة للضريبة</td>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>{fmt(taxData?.taxableSales || 0)}</td>
                    </tr>
                    <tr>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700" }}>ضريبة المخرجات (المبيعات)</td>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>{fmt(taxData?.outputTax || 0)}</td>
                    </tr>
                    <tr>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700" }}>المشتريات الخاضعة للضريبة</td>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>{fmt(taxData?.taxablePurchases || 0)}</td>
                    </tr>
                    <tr>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", fontWeight: "700" }}>ضريبة المدخلات (المشتريات)</td>
                      <td style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", fontWeight: "900" }}>{fmt(taxData?.inputTax || 0)}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#1e3a5f" }}>
                    <span>صافي الضريبة المستحقة للسداد:</span>
                    <span>{fmt(taxData?.netTaxPayable || 0)} {currency}</span>
                  </div>
                </div>
              </div>
            )}

            {tab === "waste" && (() => {
              const records = wasteData?.records || [];
              const totalCost = wasteData?.totalCost ?? records.reduce((s: number, w: any) => s + (w.cost || 0), 0);
              const totalQuantity = wasteData?.totalQuantity ?? records.reduce((s: number, w: any) => s + (w.quantity || 0), 0);
              return (
                <div style={{ fontSize: "10.5px", width: "100%", color: "#000" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "4px" }}>
                    <thead>
                      <tr>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "right", width: "46%", background: "#f5f5f5", fontWeight: "900" }}>المنتج / السبب</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "center", width: "20%", background: "#f5f5f5", fontWeight: "900" }}>الكمية</th>
                        <th style={{ border: "1px solid #000", padding: "3px 2px", textAlign: "left", width: "34%", background: "#f5f5f5", fontWeight: "900" }}>التكلفة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((w: any, i: number) => (
                        <tr key={`waste-therm-${i}`}>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "right", wordBreak: "break-word" }}>
                            <div style={{ fontWeight: "900" }}>{w.productName || "منتج تالف"}</div>
                            <div style={{ fontSize: "8.5px", color: "#555" }}>{w.reason || "تالف/منتهي"} | {w.waste_date}</div>
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "center", fontWeight: "700" }}>
                            {w.quantity}
                          </td>
                          <td style={{ border: "1px solid #000", padding: "2.5px 2px", textAlign: "left", fontWeight: "900", color: "#b91c1c" }}>
                            {fmt(w.cost)}
                          </td>
                        </tr>
                      ))}
                      {records.length === 0 && (
                        <tr>
                          <td colSpan={3} style={{ border: "1px solid #000", padding: "6px", textAlign: "center", color: "#555" }}>
                            لا توجد سجلات هدر أو تالف مسجلة
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ borderTop: "2px solid #000", borderBottom: "2px solid #000", padding: "5px 2px", marginTop: "6px", fontWeight: "900", fontSize: "11px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px", color: "#b91c1c" }}>
                      <span>إجمالي تكلفة الهدر والتالف:</span>
                      <span>{fmt(totalCost)} {currency}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: "800" }}>
                      <span>عدد السجلات: {records.length}</span>
                      <span>إجمالي الكميات: {totalQuantity}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div style={{ borderTop: "1px dashed #000", margin: "8px 0" }} />
            <div style={{ textAlign: "center", fontSize: "9px", color: "#555" }}>
              <p>نظام أومني سيستم برو لإدارة المبيعات والمستودعات</p>
              <p>{new Date().toLocaleDateString("ar-YE")} {new Date().toLocaleTimeString("ar-YE")}</p>
            </div>
          </div>
        </div>
        <div
          ref={a4PrintRef}
          style={{ display: printPaperFormat === "a4" ? "block" : "none" }}
        >
          <div id="report-print-area-a4" data-doc-branded="true" style={{ fontFamily: "Tahoma, Arial, sans-serif", direction: "rtl", padding: "20px", maxWidth: "900px", margin: "0 auto", color: "#000" }}>
            
            {/* Header at top of page using General Settings */}
            <div style={{ textAlign: "center", borderBottom: "2px solid #000", paddingBottom: "12px", marginBottom: "16px" }}>
              {settings?.logoUrl && settings?.printLogo !== false && settings?.printLogo !== "false" && (
                <img
                  src={settings.logoUrl}
                  alt="Logo"
                  style={{ maxHeight: "60px", maxWidth: "120px", objectFit: "contain", margin: "0 auto 6px auto", display: "block" }}
                />
              )}
              <h1 style={{ fontSize: "22px", fontWeight: "900", margin: "0 0 6px 0", color: "#000" }}>{businessName}</h1>
              {(settings?.address || settings?.phone || settings?.taxNumber) && (
                <p style={{ fontSize: "11px", color: "#475569", margin: "0 0 6px 0" }}>
                  {[settings?.address, settings?.phone ? `هاتف: ${settings.phone}` : "", settings?.taxNumber ? `الرقم الضريبي: ${settings.taxNumber}` : ""].filter(Boolean).join("  •  ")}
                </p>
              )}
              <h2 style={{ fontSize: "16px", fontWeight: "bold", margin: "0 0 4px 0", color: "#222" }}>
                تقارير المبيعات التفصيلية — {TAB_LABELS[tab]}
              </h2>
              <p style={{ fontSize: "12px", color: "#333", margin: "0", fontWeight: "bold" }}>
                الفترة: من <strong>{startDate}</strong> إلى <strong>{endDate}</strong>
              </p>
            </div>

            {tab === "sales" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>الفترة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الفواتير</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>إجمالي المبيعات</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#e11d48" }}>المرتجعات</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#059669" }}>صافي المبيعات</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>الضريبة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>الخصم</th>
                </tr></thead>
                <tbody>
                  {salesRows.map((r, i) => <tr key={`sales-row-${r.period}-${i}`}>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{r.period}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{r.orders}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt(r.gross_total ?? r.total)}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", color: "#e11d48" }}>{(r.returnsTotal || 0) > 0 ? `-${fmt(r.returnsTotal)}` : "0.00"}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold", color: "#059669" }}>{fmt(r.total)}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt((r as any).tax ?? 0)}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt((r as any).discount ?? 0)}</td>
                  </tr>)}
                </tbody>
                <tfoot><tr style={{ background: "#f8fafc", fontWeight: "bold" }}>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px" }}>الإجمالي</td>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>{totalOrders}</td>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>{fmt(totalGrossSales)}</td>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#e11d48" }}>{totalReturnsAmount > 0 ? `-${fmt(totalReturnsAmount)}` : "0.00"}</td>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#059669" }}>{fmt(totalNetSales)}</td>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>{fmt(totalTax)}</td>
                  <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>{fmt(totalDiscount)}</td>
                </tr></tfoot>
              </table>
            )}

            {tab === "cashier" && (
              <div>
                <div style={{ display: "flex", gap: "12px", marginBottom: "14px" }}>
                  <div style={{ flex: 1, border: "1.5px solid #1e3a5f", background: "#f8fafc", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#334155", fontWeight: "bold" }}>إجمالي مبيعات الكاشير الكلي (شامل نقدي، شبكة، آجل، موظفين)</div>
                    <div style={{ fontSize: "16px", color: "#0f172a", fontWeight: "900", marginTop: "3px" }}>{fmt(cashierNetTotal)} {currency}</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #059669", background: "#ecfdf5", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#065f46", fontWeight: "bold" }}>مبلغ مبيعات الكاشير النقدي فقط (Cash Only)</div>
                    <div style={{ fontSize: "16px", color: "#047857", fontWeight: "900", marginTop: "3px" }}>{fmt(cashierTotalCash)} {currency}</div>
                  </div>
                </div>

                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead><tr style={{ background: "#f1f5f9" }}>
                    <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>الكاشير</th>
                    <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الفواتير</th>
                    <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>مبلغ المبيعات الكلي</th>
                    <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#047857" }}>مبيعات النقدي فقط</th>
                    <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#e11d48" }}>المرتجعات</th>
                    <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#059669" }}>صافي المبيعات الكلي</th>
                  </tr></thead>
                  <tbody>
                    {cashierRows.map((r: any, i) => <tr key={`cashier-row-${r.userId || ''}-${r.userName || ''}-${i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{r.userName}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{r.orders}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt(r.grossTotal ?? r.total)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold", color: "#047857" }}>{fmt(r.cashNetTotal ?? r.cashTotal)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", color: "#e11d48" }}>{(r.returnsTotal || 0) > 0 ? `-${fmt(r.returnsTotal)}` : "0.00"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold", color: "#059669" }}>{fmt(r.total)}</td>
                    </tr>)}
                  </tbody>
                  {cashierRows.length > 0 && (
                    <tfoot><tr style={{ background: "#f8fafc", fontWeight: "bold" }}>
                      <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px" }}>الإجمالي</td>
                      <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>{cashierTotalOrders}</td>
                      <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>{fmt(cashierGrossTotal)}</td>
                      <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#047857" }}>{fmt(cashierTotalCash)}</td>
                      <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#e11d48" }}>{cashierTotalReturns > 0 ? `-${fmt(cashierTotalReturns)}` : "0.00"}</td>
                      <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", color: "#059669" }}>{fmt(cashierNetTotal)}</td>
                    </tr></tfoot>
                  )}
                </table>
              </div>
            )}

            {tab === "delivery_sales" && (
              <div>
                <div style={{ display: "flex", gap: "10px", marginBottom: "14px" }}>
                  <div style={{ flex: 1, border: "1.5px solid #1e3a5f", background: "#f8fafc", padding: "8px 12px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#334155", fontWeight: "bold" }}>إجمالي مبيعات التوصيل ({deliverySummary.invoice_count} فاتورة)</div>
                    <div style={{ fontSize: "15px", color: "#0f172a", fontWeight: "900", marginTop: "2px" }}>{fmt(deliverySummary.total_sales)} {currency}</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #059669", background: "#ecfdf5", padding: "8px 12px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#065f46", fontWeight: "bold" }}>مربوط بحساب الموصلين ({deliverySummary.linked_count} فاتورة)</div>
                    <div style={{ fontSize: "15px", color: "#047857", fontWeight: "900", marginTop: "2px" }}>{fmt(deliverySummary.linked_total)} {currency}</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #d97706", background: "#fffbeb", padding: "8px 12px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#92400e", fontWeight: "bold" }}>غير مربوط ({deliverySummary.unlinked_count} فاتورة)</div>
                    <div style={{ fontSize: "15px", color: "#b45309", fontWeight: "900", marginTop: "2px" }}>{fmt(deliverySummary.unlinked_total)} {currency}</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #4f46e5", background: "#eef2ff", padding: "8px 12px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#312e81", fontWeight: "bold" }}>صافي التوصيل بعد المرتجع</div>
                    <div style={{ fontSize: "15px", color: "#4338ca", fontWeight: "900", marginTop: "2px" }}>{fmt(deliverySummary.net_sales)} {currency}</div>
                  </div>
                </div>

                <h3 style={{ fontSize: "13px", fontWeight: "900", margin: "12px 0 6px 0", borderBottom: "1.5px solid #0f172a", paddingBottom: "4px" }}>
                  أولاً: مبيعات التوصيل حسب الموصل / الحساب (ومقسّمة حسب الكاشير القاطع)
                </h3>
                {deliveryByDriver.map((drv: any) => (
                  <div key={`del-a4-${drv.key}`} style={{ marginBottom: "12px", border: "1px solid #cbd5e1", borderRadius: "6px", overflow: "hidden" }}>
                    <div style={{ background: "#f1f5f9", padding: "6px 10px", fontWeight: "900", fontSize: "12px", display: "flex", justifyContent: "space-between", borderBottom: "1px solid #cbd5e1" }}>
                      <span>{drv.driver_name} ({drv.invoice_count} فاتورة)</span>
                      <span>الإجمالي: {fmt(drv.total_sales)} | المرتجع: {fmt(drv.returns_total)} | الصافي: {fmt(drv.net_sales)} {currency}</span>
                    </div>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11.5px" }}>
                      <thead>
                        <tr style={{ background: "#f8fafc" }}>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "right" }}>الكاشير القاطع</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "center" }}>الفواتير</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>الإجمالي</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>المرتجعات</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>نقدي</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>شبكة</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>آجل</th>
                          <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>الصافي</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(drv.by_cashier || []).map((c: any) => (
                          <tr key={`del-a4-c-${drv.key}-${c.cashier_id}`}>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", fontWeight: "bold" }}>{c.cashier_name}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "center" }}>{c.invoice_count}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left" }}>{fmt(c.total_sales)}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left", color: "#e11d48" }}>{fmt(c.returns_total)}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left" }}>{fmt(c.cash_total)}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left" }}>{fmt(c.card_total)}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left" }}>{fmt(c.credit_total)}</td>
                            <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left", fontWeight: "bold", color: "#059669" }}>{fmt(c.net_sales)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}

                <h3 style={{ fontSize: "13px", fontWeight: "900", margin: "14px 0 6px 0", borderBottom: "1.5px solid #0f172a", paddingBottom: "4px" }}>
                  ثانياً: جدول فواتير التوصيل التفصيلي بكامل المحتوى
                </h3>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11px" }}>
                  <thead>
                    <tr style={{ background: "#f1f5f9" }}>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "right" }}>الفاتورة</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "center" }}>التاريخ والوقت</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "right" }}>الكاشير</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "right" }}>الموصل / الكابتن</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "center" }}>الدفع</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "right" }}>محتوى الفاتورة</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>الإجمالي</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>المرتجع</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "5px 6px", textAlign: "left" }}>الصافي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveryInvoices.map((inv: any) => (
                      <tr key={`del-inv-a4-${inv.id}`}>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", fontWeight: "bold", fontFamily: "monospace" }}>#{inv.invoice_number}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "center", fontFamily: "monospace", fontSize: "10px" }}>
                          {inv.business_date || String(inv.created_at || "").slice(0, 10)}<br />
                          {String(inv.created_at || "").slice(11, 16)}
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px" }}>{inv.cashier_name}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px" }}>{inv.delivery_employee_name || "غير مربوط"}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "center" }}>
                          {inv.payment_method === "card" ? "شبكة" : inv.payment_method === "credit" ? "آجل" : "نقدي"}
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", fontSize: "10px" }}>
                          {(inv.items || []).map((it: any, idx: number) => (
                            <div key={idx}>• {it.product_name} × {it.quantity} = {fmt(it.total)}</div>
                          ))}
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left" }}>{fmt(inv.total)}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left", color: "#e11d48" }}>{fmt(inv.returned_amount)}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "4px 6px", textAlign: "left", fontWeight: "bold", color: "#059669" }}>{fmt(inv.net_total)}</td>
                      </tr>
                    ))}
                    {deliveryInvoices.length === 0 && (
                      <tr><td colSpan={9} style={{ border: "1px solid #e2e8f0", padding: "12px", textAlign: "center", color: "#64748b" }}>لا توجد فواتير توصيل مسجلة في هذه الفترة</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === "product" && (
              <div style={{ width: "100%" }}>
                {/* ملخص المبالغ النقدية والإجمالية */}
                <div style={{ display: "flex", gap: "12px", marginBottom: "14px" }}>
                  <div style={{ flex: 1, border: "1.5px solid #059669", background: "#ecfdf5", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#065f46", fontWeight: "bold" }}>إجمالي المبلغ الكلي النقدي (بدون المرتجعات والفواتير الأجل)</div>
                    <div style={{ fontSize: "16px", color: "#047857", fontWeight: "900", marginTop: "3px" }}>{fmt(productTotalCashRevenue)} {currency}</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #1e3a5f", background: "#f8fafc", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#334155", fontWeight: "bold" }}>الإجمالي الكلي (مع كل شيء - نقدي، شبكة، آجل)</div>
                    <div style={{ fontSize: "16px", color: "#0f172a", fontWeight: "900", marginTop: "3px" }}>{fmt(productTotalRevenue)} {currency}</div>
                  </div>
                </div>

                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", textAlign: "right" }}>
                  <thead>
                    <tr style={{ background: "#f8fafc", color: "#000", fontWeight: "bold" }}>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "center", width: "35px" }}>#</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "right" }}>اسم المنتج</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "right" }}>الفئة / القسم</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "center" }}>سعر الوحدة</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "center" }}>عدد المبيعات (الكمية المباعة)</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "center" }}>عدد الفواتير</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "left" }}>إجمالي المبيعات ({currency})</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "left" }}>إجمالي الربح ({currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productRows.map((r: any, i: number) => (
                      <tr key={`product-row-${r.productId || ''}-${r.productName || ''}-${i}`} style={{ background: i % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", textAlign: "center", fontWeight: "bold" }}>{i + 1}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", fontWeight: "bold" }}>{r.productName}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px" }}>{r.categoryName || "-"}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", textAlign: "center" }}>{fmt(r.unitPrice ?? (r.totalQty > 0 ? r.totalRevenue / r.totalQty : 0))}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", textAlign: "center", fontWeight: "bold" }}>{r.totalQty}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", textAlign: "center" }}>{r.orderCount}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", textAlign: "left", fontWeight: "bold" }}>{fmt(r.totalRevenue)}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "6px", textAlign: "left", color: "#16a34a", fontWeight: "bold" }}>{fmt(r.totalProfit)}</td>
                      </tr>
                    ))}
                    {productRows.length === 0 && (
                      <tr><td colSpan={8} style={{ border: "1px solid #cbd5e1", padding: "16px", textAlign: "center", color: "#666" }}>لا توجد مبيعات للمنتجات في هذه الفترة</td></tr>
                    )}
                  </tbody>
                  {productRows.length > 0 && (
                    <tfoot>
                      <tr style={{ background: "#f1f5f9", fontWeight: "bold", fontSize: "13px" }}>
                        <td colSpan={4} style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "right", fontWeight: "900" }}>الإجمالي الكلي لجميع المنتجات</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "center", fontWeight: "900" }}>{productTotalQty}</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "center" }}>{productTotalOrders}</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "left", fontWeight: "900" }}>{fmt(productTotalRevenue)} {currency}</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 6px", textAlign: "left", color: "#16a34a", fontWeight: "900" }}>{fmt(productTotalProfit)} {currency}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {tab === "category" && (
              <div style={{ display: "flex", flexDirection: "column", gap: "16px", width: "100%" }}>
                
                {/* Category Sales Summary (ملخص مبيعات الأقسام) */}
                <div style={{ marginBottom: "16px", border: "1.5px solid #cbd5e1", borderRadius: "8px", overflow: "hidden" }}>
                  <div style={{ background: "#f8fafc", color: "#000", borderBottom: "2px solid #000", padding: "8px 12px", fontWeight: "900", fontSize: "14px" }}>
                    📊 ملخص مبيعات الأقسام والفئات (Category Summary)
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", textAlign: "right" }}>
                    <thead>
                      <tr style={{ background: "#f1f5f9", fontWeight: "bold" }}>
                        <th style={{ border: "1px solid #cbd5e1", padding: "8px 10px" }}>اسم القسم أو المجموعة</th>
                        <th style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "center" }}>الكمية المباعة</th>
                        <th style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "center" }}>عدد الفواتير</th>
                        <th style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "left" }}>إجمالي مبلغ مبيعات القسم</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(categoryRows || []).map((cat: any, idx: number) => (
                        <tr key={idx} style={{ background: idx % 2 === 0 ? "#fff" : "#f8fafc" }}>
                          <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", fontWeight: "bold" }}>{cat.categoryName}</td>
                          <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "center", fontWeight: "bold" }}>{cat.totalQty}</td>
                          <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "center" }}>{cat.orderCount}</td>
                          <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "left", fontWeight: "bold", color: "#0d9488" }}>{fmt(cat.totalRevenue)} {currency}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: "#f1f5f9", fontWeight: "bold", fontSize: "13px" }}>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", fontWeight: "900" }}>الإجمالي الكلي</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "center", fontWeight: "900" }}>{categoryTotalQty}</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "center" }}>{categoryTotalOrders}</td>
                        <td style={{ border: "1px solid #cbd5e1", padding: "8px 10px", textAlign: "left", fontWeight: "900", color: "#0f766e" }}>{fmt(categoryTotalRevenue)} {currency}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {categoryRows.map((cat: any, catIdx: number) => {
                  const items = (cat.items && cat.items.length > 0)
                    ? cat.items
                    : (productRows || []).filter((p: any) => 
                        (cat.categoryId && p.categoryId === cat.categoryId) || 
                        (cat.categoryName && p.categoryName === cat.categoryName)
                      );
                  return (
                    <div key={`cat-block-${cat.categoryId || ''}-${cat.categoryName || ''}-${catIdx}`} style={{ border: "1.5px solid #000", borderRadius: "6px", overflow: "hidden", marginBottom: "16px" }}>
                      {/* Category Header Bar — بدون أي خلفيات داكنة تشوه في الطباعة أو تستنزف الحبر */}
                      <div style={{ background: "#f8fafc", color: "#000", borderBottom: "2px solid #000", padding: "8px 12px", display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: "900", fontSize: "14px" }}>
                        <span style={{ fontWeight: "900" }}>📂 اسم الفئة / القسم: {cat.categoryName}</span>
                        <span style={{ fontSize: "12px", fontWeight: "bold" }}>إجمالي مبيعات الفئة: {fmt(cat.totalRevenue)} {currency} | الكمية المباعة: {cat.totalQty} | الفواتير: {cat.orderCount}</span>
                      </div>

                      {/* Detailed Product Sub-Table */}
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", textAlign: "right" }}>
                        <thead>
                          <tr style={{ background: "#f1f5f9", color: "#000", fontWeight: "bold" }}>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "center", width: "30px" }}>#</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "right" }}>اسم المنتج</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "right" }}>قسم / فئة المنتج</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "center" }}>سعر الوحدة</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "center" }}>عدد المبيعات (الكمية المباعة)</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "center" }}>عدد الفواتير</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "left" }}>إجمالي المبيعات ({currency})</th>
                            <th style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "left" }}>إجمالي الربح ({currency})</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((item: any, itemIdx: number) => (
                            <tr key={`cat-item-${cat.categoryName || ''}-${item.productId || ''}-${item.productName || ''}-${itemIdx}`} style={{ background: itemIdx % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", textAlign: "center" }}>{itemIdx + 1}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", fontWeight: "bold" }}>{item.productName}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px" }}>{item.categoryName || cat.categoryName}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", textAlign: "center" }}>{fmt(item.unitPrice ?? (item.totalQty > 0 ? item.totalRevenue / item.totalQty : 0))}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", textAlign: "center", fontWeight: "bold" }}>{item.totalQty}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", textAlign: "center" }}>{item.orderCount}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", textAlign: "left", fontWeight: "bold" }}>{fmt(item.totalRevenue)}</td>
                              <td style={{ border: "1px solid #e2e8f0", padding: "5px", textAlign: "left", color: "#16a34a", fontWeight: "bold" }}>{fmt(item.totalProfit)}</td>
                            </tr>
                          ))}
                          {items.length === 0 && (
                            <tr><td colSpan={8} style={{ border: "1px solid #e2e8f0", padding: "10px", textAlign: "center", color: "#888" }}>لا توجد تفاصيل منتجات لهذه الفئة</td></tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr style={{ background: "#f1f5f9", fontWeight: "bold", fontSize: "12px" }}>
                            <td colSpan={4} style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "right", fontWeight: "900" }}>إجمالي قسم / فئة ({cat.categoryName})</td>
                            <td style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "center", fontWeight: "900" }}>{cat.totalQty}</td>
                            <td style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "center" }}>{cat.orderCount}</td>
                            <td style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "left", fontWeight: "900" }}>{fmt(cat.totalRevenue)} {currency}</td>
                            <td style={{ border: "1px solid #cbd5e1", padding: "6px", textAlign: "left", color: "#16a34a", fontWeight: "900" }}>
                              {fmt((items || []).reduce((s: number, it: any) => s + (it.totalProfit || 0), 0))} {currency}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  );
                })}

                {/* Grand Total Footer for Category Report */}
                {categoryRows.length > 0 && (
                  <div style={{ background: "#ffffff", color: "#000", padding: "12px 16px", borderRadius: "6px", border: "2px solid #000", display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: "900", fontSize: "15px", marginTop: "10px" }}>
                    <span>🏆 إجمالي المبيعات الكلي (جميع الفئات والأقسام)</span>
                    <div style={{ display: "flex", gap: "16px" }}>
                      <span>الفواتير: {categoryTotalOrders}</span>
                      <span>الكمية: {categoryTotalQty}</span>
                      <span style={{ fontSize: "16px", fontWeight: "900" }}>المبلغ الكلي: {fmt(categoryTotalRevenue)} {currency}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "payment" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>طريقة الدفع</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الفواتير</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>إجمالي</th>
                </tr></thead>
                <tbody>
                  {paymentRows.map((r: any, i) => <tr key={`payment-row-${r.paymentMethod || i}`}>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{paymentLabel(r.paymentMethod)}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{r.orders}</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(r.total)}</td>
                  </tr>)}
                </tbody>
                {paymentRows.length > 0 && (
                  <tfoot><tr style={{ background: "#f8fafc", fontWeight: "bold" }}>
                    <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px" }}>الإجمالي</td>
                    <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>{paymentTotalOrders}</td>
                    <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>{fmt(paymentNetTotal)}</td>
                  </tr></tfoot>
                )}
              </table>
            )}

            {tab === "warehouse_sales" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>رقم الفاتورة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>التاريخ</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>العميل</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>طريقة الدفع</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>الصافي ({currency})</th>
                </tr></thead>
                <tbody>
                  {(Array.isArray(warehouseSalesRows) ? warehouseSalesRows : []).filter((inv: any) => {
                    const d = (inv.invoice_date || inv.created_at || "").slice(0, 10);
                    return (!startDate || d >= startDate) && (!endDate || d <= endDate);
                  }).map((inv: any, i: number) => (
                    <tr key={`wh-print-${inv.id || i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", fontWeight: "bold" }}>{inv.invoice_number || inv.id}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{(inv.invoice_date || inv.created_at || "").slice(0, 10)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{inv.customer_name || "عميل نقدي"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{inv.payment_method === "credit" ? "آجل" : inv.payment_method === "card" ? "شبكة" : "نقداً"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(inv.net_amount ?? inv.total_amount ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "purchases" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>رقم الفاتورة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>المورد</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>التاريخ</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>الإجمالي</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>المدفوع</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>المتبقي</th>
                </tr></thead>
                <tbody>
                  {(purchasesData?.rows || []).map((r: any, i: number) => (
                    <tr key={`purch-print-${i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", fontWeight: "bold" }}>{r.invoiceNumber}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{r.supplierName}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{r.invoiceDate}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(r.total)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt(r.paidAmount)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt(r.remainingAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "inventory" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>اسم الصنف</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>الفئة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الرصيد الحالي</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>التكلفة الفردية</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>إجمالي التقييم</th>
                </tr></thead>
                <tbody>
                  {(inventoryData?.products || []).map((p: any, i: number) => (
                    <tr key={`inv-print-${i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", fontWeight: "bold" }}>{p.name}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{p.categoryName || "-"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{p.stock}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left" }}>{fmt(p.cost)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(p.totalCostValuation)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "expenses" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>تصنيف المصروف</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>عدد السجلات</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>إجمالي المبلغ</th>
                </tr></thead>
                <tbody>
                  {(expensesData?.categories || []).map((c: any, i: number) => (
                    <tr key={`exp-print-${i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", fontWeight: "bold" }}>{c.category}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{c.count}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(c.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "shifts" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>الكاشير</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الافتتاح</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>المبيعات النقدية</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>المبيعات الشبكة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>المتوقع</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الفعلي</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>الفارق</th>
                </tr></thead>
                <tbody>
                  {(shiftsData?.shifts || []).map((s: any, i: number) => (
                    <tr key={`shift-print-${i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", fontWeight: "bold" }}>{s.cashierName || "غير معروف"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{fmt(s.opening_balance)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{fmt(s.cash_sales)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{fmt(s.card_sales)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{fmt(s.expected_cash)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center", fontWeight: "bold" }}>{fmt(s.actual_cash)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(s.variance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "tax" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>بيان الإقرار الضريبي</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>القيمة ({currency})</th>
                </tr></thead>
                <tbody>
                  <tr>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", fontWeight: "bold" }}>المبيعات الخاضعة للضريبة</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", textAlign: "left" }}>{fmt(taxData?.taxableSales || 0)}</td>
                  </tr>
                  <tr>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", fontWeight: "bold" }}>ضريبة المخرجات (المبيعات)</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(taxData?.outputTax || 0)}</td>
                  </tr>
                  <tr>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", fontWeight: "bold" }}>المشتريات الخاضعة للضريبة</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", textAlign: "left" }}>{fmt(taxData?.taxablePurchases || 0)}</td>
                  </tr>
                  <tr>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", fontWeight: "bold" }}>ضريبة المدخلات (المشتريات)</td>
                    <td style={{ border: "1px solid #e2e8f0", padding: "6px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(taxData?.inputTax || 0)}</td>
                  </tr>
                  <tr style={{ background: "#f8fafc" }}>
                    <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", fontWeight: "bold" }}>صافي الضريبة المستحقة للسداد</td>
                    <td style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(taxData?.netTaxPayable || 0)}</td>
                  </tr>
                </tbody>
              </table>
            )}

            {tab === "waste" && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>المنتج</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الكمية التالفة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "left" }}>التكلفة</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>السبب</th>
                  <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>التاريخ</th>
                </tr></thead>
                <tbody>
                  {(wasteData?.records || []).map((w: any, i: number) => (
                    <tr key={`waste-print-${i}`}>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", fontWeight: "bold" }}>{w.productName || "منتج تالف"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{w.quantity}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "left", fontWeight: "bold" }}>{fmt(w.cost)}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px" }}>{w.reason || "تالف/منتهي الصلاحية"}</td>
                      <td style={{ border: "1px solid #e2e8f0", padding: "5px 8px", textAlign: "center" }}>{w.waste_date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "staff_meals" && (
              <div>
                <div style={{ display: "flex", gap: "12px", marginBottom: "14px" }}>
                  <div style={{ flex: 1, border: "1.5px solid #059669", background: "#ecfdf5", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#065f46", fontWeight: "bold" }}>إجمالي الوجبات المصروفة في الفترة</div>
                    <div style={{ fontSize: "16px", color: "#047857", fontWeight: "900", marginTop: "3px" }}>{staffMealsData?.totalCount || 0} وجبة</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #1e3a5f", background: "#f8fafc", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#334155", fontWeight: "bold" }}>وجبات اليوم / الشهر</div>
                    <div style={{ fontSize: "16px", color: "#0f172a", fontWeight: "900", marginTop: "3px" }}>{staffMealsData?.todayCount || 0} اليوم | {staffMealsData?.monthCount || 0} الشهر</div>
                  </div>
                  <div style={{ flex: 1, border: "1.5px solid #d97706", background: "#fffbeb", padding: "10px 14px", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "#92400e", fontWeight: "bold" }}>حالات التجاوز الإداري</div>
                    <div style={{ fontSize: "16px", color: "#b45309", fontWeight: "900", marginTop: "3px" }}>{staffMealsData?.overrideCount || 0}</div>
                  </div>
                </div>

                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                  <thead>
                    <tr style={{ background: "#f1f5f9" }}>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>#</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>رقم الفاتورة</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>نوع الوجبة</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>اسم الموظف</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>الرقم الوظيفي</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>القسم</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>التجاوز</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "right" }}>الكاشير</th>
                      <th style={{ border: "1px solid #cbd5e1", padding: "6px 8px", textAlign: "center" }}>التاريخ والوقت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(staffMealsData?.records || []).map((r: any, i: number) => (
                      <tr key={`sm-print-${r.id || i}`}>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", textAlign: "center" }}>{i + 1}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", textAlign: "center", fontWeight: "bold" }}>{r.invoice_number}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", fontWeight: "bold" }}>{r.meal_type_name}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", fontWeight: "bold" }}>{r.employee_name}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", textAlign: "center" }}>{r.employee_number}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px" }}>{r.department_name || "-"}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", textAlign: "center" }}>{r.is_override ? `تجاوز (${r.override_by || "مشرف"})` : "نظامي"}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px" }}>{r.cashier_name || "-"}</td>
                        <td style={{ border: "1px solid #e2e8f0", padding: "5px 6px", textAlign: "center" }}>{String(r.created_at || "").replace("T", " ").slice(0, 16)}</td>
                      </tr>
                    ))}
                    {(!staffMealsData?.records || staffMealsData.records.length === 0) && (
                      <tr><td colSpan={9} style={{ border: "1px solid #e2e8f0", padding: "12px", textAlign: "center" }}>لا توجد وجبات تغذية عمال مسجلة في هذه الفترة</td></tr>
                    )}
                  </tbody>
                </table>
                <p style={{ marginTop: "10px", fontSize: "11px", fontWeight: "bold", color: "#334155" }}>
                  ملاحظة: وجبات تغذية العمال مجانية تماماً ولا تضاف على حسابات الموظفين أو تُخصم من رواتبهم.
                </p>
              </div>
            )}

            <div style={{ borderTop: "1.5px dashed #94a3b8", marginTop: "20px", paddingTop: "10px", textAlign: "center", fontSize: "11px", color: "#475569" }}>
              <p style={{ margin: "0 0 4px 0", fontWeight: "bold" }}>نظام أومني سيستم برو لإدارة المبيعات والمستودعات</p>
              <p style={{ margin: 0 }}>{new Date().toLocaleDateString("ar-YE")} {new Date().toLocaleTimeString("ar-YE")}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <h1 className="text-2xl font-bold">تقارير تفصيلية</h1>
          <div className="flex gap-2 flex-wrap items-center">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border">
              <Button type="button" variant="ghost" size="sm" onClick={setTodayFilter} className="h-7 px-2 text-xs font-bold">اليوم</Button>
              <Button type="button" variant="ghost" size="sm" onClick={setMonthFilter} className="h-7 px-2 text-xs font-bold">الشهر</Button>
              <Button type="button" variant="ghost" size="sm" onClick={setAllTimeFilter} className="h-7 px-2 text-xs font-bold">الكل</Button>
            </div>
            <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-36 text-sm" />
            <span className="text-muted-foreground text-sm">إلى</span>
            <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-36 text-sm" />
            <Button variant="outline" size="sm" className="gap-1.5 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100" onClick={handleFullscreenPreview}>
              <Maximize2 className="w-4 h-4" />
              معاينة بشاشة كاملة
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setShowPrintDlg(true)}>
              <Printer className="w-4 h-4" />
              طباعة التقرير
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5 bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100" onClick={handleExportPdf}>
              <FileDown className="w-4 h-4" />
              توليد ملف PDF
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              className="gap-1.5 text-emerald-600 border-emerald-200 hover:bg-emerald-50" 
              onClick={() => {
                let headers: string[] = [];
                let rows: (string | number)[][] = [];

                if (tab === "sales") {
                  headers = ["الفترة", "عدد الفواتير", "الإجمالي", "الضريبة", "الخصم"];
                  rows = salesRows.map(r => [r.period, r.orders, r.total, (r as any).tax ?? 0, (r as any).discount ?? 0]);
                } else if (tab === "cashier") {
                  headers = ["اسم الكاشير", "عدد الفواتير", "إجمالي المبيعات الكلي", "مبيعات النقدي فقط", "المرتجعات", "صافي المبيعات"];
                  rows = cashierRows.map(r => [r.userName || r.cashierName || "غير محدد", r.orders, r.grossTotal ?? r.total, r.cashNetTotal ?? r.cashTotal, r.returnsTotal || 0, r.total]);
                } else if (tab === "delivery_sales") {
                  headers = ["رقم الفاتورة", "التاريخ والوقت", "الكاشير القاطع", "الموصل / الكابتن", "طريقة الدفع", "الأصناف", "الإجمالي", "الخصم", "المرتجع", "الصافي"];
                  rows = deliveryInvoices.map((inv: any) => [
                    inv.invoice_number,
                    inv.created_at,
                    inv.cashier_name,
                    inv.delivery_employee_name || "غير مربوط",
                    inv.payment_method,
                    (inv.items || []).map((it: any) => `${it.product_name} × ${it.quantity}`).join(" | "),
                    inv.total,
                    inv.discount,
                    inv.returned_amount,
                    inv.net_total,
                  ]);
                } else if (tab === "product") {
                  headers = ["اسم المنتج", "الفئة/القسم", "سعر الوحدة", "الكمية المباعة", "عدد الفواتير", "إجمالي الإيراد", "إجمالي الربح"];
                  rows = productRows.map((r: any) => [
                    r.productName || r.name,
                    r.categoryName || "-",
                    r.unitPrice ?? (r.totalQty > 0 ? r.totalRevenue / r.totalQty : 0),
                    r.totalQty || r.quantity || 0,
                    r.orderCount || r.orders || 0,
                    r.totalRevenue || r.total || 0,
                    r.totalProfit || 0
                  ]);
                } else if (tab === "category") {
                  headers = ["اسم الفئة/القسم", "اسم المنتج", "سعر الوحدة", "الكمية المباعة", "عدد الفواتير", "إجمالي المبلغ", "إجمالي الربح"];
                  rows = [];
                  categoryRows.forEach((cat: any) => {
                    const items = cat.items || [];
                    items.forEach((item: any) => {
                      rows.push([
                        cat.categoryName || cat.name,
                        item.productName,
                        item.unitPrice ?? (item.totalQty > 0 ? item.totalRevenue / item.totalQty : 0),
                        item.totalQty,
                        item.orderCount,
                        item.totalRevenue,
                        item.totalProfit
                      ]);
                    });
                    rows.push([
                      `إجمالي فئة (${cat.categoryName || cat.name})`,
                      "-",
                      "-",
                      cat.totalQty,
                      cat.orderCount,
                      cat.totalRevenue,
                      (items || []).reduce((s: number, it: any) => s + (it.totalProfit || 0), 0)
                    ]);
                  });
                  rows.push([
                    "إجمالي المبيعات الكلي (جميع الفئات)",
                    "-",
                    "-",
                    categoryTotalQty,
                    categoryTotalOrders,
                    categoryTotalRevenue,
                    "-"
                  ]);
                } else if (tab === "payment") {
                  headers = ["طريقة الدفع", "عدد العمليات", "الإجمالي"];
                  rows = paymentRows.map(r => [paymentLabel(r.method), r.count, r.total]);
                } else if (tab === "purchases") {
                  headers = ["رقم الفاتورة", "المورد", "التاريخ", "الإجمالي", "المدفوع", "المتبقي"];
                  rows = (purchasesData?.rows || []).map((r: any) => [r.invoiceNumber, r.supplierName, r.invoiceDate, r.total, r.paidAmount, r.remainingAmount]);
                } else if (tab === "inventory") {
                  headers = ["اسم الصنف", "الفئة", "الرصيد الحالي", "التكلفة الفردية", "إجمالي التقييم"];
                  rows = (inventoryData?.products || []).map((p: any) => [p.name, p.categoryName || "-", p.stock, p.cost, p.totalCostValuation]);
                } else if (tab === "expenses") {
                  headers = ["تصنيف المصروف", "عدد السجلات", "إجمالي المبلغ"];
                  rows = (expensesData?.categories || []).map((c: any) => [c.category, c.count, c.totalAmount]);
                } else if (tab === "shifts") {
                  headers = ["اسم الكاشير", "افتتاح الصندوق", "المبيعات النقدية", "المبيعات الشبكة", "المتوقع", "الفعلي", "الفارق"];
                  rows = (shiftsData?.shifts || []).map((s: any) => [s.cashierName || "-", s.opening_balance, s.cash_sales, s.card_sales, s.expected_cash, s.actual_cash, s.variance]);
                } else if (tab === "tax") {
                  headers = ["بيان الإقرار الضريبي", "القيمة الإجمالية"];
                  rows = [
                    ["المبيعات الخاضعة للضريبة", taxData?.taxableSales || 0],
                    ["ضريبة المخرجات (15%)", taxData?.outputTax || 0],
                    ["المشتريات الخاضعة للضريبة", taxData?.taxablePurchases || 0],
                    ["ضريبة المدخلات (15%)", taxData?.inputTax || 0],
                    ["صافي الضريبة المستحقة للسداد", taxData?.netTaxPayable || 0]
                  ];
                } else if (tab === "waste") {
                  headers = ["اسم المنتج", "الكمية التالفة", "التكلفة الإجمالية", "السبب", "التاريخ"];
                  rows = (wasteData?.records || []).map((w: any) => [w.productName, w.quantity, w.cost, w.reason, w.waste_date]);
                } else if (tab === "staff_meals") {
                  headers = ["رقم الفاتورة", "نوع الوجبة", "اسم الموظف", "الرقم الوظيفي", "القسم", "القيمة المرجعية", "الحالة", "موافقة التجاوز", "الكاشير", "التاريخ والوقت", "ملاحظات"];
                  rows = (staffMealsData?.records || []).map((r: any) => [
                    r.invoice_number,
                    r.meal_type_name,
                    r.employee_name,
                    r.employee_number,
                    r.department_name || "-",
                    r.price || 0,
                    r.is_override ? "تجاوز إداري" : "نظامي",
                    r.override_by || "-",
                    r.cashier_name || "-",
                    r.created_at,
                    r.notes || ""
                  ]);
                }

                const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(row => row.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
                const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.setAttribute("href", url);
                link.setAttribute("download", `report-${tab}-${startDate}-to-${endDate}.csv`);
                document.body.appendChild(link);
                link.click();
                setTimeout(() => {
                  URL.revokeObjectURL(url);
                  document.body.removeChild(link);
                }, 1000);
              }}
            >
              <Download className="w-4 h-4" />
              تصدير CSV
            </Button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <Card className="border border-emerald-200 bg-linear-to-b from-white to-emerald-50/20 hover:shadow-md transition-all duration-200">
            <CardContent className="p-4 flex items-center gap-3.5">
              <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-xl shadow-xs"><TrendingUp className="w-5 h-5 stroke-[2.5]" /></div>
              <div>
                <p className="text-[11px] text-muted-foreground font-black tracking-wide">صافي المبيعات (بعد المرتجع)</p>
                <p className="text-xl font-black text-emerald-700 font-mono tracking-tight mt-0.5">{fmt(totalNetSales)} <span className="text-[11px] font-normal text-emerald-600/80 ms-0.5">{currency}</span></p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border border-slate-200 bg-linear-to-b from-white to-slate-50/20 hover:shadow-md transition-all duration-200">
            <CardContent className="p-4 flex items-center gap-3.5">
              <div className="p-2.5 bg-blue-500/10 text-blue-600 rounded-xl shadow-xs"><TrendingUp className="w-5 h-5 stroke-[2.5]" /></div>
              <div>
                <p className="text-[11px] text-muted-foreground font-black tracking-wide">إجمالي المبيعات (قبل الخصم)</p>
                <p className="text-xl font-black text-slate-800 font-mono tracking-tight mt-0.5">{fmt(totalGrossSales)} <span className="text-[11px] font-normal text-slate-500/80 ms-0.5">{currency}</span></p>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-rose-200 bg-linear-to-b from-white to-rose-50/20 hover:shadow-md transition-all duration-200">
            <CardContent className="p-4 flex items-center gap-3.5">
              <div className="p-2.5 bg-rose-500/10 text-rose-600 rounded-xl shadow-xs"><RotateCcw className="w-5 h-5 stroke-[2.5]" /></div>
              <div>
                <p className="text-[11px] text-muted-foreground font-black tracking-wide">إجمالي المرتجعات</p>
                <p className="text-xl font-black text-rose-700 font-mono tracking-tight mt-0.5">{totalReturnsAmount > 0 ? `-${fmt(totalReturnsAmount)}` : "0.00"} <span className="text-[11px] font-normal text-rose-600/80 ms-0.5">{currency}</span></p>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-indigo-200 bg-linear-to-b from-white to-indigo-50/20 hover:shadow-md transition-all duration-200">
            <CardContent className="p-4 flex items-center gap-3.5">
              <div className="p-2.5 bg-indigo-500/10 text-indigo-600 rounded-xl shadow-xs"><ShoppingBag className="w-5 h-5 stroke-[2.5]" /></div>
              <div>
                <p className="text-[11px] text-muted-foreground font-black tracking-wide">عدد الفواتير</p>
                <p className="text-xl font-black text-indigo-950 font-mono tracking-tight mt-0.5">{totalOrders.toLocaleString("ar-SA")}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-green-200 bg-linear-to-b from-white to-green-50/20 hover:shadow-md transition-all duration-200">
            <CardContent className="p-4 flex items-center gap-3.5">
              <div className="p-2.5 bg-green-500/10 text-green-600 rounded-xl shadow-xs"><Tag className="w-5 h-5 stroke-[2.5]" /></div>
              <div>
                <p className="text-[11px] text-muted-foreground font-black tracking-wide">إجمالي الضريبة</p>
                <p className="text-xl font-black text-green-700 font-mono tracking-tight mt-0.5">{fmt(totalTax)} <span className="text-[11px] font-normal text-green-600/80 ms-0.5">{currency}</span></p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-border flex-wrap">
          {(Object.keys(TAB_LABELS) as Tab[]).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors -mb-px inline-flex items-center gap-1.5 ${tab === t ? "border-primary text-primary font-bold" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {t === "delivery_sales" && <Truck className="w-3.5 h-3.5" />}
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>

        {/* Tab: Sales */}
        {tab === "sales" && (
          <div className="space-y-4">
            <div className="flex gap-1 border rounded-lg overflow-hidden w-fit">
              {(["day","month","year"] as const).map(g => (
                <button key={g} onClick={() => setGroupBy(g)}
                  className={`px-3 py-1.5 text-sm font-medium transition-colors ${groupBy === g ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
                  {g === "day" ? "يومي" : g === "month" ? "شهري" : "سنوي"}
                </button>
              ))}
            </div>
            <Card>
              <CardHeader><CardTitle className="text-base">مبيعات حسب الفترة (صافي المبيعات)</CardTitle></CardHeader>
              <CardContent className="h-64">
                {isSalesLoading ? <div className="flex items-center justify-center h-full text-muted-foreground text-sm">جاري التحميل...</div> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={salesRows} margin={{ top: 5, right: 10, bottom: 20, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(v: number) => [fmt(v), "صافي المبيعات"]} />
                      <Bar dataKey="total" name="صافي المبيعات" fill="#1e3a5f" radius={[4,4,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">تفصيل البيانات</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">الفترة</th>
                      <th className="text-center p-3 font-semibold">الفواتير</th>
                      <th className="text-left p-3 font-semibold">إجمالي المبيعات</th>
                      <th className="text-left p-3 font-semibold text-rose-600">المرتجعات</th>
                      <th className="text-left p-3 font-semibold text-emerald-600">صافي المبيعات</th>
                      <th className="text-left p-3 font-semibold">الضريبة</th>
                      <th className="text-left p-3 font-semibold">الخصم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {salesRows.map((r, i) => (
                      <tr key={i} className="hover:bg-muted/30">
                        <td className="p-3 font-mono text-xs">{r.period}</td>
                        <td className="p-3 text-center">{r.orders}</td>
                        <td className="p-3 text-left font-semibold text-slate-800">{fmt(r.gross_total ?? r.total)}</td>
                        <td className="p-3 text-left font-semibold text-rose-600">{(r.returnsTotal || 0) > 0 ? `-${fmt(r.returnsTotal)}` : "0.00"}</td>
                        <td className="p-3 text-left font-bold text-emerald-600">{fmt(r.total)}</td>
                        <td className="p-3 text-left text-green-600">{fmt((r as any).tax ?? 0)}</td>
                        <td className="p-3 text-left text-red-500">{fmt((r as any).discount ?? 0)}</td>
                      </tr>
                    ))}
                    {salesRows.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">لا توجد بيانات</td></tr>}
                  </tbody>
                  {salesRows.length > 0 && (
                    <tfoot className="bg-muted/50 border-t font-bold">
                      <tr>
                        <td className="p-3">الإجمالي</td>
                        <td className="p-3 text-center">{totalOrders}</td>
                        <td className="p-3 text-left text-slate-800">{fmt(totalGrossSales)}</td>
                        <td className="p-3 text-left text-rose-600">{totalReturnsAmount > 0 ? `-${fmt(totalReturnsAmount)}` : "0.00"}</td>
                        <td className="p-3 text-left text-emerald-600">{fmt(totalNetSales)}</td>
                        <td className="p-3 text-left text-green-600">{fmt(totalTax)}</td>
                        <td className="p-3 text-left text-red-500">{fmt(totalDiscount)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: By Cashier */}
        {tab === "cashier" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="border border-blue-200 bg-linear-to-b from-white to-blue-50/20">
                <CardContent className="p-4 flex items-center gap-3.5">
                  <div className="p-2.5 bg-blue-500/10 text-blue-600 rounded-xl"><TrendingUp className="w-5 h-5" /></div>
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">مبلغ مبيعات الكاشير الكلي (شامل نقدي، شبكة، آجل)</p>
                    <p className="text-xl font-black text-slate-900 mt-0.5">{fmt(cashierNetTotal)} <span className="text-xs font-normal text-muted-foreground">{currency}</span></p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border border-emerald-200 bg-linear-to-b from-white to-emerald-50/20">
                <CardContent className="p-4 flex items-center gap-3.5">
                  <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-xl"><TrendingUp className="w-5 h-5" /></div>
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">مبلغ مبيعات الكاشير النقدي فقط (Cash Only)</p>
                    <p className="text-xl font-black text-emerald-700 mt-0.5">{fmt(cashierTotalCash)} <span className="text-xs font-normal text-emerald-600/80">{currency}</span></p>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><CardTitle className="text-base">مبيعات حسب الكاشير (نقطة المبيعات)</CardTitle></CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cashierRows} margin={{ top: 5, right: 10, bottom: 20, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="userName" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: number, name: string) => [fmt(v), name === 'cashNetTotal' ? 'نقدي فقط' : 'إجمالي المبيعات']} />
                    <Bar dataKey="total" name="إجمالي المبيعات" fill="#1e3a5f" radius={[4,4,0,0]} />
                    <Bar dataKey="cashNetTotal" name="نقدي فقط" fill="#10b981" radius={[4,4,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">المستخدم / الكاشير</th>
                      <th className="text-center p-3 font-semibold">الفواتير</th>
                      <th className="text-left p-3 font-semibold">إجمالي المبيعات الكلي</th>
                      <th className="text-left p-3 font-semibold text-emerald-700">مبيعات النقدي فقط</th>
                      <th className="text-left p-3 font-semibold">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cashierRows.map((r: any, i) => (
                      <tr key={i} className="hover:bg-muted/50 cursor-pointer transition-colors" onClick={() => { setSelectedCashier(r); setCashierOrdersModalOpen(true); }}>
                        <td className="p-3 font-semibold flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">{r.userName?.charAt(0)}</div>
                          <div>
                            <div className="font-bold text-slate-900 hover:text-primary transition-colors">{r.userName}</div>
                            <div className="text-xs text-muted-foreground">{r.orders || 0} فاتورة مسجلة (انقر لعرض الفواتير)</div>
                          </div>
                        </td>
                        <td className="p-3 text-center font-mono">{r.orders || 0}</td>
                        <td className="p-3 text-left font-bold font-mono text-slate-900">{fmt(r.total)} {currency}</td>
                        <td className="p-3 text-left font-bold font-mono text-emerald-600">{fmt(r.cashNetTotal ?? r.cashTotal)} {currency}</td>
                        <td className="p-3 text-left">
                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={(e) => { e.stopPropagation(); setSelectedCashier(r); setCashierOrdersModalOpen(true); }}>
                            <Eye className="w-3.5 h-3.5" />
                            عرض الفواتير
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {cashierRows.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">لا توجد بيانات</td></tr>}
                  </tbody>
                  {cashierRows.length > 0 && (
                    <tfoot className="bg-muted/50 border-t font-bold">
                      <tr>
                        <td className="p-3">الإجمالي الكلي</td>
                        <td className="p-3 text-center font-mono">{cashierTotalOrders}</td>
                        <td className="p-3 text-left font-mono text-slate-900">{fmt(cashierNetTotal)} {currency}</td>
                        <td className="p-3 text-left font-mono text-emerald-600">{fmt(cashierTotalCash)} {currency}</td>
                        <td className="p-3"></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: Detailed Delivery Sales (Matching Cashier Sales UX) */}
        {tab === "delivery_sales" && (
          <div className="space-y-4">
            {/* Summary Cards matching Cashier tab */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="border border-blue-200 bg-linear-to-b from-white to-blue-50/20">
                <CardContent className="p-4 flex items-center gap-3.5">
                  <div className="p-2.5 bg-blue-500/10 text-blue-600 rounded-xl"><Truck className="w-5 h-5" /></div>
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">إجمالي مبيعات حساب التوصيل الكلي</p>
                    <p className="text-xl font-black text-slate-900 mt-0.5">{fmt(deliverySummary.total_sales)} <span className="text-xs font-normal text-muted-foreground">{currency}</span></p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{deliverySummary.invoice_count} فاتورة • {deliverySummary.drivers_count} موصل • {deliverySummary.cashiers_count} كاشير</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border border-emerald-200 bg-linear-to-b from-white to-emerald-50/20">
                <CardContent className="p-4 flex items-center gap-3.5">
                  <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-xl"><TrendingUp className="w-5 h-5" /></div>
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">صافي التوصيل بعد المرتجعات</p>
                    <p className="text-xl font-black text-emerald-700 mt-0.5">{fmt(deliverySummary.net_sales)} <span className="text-xs font-normal text-emerald-600/80">{currency}</span></p>
                    <p className="text-[11px] text-emerald-700/80 mt-0.5">مربوط بموصل: {fmt(deliverySummary.linked_total)} | غير مربوط: {fmt(deliverySummary.unlinked_total)}</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border border-rose-200 bg-linear-to-b from-white to-rose-50/20">
                <CardContent className="p-4 flex items-center gap-3.5">
                  <div className="p-2.5 bg-rose-500/10 text-rose-600 rounded-xl"><RotateCcw className="w-5 h-5" /></div>
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">مرتجعات التوصيل المعتمدة</p>
                    <p className="text-xl font-black text-rose-700 mt-0.5">{fmt(deliverySummary.returns_total)} <span className="text-xs font-normal text-rose-600/80">{currency}</span></p>
                    <p className="text-[11px] text-rose-700/80 mt-0.5">نقدي: {fmt(deliverySummary.cash_total)} | شبكة: {fmt(deliverySummary.card_total)} | آجل: {fmt(deliverySummary.credit_total)}</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Filters for Delivery Account / Cashier / Search */}
            <Card className="border-slate-200">
              <CardContent className="p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600">حساب التوصيل / الموصل</label>
                  <Select value={deliveryDriverFilter} onValueChange={setDeliveryDriverFilter}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="الكل" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">الكل (مربوط وغير مربوط)</SelectItem>
                      <SelectItem value="linked">المربوطون بموظفين فقط</SelectItem>
                      <SelectItem value="unlinked">توصيل غير مربوط بموظف فقط</SelectItem>
                      {deliveryDriversList.map((d: any) => (
                        <SelectItem key={d.id} value={String(d.id)}>
                          {d.name} {d.account_code ? `(${d.account_code})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600">الكاشير الذي قطع الفاتورة</label>
                  <Select value={deliveryCashierFilter} onValueChange={setDeliveryCashierFilter}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="جميع الكاشيرات" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">جميع الكاشيرات</SelectItem>
                      {deliveryCashiersList.map((c: any) => (
                        <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600">بحث (رقم فاتورة / عميل / اسم)</label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-2.5" />
                    <Input
                      value={deliverySearch}
                      onChange={(e) => setDeliverySearch(e.target.value)}
                      placeholder="رقم فاتورة أو اسم..."
                      className="h-9 pr-8 text-xs"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Driver table matching Cashier Sales design */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">مبيعات التوصيل حسب الموصل / حساب التوصيل</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">الموصل / حساب التوصيل</th>
                      <th className="text-center p-3 font-semibold">الفواتير</th>
                      <th className="text-left p-3 font-semibold">إجمالي المبيعات</th>
                      <th className="text-left p-3 font-semibold text-emerald-700">صافي المبيعات (بعد المرتجع)</th>
                      <th className="text-left p-3 font-semibold">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {isDeliverySalesLoading ? (
                      <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">جاري تحميل بيانات مبيعات التوصيل...</td></tr>
                    ) : deliveryByDriver.length === 0 ? (
                      <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">لا توجد بيانات توصيل مسجلة في هذه الفترة</td></tr>
                    ) : (
                      deliveryByDriver.map((drv: any) => (
                        <tr
                          key={drv.key}
                          className="hover:bg-muted/50 cursor-pointer transition-colors"
                          onClick={() => {
                            setDeliveryModalCashierFilter("all");
                            setExpandedDeliveryInvoiceIds({});
                            setSelectedDeliveryAccount({
                              kind: "driver",
                              key: drv.key,
                              title: drv.driver_name,
                              subtitle: drv.is_unlinked ? "غير مربوط بموظف — محسوب على الكاشير" : `حساب التوصيل${drv.account_code ? ` (${drv.account_code})` : ""}`,
                              summaryRow: drv,
                            });
                            setDeliveryOrdersModalOpen(true);
                          }}
                        >
                          <td className="p-3 font-semibold flex items-center gap-3">
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${drv.is_unlinked ? "bg-amber-100 text-amber-800" : "bg-primary/10 text-primary"}`}>
                              {drv.driver_name?.charAt(0) || "ت"}
                            </div>
                            <div>
                              <div className="font-bold text-slate-900 hover:text-primary transition-colors flex items-center gap-2">
                                <span>{drv.driver_name}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${drv.is_unlinked ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                                  {drv.is_unlinked ? "غير مربوط" : (drv.account_code || "مربوط")}
                                </span>
                              </div>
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
                                setDeliveryModalCashierFilter("all");
                                setExpandedDeliveryInvoiceIds({});
                                setSelectedDeliveryAccount({
                                  kind: "driver",
                                  key: drv.key,
                                  title: drv.driver_name,
                                  subtitle: drv.is_unlinked ? "غير مربوط بموظف — محسوب على الكاشير" : `حساب التوصيل${drv.account_code ? ` (${drv.account_code})` : ""}`,
                                  summaryRow: drv,
                                });
                                setDeliveryOrdersModalOpen(true);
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
                  {deliveryByDriver.length > 0 && (
                    <tfoot className="bg-muted/50 border-t font-bold">
                      <tr>
                        <td className="p-3">الإجمالي الكلي</td>
                        <td className="p-3 text-center font-mono">{deliverySummary.invoice_count}</td>
                        <td className="p-3 text-left font-mono text-slate-900">{fmt(deliverySummary.total_sales)} {currency}</td>
                        <td className="p-3 text-left font-mono text-emerald-600">{fmt(deliverySummary.net_sales)} {currency}</td>
                        <td className="p-3"></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </CardContent>
            </Card>

            {/* Cashier Breakdown for Delivery Sales matching Cashier Sales design */}
            {deliveryByCashier.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">تفصيل فواتير التوصيل حسب الكاشير القاطع (نقطة المبيعات)</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="text-right p-3 font-semibold">المستخدم / الكاشير</th>
                        <th className="text-center p-3 font-semibold">الفواتير</th>
                        <th className="text-left p-3 font-semibold">إجمالي مبيعات التوصيل</th>
                        <th className="text-left p-3 font-semibold text-emerald-700">صافي التوصيل</th>
                        <th className="text-left p-3 font-semibold">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {deliveryByCashier.map((c: any) => (
                        <tr
                          key={c.cashier_id}
                          className="hover:bg-muted/50 cursor-pointer transition-colors"
                          onClick={() => {
                            setDeliveryModalCashierFilter("all");
                            setExpandedDeliveryInvoiceIds({});
                            setSelectedDeliveryAccount({
                              kind: "cashier",
                              cashier_id: c.cashier_id,
                              title: c.cashier_name,
                              subtitle: `فواتير التوصيل المقطوعة بواسطة الكاشير (${c.linked_count} مربوط • ${c.unlinked_count} غير مربوط)`,
                              summaryRow: c,
                            });
                            setDeliveryOrdersModalOpen(true);
                          }}
                        >
                          <td className="p-3 font-semibold flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">
                              {c.cashier_name?.charAt(0)}
                            </div>
                            <div>
                              <div className="font-bold text-slate-900 hover:text-primary transition-colors">{c.cashier_name}</div>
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
                                setDeliveryModalCashierFilter("all");
                                setExpandedDeliveryInvoiceIds({});
                                setSelectedDeliveryAccount({
                                  kind: "cashier",
                                  cashier_id: c.cashier_id,
                                  title: c.cashier_name,
                                  subtitle: `فواتير التوصيل المقطوعة بواسطة الكاشير (${c.linked_count} مربوط • ${c.unlinked_count} غير مربوط)`,
                                  summaryRow: c,
                                });
                                setDeliveryOrdersModalOpen(true);
                              }}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              عرض الفواتير
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-muted/50 border-t font-bold">
                      <tr>
                        <td className="p-3">الإجمالي الكلي</td>
                        <td className="p-3 text-center font-mono">{deliverySummary.invoice_count}</td>
                        <td className="p-3 text-left font-mono text-slate-900">{fmt(deliverySummary.total_sales)} {currency}</td>
                        <td className="p-3 text-left font-mono text-emerald-600">{fmt(deliverySummary.net_sales)} {currency}</td>
                        <td className="p-3"></td>
                      </tr>
                    </tfoot>
                  </table>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Tab: Warehouse Sales Invoices (Separated from Cashier) */}
        {tab === "warehouse_sales" && (
          <div className="space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-base">تقرير مبيعات فواتير المبيعات المخزنية (منفصل تماماً عن نقاط البيع والكاشير)</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">رقم الفاتورة</th>
                      <th className="text-right p-3 font-semibold">العميل</th>
                      <th className="text-right p-3 font-semibold">المستودع / الفرع</th>
                      <th className="text-right p-3 font-semibold">التاريخ</th>
                      <th className="text-left p-3 font-semibold">المبلغ الإجمالي</th>
                      <th className="text-left p-3 font-semibold">الخصم</th>
                      <th className="text-left p-3 font-semibold text-emerald-600">الصافي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {warehouseSalesRows.map((inv: any, i: number) => (
                      <tr key={inv.id || i} className="hover:bg-muted/30">
                        <td className="p-3 font-mono font-bold text-blue-600">{inv.invoice_number || inv.invoiceNumber}</td>
                        <td className="p-3 font-semibold">{inv.customer_name || inv.customerName || "عميل نقدي"}</td>
                        <td className="p-3 text-muted-foreground">{inv.warehouse_name || inv.branch_name || "المخزن الرئيسي"}</td>
                        <td className="p-3 font-mono text-xs">{inv.created_at || inv.date}</td>
                        <td className="p-3 text-left font-mono">{fmt(inv.subtotal ?? inv.total)}</td>
                        <td className="p-3 text-left font-mono text-red-500">{fmt(inv.discount ?? 0)}</td>
                        <td className="p-3 text-left font-mono font-bold text-emerald-600">{fmt(inv.total)}</td>
                      </tr>
                    ))}
                    {warehouseSalesRows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-muted-foreground">لا توجد فواتير مبيعات مخزنية مسجلة</td>
                      </tr>
                    )}
                  </tbody>
                  {warehouseSalesRows.length > 0 && (
                    <tfoot className="bg-muted/50 border-t font-bold">
                      <tr>
                        <td className="p-3" colSpan={4}>الإجمالي ({warehouseSalesRows.length} فاتورة)</td>
                        <td className="p-3 text-left font-mono">{fmt(warehouseSalesRows.reduce((s, r) => s + Number(r.subtotal ?? r.total ?? 0), 0))}</td>
                        <td className="p-3 text-left font-mono text-red-500">{fmt(warehouseSalesRows.reduce((s, r) => s + Number(r.discount ?? 0), 0))}</td>
                        <td className="p-3 text-left font-mono text-emerald-600">{fmt(warehouseSalesRows.reduce((s, r) => s + Number(r.total ?? 0), 0))}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: By Product */}
        {tab === "product" && (
          <div className="space-y-4">
            {/* Header Banner */}
            <div className="bg-slate-900 text-white p-4 rounded-xl shadow border border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div>
                <h2 className="text-xl font-black text-amber-400">{businessName}</h2>
                <p className="text-sm font-bold text-slate-200">تقارير المبيعات التفصيلية (حسب المنتجات)</p>
              </div>
              <div className="text-xs bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300">
                الفترة من <span className="text-amber-300 font-mono font-bold">{startDate}</span> إلى <span className="text-amber-300 font-mono font-bold">{endDate}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card className="border border-emerald-200 bg-emerald-50/40">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">إجمالي المبلغ الكلي النقدي (بدون المرتجعات والفواتير الأجل)</p>
                    <p className="text-xl font-black text-emerald-700 mt-1">{fmt(productTotalCashRevenue)} <span className="text-xs">{currency}</span></p>
                  </div>
                  <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-xl font-bold">💵</div>
                </CardContent>
              </Card>
              <Card className="border border-slate-200 bg-slate-50/40">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground font-bold">الإجمالي الكلي (مع كل شيء - نقدي، شبكة، آجل)</p>
                    <p className="text-xl font-black text-slate-900 mt-1">{fmt(productTotalRevenue)} <span className="text-xs">{currency}</span></p>
                  </div>
                  <div className="p-2.5 bg-blue-500/10 text-blue-600 rounded-xl font-bold">📊</div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><CardTitle className="text-base font-bold">أكثر المنتجات مبيعاً (بالكمية)</CardTitle></CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={productRows.slice(0, 10)} layout="vertical" margin={{ top: 5, right: 30, bottom: 5, left: 120 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="productName" width={115} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: number) => [v, "الكمية"]} />
                    <Bar dataKey="totalQty" name="الكمية" fill="#1e3a5f" radius={[0,4,4,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border shadow-xs">
              <CardHeader className="bg-slate-50 border-b py-3">
                <CardTitle className="text-base font-bold text-slate-800 flex items-center justify-between">
                  <span>تفاصيل مبيعات جميع المنتجات ({productRows.length} منتج)</span>
                  <span className="text-sm text-amber-700 bg-amber-50 px-3 py-1 rounded-md border border-amber-200 font-black">
                    الإجمالي الكلي: {fmt(productTotalRevenue)} {currency}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-100 border-b text-slate-900 font-bold">
                    <tr>
                      <th className="text-center p-3 w-12 border-l">#</th>
                      <th className="text-right p-3 border-l">اسم المنتج</th>
                      <th className="text-right p-3 border-l">الفئة / القسم</th>
                      <th className="text-center p-3 border-l">سعر الوحدة</th>
                      <th className="text-center p-3 border-l">الكمية المباعة</th>
                      <th className="text-center p-3 border-l">عدد الفواتير</th>
                      <th className="text-left p-3 border-l">إجمالي الإيراد ({currency})</th>
                      <th className="text-left p-3">إجمالي الربح ({currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {productRows.map((r: any, i: number) => (
                      <tr key={i} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-3 text-center text-slate-500 font-mono text-xs border-l font-bold">{i + 1}</td>
                        <td className="p-3 font-bold text-slate-900 border-l">{r.productName}</td>
                        <td className="p-3 text-slate-600 border-l">{r.categoryName ?? "-"}</td>
                        <td className="p-3 text-center font-mono border-l">{fmt(r.unitPrice ?? (r.totalQty > 0 ? r.totalRevenue / r.totalQty : 0))}</td>
                        <td className="p-3 text-center font-bold text-slate-900 border-l">{r.totalQty}</td>
                        <td className="p-3 text-center text-slate-700 border-l">{r.orderCount}</td>
                        <td className="p-3 text-left font-bold text-amber-700 border-l">{fmt(r.totalRevenue)}</td>
                        <td className="p-3 text-left font-bold text-emerald-600">{fmt(r.totalProfit)}</td>
                      </tr>
                    ))}
                    {productRows.length === 0 && (
                      <tr><td colSpan={8} className="py-10 text-center text-slate-500">لا توجد مبيعات للمنتجات في هذه الفترة</td></tr>
                    )}
                  </tbody>
                  {productRows.length > 0 && (
                    <tfoot className="bg-slate-900 text-white font-bold text-sm">
                      <tr>
                        <td colSpan={4} className="p-3">إجمالي المبيعات الكلي (جميع المنتجات)</td>
                        <td className="p-3 text-center text-amber-300 text-base">{productTotalQty}</td>
                        <td className="p-3 text-center">{productTotalOrders}</td>
                        <td className="p-3 text-left text-amber-400 text-base">{fmt(productTotalRevenue)} {currency}</td>
                        <td className="p-3 text-left text-emerald-400 text-base">{fmt(productTotalProfit)} {currency}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: By Category */}
        {tab === "category" && (
          <div className="space-y-5">
            {/* Header Banner */}
            <div className="bg-slate-900 text-white p-4 rounded-xl shadow border border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div>
                <h2 className="text-xl font-black text-amber-400">{businessName}</h2>
                <p className="text-sm font-bold text-slate-200">تقارير المبيعات التفصيلية (حسب الفئة والقسم)</p>
              </div>
              <div className="text-xs bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300">
                الفترة من <span className="text-amber-300 font-mono font-bold">{startDate}</span> إلى <span className="text-amber-300 font-mono font-bold">{endDate}</span>
              </div>
            </div>

            {/* Category Summary Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-base font-bold">توزيع المبيعات حسب الفئة</CardTitle></CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={categoryRows} dataKey="totalRevenue" nameKey="categoryName" cx="50%" cy="50%" outerRadius={90} label={(entry: any) => `${entry.categoryName} (${(entry.percent * 100).toFixed(0)}%)`}>
                        {categoryRows.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(v: number) => [fmt(v), "الإيراد"]} />
                    </PieChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base font-bold">الكميات المباعة حسب الفئة</CardTitle></CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryRows} margin={{ top: 5, right: 10, bottom: 30, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="categoryName" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="totalQty" name="الكمية" fill="#f59e0b" radius={[4,4,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>

            {/* Category Sales Summary Card (ملخص مبيعات الأقسام) */}
            <Card className="border shadow-sm">
              <CardHeader className="bg-slate-900 text-white py-3">
                <CardTitle className="text-base font-bold flex items-center justify-between">
                  <span>📊 ملخص مبيعات الأقسام والفئات (Category Sales Summary)</span>
                  <span className="text-sm font-black text-amber-300">
                    المبلغ الكلي لجميع الفئات: {fmt(categoryTotalRevenue)} {currency}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-100 border-b text-slate-800 font-bold">
                    <tr>
                      <th className="p-3 border-l">اسم الفئة / القسم</th>
                      <th className="p-3 border-l text-center">الكمية المباعة</th>
                      <th className="p-3 border-l text-center">عدد الفواتير</th>
                      <th className="p-3 text-left">إجمالي المبيعات ({currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {categoryRows.map((cat: any, idx: number) => (
                      <tr key={idx} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 border-l font-bold text-slate-900">{cat.categoryName}</td>
                        <td className="p-3 border-l text-center font-bold text-slate-700">{cat.totalQty}</td>
                        <td className="p-3 border-l text-center text-slate-600">{cat.orderCount}</td>
                        <td className="p-3 text-left font-black text-teal-600 dark:text-teal-400">{fmt(cat.totalRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-200/80 text-slate-900 font-bold border-t">
                    <tr>
                      <td className="p-3">الإجمالي الكلي</td>
                      <td className="p-3 text-center">{categoryTotalQty}</td>
                      <td className="p-3 text-center">{categoryTotalOrders}</td>
                      <td className="p-3 text-left text-teal-800 text-base">{fmt(categoryTotalRevenue)} {currency}</td>
                    </tr>
                  </tfoot>
                </table>
              </CardContent>
            </Card>

            {/* Detailed Category Sections with Product Breakdown under each Category */}
            <div className="space-y-6">
              {categoryRows.map((cat: any, catIdx: number) => {
                const items = cat.items || [];
                const catProfit = (items || []).reduce((s: number, it: any) => s + (it.totalProfit || 0), 0);
                return (
                  <Card key={catIdx} className="border-2 border-slate-300 shadow-xs overflow-hidden">
                    {/* Category Header Bar */}
                    <div className="bg-slate-900 text-white p-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-700">
                      <div className="flex items-center gap-2">
                        <div className="w-3.5 h-3.5 rounded-full" style={{ background: COLORS[catIdx % COLORS.length] }} />
                        <h3 className="text-base font-black text-amber-300">اسم الفئة / القسم: {cat.categoryName}</h3>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-bold text-slate-200 flex-wrap">
                        <span className="bg-slate-800 px-2.5 py-1 rounded border border-slate-700">عدد الفواتير: <strong className="text-white">{cat.orderCount}</strong></span>
                        <span className="bg-slate-800 px-2.5 py-1 rounded border border-slate-700">إجمالي الكمية: <strong className="text-white">{cat.totalQty}</strong></span>
                        <span className="bg-amber-500/20 text-amber-300 px-3 py-1 rounded border border-amber-400/40 text-sm font-black">
                          إجمالي مبيعات الفئة: {fmt(cat.totalRevenue)} {currency}
                        </span>
                      </div>
                    </div>

                    {/* Product Sub-Table for this Category */}
                    <CardContent className="p-0 overflow-x-auto">
                      <table className="w-full text-sm text-right">
                        <thead className="bg-slate-100 border-b text-slate-800 font-bold">
                          <tr>
                            <th className="p-2.5 text-center w-10 border-l">#</th>
                            <th className="p-2.5 border-l">اسم المنتج</th>
                            <th className="p-2.5 border-l">قسم / فئة المنتج</th>
                            <th className="p-2.5 text-center border-l">سعر الوحدة</th>
                            <th className="p-2.5 text-center border-l">عدد المبيعات (الكمية المباعة)</th>
                            <th className="p-2.5 text-center border-l">عدد الفواتير</th>
                            <th className="p-2.5 text-left border-l">إجمالي المبيعات ({currency})</th>
                            <th className="p-2.5 text-left">إجمالي الربح ({currency})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {items.map((item: any, itemIdx: number) => (
                            <tr key={itemIdx} className="hover:bg-slate-50 transition-colors">
                              <td className="p-2.5 text-center text-slate-500 font-mono text-xs border-l font-bold">{itemIdx + 1}</td>
                              <td className="p-2.5 font-bold text-slate-900 border-l">{item.productName}</td>
                              <td className="p-2.5 text-slate-600 border-l">{item.categoryName || cat.categoryName}</td>
                              <td className="p-2.5 text-center font-mono border-l">{fmt(item.unitPrice ?? (item.totalQty > 0 ? item.totalRevenue / item.totalQty : 0))}</td>
                              <td className="p-2.5 text-center font-bold text-slate-900 border-l">{item.totalQty}</td>
                              <td className="p-2.5 text-center text-slate-600 border-l">{item.orderCount}</td>
                              <td className="p-2.5 text-left font-bold text-amber-700 border-l">{fmt(item.totalRevenue)}</td>
                              <td className="p-2.5 text-left font-bold text-emerald-600">{fmt(item.totalProfit)}</td>
                            </tr>
                          ))}
                          {items.length === 0 && (
                            <tr><td colSpan={8} className="py-6 text-center text-slate-500 text-xs">لا توجد منتجات مسجلة لهذه الفئة في هذه الفترة</td></tr>
                          )}
                        </tbody>
                        <tfoot className="bg-slate-200/80 text-slate-900 font-bold text-xs border-t border-slate-300">
                          <tr>
                            <td colSpan={4} className="p-2.5">إجمالي قسم / فئة ({cat.categoryName})</td>
                            <td className="p-2.5 text-center font-bold">{cat.totalQty}</td>
                            <td className="p-2.5 text-center">{cat.orderCount}</td>
                            <td className="p-2.5 text-left font-bold text-amber-800">{fmt(cat.totalRevenue)} {currency}</td>
                            <td className="p-2.5 text-left font-bold text-emerald-700">{fmt(catProfit)} {currency}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </CardContent>
                  </Card>
                );
              })}

              {categoryRows.length === 0 && (
                <div className="py-12 text-center text-slate-500 bg-white rounded-xl border">لا توجد بيانات للفئات في هذه الفترة</div>
              )}

              {/* Grand Total Footer for Category Report */}
              {categoryRows.length > 0 && (
                <div className="bg-slate-950 text-white p-4 rounded-xl border-2 border-slate-800 shadow-md flex flex-col sm:flex-row justify-between items-center gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">🏆</span>
                    <span className="font-black text-base">إجمالي المبيعات الكلي (جميع الفئات والأقسام)</span>
                  </div>
                  <div className="flex items-center gap-5 text-sm font-bold flex-wrap">
                    <span className="bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700">إجمالي الفواتير: <strong className="text-amber-300">{categoryTotalOrders}</strong></span>
                    <span className="bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700">إجمالي الكميات: <strong className="text-amber-300">{categoryTotalQty}</strong></span>
                    <span className="bg-amber-500 text-slate-950 px-4 py-1.5 rounded-lg font-black text-base shadow-xs">
                      المبلغ الكلي: {fmt(categoryTotalRevenue)} {currency}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab: By Payment */}
        {tab === "payment" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-base">توزيع طرق الدفع</CardTitle></CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={paymentRows} dataKey="total" nameKey="paymentMethod" cx="50%" cy="50%" outerRadius={90}
                        label={(entry: any) => `${paymentLabel(entry.paymentMethod)} (${(entry.percent * 100).toFixed(0)}%)`}>
                        {paymentRows.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(v: number) => [fmt(v), "الإجمالي"]} labelFormatter={paymentLabel} />
                    </PieChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <div className="grid grid-cols-1 gap-3 content-start">
                {paymentRows.map((r: any, i) => (
                  <Card key={i}>
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-3 h-8 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                      <div className="flex-1">
                        <p className="text-sm font-bold text-slate-800">{paymentLabel(r.paymentMethod)}</p>
                        <p className="text-xl font-bold text-emerald-600">{fmt(r.total)} {currency}</p>
                        {r.returnsTotal > 0 && (
                          <p className="text-xs text-rose-600 font-semibold">
                            (إجمالي المقبوضات: {fmt(r.grossTotal)} | المرتجع: -{fmt(r.returnsTotal)})
                          </p>
                        )}
                      </div>
                      <div className="text-left">
                        <p className="text-xs text-muted-foreground font-semibold">عدد العمليات</p>
                        <p className="text-lg font-bold text-slate-800">{r.orders}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
                {paymentRows.length === 0 && <p className="text-center text-muted-foreground py-10">لا توجد بيانات</p>}
              </div>
            </div>
          </div>
        )}

        {/* Tab: Purchases */}
        {tab === "purchases" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">إجمالي المشتريات</p>
                <p className="text-xl font-bold text-blue-600">{fmt(purchasesData?.totals?.totalPurchases || 0)}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">المدفوع للموردين</p>
                <p className="text-xl font-bold text-emerald-600">{fmt(purchasesData?.totals?.totalPaid || 0)}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">المتبقي (التزامات الموردين)</p>
                <p className="text-xl font-bold text-rose-600">{fmt(purchasesData?.totals?.totalRemaining || 0)}</p>
              </CardContent></Card>
            </div>
            <Card>
              <CardHeader><CardTitle className="text-base">فواتير المشتريات خلال الفترة</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">رقم الفاتورة</th>
                      <th className="text-right p-3 font-semibold">المورد</th>
                      <th className="text-center p-3 font-semibold">التاريخ</th>
                      <th className="text-left p-3 font-semibold">الإجمالي</th>
                      <th className="text-left p-3 font-semibold">المدفوع</th>
                      <th className="text-left p-3 font-semibold">المتبقي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(purchasesData?.rows || []).map((r: any, i: number) => (
                      <tr key={i} className="hover:bg-muted/30">
                        <td className="p-3 font-mono text-xs">{r.invoiceNumber}</td>
                        <td className="p-3 font-semibold">{r.supplierName}</td>
                        <td className="p-3 text-center">{r.invoiceDate}</td>
                        <td className="p-3 text-left font-bold">{fmt(r.total)}</td>
                        <td className="p-3 text-left text-emerald-600">{fmt(r.paidAmount)}</td>
                        <td className="p-3 text-left text-rose-500 font-bold">{fmt(r.remainingAmount)}</td>
                      </tr>
                    ))}
                    {(!purchasesData?.rows || purchasesData.rows.length === 0) && (
                      <tr><td colSpan={6} className="py-10 text-center text-muted-foreground">لا توجد فواتير مشتريات للفترة المحددة</td></tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: Inventory */}
        {tab === "inventory" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">إجمالي الأصناف</p>
                <p className="text-xl font-bold">{inventoryData?.totals?.totalItems || 0}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">إجمالي عدد الوحدات بالمخزن</p>
                <p className="text-xl font-bold text-blue-600">{fmt(inventoryData?.totals?.totalStockUnits || 0)}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">تقييم المخزون والتكلفة</p>
                <p className="text-xl font-bold text-amber-600">{fmt(inventoryData?.totals?.totalCostValuation || 0)}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">أصناف قريبة من النفاد</p>
                <p className="text-xl font-bold text-rose-600">{inventoryData?.totals?.lowStockCount || 0}</p>
              </CardContent></Card>
            </div>
            <Card>
              <CardHeader><CardTitle className="text-base">سجل المخزون والتقييم المالي</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">الصنف</th>
                      <th className="text-right p-3 font-semibold">الفئة</th>
                      <th className="text-center p-3 font-semibold">الرصيد الحالي</th>
                      <th className="text-left p-3 font-semibold">التكلفة الفردية</th>
                      <th className="text-left p-3 font-semibold">إجمالي التقييم (التكلفة)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(inventoryData?.products || []).map((p: any, i: number) => (
                      <tr key={i} className="hover:bg-muted/30">
                        <td className="p-3 font-semibold">{p.name}</td>
                        <td className="p-3 text-muted-foreground">{p.categoryName || "-"}</td>
                        <td className={`p-3 text-center font-bold ${p.stock <= p.minStock ? "text-rose-600" : ""}`}>{p.stock}</td>
                        <td className="p-3 text-left">{fmt(p.cost)}</td>
                        <td className="p-3 text-left font-bold text-amber-600">{fmt(p.totalCostValuation)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: Expenses */}
        {tab === "expenses" && (
          <div className="space-y-4">
            <Card><CardContent className="p-4 flex justify-between items-center">
              <div>
                <p className="text-xs text-muted-foreground">إجمالي المصروفات التشغيلية للفترة</p>
                <p className="text-2xl font-bold text-rose-600">{fmt(expensesData?.totalExpense || 0)} {currency}</p>
              </div>
            </CardContent></Card>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-base">توزيع المصروفات حسب التصنيف</CardTitle></CardHeader>
                <CardContent className="p-0">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="text-right p-3 font-semibold">التصنيف</th>
                        <th className="text-center p-3 font-semibold">العدد</th>
                        <th className="text-left p-3 font-semibold">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(expensesData?.categories || []).map((c: any, i: number) => (
                        <tr key={i}>
                          <td className="p-3 font-semibold">{c.category}</td>
                          <td className="p-3 text-center">{c.count}</td>
                          <td className="p-3 text-left font-bold text-rose-600">{fmt(c.totalAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">آخر قيود المصروفات</CardTitle></CardHeader>
                <CardContent className="p-0">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="text-right p-2 font-semibold">التصنيف</th>
                        <th className="text-left p-2 font-semibold">المبلغ</th>
                        <th className="text-center p-2 font-semibold">التاريخ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(expensesData?.details || []).slice(0, 10).map((d: any, i: number) => (
                        <tr key={i}>
                          <td className="p-2">{d.category} - {d.notes || ""}</td>
                          <td className="p-2 text-left font-bold text-rose-600">{fmt(d.amount)}</td>
                          <td className="p-2 text-center text-muted-foreground">{d.expense_date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* Tab: Shifts */}
        {tab === "shifts" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">إجمالي النقدية المحصلة بالمناوبات</p>
                <p className="text-xl font-bold text-emerald-600">{fmt(shiftsData?.totalCashSales || 0)}</p>
              </CardContent></Card>
              <Card><CardContent className="p-4">
                <p className="text-xs text-muted-foreground">صافي فروقات الجرد والتصفية</p>
                <p className={`text-xl font-bold ${(shiftsData?.totalVariance || 0) < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                  {fmt(shiftsData?.totalVariance || 0)}
                </p>
              </CardContent></Card>
            </div>
            <Card>
              <CardHeader><CardTitle className="text-base">سجل إغلاق المناوبات والصناديق</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">الكاشير</th>
                      <th className="text-center p-3 font-semibold">الافتتاح</th>
                      <th className="text-center p-3 font-semibold">المبيعات النقدية</th>
                      <th className="text-center p-3 font-semibold">المبيعات الشبكة</th>
                      <th className="text-center p-3 font-semibold">المحسوب متوقع</th>
                      <th className="text-center p-3 font-semibold">الفردي الفعلي</th>
                      <th className="text-left p-3 font-semibold">الفرق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(shiftsData?.shifts || []).map((s: any, i: number) => (
                      <tr key={i} className="hover:bg-muted/30">
                        <td className="p-3 font-semibold">{s.cashierName || "غير معروف"}</td>
                        <td className="p-3 text-center">{fmt(s.opening_balance)}</td>
                        <td className="p-3 text-center text-emerald-600 font-bold">{fmt(s.cash_sales)}</td>
                        <td className="p-3 text-center text-blue-600">{fmt(s.card_sales)}</td>
                        <td className="p-3 text-center">{fmt(s.expected_cash)}</td>
                        <td className="p-3 text-center font-bold">{fmt(s.actual_cash)}</td>
                        <td className={`p-3 text-left font-bold ${s.variance < 0 ? "text-rose-600" : s.variance > 0 ? "text-emerald-600" : ""}`}>
                          {fmt(s.variance)}
                        </td>
                      </tr>
                    ))}
                    {(!shiftsData?.shifts || shiftsData.shifts.length === 0) && (
                      <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">لا توجد سجلات مناوبات إغلاق للفترة المحددة</td></tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: Tax / VAT */}
        {tab === "tax" && (
          <div className="space-y-4">
            <Card className="border-amber-200 bg-amber-50/30">
              <CardHeader><CardTitle className="text-base text-amber-900">ملخص الإقرار الضريبي للقيمة المضافة (ZATCA 15%)</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 bg-white rounded-lg border space-y-1">
                    <p className="text-xs text-muted-foreground">ضريبة المخرجات (المبيعات)</p>
                    <p className="text-2xl font-bold text-emerald-600">{fmt(taxData?.outputTax || 0)} {currency}</p>
                    <p className="text-xs text-muted-foreground">المبيعات الخاضعة: {fmt(taxData?.taxableSales || 0)} {currency}</p>
                  </div>
                  <div className="p-4 bg-white rounded-lg border space-y-1">
                    <p className="text-xs text-muted-foreground">ضريبة المدخلات (المشتريات)</p>
                    <p className="text-2xl font-bold text-blue-600">{fmt(taxData?.inputTax || 0)} {currency}</p>
                    <p className="text-xs text-muted-foreground">المشتريات الخاضعة: {fmt(taxData?.taxablePurchases || 0)} {currency}</p>
                  </div>
                  <div className="p-4 bg-white rounded-lg border space-y-1">
                    <p className="text-xs text-muted-foreground">صافي الضريبة المستحقة للسداد</p>
                    <p className="text-2xl font-bold text-amber-600">{fmt(taxData?.netTaxPayable || 0)} {currency}</p>
                    <p className="text-xs text-muted-foreground">(الفرق بين مخرجات ومدخلات الضريبة)</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: Waste */}
        {tab === "waste" && (
          <div className="space-y-4">
            <Card><CardContent className="p-4">
              <p className="text-xs text-muted-foreground">إجمالي تكلفة الهدر والتالف للفترة</p>
              <p className="text-2xl font-bold text-rose-600">{fmt(wasteData?.totalCost || 0)} {currency}</p>
            </CardContent></Card>
            <Card>
              <CardHeader><CardTitle className="text-base">سجل تفاصيل الهدر والتالف</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-right p-3 font-semibold">المنتج</th>
                      <th className="text-center p-3 font-semibold">الكمية التالفة</th>
                      <th className="text-left p-3 font-semibold">التكلفة</th>
                      <th className="text-right p-3 font-semibold">السبب</th>
                      <th className="text-center p-3 font-semibold">التاريخ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(wasteData?.records || []).map((w: any, i: number) => (
                      <tr key={i} className="hover:bg-muted/30">
                        <td className="p-3 font-semibold">{w.productName || "منتج تالف"}</td>
                        <td className="p-3 text-center font-bold text-rose-600">{w.quantity}</td>
                        <td className="p-3 text-left font-bold">{fmt(w.cost)}</td>
                        <td className="p-3">{w.reason || "تالف/منتهي الصلاحية"}</td>
                        <td className="p-3 text-center text-muted-foreground">{w.waste_date}</td>
                      </tr>
                    ))}
                    {(!wasteData?.records || wasteData.records.length === 0) && (
                      <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">لا توجد سجلات هدر تالف في هذه الفترة</td></tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tab: Staff Duty Meals (تقارير تغذية العمال) */}
        {tab === "staff_meals" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Card>
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground font-semibold">إجمالي الوجبات في الفترة</p>
                    <p className="text-2xl font-black text-emerald-700 tabular-nums mt-1">
                      {Number(staffMealsData?.totalCount || 0).toLocaleString("en-US")}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <Utensils className="w-5 h-5" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground font-semibold">وجبات اليوم</p>
                    <p className="text-2xl font-black text-slate-900 tabular-nums mt-1">
                      {Number(staffMealsData?.todayCount || 0).toLocaleString("en-US")}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground font-semibold">وجبات الشهر الحالي</p>
                    <p className="text-2xl font-black text-blue-700 tabular-nums mt-1">
                      {Number(staffMealsData?.monthCount || 0).toLocaleString("en-US")}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                    <Users className="w-5 h-5" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground font-semibold">حالات التجاوز الإداري</p>
                    <p className="text-2xl font-black text-amber-700 tabular-nums mt-1">
                      {Number(staffMealsData?.overrideCount || 0).toLocaleString("en-US")}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                    <Tag className="w-5 h-5" />
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Filters + Free Meal Policy Notice */}
            <Card>
              <CardContent className="p-3.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1">
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-2.5" />
                    <Input
                      value={staffMealSearch}
                      onChange={e => setStaffMealSearch(e.target.value)}
                      placeholder="بحث باسم الموظف، الرقم الوظيفي، أو الفاتورة..."
                      className="pr-9 h-9 text-sm"
                    />
                  </div>
                  <Select value={staffMealTypeFilter} onValueChange={setStaffMealTypeFilter}>
                    <SelectTrigger className="w-48 h-9 text-sm">
                      <SelectValue placeholder="جميع أنواع الوجبات" />
                    </SelectTrigger>
                    <SelectContent dir="rtl">
                      <SelectItem value="all">جميع أنواع الوجبات</SelectItem>
                      {staffMealTypesList.map((t: any) => (
                        <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-md">
                  ملاحظة: وجبات تغذية العمال مجانية ولا تضاف لحسابات الموظفين.
                </div>
              </CardContent>
            </Card>

            {/* Analytics Breakdown Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-bold">التوزيع حسب نوع الوجبة</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="text-right p-2.5 font-semibold">نوع الوجبة</th>
                        <th className="text-center p-2.5 font-semibold">عدد الوجبات</th>
                        <th className="text-left p-2.5 font-semibold">القيمة المرجعية ({currency})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(staffMealsData?.byType || []).map((t: any, i: number) => (
                        <tr key={i} className="hover:bg-muted/30">
                          <td className="p-2.5 font-bold">{t.meal_type_name}</td>
                          <td className="p-2.5 text-center font-bold tabular-nums">{t.count}</td>
                          <td className="p-2.5 text-left tabular-nums text-muted-foreground">{fmt(t.total_val || 0)}</td>
                        </tr>
                      ))}
                      {(!staffMealsData?.byType || staffMealsData.byType.length === 0) && (
                        <tr><td colSpan={3} className="py-6 text-center text-xs text-muted-foreground">لا توجد بيانات للفترة المحددة</td></tr>
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-bold">أكثر الموظفين صرفاً لتغذية العمال</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="text-right p-2.5 font-semibold">الموظف</th>
                        <th className="text-center p-2.5 font-semibold">الرقم الوظيفي</th>
                        <th className="text-left p-2.5 font-semibold">عدد الوجبات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(staffMealsData?.topEmployees || []).map((e: any, i: number) => (
                        <tr key={i} className="hover:bg-muted/30">
                          <td className="p-2.5 font-bold">{e.employee_name}</td>
                          <td className="p-2.5 text-center font-mono text-xs tabular-nums">#{e.employee_number}</td>
                          <td className="p-2.5 text-left font-bold text-emerald-700 tabular-nums">{e.meal_count}</td>
                        </tr>
                      ))}
                      {(!staffMealsData?.topEmployees || staffMealsData.topEmployees.length === 0) && (
                        <tr><td colSpan={3} className="py-6 text-center text-xs text-muted-foreground">لا توجد بيانات للفترة المحددة</td></tr>
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </div>

            {/* Detailed Log Table */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-bold">سجل عمليات صرف تغذية العمال التفصيلي</CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="text-center p-3 font-semibold w-10">#</th>
                      <th className="text-center p-3 font-semibold">رقم الفاتورة</th>
                      <th className="text-right p-3 font-semibold">نوع الوجبة</th>
                      <th className="text-right p-3 font-semibold">اسم الموظف</th>
                      <th className="text-center p-3 font-semibold">الرقم الوظيفي</th>
                      <th className="text-right p-3 font-semibold">القسم</th>
                      <th className="text-center p-3 font-semibold">الحالة / التجاوز</th>
                      <th className="text-right p-3 font-semibold">الكاشير</th>
                      <th className="text-center p-3 font-semibold">التاريخ والوقت</th>
                      <th className="text-right p-3 font-semibold">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(staffMealsData?.records || []).map((r: any, idx: number) => (
                      <tr key={r.id || idx} className="hover:bg-muted/30">
                        <td className="p-3 text-center text-xs text-muted-foreground tabular-nums">{idx + 1}</td>
                        <td className="p-3 text-center font-mono font-bold text-blue-700 tabular-nums">{r.invoice_number}</td>
                        <td className="p-3 font-bold text-slate-900">{r.meal_type_name}</td>
                        <td className="p-3 font-semibold">{r.employee_name}</td>
                        <td className="p-3 text-center font-mono text-xs tabular-nums">#{r.employee_number}</td>
                        <td className="p-3 text-muted-foreground text-xs">{r.department_name || "-"}</td>
                        <td className="p-3 text-center">
                          {r.is_override ? (
                            <span className="inline-block px-2 py-0.5 text-[11px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                              تجاوز ({r.override_by || "مشرف"})
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 text-[11px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              نظامي
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-xs">{r.cashier_name || "-"}</td>
                        <td className="p-3 text-center font-mono text-xs text-muted-foreground tabular-nums">
                          {String(r.created_at || "").replace("T", " ").slice(0, 16)}
                        </td>
                        <td className="p-3 text-xs text-muted-foreground max-w-[200px] truncate" title={r.notes || ""}>
                          {r.notes || "-"}
                        </td>
                      </tr>
                    ))}
                    {(!staffMealsData?.records || staffMealsData.records.length === 0) && (
                      <tr>
                        <td colSpan={10} className="py-12 text-center text-muted-foreground">
                          لا توجد سجلات تغذية عمال مسجلة في هذه الفترة
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Print dialog */}
      <Dialog open={showPrintDlg} onOpenChange={setShowPrintDlg}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Printer className="w-5 h-5" /> طباعة التقرير</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">التقرير: <strong>{TAB_LABELS[tab]}</strong></p>
            <p className="text-sm text-muted-foreground">الفترة: {startDate} — {endDate}</p>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">حجم الورق والطابعة</label>
              <Select value={printPaperFormat} onValueChange={(v: any) => setPrintPaperFormat(v)}>
                <SelectTrigger>
                  <SelectValue placeholder="اختر حجم الورق..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="80mm">طابعة حرارية (رول 80mm / 58mm بهوامش دقيقة ومضبوطة)</SelectItem>
                  <SelectItem value="a4">طابعة قياسية (مقاس A4)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">اختر الطابعة</label>
              <Select value={selectedPrinter} onValueChange={setSelectedPrinter}>
                <SelectTrigger>
                  <SelectValue placeholder="اختر طابعة..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__window__">طابعة افتراضية (نافذة الطباعة)</SelectItem>
                  {(Array.isArray(printers) ? printers : []).map((p: any, idx: number) => {
                    const pName = typeof p === "string" ? p.trim() : String(p?.name || "").trim();
                    if (!pName) return null;
                    const isDef = typeof p === "object" && p !== null && Boolean(p.isDefault);
                    return (
                      <SelectItem key={`printer-${pName}-${idx}`} value={pName}>
                        {pName} {isDef ? "(افتراضية)" : ""}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              {printers.length === 0 && (
                <p className="text-xs text-muted-foreground">لم يتم الكشف عن طابعات متصلة — سيتم استخدام نافذة الطباعة</p>
              )}
            </div>
            <div className="flex gap-2 pt-1 flex-wrap">
              <Button className="flex-1 gap-1.5" onClick={handlePrint}>
                <Printer className="w-4 h-4" /> طباعة
              </Button>
              <Button variant="outline" className="gap-1.5 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100" onClick={() => { setShowPrintDlg(false); handleFullscreenPreview(); }}>
                <Maximize2 className="w-4 h-4" /> معاينة كاملة
              </Button>
              <Button variant="outline" className="gap-1.5 bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100" onClick={() => { setShowPrintDlg(false); handleExportPdf(); }}>
                <FileDown className="w-4 h-4" /> PDF
              </Button>
              <Button variant="outline" onClick={() => setShowPrintDlg(false)}>إلغاء</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ReportViewerModal
        isOpen={viewerOpen}
        onClose={() => setViewerOpen(false)}
        htmlContent={viewerHtml}
        thermalHtmlContent={viewerThermalHtml}
        title={viewerTitle}
      />

      {/* Cashier Orders Modal */}
      <Dialog open={cashierOrdersModalOpen} onOpenChange={setCashierOrdersModalOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center justify-between">
              <span>📋 مبيعات الكاشير: <span className="text-primary">{selectedCashier?.userName}</span></span>
              <span className="text-xs font-normal bg-slate-100 px-3 py-1 rounded-md">
                الفترة: {startDate} إلى {endDate}
              </span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="bg-slate-50 p-3 rounded-lg border flex justify-between items-center text-sm font-bold">
              <span>إجمالي فواتير الكاشير: {cashierOrders.length} فاتورة</span>
              <span className="text-emerald-700">إجمالي المبيعات: {fmt(cashierOrders.reduce((s: number, o: any) => s + Number(o.total || 0), 0))} {currency}</span>
            </div>

            {isCashierOrdersLoading ? (
              <div className="py-12 text-center text-muted-foreground">جاري تحميل فواتير الكاشير...</div>
            ) : (
              <div className="border rounded-lg overflow-hidden">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-100 border-b font-bold text-slate-800">
                    <tr>
                      <th className="p-3 border-l">رقم الفاتورة</th>
                      <th className="p-3 border-l text-center">نوع الطلب</th>
                      <th className="p-3 border-l">العميل</th>
                      <th className="p-3 border-l text-center">طريقة الدفع</th>
                      <th className="p-3 border-l text-center">التاريخ والوقت</th>
                      <th className="p-3 border-l text-left">المبلغ ({currency})</th>
                      <th className="p-3 text-center">معاينة مفصلة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cashierOrders.map((ord: any, idx: number) => (
                      <tr key={ord.id || idx} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono font-bold text-blue-600 border-l">{ord.invoiceNumber || ord.id}</td>
                        <td className="p-3 text-center border-l text-xs">
                          <span className="px-2 py-0.5 bg-slate-100 rounded font-semibold">
                            {ord.orderType === "dine-in" ? "محلي" : ord.orderType === "takeout" ? "سفري" : ord.orderType === "delivery" ? "توصيل" : (ord.orderType || "عادي")}
                          </span>
                        </td>
                        <td className="p-3 border-l">{ord.customerName || "عميل نقدي"}</td>
                        <td className="p-3 text-center border-l">
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded text-xs font-bold">
                            {ord.paymentMethod === "cash" ? "نقداً" : ord.paymentMethod === "card" ? "شبكة" : ord.paymentMethod === "credit" ? "آجل" : (ord.paymentMethod || "نقداً")}
                          </span>
                        </td>
                        <td className="p-3 text-center font-mono text-xs border-l text-muted-foreground">{ord.createdAt?.replace("T", " ").slice(0, 19)}</td>
                        <td className="p-3 text-left font-bold font-mono text-emerald-700 border-l">{fmt(ord.total)}</td>
                        <td className="p-3 text-center">
                          <Button size="sm" variant="default" className="h-7 text-xs gap-1 bg-primary text-white" onClick={() => { setSelectedOrderForPreview(ord); setOrderPreviewModalOpen(true); }}>
                            <Eye className="w-3.5 h-3.5" />
                            معاينة الفاتورة
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {cashierOrders.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-muted-foreground">لا توجد مبيعات مسجلة لهذا الكاشير في هذه الفترة</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delivery Account / Cashier Invoices Modal */}
      <Dialog open={deliveryOrdersModalOpen} onOpenChange={setDeliveryOrdersModalOpen}>
        <DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-emerald-700" />
                <span>فواتير التوصيل: <span className="text-primary">{selectedDeliveryAccount?.title}</span></span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                  onClick={() => {
                    setDeliveryOrdersModalOpen(false);
                    handleFullscreenPreview();
                  }}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  معاينة بشاشة كاملة / PDF
                </Button>
                <span className="text-xs font-normal bg-slate-100 px-3 py-1 rounded-md">
                  الفترة: {startDate} إلى {endDate}
                </span>
              </div>
            </DialogTitle>
            {selectedDeliveryAccount?.subtitle && (
              <p className="text-xs text-muted-foreground mt-1">{selectedDeliveryAccount.subtitle}</p>
            )}
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="bg-slate-50 p-3 rounded-lg border flex flex-wrap justify-between items-center gap-2 text-sm font-bold">
              <span>عدد الفواتير المعروضة: {modalDeliveryInvoices.length} فاتورة</span>
              <div className="flex flex-wrap gap-4">
                <span>الإجمالي: {fmt(modalDeliveryInvoices.reduce((s: number, o: any) => s + Number(o.total || 0), 0))} {currency}</span>
                <span className="text-rose-600">المرتجع: {fmt(modalDeliveryInvoices.reduce((s: number, o: any) => s + Number(o.returned_amount || 0), 0))} {currency}</span>
                <span className="text-emerald-700">الصافي: {fmt(modalDeliveryInvoices.reduce((s: number, o: any) => s + Number(o.net_total || 0), 0))} {currency}</span>
              </div>
            </div>

            {/* Per-cashier filter pills inside driver modal */}
            {selectedDeliveryAccount?.kind === "driver" && Array.isArray(selectedDeliveryAccount.summaryRow?.by_cashier) && selectedDeliveryAccount.summaryRow.by_cashier.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-600">تصفية حسب الكاشير:</span>
                <button
                  type="button"
                  onClick={() => setDeliveryModalCashierFilter("all")}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold border transition-colors ${deliveryModalCashierFilter === "all" ? "bg-primary text-white border-primary" : "bg-white hover:bg-slate-100 border-slate-200"}`}
                >
                  الكل ({selectedDeliveryAccount.summaryRow.invoice_count})
                </button>
                {selectedDeliveryAccount.summaryRow.by_cashier.map((c: any) => (
                  <button
                    key={c.cashier_id}
                    type="button"
                    onClick={() => setDeliveryModalCashierFilter(String(c.cashier_id))}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold border transition-colors ${deliveryModalCashierFilter === String(c.cashier_id) ? "bg-primary text-white border-primary" : "bg-white hover:bg-slate-100 border-slate-200"}`}
                  >
                    {c.cashier_name} ({c.invoice_count} فاتورة • {fmt(c.net_sales)} {currency})
                  </button>
                ))}
              </div>
            )}

            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-100 border-b font-bold text-slate-800">
                  <tr>
                    <th className="p-2.5 w-8"></th>
                    <th className="p-2.5 border-l">رقم الفاتورة</th>
                    <th className="p-2.5 border-l">الكاشير</th>
                    <th className="p-2.5 border-l">الموصل</th>
                    <th className="p-2.5 border-l text-center">الدفع</th>
                    <th className="p-2.5 border-l text-center">التاريخ والوقت</th>
                    <th className="p-2.5 border-l text-left">الصافي ({currency})</th>
                    <th className="p-2.5 text-center">معاينة الفاتورة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {modalDeliveryInvoices.map((inv: any) => {
                    const isOpen = Boolean(expandedDeliveryInvoiceIds[Number(inv.id)]);
                    return (
                      <React.Fragment key={inv.id}>
                        <tr
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                          onClick={() => setExpandedDeliveryInvoiceIds((prev) => ({ ...prev, [Number(inv.id)]: !prev[Number(inv.id)] }))}
                        >
                          <td className="p-2.5 text-center">
                            {isOpen ? <ChevronDown className="w-4 h-4 text-primary mx-auto" /> : <ChevronLeft className="w-4 h-4 text-slate-400 mx-auto" />}
                          </td>
                          <td className="p-2.5 font-mono font-bold text-blue-600 border-l">#{inv.invoice_number}</td>
                          <td className="p-2.5 border-l font-semibold">{inv.cashier_name}</td>
                          <td className="p-2.5 border-l text-xs">{inv.delivery_employee_name || "غير مربوط (على الكاشير)"}</td>
                          <td className="p-2.5 text-center border-l">
                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded text-xs font-bold">
                              {inv.payment_method === "cash" ? "نقداً" : inv.payment_method === "card" ? "شبكة" : inv.payment_method === "credit" ? "آجل" : (inv.payment_method || "نقداً")}
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono text-xs border-l text-muted-foreground">
                            {inv.business_date || String(inv.created_at || "").slice(0, 10)} {String(inv.created_at || "").slice(11, 16)}
                          </td>
                          <td className="p-2.5 text-left font-bold font-mono text-emerald-700 border-l">
                            {fmt(inv.net_total)}
                            {Number(inv.returned_amount || 0) > 0 && (
                              <span className="block text-[10px] text-rose-600">مرتجع: -{fmt(inv.returned_amount)}</span>
                            )}
                          </td>
                          <td className="p-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 text-xs gap-1 bg-primary text-white"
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
                                setOrderPreviewModalOpen(true);
                              }}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              معاينة الفاتورة
                            </Button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={8} className="p-3">
                              <div className="bg-white border rounded p-2.5 space-y-2 text-xs">
                                <div className="font-bold text-slate-700 flex justify-between border-b pb-1.5">
                                  <span>محتوى الفاتورة #{inv.invoice_number}{inv.customer_name ? ` — العميل: ${inv.customer_name}` : ""}</span>
                                  <span className="font-mono">الفرعي: {fmt(inv.subtotal)} | الضريبة: {fmt(inv.tax)} | الخصم: {fmt(inv.discount)}</span>
                                </div>
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-100">
                                    <tr>
                                      <th className="p-1.5 text-right">الصنف</th>
                                      <th className="p-1.5 text-center">الكمية</th>
                                      <th className="p-1.5 text-center">سعر الوحدة</th>
                                      <th className="p-1.5 text-left">الإجمالي</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y">
                                    {(inv.items || []).map((it: any, iIdx: number) => (
                                      <tr key={iIdx}>
                                        <td className="p-1.5 font-semibold">{it.product_name}</td>
                                        <td className="p-1.5 text-center font-mono">{it.quantity}</td>
                                        <td className="p-1.5 text-center font-mono">{fmt(it.unit_price)}</td>
                                        <td className="p-1.5 text-left font-mono font-bold">{fmt(it.total)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  {modalDeliveryInvoices.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-muted-foreground">لا توجد فواتير توصيل مطابقة في هذه الفترة</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Detailed Order Preview Modal */}
      <Dialog open={orderPreviewModalOpen} onOpenChange={setOrderPreviewModalOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-center">معاينة محتوى الفاتورة التفصيلي</DialogTitle>
          </DialogHeader>
          {selectedOrderForPreview && (
            <div className="bg-white p-2 rounded border shadow-inner">
              <div id="report-order-preview-slip">
                <MasterReceiptSlip order={selectedOrderForPreview} settings={{ ...(settings || {}), ...(printerSettings || {}) }} cashierName={selectedOrderForPreview?.cashierName || selectedCashier?.userName} />
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const slipNode = document.getElementById("report-order-preview-slip");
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
                    const docHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><base href="${origin}/" /><title>فاتورة #${selectedOrderForPreview.invoiceNumber || selectedOrderForPreview.id}</title>${headStyles.join("\n")}<style>@page{size:${ew}mm auto;margin:0mm !important;}html,body{width:${ew}mm !important;max-width:${ew}mm !important;margin:0 !important;padding:0 !important;background:#fff !important;color:#000 !important;}.receipt-slip,.receipt-slip-alt,.receipt-slip-shape3{${marginDecls}}</style></head><body dir="rtl">${normalizedSlip}</body></html>`;
                    printA4Html(docHtml, `فاتورة #${selectedOrderForPreview.invoiceNumber || selectedOrderForPreview.id}`, { isThermal: true });
                  }}
                >
                  طباعة الفاتورة
                </Button>
                <Button size="sm" onClick={() => setOrderPreviewModalOpen(false)}>إغلاق</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
