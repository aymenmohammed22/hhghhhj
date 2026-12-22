import React, { useEffect, useMemo, useState } from "react";
import { AdminLayout } from "@/components/admin-layout";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Printer, Search, FileText, AlertTriangle, CheckCircle2,
  UserCheck, Wallet, RotateCcw, History, Truck, RefreshCw
} from "lucide-react";
import { PrintHeader } from "@/components/print-header";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";

function getAuthHeaders(): HeadersInit {
  const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token") || "";
  return { Authorization: `Bearer ${token}` };
}

function fmt(n: number | null | undefined): string {
  const val = Number(n || 0);
  return val.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function CashierStatement() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [cashierId, setCashierId] = useState("all");

  // Reconciliation states
  const [actualCash, setActualCash] = useState("");
  const [selectedSafeId, setSelectedSafeId] = useState("");
  const [notes, setNotes] = useState("");
  const [isPosting, setIsPosting] = useState(false);

  const { data: users = [] } = useQuery<any[]>({
    queryKey: ["users"],
    queryFn: async () => {
      const r = await fetch("/api/users", { headers: getAuthHeaders() });
      if (!r.ok) return [];
      const data = await r.json();
      return Array.isArray(data)
        ? data.filter((u: any) => u.role !== "developer" && u.username !== "developer" && !String(u.name || "").includes("مطور"))
        : [];
    },
  });

  const { data: safes = [] } = useQuery<any[]>({
    queryKey: ["safes-list"],
    queryFn: async () => {
      const r = await fetch("/api/safes", { headers: getAuthHeaders() });
      if (!r.ok) return [];
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: deliveryAccounts = [] } = useQuery<any[]>({
    queryKey: ["delivery-accounts-list"],
    queryFn: async () => {
      const r = await fetch("/api/reports/delivery-accounts", { headers: getAuthHeaders() });
      if (!r.ok) return [];
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: reportData = [], isLoading, refetch } = useQuery<any[]>({
    queryKey: ["cashierStatement", startDate, endDate, cashierId],
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (startDate) params.append("startDate", startDate);
      if (endDate) params.append("endDate", endDate);
      if (cashierId && cashierId !== "all") params.append("cashierId", cashierId);
      const r = await fetch(`/api/reports/cashier-statement?${params.toString()}`, { headers: getAuthHeaders() });
      if (!r.ok) return [];
      return r.json();
    },
  });

  const { data: cashierSummaryData, isFetching: isFetchingSummary, refetch: refetchSummary } = useQuery<any>({
    queryKey: ["cashierSummary", startDate, endDate, cashierId],
    enabled: cashierId !== "all" && Boolean(cashierId),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const params = new URLSearchParams({ startDate, endDate, cashierId });
      const r = await fetch(`/api/reports/cashier-summary?${params.toString()}`, { headers: getAuthHeaders() });
      if (!r.ok) return null;
      return r.json();
    },
  });

  const { data: reconciliations = [], refetch: refetchReconciliations } = useQuery<any[]>({
    queryKey: ["cashierReconciliations", startDate, endDate, cashierId],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const params = new URLSearchParams();
      if (cashierId && cashierId !== "all") params.append("cashierId", cashierId);
      if (startDate) params.append("startDate", startDate);
      if (endDate) params.append("endDate", endDate);
      const r = await fetch(`/api/reports/cashier-reconciliations?${params.toString()}`, { headers: getAuthHeaders() });
      if (!r.ok) return [];
      return r.json();
    },
  });

  const isDeliveryAllSelected = cashierId === "delivery_all";
  const isDeliveryDriverSelected = cashierId.startsWith("delivery_") && !isDeliveryAllSelected;

  const selectedUser = useMemo(() => {
    if (cashierId === "all") return null;
    if (cashierSummaryData?.cashier) return cashierSummaryData.cashier;
    if (isDeliveryDriverSelected) {
      const empId = Number(cashierId.slice("delivery_".length));
      const drv = deliveryAccounts.find((d: any) => Number(d.id) === empId);
      if (drv) {
        return {
          id: -Number(drv.id),
          account_key: drv.account_key,
          account_type: "delivery",
          name: `حساب التوصيل - ${drv.name}`,
          username: drv.account_key,
          employee_id: Number(drv.id),
          employee_name: drv.name,
          employee_number: drv.employee_number,
          employee_account_code: drv.account_code,
        };
      }
    }
    return users.find((u: any) => String(u.id) === String(cashierId)) || null;
  }, [cashierId, cashierSummaryData, users, deliveryAccounts, isDeliveryDriverSelected]);

  useEffect(() => {
    if (selectedUser?.default_safe_id) {
      setSelectedSafeId(String(selectedUser.default_safe_id));
    } else if (safes.length > 0 && !selectedSafeId) {
      setSelectedSafeId(String(safes[0].id));
    }
  }, [selectedUser?.default_safe_id, safes, selectedSafeId]);

  // Reset reconciliation inputs when switching cashier
  useEffect(() => {
    setActualCash("");
    setNotes("");
  }, [cashierId]);

  // Group daily statement data by date
  const groupedData = useMemo(() => {
    const out: Record<string, any[]> = {};
    if (Array.isArray(reportData)) {
      reportData.forEach((row: any) => {
        if (String(row.cashier || "").includes("مطور") || row.cashier === "developer") return;
        if (!out[row.date]) out[row.date] = [];
        out[row.date].push(row);
      });
    }
    return out;
  }, [reportData]);

  const summary = cashierSummaryData?.summary || {
    invoice_count: 0,
    cash_invoice_count: 0,
    return_count: 0,
    gross_sales: 0,
    gross_pure_cash_sales: 0,
    pure_cash_discounts: 0,
    pure_cash_sales: 0,
    cash_sales: 0,
    card_sales: 0,
    credit_sales: 0,
    discounts: 0,
    cash_discounts: 0,
    invoice_returns: 0,
    cash_returns: 0,
    card_returns: 0,
    credit_returns: 0,
    cash_after_returns: 0,
    pending_returns_count: 0,
    pending_returns_total: 0,
    cash_returns_list: [],
    net_sales: 0,
    network_total: 0,
    deposits_total: 0,
    expenses_total: 0,
    expected_cash: 0,
  };

  const pureCashSales = Math.round(Number(summary.pure_cash_sales ?? Math.max(0, Number(summary.cash_sales || 0) - Number(summary.card_sales || 0) - Number(summary.cash_discounts || 0))) * 100) / 100;
  const approvedCashReturns = Math.round(Number(summary.cash_returns || 0) * 100) / 100;
  const depositsDeduction = Math.round(Number(summary.deposits_total || 0) * 100) / 100;
  const expensesDeduction = Math.round(Number(summary.expenses_total || 0) * 100) / 100;
  const cashAfterReturns = Math.round((pureCashSales - approvedCashReturns) * 100) / 100;
  const expectedCashAfterReturns = Math.round((cashAfterReturns - depositsDeduction - expensesDeduction) * 100) / 100;
  const hasActualCashInput = actualCash.trim() !== "";
  const actualCashNum = hasActualCashInput ? Math.round((Number(actualCash) || 0) * 100) / 100 : 0;
  const difference = hasActualCashInput ? Math.round((actualCashNum - expectedCashAfterReturns) * 100) / 100 : 0;
  const shortage = difference < 0 ? Math.round(Math.abs(difference) * 100) / 100 : 0;
  const overage = difference > 0 ? difference : 0;

  const isLinkedToEmployee = Boolean(selectedUser?.employee_id);

  const handleRefreshAll = () => {
    refetch();
    refetchReconciliations();
    if (cashierId !== "all") {
      refetchSummary();
    }
  };

  const handleSaveAndPost = async () => {
    if (cashierId === "all" || !cashierId) {
      toast({ variant: "destructive", title: "يرجى تحديد كاشير أو حساب توصيل لإجراء المطابقة والترحيل" });
      return;
    }
    if (isDeliveryAllSelected) {
      toast({ variant: "destructive", title: "يرجى اختيار موصل محدد من القائمة لترحيل المطابقة أو العجز" });
      return;
    }
    if (!hasActualCashInput || Number.isNaN(Number(actualCash)) || Number(actualCash) < 0) {
      toast({ variant: "destructive", title: "يرجى إدخال المبلغ النقدي الفعلي المتبقي في الحساب" });
      return;
    }
    if (shortage > 0 && !isLinkedToEmployee) {
      toast({
        variant: "destructive",
        title: "المستخدم غير مرتبط بموظف",
        description: `لا يمكن ترحيل العجز (${fmt(shortage)}) لأن الحساب غير مرتبط بموظف في شؤون الموظفين. يرجى ربطه أولاً من شاشة إدارة المستخدمين.`,
      });
      return;
    }

    setIsPosting(true);
    try {
      const r = await fetch("/api/reports/cashier-reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          cashierId: isDeliveryDriverSelected ? cashierId : Number(cashierId),
          startDate,
          endDate,
          actualCash: actualCashNum,
          safeId: selectedSafeId ? Number(selectedSafeId) : null,
          notes: notes.trim(),
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل حفظ وترحيل المطابقة");
      toast({
        title: shortage > 0 ? "تم حفظ المطابقة وترحيل العجز بنجاح" : "تم حفظ المطابقة بنجاح",
        description: data.message,
      });
      setActualCash("");
      setNotes("");
      qc.invalidateQueries({ queryKey: ["cashierReconciliations"] });
      qc.invalidateQueries({ queryKey: ["cashierSummary"] });
      qc.invalidateQueries({ queryKey: ["cashierStatement"] });
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["safes-list"] });
      handleRefreshAll();
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الترحيل", description: err.message });
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <AdminLayout>
      <div className="p-5 max-w-full mx-auto space-y-5" dir="rtl">
        {/* Header */}
        <div className="flex flex-wrap justify-between items-center gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <FileText className="w-8 h-8 text-indigo-600" />
            <div>
              <h1 className="text-2xl font-bold text-slate-800">تقرير جرد ومطابقة الكاشير</h1>
              <p className="text-sm text-slate-500">
                متابعة حساب الكاشير، خصم مرتجعات الفواتير، مقارنة النقد الفعلي، وترحيل العجز مباشرة إلى حساب الموظف
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/reports?tab=delivery_sales">
              <Button variant="outline" className="gap-2 border-emerald-300 text-emerald-800 hover:bg-emerald-50">
                <Truck className="w-4 h-4" />
                تقرير مبيعات التوصيل
              </Button>
            </Link>
            <Button onClick={() => window.print()} className="gap-2 bg-indigo-600 hover:bg-indigo-700">
              <Printer className="w-4 h-4" />
              طباعة التقرير
            </Button>
          </div>
        </div>

        {/* Filters */}
        <Card className="print:hidden border-slate-200 shadow-sm">
          <CardContent className="p-4 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">من تاريخ</label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">إلى تاريخ</label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">الكاشير / حساب التوصيل</label>
              <Select value={cashierId} onValueChange={setCashierId}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="الكل" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">جميع الكاشيرين وحسابات التوصيل</SelectItem>
                  {deliveryAccounts.length > 0 && (
                    <SelectItem value="delivery_all">🚚 حساب التوصيل (الكل - المربوطين)</SelectItem>
                  )}
                  {deliveryAccounts.map((d: any) => (
                    <SelectItem key={`delivery_${d.id}`} value={`delivery_${d.id}`}>
                      🚚 حساب التوصيل: {d.name} {d.account_code ? `(${d.account_code})` : ""}
                    </SelectItem>
                  ))}
                  {users.map((u: any) => (
                    <SelectItem key={u.id} value={u.id.toString()}>
                      {u.name} {u.employee_name ? `← (${u.employee_name})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={handleRefreshAll} className="gap-2 h-9 bg-slate-800 hover:bg-slate-900">
              <Search className="w-4 h-4" />
              عرض التقرير
            </Button>
          </CardContent>
        </Card>

        {/* Printable Report Title */}
        <div className="hidden print:block mb-4">
          <PrintHeader
            documentTitle="تقرير جرد ومطابقة الكاشير"
            dateStr={`من: ${startDate} إلى: ${endDate}${selectedUser ? ` | الكاشير: ${selectedUser.name}` : ""}`}
          />
        </div>

        {/* Selected Cashier Account Profile & KPI Summary */}
        {cashierId !== "all" && selectedUser && (
          <div className="space-y-3">
            <Card className={`border ${isLinkedToEmployee ? "border-emerald-200 bg-emerald-50/40" : "border-amber-300 bg-amber-50/60"}`}>
              <CardContent className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isLinkedToEmployee ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                    {isLinkedToEmployee ? <UserCheck className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900 flex flex-wrap items-center gap-2">
                      <span>{selectedUser.account_type === "delivery" ? selectedUser.name : `حساب الكاشير: ${selectedUser.name}`}</span>
                      {selectedUser.account_type === "delivery" ? (
                        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 text-[10px] gap-1">
                          <Truck className="w-3 h-3" /> حساب توصيل (خارج عهدة الكاشير)
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="font-mono text-[10px] bg-white">@{selectedUser.username}</Badge>
                      )}
                      {selectedUser.default_safe_name && (
                        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 text-[10px] gap-1">
                          <Wallet className="w-3 h-3" /> {selectedUser.default_safe_name}
                        </Badge>
                      )}
                    </div>
                    {isLinkedToEmployee ? (
                      <div className="text-xs text-emerald-800 font-semibold mt-0.5">
                        مرتبط بالموظف: {selectedUser.employee_number ? `[${selectedUser.employee_number}] ` : ""}
                        {selectedUser.employee_name || "موظف مرتبط"}
                        {selectedUser.employee_account_code ? ` — رقم الحساب المحاسبي: ${selectedUser.employee_account_code}` : ""}
                        {" (يتم ترحيل العجز مباشرة على حساب الموظف)"}
                      </div>
                    ) : (
                      <div className="text-xs text-amber-900 font-semibold mt-0.5">
                        تنبيه: هذا المستخدم غير مرتبط بموظف في شؤون الموظفين — لترحيل العجز، قم بتفعيل الربط من شاشة إدارة المستخدمين.
                      </div>
                    )}
                  </div>
                </div>

                {!isLinkedToEmployee && (
                  <Link href="/users">
                    <Button size="sm" variant="outline" className="border-amber-400 text-amber-900 bg-white hover:bg-amber-100 text-xs font-bold shrink-0">
                      ربط بموظف من إدارة المستخدمين
                    </Button>
                  </Link>
                )}
              </CardContent>
            </Card>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <Card className="border-slate-200">
                <CardContent className="p-3">
                  <div className="text-[11px] font-semibold text-slate-500">إجمالي المبيعات ({summary.invoice_count} فاتورة)</div>
                  <div className="text-lg font-black font-mono text-slate-900 mt-1">{fmt(summary.gross_sales)}</div>
                  <div className="text-[10px] text-slate-600">
                    نقدي: <span className="font-bold text-emerald-700">{fmt(pureCashSales)}</span> | شبكة: {fmt(summary.card_sales ?? summary.network_total)} | آجل: {fmt(summary.credit_sales)}
                  </div>
                </CardContent>
              </Card>
              <Card className="border-rose-200 bg-rose-50/30">
                <CardContent className="p-3">
                  <div className="text-[11px] font-semibold text-rose-800">
                    مرتجعات فواتير مردود المبيعات{Number(summary.return_count || 0) > 0 ? ` (${summary.return_count})` : ""}
                  </div>
                  <div className="text-lg font-black font-mono text-rose-600 mt-1">{fmt(summary.invoice_returns)}</div>
                  <div className="text-[10px] text-rose-700">
                    نقدي: {fmt(summary.cash_returns)} | شبكة: {fmt(summary.card_returns)}
                  </div>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardContent className="p-3">
                  <div className="text-[11px] font-semibold text-slate-500">الخصومات</div>
                  <div className="text-lg font-black font-mono text-orange-600 mt-1">{fmt(summary.discounts)}</div>
                  <div className="text-[10px] text-slate-500">خصم النقدي: {fmt(summary.cash_discounts)}</div>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardContent className="p-3">
                  <div className="text-[11px] font-semibold text-slate-500">شبكة / توريدات / مصاريف</div>
                  <div className="text-lg font-black font-mono text-blue-700 mt-1">
                    {fmt(Number(summary.network_total || 0) + Number(summary.deposits_total || 0) + Number(summary.expenses_total || 0))}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    ش: {fmt(summary.network_total)} | ت: {fmt(summary.deposits_total)} | م: {fmt(summary.expenses_total)}
                  </div>
                </CardContent>
              </Card>
              <Card className="border-emerald-300 bg-emerald-50/60">
                <CardContent className="p-3">
                  <div className="text-[11px] font-bold text-emerald-800">النقد المتوقع بالصندوق</div>
                  <div className="text-lg font-black font-mono text-emerald-700 mt-1">{fmt(expectedCashAfterReturns)}</div>
                  <div className="text-[10px] text-emerald-700">بعد خصم جميع المرتجعات</div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* Daily Breakdown Table */}
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-x-auto print:shadow-none print:border-none">
          <Table className="min-w-max text-sm">
            <TableHeader className="bg-slate-100 print:bg-slate-200">
              <TableRow>
                <TableHead className="text-right w-28">التاريخ</TableHead>
                <TableHead className="text-right">الكاشير</TableHead>
                <TableHead className="text-right">الموظف المرتبط</TableHead>
                <TableHead className="text-center w-16">فواتير</TableHead>
                <TableHead className="text-center w-20">نوع البيع</TableHead>
                <TableHead className="text-center">المبيعات</TableHead>
                <TableHead className="text-center">المرتجع</TableHead>
                <TableHead className="text-center">الخصم</TableHead>
                <TableHead className="text-center">التوريدات</TableHead>
                <TableHead className="text-center">ق. شبكات</TableHead>
                <TableHead className="text-center">المصروفات</TableHead>
                <TableHead className="text-center font-bold text-slate-900 bg-slate-200/60 print:bg-slate-300">النقد المتوقع</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-8 text-slate-500">جاري تحميل البيانات...</TableCell>
                </TableRow>
              )}
              {!isLoading && reportData.length === 0 && (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-8 text-slate-500">لا توجد حركات مبيعات في هذه الفترة</TableCell>
                </TableRow>
              )}
              {Object.entries(groupedData).map(([date, rows]) => (
                <React.Fragment key={date}>
                  {rows.map((row, idx) => (
                    <TableRow key={`${date}-${row.account_key || row.user_id || row.cashier}-${row.sale_type}`} className={row.account_type === "delivery" ? "bg-emerald-50/40 hover:bg-emerald-50/70" : "hover:bg-slate-50"}>
                      <TableCell className="font-semibold text-slate-700 font-mono text-xs">{idx === 0 ? row.date : ""}</TableCell>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-1.5">
                          {row.account_type === "delivery" && <Truck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                          <span>{row.cashier}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.employee_name ? (
                          <span className="text-emerald-700 font-semibold">{row.employee_name}</span>
                        ) : (
                          <span className="text-slate-400">غير مرتبط</span>
                        )}
                      </TableCell>
                      <TableCell className="text-center font-mono">{row.invoice_count}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant="outline" className={row.sale_type === "نقدي" ? "border-emerald-300 text-emerald-700 bg-emerald-50 text-[10px]" : "border-amber-300 text-amber-700 bg-amber-50 text-[10px]"}>
                          {row.sale_type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center font-mono">{fmt(row.sales)}</TableCell>
                      <TableCell className="text-center font-mono text-rose-600">{row.returns > 0 ? fmt(row.returns) : ""}</TableCell>
                      <TableCell className="text-center font-mono text-amber-600">{row.discount > 0 ? fmt(row.discount) : ""}</TableCell>
                      <TableCell className="text-center font-mono text-emerald-600 font-medium">{row.deposits > 0 ? fmt(row.deposits) : ""}</TableCell>
                      <TableCell className="text-center font-mono text-blue-600">{row.network > 0 ? fmt(row.network) : ""}</TableCell>
                      <TableCell className="text-center font-mono text-purple-600">{row.accounting_entries > 0 ? fmt(row.accounting_entries) : ""}</TableCell>
                      <TableCell className="text-center font-mono font-bold text-slate-900 bg-slate-100/60 print:bg-slate-200/60">
                        {row.balance !== null ? fmt(row.balance) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-indigo-50/50 print:bg-slate-100 font-bold border-t border-slate-300 text-xs">
                    <TableCell colSpan={5} className="text-left text-indigo-900">إجمالي يوم {date}</TableCell>
                    <TableCell className="text-center font-mono">{fmt(rows.reduce((s, r) => s + Number(r.sales || 0), 0))}</TableCell>
                    <TableCell className="text-center font-mono text-rose-700">{fmt(rows.reduce((s, r) => s + Number(r.returns || 0), 0))}</TableCell>
                    <TableCell className="text-center font-mono text-amber-700">{fmt(rows.reduce((s, r) => s + Number(r.discount || 0), 0))}</TableCell>
                    <TableCell className="text-center font-mono text-emerald-700">{fmt(rows.reduce((s, r) => s + Number(r.deposits || 0), 0))}</TableCell>
                    <TableCell className="text-center font-mono text-blue-700">{fmt(rows.reduce((s, r) => s + Number(r.network || 0), 0))}</TableCell>
                    <TableCell className="text-center font-mono text-purple-700">{fmt(rows.reduce((s, r) => s + Number(r.accounting_entries || 0), 0))}</TableCell>
                    <TableCell className="text-center font-mono text-slate-900 bg-indigo-100/60">
                      {fmt(rows.reduce((s, r) => s + Number(r.balance || 0), 0))}
                    </TableCell>
                  </TableRow>
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Reconciliation & Shortage Posting Workbench */}
        {cashierId !== "all" && !isDeliveryAllSelected && selectedUser && (
          <Card className="print:hidden border-indigo-200 bg-slate-50/70 shadow-sm">
            <CardHeader className="py-3 border-b bg-white rounded-t-lg">
              <CardTitle className="text-sm font-bold text-slate-900 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  <span>جرد الصندوق الفعلي وترحيل العجز لحساب الموظف</span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleRefreshAll}
                    disabled={isFetchingSummary}
                    className="h-8 gap-1.5 text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isFetchingSummary ? "animate-spin" : ""}`} />
                    تحديث تلقائي
                  </Button>
                  <Link href="/returns">
                    <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs border-rose-200 text-rose-700 hover:bg-rose-50">
                      <RotateCcw className="w-3.5 h-3.5" />
                      فواتير مردود المبيعات
                    </Button>
                  </Link>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              {/* Automatic Cash Sales - Approved Returns Breakdown Bar */}
              <div className="bg-white border border-emerald-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">
                    الاحتساب التلقائي للنقد المتوقع من المبيعات النقدية والمرتجعات المعتمدة
                  </span>
                  <span className="text-[11px] text-slate-500">
                    يتم الجلب والخصم تلقائياً بدون إدخال يدوي
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 items-center text-center">
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-2">
                    <div className="text-[10px] font-semibold text-slate-500">
                      إجمالي المبيعات النقدية {Number(summary.cash_invoice_count || 0) > 0 ? `(${summary.cash_invoice_count} فاتورة)` : ""}
                    </div>
                    <div className="text-base font-black font-mono text-slate-900">{fmt(pureCashSales)}</div>
                    {Number(summary.pure_cash_discounts || 0) > 0 && (
                      <div className="text-[10px] text-slate-500">بعد خصم: {fmt(summary.pure_cash_discounts)}</div>
                    )}
                  </div>

                  <div className="bg-rose-50 border border-rose-200 rounded-md p-2">
                    <div className="text-[10px] font-semibold text-rose-800">
                      − المرتجعات النقدية المعتمدة {Array.isArray(summary.cash_returns_list) && summary.cash_returns_list.length > 0 ? `(${summary.cash_returns_list.length})` : ""}
                    </div>
                    <div className="text-base font-black font-mono text-rose-600">{fmt(approvedCashReturns)}</div>
                    {(Number(summary.card_returns || 0) > 0 || Number(summary.credit_returns || 0) > 0) && (
                      <div className="text-[10px] text-rose-700">
                        شبكة: {fmt(summary.card_returns)} | آجل: {fmt(summary.credit_returns)}
                      </div>
                    )}
                  </div>

                  <div className="bg-indigo-50/70 border border-indigo-200 rounded-md p-2">
                    <div className="text-[10px] font-semibold text-indigo-800">الصافي بعد المرتجعات</div>
                    <div className="text-base font-black font-mono text-indigo-800">{fmt(cashAfterReturns)}</div>
                  </div>

                  <div className="bg-purple-50/60 border border-purple-200 rounded-md p-2">
                    <div className="text-[10px] font-semibold text-purple-800">− التوريدات والمصروفات</div>
                    <div className="text-base font-black font-mono text-purple-700">{fmt(depositsDeduction + expensesDeduction)}</div>
                    <div className="text-[10px] text-purple-700">
                      ت: {fmt(depositsDeduction)} | م: {fmt(expensesDeduction)}
                    </div>
                  </div>

                  <div className="bg-emerald-50 border-2 border-emerald-400 rounded-md p-2">
                    <div className="text-[10px] font-bold text-emerald-900">= النقد المتوقع بالصندوق</div>
                    <div className="text-lg font-black font-mono text-emerald-800">{fmt(expectedCashAfterReturns)}</div>
                  </div>
                </div>

                {Array.isArray(summary.cash_returns_list) && summary.cash_returns_list.length > 0 && (
                  <div className="bg-rose-50/50 border border-rose-200 rounded-md px-3 py-2 text-xs space-y-1">
                    <div className="font-bold text-rose-900">فواتير المرتجعات النقدية المخصومة تلقائياً:</div>
                    <div className="flex flex-wrap gap-2">
                      {summary.cash_returns_list.map((rr: any) => (
                        <Badge key={rr.id} variant="outline" className="bg-white border-rose-300 text-rose-800 font-mono text-[11px]">
                          {rr.return_number} (فاتورة #{rr.invoice_number}) : -{fmt(rr.total_refund)}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {Number(summary.pending_returns_count || 0) > 0 && (
                  <div className="bg-amber-50 border border-amber-300 rounded-md px-3 py-1.5 text-[11px] font-semibold text-amber-900">
                    ملاحظة: يوجد {summary.pending_returns_count} مرتجع بانتظار الاعتماد بقيمة {fmt(summary.pending_returns_total)} لم يُخصم بعد حتى يتم اعتماده في فواتير مردود المبيعات.
                  </div>
                )}
              </div>

              {/* Cash Count Comparison & Post */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">الصندوق المستهدف للتسوية</label>
                    <select
                      value={selectedSafeId}
                      onChange={(e) => setSelectedSafeId(e.target.value)}
                      className="w-full h-10 px-2.5 bg-white border border-slate-300 rounded-md text-xs font-semibold"
                    >
                      {safes.map((s: any) => (
                        <option key={s.id} value={String(s.id)}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">النقد المتوقع بعد المرتجعات المعتمدة</label>
                    <div className="h-10 px-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between font-mono font-black text-emerald-800 text-base">
                      <span>{fmt(expectedCashAfterReturns)}</span>
                      {isFetchingSummary && <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-600" />}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">كم باقي نقد فعلي في حساب الكاشير؟ *</label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={actualCash}
                      onChange={(e) => setActualCash(e.target.value)}
                      className="h-10 font-mono font-black text-base bg-white border-indigo-300 focus-visible:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">النتيجة (العجز / الزيادة)</label>
                    {!hasActualCashInput ? (
                      <div className="h-10 px-3 border border-slate-200 bg-slate-50 rounded-md flex items-center text-xs text-slate-500">
                        أدخل النقد الفعلي للمقارنة
                      </div>
                    ) : shortage > 0 ? (
                      <div className="h-10 px-3 border border-rose-300 bg-rose-50 rounded-md flex items-center justify-between font-mono font-black text-rose-700 text-base">
                        <span>{fmt(shortage)}</span>
                        <span className="text-[11px] font-sans font-bold">عجز</span>
                      </div>
                    ) : overage > 0 ? (
                      <div className="h-10 px-3 border border-blue-300 bg-blue-50 rounded-md flex items-center justify-between font-mono font-black text-blue-700 text-base">
                        <span>{fmt(overage)}</span>
                        <span className="text-[11px] font-sans font-bold">زيادة</span>
                      </div>
                    ) : (
                      <div className="h-10 px-3 border border-emerald-300 bg-emerald-50 rounded-md flex items-center gap-1.5 font-bold text-emerald-700 text-xs">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>مطابق تماماً (0.00)</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">ملاحظات المطابقة</label>
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="اختياري..."
                      className="h-10 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t">
                  <div className="text-xs text-slate-600">
                    {shortage > 0 ? (
                      isLinkedToEmployee ? (
                        <span className="text-rose-700 font-bold">
                          سيتم عند الحفظ والترحيل تحميل العجز ({fmt(shortage)}) مباشرة على حساب الموظف: {selectedUser.employee_name} وإنشاء قيد محاسبي وتسوية الصندوق.
                        </span>
                      ) : (
                        <span className="text-amber-800 font-bold">
                          تنبيه: الكاشير غير مرتبط بموظف — يجب ربطه بموظف من شاشة إدارة المستخدمين قبل ترحيل العجز.
                        </span>
                      )
                    ) : (
                      <span>سيتم حفظ سجل المطابقة في قاعدة البيانات للرجوع إليه لاحقاً.</span>
                    )}
                  </div>

                  <Button
                    onClick={handleSaveAndPost}
                    disabled={isPosting || !hasActualCashInput || (shortage > 0 && !isLinkedToEmployee)}
                    className={`h-10 px-5 font-bold gap-2 text-white shadow-sm shrink-0 ${shortage > 0 ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700"}`}
                  >
                    <FileText className="w-4 h-4" />
                    {isPosting
                      ? "جاري الحفظ والترحيل..."
                      : shortage > 0
                      ? `حفظ وترحيل العجز (${fmt(shortage)}) لحساب الموظف`
                      : "حفظ وترحيل المطابقة"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Saved / Posted Reconciliations History */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="py-3 border-b bg-slate-50/70">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <History className="w-4 h-4 text-slate-600" />
              <span>سجل المطابقات والعجوزات المرحلة</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table className="min-w-max text-xs">
              <TableHeader className="bg-slate-100">
                <TableRow>
                  <TableHead className="text-right">رقم المطابقة</TableHead>
                  <TableHead className="text-right">الفترة</TableHead>
                  <TableHead className="text-right">الكاشير</TableHead>
                  <TableHead className="text-right">الموظف المرحل عليه</TableHead>
                  <TableHead className="text-right">الصندوق</TableHead>
                  <TableHead className="text-center">مرتجعات الفواتير</TableHead>
                  <TableHead className="text-center">المتوقع</TableHead>
                  <TableHead className="text-center">الفعلي</TableHead>
                  <TableHead className="text-center">العجز / الزيادة</TableHead>
                  <TableHead className="text-center">رقم القيد</TableHead>
                  <TableHead className="text-right">بواسطة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reconciliations.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="text-center py-6 text-slate-400">
                      لا توجد مطابقات مرحلة مسجلة لهذه الفترة
                    </TableCell>
                  </TableRow>
                ) : (
                  reconciliations.map((rec: any) => (
                    <TableRow key={rec.id} className="hover:bg-slate-50">
                      <TableCell className="font-mono font-bold text-indigo-700">{rec.reconciliation_number}</TableCell>
                      <TableCell className="font-mono text-slate-600">
                        {rec.start_date === rec.end_date ? rec.start_date : `${rec.start_date} ← ${rec.end_date}`}
                      </TableCell>
                      <TableCell className="font-semibold">{rec.cashier_name}</TableCell>
                      <TableCell>
                        {rec.employee_name ? (
                          <span className="text-emerald-700 font-semibold">
                            {rec.employee_name}
                            {rec.employee_account_code ? ` (${rec.employee_account_code})` : ""}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell>{rec.safe_name || "—"}</TableCell>
                      <TableCell className="text-center font-mono text-rose-600">{fmt(rec.invoice_returns)}</TableCell>
                      <TableCell className="text-center font-mono">{fmt(rec.expected_cash)}</TableCell>
                      <TableCell className="text-center font-mono font-bold">{fmt(rec.actual_cash)}</TableCell>
                      <TableCell className="text-center">
                        {Number(rec.shortage_amount || 0) > 0 ? (
                          <Badge className="bg-rose-100 text-rose-800 border border-rose-300 hover:bg-rose-100 font-mono">
                            عجز: {fmt(rec.shortage_amount)}
                          </Badge>
                        ) : Number(rec.overage_amount || 0) > 0 ? (
                          <Badge className="bg-blue-100 text-blue-800 border border-blue-300 hover:bg-blue-100 font-mono">
                            زيادة: {fmt(rec.overage_amount)}
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-100">
                            مطابق
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center font-mono text-slate-600">
                        {rec.journal_entry_id ? `#${rec.journal_entry_id}` : "—"}
                      </TableCell>
                      <TableCell className="text-slate-600">{rec.posted_by || "—"}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
}
