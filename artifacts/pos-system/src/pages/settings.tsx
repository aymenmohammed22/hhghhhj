import { useEffect, useState, useRef } from "react";
import { Link } from "wouter";
import { AdminLayout } from "@/components/admin-layout";
import { useAuth } from "@/components/auth-provider";
import {
  useGetSettings, useUpdateSettings, getGetSettingsQueryKey,
  useGetReceiptCopyConfigs, useUpdateReceiptCopyConfig, useCreateReceiptCopyConfig, useDeleteReceiptCopyConfig, getGetReceiptCopyConfigsQueryKey,
  useGetDepartmentPrintConfigs, useUpdateDepartmentPrintConfig, useCreateDepartmentPrintConfig, useDeleteDepartmentPrintConfig, getGetDepartmentPrintConfigsQueryKey,
  useGetCategories, useGetPrintersList,
  useGetPrinterSettings, useUpdatePrinterSettings, getGetPrinterSettingsQueryKey,
  useGetCurrencies,
} from "@workspace/api-client-react";
import type { SettingsInput, ReceiptCopyConfig, DepartmentPrintConfig, PrinterSettingsInput } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Save, Plus, Trash2, Pencil, Printer, Copy, Building2, Settings2, Upload, X, ShieldCheck,
  Sparkles, Image as ImageIcon, Clock, Moon, Sun, CheckCircle2, AlertCircle, Plane,
  DollarSign, ShoppingCart, Users, Briefcase, FileSpreadsheet, ShieldAlert, Check, RefreshCw,
  HelpCircle, ArrowRight, CalendarCheck, KeyRound, Fingerprint, Eye, Receipt, Share2, Coins,
  Star, Sliders, FileText, LogOut
} from "lucide-react";
import { fetchWithAuth } from "@workspace/api-client-react";
import { MasterReceiptSlip, DeptReceiptSlip } from "@/components/receipt";
import { SOCIAL_PLATFORMS, SocialBrandIcon, SocialLinksBar } from "@/components/SocialLinksBar";
import { getThermalPrinterConfig, syncThermalPrinterSettingsCache, buildCompactThermalCss, tryBackendSilentHtmlPrint } from "@/lib/printUtils";
import {
  DepartmentPrintersSetup,
  PrintSetupDialog,
  printHtmlInHiddenIframe,
  formatPrintDateTime,
  type PrintSetupResult,
} from "@/components/department-printers-setup";

// ─────────────────────────────────────────────
// Main Settings Component
// ─────────────────────────────────────────────
export default function Settings() {
  const { user, isDeveloper: isAuthDeveloper } = useAuth();
  const isDeveloper = Boolean(
    isAuthDeveloper &&
    String(user?.role || "").trim().toLowerCase() === "developer" &&
    String(user?.username || "").trim().toLowerCase() === "developer"
  );
  const { data: settings, isLoading } = useGetSettings();
  const { data: currencies = [] } = useGetCurrencies();
  const updateMutation = useUpdateSettings();
  const qc = useQueryClient();
  const { toast } = useToast();

  const devLogoInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<any>({
    businessName: "",
    address: null,
    phone: null,
    taxNumber: null,
    taxRate: 15,
    applyTaxToEmployeeMeals: false,
    applyTaxToCustomers: true,
    applyTaxToSuppliers: false,
    currency: "ريال",
    receiptMessage: null,
    printLogo: true,
    printQr: false,
    showCashier: true,
    showCustomer: true,
    allowCashierDiscount: false,
    receiptPaperSize: "80mm",
    showOrderNumber: true,
    showDailyOrderNumber: true,
    showMainInvoiceNumber: true,
    showTableNumber: true,
    showDateTime: true,
    showBarcode: false,
    showOrderType: true,
    showTax: true,
    showDiscount: true,
    showNotes: true,
    useCompactReceiptFormat: true,
    useAlternativeReceiptStyle: false,
    receiptStyle: 1,
    altHideLogo: true,
    altShowBigDailyNumber: true,
    altDailyOrderNumberSize: "3xl",
    altCompactSpacing: true,
    altApplyToDepartment: true,
    autoPrintTrigger: "print_button",
    maxReprintCount: 3,
    masterCopiesCount: 1,
    deliveryCopiesCount: 2,
    logoUrl: null,
    printMode: "browser",
    autoSilentPrint: true,
    businessDayCutoffEnabled: true,
    businessDayCutoffTime: "03:00",
    businessDayRolloverHour: 3,
    applyCutoffToAccounting: true,
    applyCutoffToTravel: true,
    applyCutoffToTravelServices: true,
    applyCutoffToSales: true,
    applyCutoffToPurchases: true,
    applyCutoffToHR: true,
    socialFacebookEnabled: true,
    socialFacebookUrl: "",
    socialWhatsappEnabled: true,
    socialWhatsappUrl: "",
    socialInstagramEnabled: true,
    socialInstagramUrl: "",
    socialTelegramEnabled: true,
    socialTelegramUrl: "",
    socialYoutubeEnabled: true,
    socialYoutubeUrl: "",
    socialTwitterEnabled: true,
    socialTwitterUrl: "",
  });
  const currentStyle = Number(form.receiptStyle ?? (form.useAlternativeReceiptStyle ? 2 : 1));
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [setupLicenseCode, setSetupLicenseCode] = useState("");
  const [activatingSetupLicense, setActivatingSetupLicense] = useState(false);
  const [setupActivatedModalData, setSetupActivatedModalData] = useState<any>(null);

  const { data: activeLicenseInfo, refetch: refetchActiveLicense } = useQuery({
    queryKey: ["active-license-setup"],
    queryFn: () => fetchWithAuth("/api/licenses/active").catch(() => null),
  });

  const handleActivateInSetup = async () => {
    if (!setupLicenseCode.trim()) return;
    try {
      setActivatingSetupLicense(true);
      const res = await fetch("/api/licenses/activate-with-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activation_code: setupLicenseCode.trim(),
          device_id: activeLicenseInfo?.current_device_id
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل تفعيل الكود");
      setSetupLicenseCode("");
      setSetupActivatedModalData(data);
      refetchActiveLicense();
      qc.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      toast({
        title: "ألف مبروك تم الترخيص! 🎉✅",
        description: "قم بتسجيل الدخول للنظام باسم المستخدم admin وكلمة السر admin123"
      });
    } catch (e: any) {
      toast({ variant: "destructive", title: "خطأ في التفعيل", description: e.message });
    } finally {
      setActivatingSetupLicense(false);
    }
  };

  useEffect(() => {
    const stripDevOnlyKeys = (obj: Record<string, any>) => {
      const cleaned = { ...obj };
      if (!isDeveloper) {
        delete cleaned.systemLogoUrl;
        for (const key of Object.keys(cleaned)) {
          if (key.toLowerCase().startsWith("social")) {
            delete cleaned[key];
          }
        }
      }
      return cleaned;
    };

    if (settings) {
      setForm((prev: any) => {
        const merged = stripDevOnlyKeys({ ...prev, ...settings });
        try { localStorage.setItem("pos_system_settings_v1", JSON.stringify(stripDevOnlyKeys(merged))); } catch {}
        return merged;
      });
    } else {
      try {
        const cached = localStorage.getItem("pos_system_settings_v1");
        if (cached) {
          const parsed = stripDevOnlyKeys(JSON.parse(cached));
          setForm((prev: any) => ({ ...prev, ...parsed }));
        }
      } catch {}
    }
  }, [settings, isDeveloper]);

  const handleSave = () => {
    const payload = { ...form };
    if (!isDeveloper) {
      delete payload.systemLogoUrl;
      for (const key of Object.keys(payload)) {
        if (key.toLowerCase().startsWith("social")) {
          delete payload[key];
        }
      }
    }
    try { localStorage.setItem("pos_system_settings_v1", JSON.stringify(payload)); } catch {}
    window.dispatchEvent(new CustomEvent("pos:save-printer-settings"));
    updateMutation.mutate({ data: payload }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
        qc.invalidateQueries({ queryKey: ["currencies"] });
        qc.invalidateQueries({ queryKey: ["safes"] });
        qc.invalidateQueries({ queryKey: ["dashboardSummary"] });
        qc.invalidateQueries({ queryKey: ["accounting"] });
        qc.invalidateQueries({ queryKey: ["shifts"] });
        qc.invalidateQueries({ queryKey: ["business-day-status"] });
        qc.invalidateQueries({ queryKey: ["next-pos-invoice-number"] });
        window.dispatchEvent(new Event("pos-permissions-updated"));
        toast({ title: "تم حفظ جميع الإعدادات بنجاح وتثبيتها بشكل دائم" });
      },
      onError: (err: any) => toast({ variant: "destructive", title: "فشل في الحفظ", description: err?.message || "يرجى المحاولة مرة أخرى" })
    });
  };

  const setField = (field: any, value: any) =>
    setForm((f: any) => ({ ...f, [field]: value }));

  if (isLoading) return (
    <AdminLayout>
      <div className="text-center py-16 text-muted-foreground">جاري التحميل...</div>
    </AdminLayout>
  );

  return (
    <AdminLayout>
      <div className="space-y-4 max-w-4xl">
        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold">إعدادات النظام</h1>
          <Button onClick={handleSave} disabled={updateMutation.isPending} className="gap-2">
            <Save className="w-4 h-4" />
            حفظ الإعدادات
          </Button>
        </div>

        <Tabs defaultValue="business">
          <TabsList className="w-full grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 h-auto">
            <TabsTrigger value="business" className="gap-1 py-2 text-xs sm:text-sm">
              <Settings2 className="w-4 h-4" />
              النشاط التجاري
            </TabsTrigger>
            <TabsTrigger value="business-day" className="gap-1 py-2 text-xs sm:text-sm font-bold text-amber-600 dark:text-amber-400 data-[state=active]:bg-amber-500 data-[state=active]:text-slate-950">
              <Clock className="w-4 h-4" />
              يوم العمل والتقليب
            </TabsTrigger>
            <TabsTrigger value="receipt-format" className="gap-1 py-2 text-xs sm:text-sm">
              <Printer className="w-4 h-4" />
              شكل الفاتورة
            </TabsTrigger>
            <TabsTrigger value="master-copies" className="gap-1 py-2 text-xs sm:text-sm">
              <Copy className="w-4 h-4" />
              نسخ الفاتورة
            </TabsTrigger>
            <TabsTrigger value="departments" className="gap-1 py-2 text-xs sm:text-sm">
              <Building2 className="w-4 h-4" />
              الأقسام
            </TabsTrigger>
            <TabsTrigger value="printer-layout" className="gap-1 py-2 text-xs sm:text-sm">
              <Printer className="w-4 h-4" />
              ضبط الطابعة
            </TabsTrigger>
          </TabsList>

          {/* ─── Business Tab ─── */}
          <TabsContent value="business" className="space-y-4 mt-4">
            {/* ─── Active License Card in System Setup (تهيئة النظام) ─── */}
            <Card className="border-2 border-emerald-500/40 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/30 dark:from-emerald-950/20 dark:to-slate-900 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-black flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-300">
                    <KeyRound className="w-5 h-5 text-emerald-600" />
                    <span>بيانات الترخيص الرقمي المعتمد في تهيئة النظام</span>
                  </div>
                  <Badge className={activeLicenseInfo?.active ? "bg-emerald-600 text-white font-bold" : "bg-red-600 text-white font-bold"}>
                    {activeLicenseInfo?.active ? "النظام مرخص ومفعل ✅" : "غير مرخص"}
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs font-medium">
                  يتم تحديث هذه البيانات تلقائياً عند لصق وتفعيل كود الترخيص الرقمي المشفر الخاص ببصمة هذا الجهاز.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-emerald-200/80 dark:border-slate-800">
                  <div>
                    <span className="text-muted-foreground block text-[11px] mb-0.5">اسم المنشأة / العميل المرخص له:</span>
                    <span className="font-black text-slate-900 dark:text-white text-sm">{activeLicenseInfo?.client_name || form.businessName || "مؤسسة أومني سيستم للتجارة والمبيعات"}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] mb-0.5">تاريخ انتهاء الترخيص:</span>
                    <span className="font-mono font-black text-emerald-700 dark:text-emerald-400 text-sm">{activeLicenseInfo?.expires_at || "—"}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] mb-0.5">عدد الأجهزة المسموح بها:</span>
                    <span className="font-black text-blue-700 dark:text-blue-400 text-sm">{activeLicenseInfo?.devices_limit || 1} جهاز</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px] mb-0.5">بصمة هذا الجهاز (HWID):</span>
                    <span className="font-mono font-black text-amber-700 dark:text-amber-400 dir-ltr inline-block">{activeLicenseInfo?.current_device_id || "—"}</span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
                  <Input
                    value={setupLicenseCode}
                    onChange={e => setSetupLicenseCode(e.target.value)}
                    placeholder="ألصق كود ترخيص رقمي مشفر جديد هنا لتحديث أو تمديد الترخيص في تهيئة النظام..."
                    className="font-mono text-xs bg-white dark:bg-slate-900"
                  />
                  <Button
                    type="button"
                    onClick={handleActivateInSetup}
                    disabled={!setupLicenseCode.trim() || activatingSetupLicense}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shrink-0 gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>{activatingSetupLicense ? "جاري فك التشفير..." : "فك التشفير وتحديث الترخيص"}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>

            {setupActivatedModalData && (
              <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center z-50 p-4 font-sans" dir="rtl">
                <div className="bg-white rounded-3xl border-4 border-emerald-500 shadow-2xl max-w-lg w-full overflow-hidden transform animate-in fade-in-50 zoom-in-95 duration-200 text-right">
                  <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-slate-900 text-white p-6 flex items-center gap-4">
                    <div className="p-3 bg-white/20 rounded-2xl shadow-inner animate-bounce">
                      <ShieldCheck className="w-10 h-10 text-yellow-300" />
                    </div>
                    <div>
                      <h3 className="text-xl font-black">ألف مبروك تم الترخيص! 🎉✅</h3>
                      <p className="text-xs text-white/95 font-bold mt-1">
                        قم بتسجيل الدخول للنظام باسم المستخدم <span className="font-mono bg-white/20 px-1.5 py-0.5 rounded text-yellow-200">admin</span> وكلمة السر <span className="font-mono bg-white/20 px-1.5 py-0.5 rounded text-yellow-200">admin123</span>
                      </p>
                    </div>
                  </div>
                  <div className="p-6 space-y-4">
                    <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl space-y-2 text-xs font-bold text-slate-700">
                      <div className="flex justify-between">
                        <span>المنشأة المرخص لها:</span>
                        <span className="font-black text-slate-900">{setupActivatedModalData.clientName}</span>
                      </div>
                      <div className="flex justify-between border-t border-emerald-100 pt-1.5">
                        <span>تاريخ انتهاء الترخيص:</span>
                        <span className="font-mono font-black text-emerald-800">{setupActivatedModalData.expiresAt}</span>
                      </div>
                      <div className="flex justify-between border-t border-emerald-100 pt-1.5">
                        <span>عدد الأجهزة المسموح بها:</span>
                        <span className="font-black text-emerald-800">{setupActivatedModalData.devicesLimit} أجهزة</span>
                      </div>
                      <div className="flex justify-between border-t border-emerald-100 pt-1.5">
                        <span>بصمة الجهاز المعتمد:</span>
                        <span className="font-mono font-black text-slate-900 dir-ltr">{setupActivatedModalData.deviceId}</span>
                      </div>
                    </div>
                    <div className="bg-slate-900 text-white p-4 rounded-2xl border border-slate-800 text-center space-y-2">
                      <div className="text-xs font-black text-yellow-400">بيانات الدخول الافتراضية المعتمدة:</div>
                      <div className="grid grid-cols-2 gap-3 bg-slate-950 p-3 rounded-xl border border-slate-800">
                        <div>
                          <span className="text-[11px] text-slate-400 block">اسم المستخدم</span>
                          <span className="font-mono text-sm font-black text-yellow-300">admin</span>
                        </div>
                        <div className="border-r border-slate-800">
                          <span className="text-[11px] text-slate-400 block">كلمة السر</span>
                          <span className="font-mono text-sm font-black text-yellow-300">admin123</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="bg-slate-50 px-6 py-4 flex justify-end border-t">
                    <Button
                      type="button"
                      onClick={() => setSetupActivatedModalData(null)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs px-6"
                    >
                      حسناً، متابعة العمل ✅
                    </Button>
                  </div>
                </div>
              </div>
            )}

            <Card>
              <CardHeader>
                <CardTitle>معلومات النشاط التجاري</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {([
                  ["businessName", "اسم النشاط / النظام *"],
                  ["address", "العنوان"],
                  ["phone", "رقم الهاتف"],
                  ["taxNumber", "الرقم الضريبي"],
                ] as [keyof SettingsInput, string][]).map(([field, label]) => {
                  return (
                    <div key={field} className="space-y-1">
                      <label className="text-sm font-medium flex items-center gap-1.5">
                        <span>{label}</span>
                      </label>
                      <Input
                        value={(form[field] as string) ?? ""}
                        onChange={e => setField(field, e.target.value || null)}
                      />
                    </div>
                  );
                })}

                {/* ─── Currency Selection from Currencies Management ─── */}
                <div className="space-y-2 p-3.5 rounded-xl border border-primary/25 bg-primary/5 dark:bg-slate-900/60 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <label className="text-sm font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                      <Coins className="w-4 h-4 text-primary" />
                      <span>عملة النظام والنشاط التجاري (العملة الأساسية)</span>
                    </label>
                    <Link
                      href="/currencies"
                      className="text-xs text-primary hover:underline font-bold inline-flex items-center gap-1 self-start sm:self-auto"
                    >
                      <Coins className="w-3.5 h-3.5" />
                      <span>تهيئة وإدارة العملات وأسعار الصرف</span>
                      <ArrowRight className="w-3 h-3 rotate-180" />
                    </Link>
                  </div>

                  <Select
                    value={(form.currency as string) ?? ""}
                    onValueChange={v => setField("currency", v)}
                  >
                    <SelectTrigger className="w-full bg-white dark:bg-slate-950 font-bold text-sm h-10 border-slate-300 dark:border-slate-700">
                      <SelectValue placeholder="اختر العملة الأساسية للنظام من العملات المضافة..." />
                    </SelectTrigger>
                    <SelectContent>
                      {currencies.map((c: any) => {
                        const code = c.symbol || c.code;
                        return (
                          <SelectItem key={c.id || code} value={code} className="font-medium">
                            <div className="flex items-center justify-between gap-4 w-full">
                              <span className="font-bold">{c.name} ({code})</span>
                              <span className="text-xs text-muted-foreground">
                                {c.type === "local" ? "★ العملة المحلية الحالية" : `سعر الصرف: ${c.exchange_rate}`}
                              </span>
                            </div>
                          </SelectItem>
                        );
                      })}
                      {form.currency && !currencies.some((c: any) => (c.symbol || c.code) === form.currency) && (
                        <SelectItem value={form.currency} className="font-medium">
                          {form.currency} (العملة الحالية المسجلة)
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground pt-0.5">
                    <span>
                      يتم تطبيق هذه العملة تلقائياً كعملة معتمدة على فواتير المبيعات ونقطة البيع (POS)، الصناديق والورديات، القيود وسندات الحسابات، وكافة التقارير.
                    </span>
                    {form.currency && (
                      <Badge variant="outline" className="bg-white dark:bg-slate-900 border-primary/30 text-primary font-mono font-bold shrink-0 self-start sm:self-auto">
                        العملة المعتمدة: {form.currency}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">نسبة الضريبة (%)</label>
                  <Input
                    type="number"
                    value={form.taxRate ?? 15}
                    onChange={e => setField("taxRate", Number(e.target.value))}
                    className="w-32"
                    min={0}
                    max={100}
                  />
                </div>

                {/* ─── Tax Applicability Scoping (تحديد أطراف احتساب الضريبة) ─── */}
                <div className="mt-4 pt-4 border-t border-border space-y-3">
                  <div>
                    <h4 className="text-sm font-bold text-foreground">نطاق تطبيق الضريبة المضافة (VAT)</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      حدد الأطراف التي تُحتسب عليها الضريبة عند القطع في نقطة البيع، أو الاكتفاء بقيمة الوجبة فقط بدون ضريبة.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/20">
                      <div className="space-y-0.5 max-w-[80%]">
                        <div className="text-sm font-semibold text-foreground">احتساب الضريبة على وجبات الموظفين</div>
                        <div className="text-xs text-muted-foreground">
                          عند التفعيل: تضاف الضريبة على فاتورة وجبة الموظف. عند التعطيل: تُحتسب قيمة الوجبة فقط بدون ضريبة على الموظف.
                        </div>
                      </div>
                      <Switch
                        checked={Boolean(form.applyTaxToEmployeeMeals)}
                        onCheckedChange={(checked) => setField("applyTaxToEmployeeMeals", checked)}
                      />
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/20">
                      <div className="space-y-0.5 max-w-[80%]">
                        <div className="text-sm font-semibold text-foreground">احتساب الضريبة على العملاء والمبيعات العادية</div>
                        <div className="text-xs text-muted-foreground">
                          تطبيق نسبة الضريبة ({form.taxRate ?? 15}%) على مبيعات العملاء النقدية والآجلة.
                        </div>
                      </div>
                      <Switch
                        checked={form.applyTaxToCustomers !== false}
                        onCheckedChange={(checked) => setField("applyTaxToCustomers", checked)}
                      />
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/20">
                      <div className="space-y-0.5 max-w-[80%]">
                        <div className="text-sm font-semibold text-foreground">احتساب الضريبة على طلبات الموردين (الآجل)</div>
                        <div className="text-xs text-muted-foreground">
                          عند التفعيل: تُحتسب الضريبة على الطلبات المسجلة على حساب الموردين. عند التعطيل: تُحتسب قيمة الطلب فقط.
                        </div>
                      </div>
                      <Switch
                        checked={Boolean(form.applyTaxToSuppliers)}
                        onCheckedChange={(checked) => setField("applyTaxToSuppliers", checked)}
                      />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* ─── Travel Sales Discount Permissions Card ─── */}
            <Card className="border-amber-500/30 bg-amber-50/20 dark:bg-amber-950/10 shadow-xs">
              <CardHeader>
                <CardTitle className="text-base font-bold flex items-center justify-between">
                  <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
                    <ShieldCheck className="w-5 h-5 text-amber-600" />
                    <span>صلاحيات الخصم المباشر لموظفي المبيعات والحجوزات</span>
                  </div>
                  <Badge variant={form.allowCashierDiscount ? "default" : "secondary"} className={form.allowCashierDiscount ? "bg-green-600 text-white font-bold" : "bg-slate-200 text-slate-700 font-bold"}>
                    {form.allowCashierDiscount ? "الخصم مسموح لموظفي الحجوزات" : "الخصم ممنوع عن موظفي الحجوزات"}
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs text-slate-600 dark:text-slate-400">
                  التحكم في إمكانية قيام موظفي الحجوزات والمبيعات بإدخال خصم مباشر على فواتير وحجوزات السفر.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-border">
                  <div className="space-y-0.5 max-w-[80%]">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">السماح لموظف المبيعات بعمل خصم على الحجز</div>
                    <div className="text-xs text-muted-foreground leading-relaxed">
                      عند <strong>التفعيل</strong>: يمكن لموظف المبيعات والحجوزات إدخال وتطبيق الخصم بحرية. عند <strong>التعطيل</strong>: يتم قفل حقل الخصم ولا يمكن منحه إلا بإذن المشرف/المدير.
                    </div>
                  </div>
                  <Switch
                    checked={Boolean(form.allowCashierDiscount)}
                    onCheckedChange={(checked) => setField("allowCashierDiscount", checked)}
                  />
                </div>
              </CardContent>
            </Card>



            <Card className="border-blue-500/20 bg-blue-50/20 dark:bg-slate-900/40">
              <CardHeader>
                <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-blue-600" />
                    <span>شعار النشاط التجاري (الفواتير والوثائق المعتمدة)</span>
                  </div>
                  <Badge className="bg-blue-600 text-white font-bold gap-1 shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    متاح للرفع والتعديل
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  يمكنك رفع وتغيير صورة شعار المنشأة والنشاط التجاري لاستخدامها مباشرة على الفواتير، السندات، والمطبوعات الرسمية.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 bg-white dark:bg-slate-900 p-4 rounded-xl border border-blue-500/20 shadow-xs">
                  <div className="border rounded-lg p-2 bg-white flex items-center justify-center w-36 h-24 shrink-0 shadow-inner overflow-hidden">
                    <img src={form.logoUrl || "/assets/images/omnisystem_pro_logo_1784250216808.png"} alt="شعار النشاط التجاري" className="max-w-full max-h-full object-contain" />
                  </div>
                  <div className="space-y-2 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">رفع وتحديث الشعار من الملفات</div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      اختر ملف صورة للشعار (PNG, JPG, WEBP, SVG). سيتم حفظه واستخدامه في جميع الترويسات والمطبوعات المعتمدة.
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <label className="cursor-pointer">
                        <Input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                setField("logoUrl", reader.result as string);
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                        />
                        <Button type="button" variant="outline" size="sm" asChild className="gap-1.5 text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 border-blue-300 cursor-pointer">
                          <span>
                            <Upload className="w-3.5 h-3.5 ml-1" />
                            اختر صورة الشعار من الملفات
                          </span>
                        </Button>
                      </label>
                      {form.logoUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-xs text-red-600 hover:bg-red-50 cursor-pointer"
                          onClick={() => setField("logoUrl", null)}
                        >
                          إزالة الشعار
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {isDeveloper && (
              <Card className="border-blue-500/50 bg-blue-50/10 dark:bg-blue-950/10 shadow-lg">
                <CardHeader>
                  <CardTitle className="text-blue-600 flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5" />
                    أدوات المطور - منطقة إدارة
                  </CardTitle>
                  <CardDescription className="text-blue-500/80 font-bold">
                    تحذير: هذه العمليات لا يمكن التراجع عنها. يرجى التأكد قبل التنفيذ.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-blue-200 dark:border-blue-900/50 space-y-3">
                    <div className="flex flex-col gap-1">
                      <h4 className="font-bold text-slate-900 dark:text-slate-100">تصفير ومحو بيانات النظام بالكامل</h4>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        سيقوم النظام بحذف كافة (الطلبات، المنتجات، العملاء، الموردين، بيانات الموظفين، العمليات المالية، والتقارير). 
                        سيبقى فقط حساب (admin) و (developer) وإعدادات النظام الأساسية لتبدأ من الصفر تماماً.
                      </p>
                    </div>
                    <Button 
                      variant="destructive" 
                      className="w-full sm:w-auto gap-2 font-bold shadow-md bg-blue-600 hover:bg-blue-700"
                      onClick={() => {
                        if (confirm("هل أنت متأكد تماماً من رغبتك في تصفير قاعدة البيانات ومحو كل البيانات؟\nسيتم حذف كافة الطلبات والمنتجات والتقارير ولا يمكن التراجع!")) {
                          const token = sessionStorage.getItem("pos_token");
                          fetch("/api/admin/reset-database", {
                            method: "POST",
                            headers: {
                              "Authorization": `Bearer ${token}`
                            }
                          })
                          .then(res => res.json())
                          .then(data => {
                            if (data.error) throw new Error(data.error);
                            toast({ title: "تم التصفير بنجاح", description: data.message });
                            window.location.reload();
                          })
                          .catch(err => {
                            toast({ variant: "destructive", title: "فشل التصفير", description: err.message });
                          });
                        }
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                      تصفير قاعدة البيانات والبدء من الصفر
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {isDeveloper && (
              <Card className="border-indigo-500/40 bg-indigo-50/10 dark:bg-indigo-950/10 shadow-md">
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <CardTitle className="text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
                        <Share2 className="w-5 h-5" />
                        التحكم بأيقونات التواصل الاجتماعي في شريط تسجيل الدخول (/login)
                      </CardTitle>
                      <CardDescription>
                        خاص بحساب المطور فقط — يمكنك إظهار أو إخفاء أي أيقونة وتحديد رابط الصفحة أو رقم الواتساب ليتم فتحه مباشرة عند النقر عليه في الشريط العلوي لصفحة الدخول.
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      onClick={handleSave}
                      disabled={updateMutation.isPending}
                      className="gap-2 shrink-0"
                    >
                      <Save className="w-4 h-4" />
                      حفظ الروابط
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Live preview of the login page top bar */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-900 text-xs font-medium text-muted-foreground flex items-center justify-between">
                      <span>معاينة مباشرة للشريط العلوي في صفحة تسجيل الدخول</span>
                      <span dir="ltr" className="font-mono text-[11px]">/login</span>
                    </div>
                    <div className="bg-[#1e3a5f] text-white px-4 py-2 flex items-center justify-between min-h-[44px]" dir="ltr">
                      <div className="flex items-center gap-2 min-h-[32px]">
                        <SocialLinksBar settings={form} />
                        {SOCIAL_PLATFORMS.every((p) => form[p.enabledKey] === false) && (
                          <span className="text-xs text-slate-300/80" dir="rtl">تم إخفاء جميع الأيقونات</span>
                        )}
                      </div>
                      <span className="text-xs font-semibold text-white/90" dir="rtl">
                        {form.businessName || "نظام OmniFly Pro"}
                      </span>
                    </div>
                  </div>

                  {/* Platform rows */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {SOCIAL_PLATFORMS.map((platform) => {
                      const isEnabled = form[platform.enabledKey] !== false;
                      return (
                        <div
                          key={platform.id}
                          className={`p-3.5 rounded-xl border transition-colors ${
                            isEnabled
                              ? "bg-card border-border"
                              : "bg-muted/40 border-border/60 opacity-75"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-[#1e3a5f] flex items-center justify-center shrink-0">
                                <span className={platform.textColor}>
                                  <SocialBrandIcon platform={platform.id} className="w-4 h-4" />
                                </span>
                              </div>
                              <div>
                                <div className="font-semibold text-sm">{platform.labelAr}</div>
                                <div className="text-[11px] text-muted-foreground">
                                  {isEnabled ? "ظاهر في شريط الدخول" : "مخفي"}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-muted-foreground">
                                {isEnabled ? "إظهار" : "إخفاء"}
                              </span>
                              <Switch
                                checked={isEnabled}
                                onCheckedChange={(checked) => setField(platform.enabledKey, checked)}
                                aria-label={`إظهار أو إخفاء ${platform.labelAr}`}
                              />
                            </div>
                          </div>
                          <Input
                            dir="ltr"
                            value={form[platform.urlKey] ?? ""}
                            onChange={(e) => setField(platform.urlKey, e.target.value)}
                            placeholder={platform.placeholder}
                            disabled={!isEnabled}
                            className="text-xs h-9"
                          />
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>معلومات الدخول الافتراضية</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 text-sm text-muted-foreground bg-muted/50 rounded-lg p-4 font-mono">
                  <p>مدير عام الشركة: <span className="font-bold text-foreground">admin</span> / كلمة المرور: <span className="font-bold text-foreground">admin123</span></p>
                  <p>موظف مبيعات وحجوزات: <span className="font-bold text-foreground">sales</span> / كلمة المرور: <span className="font-bold text-foreground">sales123</span></p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─── Receipt & Travel Document Format Tab ─── */}
          <TabsContent value="receipt-format" className="space-y-4 mt-4">
            <Card className="border-amber-500/50 bg-amber-500/5">
              <CardHeader>
                <CardTitle className="text-amber-700 dark:text-amber-400">إدارة وترقيم فواتير المبيعات</CardTitle>
                <CardDescription>التحكم في ترقيم الفواتير وتصفير العداد عندما تصل الأرقام إلى الآلاف ليبدأ العرض والترقيم من 1 من جديد دون التأثير على أرشيف البيانات</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Button
                  variant="outline"
                  className="border-amber-500 text-amber-700 hover:bg-amber-500 hover:text-white gap-2 font-bold cursor-pointer"
                  onClick={async () => {
                    if (confirm("هل أنت متأكد من تصفير عداد فواتير المبيعات ليبدأ من 1 من جديد؟ (لن يتم حذف الفواتير السابقة، فقط سيتم تصفير ترقيم الفواتير الجديدة)")) {
                      try {
                        const res = await fetchWithAuth("/api/settings/reset-invoice-counter", { method: "POST" });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || "فشل تصفير العداد");
                        toast({ title: "تم تصفير عداد الفواتير بنجاح! 🔄", description: "الفواتير القادمة ستبدأ من رقم 1" });
                        qc.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
                      } catch (e: any) {
                        toast({ variant: "destructive", title: "خطأ", description: e.message });
                      }
                    }
                  }}
                >
                  <RefreshCw className="w-4 h-4" />
                  تصفير عداد فواتير المبيعات ليبدأ من رقم 1
                </Button>

                <div className="pt-3 border-t border-amber-500/30 flex flex-col sm:flex-row gap-2">
                  <Button
                    variant="destructive"
                    className="gap-2 font-bold cursor-pointer"
                    onClick={async () => {
                      if (confirm("تحذير خطير: هل أنت متأكد من حذف جميع المنتجات والتصنيفات والبيانات الوهمية التجريبية وتصفيرها بالكامل للبدء بنظام نظيف؟")) {
                        try {
                          const res = await fetchWithAuth("/api/settings/clear-demo-data", { method: "POST" });
                          const data = await res.json();
                          if (!res.ok) throw new Error(data.error || "فشل حذف البيانات الوهمية");
                          toast({ title: "تم تنظيف النظام بنجاح! 🧹", description: "تم حذف جميع المنتجات والتصنيفات الوهمية للبدء بنظام نظيف" });
                          qc.invalidateQueries({ queryKey: ["products"] });
                          qc.invalidateQueries({ queryKey: ["categories"] });
                        } catch (e: any) {
                          toast({ variant: "destructive", title: "خطأ", description: e.message });
                        }
                      }
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                    حذف جميع المنتجات والتصنيفات الوهمية (بدء نظام نظيف)
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle>شكل الفاتورة والسندات التجارية والمحاسبية</CardTitle>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link href="/receipt-formats">
                      <Button
                        type="button"
                        size="sm"
                        className="text-xs font-bold gap-1 bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>إدارة وحالة الأشكال الثلاث ↗</span>
                      </Button>
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-xs font-bold gap-1 text-indigo-600 border-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 cursor-pointer"
                      onClick={() => {
                        document.getElementById("live-invoice-preview-section")?.scrollIntoView({ behavior: "smooth" });
                      }}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      معاينة شكل الفاتورة الحية ⬇️
                    </Button>
                  </div>
                </div>
                <CardDescription>تحكم في البيانات والعناصر المطبوعة على فواتير المبيعات والمخازن وسندات القبض/الصرف</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* ─── اختيار طراز شكل الفاتورة المعتمد للطباعة ─── */}
                <div className="p-3 bg-slate-50 dark:bg-slate-900 border-2 border-indigo-500/30 rounded-xl space-y-2">
                  <label className="text-sm font-black text-slate-900 dark:text-white block">
                    🎯 اختيار طراز شكل الفاتورة المعتمد في نظام المبيعات والكاشير:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => { setField("receiptStyle", 1); setField("useAlternativeReceiptStyle", false); }}
                      className={`p-3 rounded-lg border text-right transition-all cursor-pointer ${
                        currentStyle === 1
                          ? "bg-indigo-600 text-white border-indigo-700 font-bold shadow-sm"
                          : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      <div className="font-black text-xs mb-0.5">الشكل 1: القياسي الكامل</div>
                      <div className="text-[10px] opacity-90">شكل كامل يتضمن الشعار والتفاصيل القياسية</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setField("receiptStyle", 2); setField("useAlternativeReceiptStyle", true); }}
                      className={`p-3 rounded-lg border text-right transition-all cursor-pointer ${
                        currentStyle === 2
                          ? "bg-blue-600 text-white border-blue-700 font-bold shadow-sm"
                          : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      <div className="font-black text-xs mb-0.5">الشكل 2: البديل الموفر للورق</div>
                      <div className="text-[10px] opacity-90">تصميم قصير وموفر للورق للطلب والسندات</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setField("receiptStyle", 3); setField("useAlternativeReceiptStyle", false); }}
                      className={`p-3 rounded-lg border text-right transition-all cursor-pointer ${
                        currentStyle === 3
                          ? "bg-emerald-600 text-white border-emerald-700 font-bold shadow-sm"
                          : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      <div className="font-black text-xs mb-0.5">الشكل 3: المربع (مطابق للصورة)</div>
                      <div className="text-[10px] opacity-90">تصميم مربع قصير مع ترقيم بارز وتذييل الإيصال</div>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-sm font-medium">رسالة الشكر أو التنويه في نهاية الفاتورة</label>
                  <Input
                    value={form.receiptMessage ?? ""}
                    onChange={e => setField("receiptMessage", e.target.value || null)}
                    placeholder="شكراً لتعاملكم معنا... يسعدنا خدمتكم دائماً!"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-sm font-medium">حجم ورق طباعة الوثيقة</label>
                  <Select
                    value={form.receiptPaperSize as string ?? "80mm"}
                    onValueChange={v => setField("receiptPaperSize", v)}
                  >
                    <SelectTrigger className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="58mm">58mm (حراري)</SelectItem>
                      <SelectItem value="80mm">80mm (حراري واسع)</SelectItem>
                      <SelectItem value="A4">A4 (ورق رسمي عادي)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pt-2">
                  {([
                    ["printLogo", "إظهار شعار المؤسسة / الشركة التجارية"],
                    ["printQr", "إظهار QR Code المعتمد (الربط الإلكتروني ZATCA)"],
                    ["showCashier", "إظهار اسم موظف المبيعات / الكاشير"],
                    ["showCustomer", "إظهار اسم العميل / الحساب"],
                    ["showDailyOrderNumber", "إظهار رقم الفاتورة للطلب اليومي (تحت نص طلب يومي - يصفر يومياً ويبدأ من 1)"],
                    ["showMainInvoiceNumber", "إظهار رقم الفاتورة الرئيسي (رقم البحث والمطابقة الدائم في النظام)"],
                    ["showOrderNumber", "إظهار الرقم المرجعي للفاتورة / الطلب"],
                    ["showTableNumber", "إظهار رقم السند / الطاولة / المستودع"],
                    ["showDateTime", "إظهار تاريخ ووقت الإصدار"],
                    ["showBarcode", "إظهار الباركود المرجعي"],
                    ["showOrderType", "إظهار نوع الفاتورة (نقدي / آجل / جملة / تجزئة)"],
                    ["showCopyLabel", "إظهار / إخفاء نوع الفاتورة ورقم النسخة (مثل: نسخة العميل / نسخة الكاشير)"],
                    ["showInvoiceHeaderTitle", "إظهار / إخفاء نص عنوان الفاتورة الرئيسي (مثل: فاتورة مبيعات خاصة بالعميل)"],
                    ["showTaxNumber", "إظهار / إخفاء الرقم الضريبي المطبوع في الفاتورة والتذييل"],
                    ["showTax", "إظهار تفاصيل وقيمة ضريبة القيمة المضافة"],
                    ["showDiscount", "إظهار قيمة الخصم الممنوح"],
                    ["showNotes", "إظهار شروط وملاحظات الفاتورة والضمان"],
                    ["useCompactReceiptFormat", "تفعيل تنسيق الفاتورة المختصر / الموفر للورق (مطابق للصورة المرفقة لفاتورة الطلبات والأقسام)"],
                    ["useAlternativeReceiptStyle", "تفعيل الطراز والتصميم البديل للفاتورة (تصميم قصير موفر للورق مطابق للصورة المرفقة)"],
                  ] as [keyof SettingsInput, string][]).map(([field, label]) => (
                    <div key={field} className="flex items-center justify-between py-2 border-b border-border/50">
                      <label className="text-sm">{label}</label>
                      <Switch
                        checked={Boolean(form[field])}
                        onCheckedChange={v => setField(field, v)}
                      />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="border-blue-500/50 bg-blue-500/5">
              <CardHeader>
                <CardTitle className="text-blue-700 dark:text-blue-400 flex items-center gap-2">
                  <Printer className="w-5 h-5" />
                  إعدادات طراز وفاتورة الكاشير البديلة والمختصرة (الموفرة للورق - مطابقة للصورة المرفقة)
                </CardTitle>
                <CardDescription>
                  قسم مخصص لضبط وتخصيص شكل فواتير الطلبات والكاشير البديل بدقة فائقة من حيث الحجم، الطراز، إخفاء الشعار، وتوفير الورق
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                  {[
                    ["useAlternativeReceiptStyle", "تفعيل الطراز والتصميم البديل لفاتورة الطلبات والكاشير (قصير وموفر للورق)"],
                    ["altHideLogo", "إخفاء شعار المؤسسة تماماً في الطراز البديل (حسب التصميم المرفق)"],
                    ["altHideTaxHeader", "حذف وإلغاء نص 'فاتورة مبيعات ضريبية' والرقم الضريبي تماماً من الفاتورة البديلة"],
                    ["altShowAddressInFooter", "عرض نص العنوان بالتذييل بدلاً من رسالة 'شكراً لزيارتكم' لتقليص طول الفاتورة"],
                    ["altShowPhonesInFooterBox", "عرض أرقام التواصل في صندوق التذييل بدلاً من نص شروط الاسترجاع"],
                    ["altCompactDeptSlip", "تقليص فاتورة الأقسام بإلغاء 'ط 1' وشبكة البيانات الطويلة وعرضها بسطر مدمج"],
                    ["altShowBigDailyNumber", "إبراز رقم الطلب اليومي بخط كبير وبارز في منتصف الترويسة"],
                    ["altCompactSpacing", "ضغط المسافات والهوامش العمودية وتقريب اسم النشاط للخط الفاصل"],
                    ["altApplyToDepartment", "تطبيق الطراز الموحد المختصر على فواتير الأقسام والمطبخ أيضاً"],
                  ].map(([field, label]) => (
                    <div key={field} className="flex items-center justify-between py-2 border-b border-border/50">
                      <label className="text-sm font-bold text-slate-800">{label}</label>
                      <Switch
                        checked={field === "altHideTaxHeader" || field === "altShowAddressInFooter" || field === "altShowPhonesInFooterBox" || field === "altCompactDeptSlip" ? form[field as any] !== false : Boolean(form[field as any])}
                        onCheckedChange={v => setField(field as any, v)}
                      />
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 pt-3 border-t border-blue-200">
                  <label className="text-sm font-bold text-slate-800">حجم خط رقم الطلب اليومي البارز (Daily Order Number Size)</label>
                  <Select
                    value={form.altDailyOrderNumberSize as string ?? "3xl"}
                    onValueChange={v => setField("altDailyOrderNumberSize", v)}
                  >
                    <SelectTrigger className="w-56 bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="xl">كبير (XL)</SelectItem>
                      <SelectItem value="2xl">كبير جداً (2xl)</SelectItem>
                      <SelectItem value="3xl">ضخم ومميز (3xl - الافتراضي)</SelectItem>
                      <SelectItem value="4xl">فائق الضخامة (4xl)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-300 dark:border-emerald-800 rounded-lg p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block mb-0.5">ضمان التوافق التام مع إعدادات "ضبط الطابعة":</span>
                    جميع إعدادات الهوامش (العلوي، السفلي، الأيمن، الأيسر، والقيم الصفرية أو السالبة)، وحجم الخط، وتباعد الأسطر، وعرض الورق (80mm / 58mm) المحددة في تبويب "ضبط الطابعة" تطبق فوراً وبدقة 100% على كلٍّ من: <strong>الشكل القياسي (الشكل الأول)</strong>، <strong>الشكل البديل الموفر للورق (الشكل الثاني)</strong>، و<strong>فواتير الأقسام</strong> بدون أي تعارض.
                  </div>
                </div>
              </CardContent>
            </Card>

            <div id="live-invoice-preview-section">
              <InvoiceLivePreviewCard
                form={form}
                setField={setField}
                onSave={handleSave}
                isSaving={updateMutation.isPending}
              />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>إعدادات الطباعة التلقائية</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1">
                  <label className="text-sm font-medium">وقت تنفيذ الطباعة التلقائية</label>
                  <Select
                    value={form.autoPrintTrigger as string ?? "print_button"}
                    onValueChange={v => setField("autoPrintTrigger", v)}
                  >
                    <SelectTrigger className="w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="print_button">عند الضغط على زر الطباعة</SelectItem>
                      <SelectItem value="save">عند حفظ الطلب</SelectItem>
                      <SelectItem value="after_payment">بعد الدفع مباشرة</SelectItem>
                      <SelectItem value="manual">يدوي فقط</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1 pt-2 border-t">
                  <label className="text-sm font-medium">طريقة الطباعة المفضلة للطلب</label>
                  <Select
                    value={form.printMode as string ?? "browser"}
                    onValueChange={v => setField("printMode", v)}
                  >
                    <SelectTrigger className="w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="browser">طباعة المتصفح الرسومية (بالشعار والتنسيق الكامل)</SelectItem>
                      <SelectItem value="silent">الطباعة الصامتة المباشرة (بدون نوافذ - نصوص فقط)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed max-w-xl">
                    تنويه: طباعة المتصفح تدعم إظهار الشعار ونفس التنسيق المبرمج بالملف بشكل مثالي، بينما الطباعة الصامتة ترسل نصوصًا خامًا مباشرة وتعتمد على إعدادات الحروف والعرض بالطابعة.
                  </p>
                </div>

                <div className="flex items-center justify-between rounded-lg border p-3 shadow-xs bg-slate-50 dark:bg-slate-900">
                  <div className="space-y-0.5">
                    <label className="text-sm font-semibold flex items-center gap-1.5 cursor-pointer" htmlFor="autoSilentPrintSwitch">
                      <span>🖨️ الطباعة التلقائية الصامتة فور تأكيد الدفع (منع ظهور نافذة المعاينة المنبثقة)</span>
                    </label>
                    <p className="text-xs text-muted-foreground leading-relaxed max-w-xl">
                      عند تفعيل هذا الخيار، يقوم النظام بإرسال الفاتورة للطابعة الحرارية تلقائياً فور تأكيد الدفع في الخلفية بدون ظهور نافذة معاينة الطباعة لإنهاء المبيعات بسرعة فائقة.
                    </p>
                  </div>
                  <Switch
                    id="autoSilentPrintSwitch"
                    checked={form.autoSilentPrint !== false}
                    onCheckedChange={v => setField("autoSilentPrint", v)}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-sm font-medium">الحد الأقصى لإعادة الطباعة</label>
                  <Input
                    type="number"
                    value={form.maxReprintCount ?? 3}
                    onChange={e => setField("maxReprintCount", Number(e.target.value))}
                    className="w-32"
                    min={0}
                    max={20}
                  />
                  <p className="text-xs text-muted-foreground">0 = بدون حد</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─── Master Copies Tab ─── */}
          <TabsContent value="master-copies" className="mt-4">
            <MasterCopiesTab
              masterCopiesCount={form.masterCopiesCount as number ?? 1}
              onCopiesCountChange={v => setField("masterCopiesCount", v)}
              deliveryCopiesCount={(form as any).deliveryCopiesCount as number ?? 2}
              onDeliveryCopiesCountChange={v => setField("deliveryCopiesCount" as any, v)}
              onSave={handleSave}
              isSaving={updateMutation.isPending}
            />
          </TabsContent>

          {/* ─── Departments Tab ─── */}
          <TabsContent value="departments" className="mt-4">
            <DepartmentsTab />
          </TabsContent>

          {/* ─── Printer Layout Tab ─── */}
          <TabsContent value="printer-layout" className="mt-4">
            <PrinterLayoutTab />
          </TabsContent>

          {/* ─── Business Day Rollover Tab ─── */}
          <TabsContent value="business-day" className="mt-4">
            <BusinessDaySettingsTab
              form={form}
              setField={setField}
              handleSave={handleSave}
              isSaving={updateMutation.isPending}
            />
          </TabsContent>
        </Tabs>
      </div>
    </AdminLayout>
  );
}

// ─────────────────────────────────────────────
// Invoice Live Preview Card (معاينة حية وفورية لشكل الفاتورة قبل الحفظ)
// ─────────────────────────────────────────────
function InvoiceLivePreviewCard({
  form,
  setField,
  onSave,
  isSaving,
}: {
  form: any;
  setField: (field: string, value: any) => void;
  onSave: () => void;
  isSaving: boolean;
}) {
  const [activePreviewTab, setActivePreviewTab] = useState<"customer" | "dept" | "both" | "compare">("customer");
  const [printerCfg, setPrinterCfg] = useState(() => getThermalPrinterConfig());

  useEffect(() => {
    const refresh = () => setPrinterCfg(getThermalPrinterConfig());
    window.addEventListener("pos:printer-settings-updated", refresh);
    return () => window.removeEventListener("pos:printer-settings-updated", refresh);
  }, []);

  const sampleOrder: any = {
    id: 9006,
    invoiceNumber: "9006",
    dailyOrderNumber: 77,
    orderType: "dine-in",
    tableNumber: "3",
    createdAt: new Date().toISOString(),
    subtotal: 4300,
    discount: 0,
    tax: 0,
    total: 4300,
    currency: form.currency || "ريال",
    status: "completed",
    paymentMethod: "cash",
    note: "بدون شطة - زيادة طحينة",
    items: [
      {
        id: 1,
        productName: "صحن شاورما عادي",
        quantity: 1,
        unitPrice: 4300,
        total: 4300,
      },
    ],
  };

  const sampleDeptGroup: any = {
    dept: {
      id: 1,
      categoryName: "قسم الشاورما والمشويات",
      copies: 1,
      enabled: true,
      printOrder: 1,
    },
    items: [
      {
        productName: "صحن شاورما عادي",
        quantity: 1,
        unitPrice: 4300,
        total: 4300,
      },
    ],
  };

  const isAlt = Boolean(form.useAlternativeReceiptStyle);
  const currentStyle = Number(form.receiptStyle ?? (form.useAlternativeReceiptStyle ? 2 : 1));

  const handleQuickTestPrint = async () => {
    const printable = document.getElementById("settings-live-receipt-container");
    if (!printable) return;

    const ew = printerCfg.effectivePaperWidth;
    const electron = (window as any).electronAPI;
    const autoSilentEnabled = Boolean(form.autoSilentPrint !== false);
    const origin = window.location.origin;
    const htmlContent = printable.innerHTML.replace(
      /(<img[^>]*\ssrc=["'])(\/[^"']+)(["'])/gi,
      (_m, p1, p2, p3) => `${p1}${origin}${p2}${p3}`
    );
    const fullDoc = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><base href="${origin}/" /><title>طباعة تجريبية للفاتورة</title><style>${buildCompactThermalCss(printerCfg)}</style></head><body dir="rtl"><div id="receipt-print-area">${htmlContent}</div></body></html>`;

    if (autoSilentEnabled) {
      if (electron && typeof electron.printHtml === "function") {
        try {
          const res = await electron.printHtml({
            html: fullDoc,
            title: "طباعة تجريبية للفاتورة",
            silent: true,
            printerName: printerCfg.mainPrinterName || "",
            deviceName: printerCfg.mainPrinterName || "",
            paperWidthMm: ew,
          });
          if (res?.success) return;
        } catch {}
      }
      const srvRes = await tryBackendSilentHtmlPrint({
        jobs: [{
          printerName: printerCfg.mainPrinterName || "",
          html: fullDoc,
          title: "طباعة تجريبية للفاتورة",
          copies: 1,
        }],
        paperWidth: ew,
      });
      if (srvRes.ok) return;
      if (electron) return;
      if (srvRes.reason === "no_local_printer") return;
    }

    const printAreaId = "__settings-invoice-preview-print__";
    document.getElementById(printAreaId)?.remove();

    const el = document.createElement("div");
    el.id = printAreaId;
    el.setAttribute("dir", "rtl");
    el.style.setProperty("--pos-paper-width", `${ew}mm`);
    el.style.position = "absolute";
    el.style.left = "-9999px";
    el.style.top = "0";
    el.innerHTML = printable.innerHTML;
    document.body.appendChild(el);

    const cleanup = () => {
      document.getElementById(printAreaId)?.remove();
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup, { once: true });
    setTimeout(cleanup, 3000);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  return (
    <Card className="border-2 border-indigo-500/40 bg-gradient-to-br from-indigo-50/40 via-white to-slate-50 dark:from-slate-900 dark:to-slate-950 shadow-md overflow-hidden">
      <CardHeader className="pb-3 border-b bg-white dark:bg-slate-900">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-indigo-100 dark:bg-indigo-950 text-indigo-600 rounded-lg shrink-0">
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <CardTitle className="text-base font-black text-slate-900 dark:text-white flex items-center flex-wrap gap-2">
                <span>معاينة حية ومباشرة لشكل الفاتورة قبل الحفظ</span>
                <Badge variant={currentStyle === 1 ? "secondary" : "default"} className={currentStyle === 2 ? "bg-blue-600 text-white font-bold" : currentStyle === 3 ? "bg-emerald-600 text-white font-bold" : "font-bold"}>
                  {currentStyle === 3 ? "الشكل 3: التذكرة المربعة (طلب سريع)" : currentStyle === 2 ? "الشكل 2: البديل الموفر للورق" : "الشكل 1: القياسي الكامل"}
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs">
                تحديث لحظي وفوري مع أي تعديل أو تبديل في الخيارات بالأعلى، لتتأكد من شكل الفاتورة قبل الضغط على حفظ
              </CardDescription>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
            <Button
              type="button"
              size="sm"
              onClick={onSave}
              disabled={isSaving}
              className="gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              حفظ الإعدادات الآن
            </Button>
          </div>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex items-center gap-1.5 pt-3 overflow-x-auto">
          <Button
            type="button"
            size="sm"
            variant={activePreviewTab === "customer" ? "default" : "ghost"}
            className="text-xs font-bold gap-1 h-8"
            onClick={() => setActivePreviewTab("customer")}
          >
            <span>فاتورة العميل المباشرة</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activePreviewTab === "dept" ? "default" : "ghost"}
            className="text-xs font-bold gap-1 h-8"
            onClick={() => setActivePreviewTab("dept")}
          >
            <span>بون قسم التحضير / المطبخ</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activePreviewTab === "both" ? "default" : "ghost"}
            className="text-xs font-bold gap-1 h-8"
            onClick={() => setActivePreviewTab("both")}
          >
            <span>الفاتورتين معاً (كما تخرجان متصلتين)</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activePreviewTab === "compare" ? "default" : "ghost"}
            className="text-xs font-bold gap-1 h-8 text-amber-700 dark:text-amber-400"
            onClick={() => setActivePreviewTab("compare")}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>مقارنة الشكلين (القياسي vs البديل)</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 bg-slate-100 dark:bg-slate-950 flex flex-col items-center">
        {/* Toggle Bar between Style 1 and Style 2 */}
        <div className="w-full max-w-lg mb-4 p-2 bg-white dark:bg-slate-900 border rounded-xl flex items-center justify-between gap-2 shadow-xs">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <span>النمط المعتمد للطباعة:</span>
            <span className={currentStyle === 2 ? "text-blue-600 font-black" : currentStyle === 3 ? "text-emerald-600 font-black" : "text-slate-900 dark:text-white font-black"}>
              {currentStyle === 3 ? "الشكل 3: التذكرة المربعة (طلب سريع)" : currentStyle === 2 ? "الشكل 2: البديل الموفر للورق" : "الشكل 1: القياسي الكامل"}
            </span>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant={currentStyle === 1 ? "default" : "outline"}
              className="text-[11px] font-bold h-7 px-2"
              onClick={() => { setField("receiptStyle", 1); setField("useAlternativeReceiptStyle", false); }}
            >
              الشكل 1: القياسي
            </Button>
            <Button
              type="button"
              size="sm"
              variant={currentStyle === 2 ? "default" : "outline"}
              className="text-[11px] font-bold h-7 px-2 bg-blue-600 hover:bg-blue-700 text-white"
              onClick={() => { setField("receiptStyle", 2); setField("useAlternativeReceiptStyle", true); }}
            >
              الشكل 2: البديل الموفر
            </Button>
            <Button
              type="button"
              size="sm"
              variant={currentStyle === 3 ? "default" : "outline"}
              className="text-[11px] font-bold h-7 px-2 bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => { setField("receiptStyle", 3); setField("useAlternativeReceiptStyle", false); }}
            >
              الشكل 3: المربع (طلب سريع)
            </Button>
          </div>
        </div>

        {/* Content Container */}
        {activePreviewTab === "compare" ? (
          <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-4 max-w-5xl">
            {/* Style 1: Standard */}
            <div className="bg-white dark:bg-slate-900 border rounded-xl p-3 shadow-md flex flex-col justify-between">
              <div>
                <div className="text-xs font-black text-center mb-2 pb-1 border-b text-slate-700 dark:text-slate-300">
                  الشكل الأول: الطراز القياسي الكامل
                </div>
                <div className="p-2 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  <MasterReceiptSlip
                    order={sampleOrder}
                    settings={{ ...form, receiptStyle: 1, useAlternativeReceiptStyle: false }}
                    cashierName="مدير النظام"
                    copyLabel="نسخة العميل"
                  />
                </div>
              </div>
              <Button
                type="button"
                variant={currentStyle === 1 ? "secondary" : "outline"}
                size="sm"
                className="w-full mt-3 text-xs font-bold"
                onClick={() => { setField("receiptStyle", 1); setField("useAlternativeReceiptStyle", false); }}
              >
                {currentStyle === 1 ? "✅ مفعّل حالياً" : "اعتماد هذا الشكل"}
              </Button>
            </div>

            {/* Style 2: Alternative */}
            <div className="bg-white dark:bg-slate-900 border rounded-xl p-3 shadow-md flex flex-col justify-between">
              <div>
                <div className="text-xs font-black text-center mb-2 pb-1 border-b text-blue-700 dark:text-blue-400">
                  الشكل الثاني: البديل القصير (الموفر)
                </div>
                <div className="p-2 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  <MasterReceiptSlip
                    order={sampleOrder}
                    settings={{ ...form, receiptStyle: 2, useAlternativeReceiptStyle: true }}
                    cashierName="مدير النظام"
                    copyLabel="خاصة بالزبون"
                  />
                </div>
              </div>
              <Button
                type="button"
                variant={currentStyle === 2 ? "default" : "outline"}
                size="sm"
                className="w-full mt-3 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white"
                onClick={() => { setField("receiptStyle", 2); setField("useAlternativeReceiptStyle", true); }}
              >
                {currentStyle === 2 ? "✅ مفعّل حالياً" : "اعتماد هذا الشكل"}
              </Button>
            </div>

            {/* Style 3: Square Ticket */}
            <div className="bg-white dark:bg-slate-900 border-2 border-emerald-500 rounded-xl p-3 shadow-md flex flex-col justify-between">
              <div>
                <div className="text-xs font-black text-center mb-2 pb-1 border-b text-emerald-700 dark:text-emerald-400">
                  الشكل الثالث: التذكرة المربعة (طلب سريع)
                </div>
                <div className="p-2 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  <MasterReceiptSlip
                    order={sampleOrder}
                    settings={{ ...form, receiptStyle: 3, useAlternativeReceiptStyle: false }}
                    cashierName="مدير النظام"
                    copyLabel="تذكرة طلب سريع"
                  />
                </div>
              </div>
              <Button
                type="button"
                variant={currentStyle === 3 ? "default" : "outline"}
                size="sm"
                className="w-full mt-3 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => { setField("receiptStyle", 3); setField("useAlternativeReceiptStyle", false); }}
              >
                {currentStyle === 3 ? "✅ مفعّل حالياً (مربع سريع)" : "اعتماد الشكل المربع"}
              </Button>
            </div>
          </div>
        ) : (
          <div
            id="settings-live-receipt-container"
            className="bg-white border-2 border-slate-300 rounded-xl shadow-lg mx-auto overflow-hidden transition-all duration-200"
            style={{ width: `${printerCfg.paperWidth}mm`, maxWidth: "100%", display: "flow-root" }}
          >
            {activePreviewTab === "customer" && (
              <MasterReceiptSlip
                order={sampleOrder}
                settings={form}
                cashierName="مدير النظام"
                copyLabel={isAlt ? "خاصة بالزبون" : "نسخة العميل"}
              />
            )}

            {activePreviewTab === "dept" && (
              <DeptReceiptSlip
                order={sampleOrder}
                dept={sampleDeptGroup.dept}
                items={sampleDeptGroup.items}
                settings={form}
                cashierName="مدير النظام"
              />
            )}

            {activePreviewTab === "both" && (
              <div className="space-y-0">
                <MasterReceiptSlip
                  order={sampleOrder}
                  settings={form}
                  cashierName="مدير النظام"
                  copyLabel={isAlt ? "خاصة بالزبون" : "نسخة العميل"}
                />
                <div className="border-t border-dashed border-black my-2 pt-2 text-center text-[9px] text-gray-500">
                  ✂️ خط فصل متصل على الرول الحراري (بدون مسافة فارغة)
                </div>
                <DeptReceiptSlip
                  order={sampleOrder}
                  dept={sampleDeptGroup.dept}
                  items={sampleDeptGroup.items}
                  settings={form}
                  cashierName="مدير النظام"
                />
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────
// Master Copies Tab
// ─────────────────────────────────────────────
function MasterCopiesTab({
  masterCopiesCount,
  onCopiesCountChange,
  deliveryCopiesCount,
  onDeliveryCopiesCountChange,
  onSave,
  isSaving,
}: {
  masterCopiesCount: number;
  onCopiesCountChange: (v: number) => void;
  deliveryCopiesCount: number;
  onDeliveryCopiesCountChange: (v: number) => void;
  onSave: () => void;
  isSaving: boolean;
}) {
  const { data: copies = [], isLoading, refetch: refetchCopies } = useGetReceiptCopyConfigs();
  const updateCopy = useUpdateReceiptCopyConfig();
  const createCopy = useCreateReceiptCopyConfig();
  const deleteCopy = useDeleteReceiptCopyConfig();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [selectedCopyId, setSelectedCopyId] = useState<number | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [editingCopy, setEditingCopy] = useState<ReceiptCopyConfig | null>(null);
  const [showPrintSetup, setShowPrintSetup] = useState(false);
  const [confirmDeleteCopy, setConfirmDeleteCopy] = useState<ReceiptCopyConfig | null>(null);

  const [copyForm, setCopyForm] = useState({
    copyNumber: 1,
    label: "",
    enabled: true,
    copies: 1,
    printerName: "",
    primaryPrinterId: null as number | null,
    paperSize: "80mm",
    paperSource: "Auto Select",
    orientation: "portrait" as "portrait" | "landscape",
    printerStatus: "Ready",
    printerType: "",
    printerWhere: "",
    printerComment: "",
    isFavorite: false,
  });

  const visibleCopies = copies.filter((c) => (favoritesOnly ? Boolean(c.isFavorite) : true));
  const selectedCopy = copies.find((c) => c.id === selectedCopyId) || null;

  const invalidateCopies = () => {
    qc.invalidateQueries({ queryKey: getGetReceiptCopyConfigsQueryKey() });
  };

  const openAddCopyModal = () => {
    const nextNum = copies.length > 0 ? Math.max(...copies.map((c) => Number(c.copyNumber || 0))) + 1 : 1;
    setEditingCopy(null);
    setCopyForm({
      copyNumber: nextNum,
      label: "",
      enabled: true,
      copies: 1,
      printerName: "",
      primaryPrinterId: null,
      paperSize: "80mm",
      paperSource: "Auto Select",
      orientation: "portrait",
      printerStatus: "Ready",
      printerType: "",
      printerWhere: "",
      printerComment: "",
      isFavorite: false,
    });
    setShowCopyModal(true);
  };

  const openEditCopyModal = (target?: ReceiptCopyConfig | null) => {
    const item = target || selectedCopy;
    if (!item) {
      toast({ variant: "destructive", title: "يرجى تحديد نسخة من الجدول أولاً للتعديل" });
      return;
    }
    setEditingCopy(item);
    setCopyForm({
      copyNumber: Number(item.copyNumber || 1),
      label: item.label || "",
      enabled: Boolean(item.enabled),
      copies: Number(item.copies || 1),
      printerName: item.printerName || "",
      primaryPrinterId: item.primaryPrinterId ?? null,
      paperSize: item.paperSize || "80mm",
      paperSource: item.paperSource || "Auto Select",
      orientation: item.orientation === "landscape" ? "landscape" : "portrait",
      printerStatus: item.printerStatus || "Ready",
      printerType: item.printerType || "",
      printerWhere: item.printerWhere || "",
      printerComment: item.printerComment || "",
      isFavorite: Boolean(item.isFavorite),
    });
    setShowCopyModal(true);
  };

  const handleToggle = (item: ReceiptCopyConfig) => {
    updateCopy.mutate(
      { id: item.id, data: { enabled: !item.enabled } },
      {
        onSuccess: () => {
          invalidateCopies();
          toast({ title: !item.enabled ? "تم تفعيل النسخة" : "تم تعطيل النسخة" });
        },
        onError: (err: any) => toast({ variant: "destructive", title: "تعذر تحديث الحالة", description: err?.message }),
      }
    );
  };

  const handleToggleFavorite = async (item: ReceiptCopyConfig, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await fetchWithAuth(`/api/print-config/receipt-copies/${item.id}/favorite`, {
        method: "POST",
      });
      invalidateCopies();
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ", description: err?.message || "تعذر تحديث المفضلة" });
    }
  };

  useEffect(() => {
    if (!showCopyModal || showPrintSetup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F10") {
        e.preventDefault();
        handleSaveCopyModal();
      } else if (e.key === "F8") {
        e.preventDefault();
        setShowCopyModal(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleSaveCopyModal = () => {
    if (!copyForm.label.trim()) {
      toast({ variant: "destructive", title: "يرجى إدخال اسم النسخة / الغرض" });
      return;
    }
    const payload = {
      ...copyForm,
      copyNumber: Math.max(1, Number(copyForm.copyNumber) || 1),
      label: copyForm.label.trim(),
      copies: Math.max(1, Number(copyForm.copies) || 1),
      printerName: copyForm.printerName.trim() || null,
    };

    if (editingCopy) {
      updateCopy.mutate(
        { id: editingCopy.id, data: payload },
        {
          onSuccess: () => {
            invalidateCopies();
            setShowCopyModal(false);
            toast({ title: "تم تعديل نسخة الفاتورة بنجاح" });
          },
          onError: (err: any) => toast({ variant: "destructive", title: "خطأ في التعديل", description: err?.message }),
        }
      );
    } else {
      createCopy.mutate(
        { data: payload },
        {
          onSuccess: (created: any) => {
            invalidateCopies();
            if (created?.id) setSelectedCopyId(created.id);
            setShowCopyModal(false);
            toast({ title: "تمت إضافة نسخة الفاتورة بنجاح" });
          },
          onError: (err: any) => toast({ variant: "destructive", title: "خطأ في الإضافة", description: err?.message }),
        }
      );
    }
  };

  const handleDeleteConfirm = () => {
    if (!confirmDeleteCopy) return;
    deleteCopy.mutate(
      { id: confirmDeleteCopy.id },
      {
        onSuccess: () => {
          if (selectedCopyId === confirmDeleteCopy.id) setSelectedCopyId(null);
          setConfirmDeleteCopy(null);
          invalidateCopies();
          toast({ title: "تم حذف نسخة الفاتورة بنجاح" });
        },
        onError: (err: any) => toast({ variant: "destructive", title: "خطأ في الحذف", description: err?.message }),
      }
    );
  };

  const handleApplyPrintSetup = (result: PrintSetupResult) => {
    setCopyForm((prev) => ({
      ...prev,
      printerName: result.printerName,
      primaryPrinterId: result.primaryPrinterId,
      paperSize: result.paperSize,
      paperSource: result.paperSource,
      orientation: result.orientation,
      printerStatus: result.printerStatus,
      printerType: result.printerType,
      printerWhere: result.printerWhere,
      printerComment: result.printerComment,
    }));
  };

  const handlePrintCopiesReport = () => {
    const htmlRows = visibleCopies
      .map(
        (c) => `
          <tr>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${c.copyNumber ?? ""}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;">${c.label}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;" dir="ltr">${c.printerName || "الطابعة الافتراضية"}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${c.paperSize || "80mm"} / ${c.orientation === "landscape" ? "أفقي" : "عمودي"}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${c.copies ?? 1}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${c.enabled ? "مفعّل" : "معطّل"}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${c.updatedByUserId ?? c.createdByUserId ?? 1}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;" dir="ltr">${formatPrintDateTime(c.updatedAt)}</td>
          </tr>
        `
      )
      .join("");
    const html = `
      <!doctype html>
      <html lang="ar" dir="rtl">
        <head>
          <meta charset="utf-8" />
          <title>تقرير نسخ الفاتورة وإعدادات الطابعات</title>
          <style>
            body { font-family: Tahoma, Arial, sans-serif; padding: 20px; color: #0f172a; }
            h2 { text-align: center; margin-bottom: 12px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th { background: #e2e8f0; border: 1px solid #94a3b8; padding: 8px; }
          </style>
        </head>
        <body>
          <h2>إعدادات نسخ الفاتورة الرئيسية والطابعات</h2>
          <table>
            <thead>
              <tr>
                <th>رقم</th>
                <th>اسم النسخة</th>
                <th>الطابعة</th>
                <th>الورق / الاتجاه</th>
                <th>النسخ</th>
                <th>الحالة</th>
                <th>المستخدم</th>
                <th>التاريخ</th>
              </tr>
            </thead>
            <tbody>${htmlRows}</tbody>
          </table>
        </body>
      </html>
    `;
    if (!printHtmlInHiddenIframe(html)) window.print();
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>عدد نسخ الفاتورة الرئيسية والتوصيل</CardTitle>
          <CardDescription>تحديد عدد النسخ الإجمالي للفاتورة الرئيسية، وعدد النسخ التي تُطبع تلقائياً عند النقر على زر التوصيل في نقطة المبيعات</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-6">
            <div className="space-y-1">
              <label className="text-sm font-medium">عدد نسخ الفاتورة الرئيسية</label>
              <Input
                type="number"
                value={masterCopiesCount}
                onChange={e => onCopiesCountChange(Math.max(1, Number(e.target.value) || 1))}
                className="w-28 text-center text-lg font-bold"
                min={1}
                max={10}
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-emerald-800">عدد نسخ فاتورة التوصيل (عند النقر على التوصيل)</label>
              <Input
                type="number"
                value={deliveryCopiesCount}
                onChange={e => onDeliveryCopiesCountChange(Math.max(1, Number(e.target.value) || 1))}
                className="w-28 text-center text-lg font-bold border-emerald-400 focus-visible:ring-emerald-500"
                min={1}
                max={10}
              />
            </div>
            <Button onClick={onSave} disabled={isSaving} variant="outline" className="gap-2">
              <Save className="w-4 h-4" />
              حفظ
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* ─── تخصيص كل نسخة (بنظام إعداد الطابعات المتكامل) ─── */}
      <div className="border-2 border-slate-300 rounded-lg overflow-hidden bg-white shadow-sm" dir="rtl">
        <div className="bg-gradient-to-l from-sky-100 via-blue-100 to-slate-100 border-b-2 border-slate-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-sky-700 text-white flex items-center justify-center shadow-xs">
              <Copy className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-black text-sky-950 leading-tight">
                تخصيص نسخ الفاتورة الرئيسية وإعداد طابعاتها
              </h3>
              <p className="text-[11px] text-slate-600">
                تحديد الغرض من كل نسخة (عميل، كاشير، محاسبة، أرشيف...) وربطها بطابعة وحجم ورق واتجاه محدد
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={favoritesOnly ? "default" : "outline"}
              size="sm"
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`h-8 text-xs font-bold gap-1.5 ${favoritesOnly ? "bg-amber-500 hover:bg-amber-600 text-white border-amber-600" : "bg-white border-slate-300 text-slate-800"}`}
            >
              <Star className={`w-3.5 h-3.5 ${favoritesOnly ? "fill-white" : "text-amber-500"}`} />
              المفضلة
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetchCopies()}
              className="h-8 text-xs bg-white border-slate-300 gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-slate-200 text-slate-800 border-b-2 border-slate-300">
              <tr>
                <th className="w-10 p-2 border-l border-slate-300 text-center">★</th>
                <th className="p-2 border-l border-slate-300 text-right font-bold min-w-[200px]">النسخة</th>
                <th className="p-2 border-l border-slate-300 text-right font-bold min-w-[200px]">الطابعة</th>
                <th className="p-2 border-l border-slate-300 text-center font-bold w-28">الورق / الاتجاه</th>
                <th className="p-2 border-l border-slate-300 text-center font-bold w-16">النسخ</th>
                <th className="p-2 border-l border-slate-300 text-center font-bold w-24">الحالة</th>
                <th className="p-2 border-l border-slate-300 text-center font-bold w-20">المستخدم</th>
                <th className="p-2 text-center font-bold w-36">التاريخ</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-slate-500">جاري التحميل...</td>
                </tr>
              )}
              {!isLoading && visibleCopies.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-10 text-slate-500">
                    لا توجد نسخ مضافة. اضغط على «إضافة نسخة» لإضافة نسخة جديدة.
                  </td>
                </tr>
              )}
              {visibleCopies.map((copy) => {
                const isSelected = copy.id === selectedCopyId;
                return (
                  <tr
                    key={copy.id}
                    onClick={() => setSelectedCopyId(copy.id)}
                    onDoubleClick={() => openEditCopyModal(copy)}
                    className={`cursor-pointer border-b border-slate-200 transition-colors ${
                      isSelected ? "bg-sky-200/80 text-slate-950 font-semibold" : "hover:bg-slate-50 bg-white"
                    }`}
                  >
                    <td className="p-2 border-l border-slate-200 text-center">
                      <button
                        type="button"
                        onClick={(e) => handleToggleFavorite(copy, e)}
                        className="p-0.5 hover:scale-110 transition-transform"
                        title={copy.isFavorite ? "إزالة من المفضلة" : "إضافة للمفضلة"}
                      >
                        <Star className={`w-3.5 h-3.5 ${copy.isFavorite ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} />
                      </button>
                    </td>
                    <td className="p-2 border-l border-slate-200">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sky-800 bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5 min-w-[28px] text-center">
                          {copy.copyNumber}
                        </span>
                        <span className="font-bold text-slate-900">{copy.label}</span>
                      </div>
                    </td>
                    <td className="p-2 border-l border-slate-200">
                      <div className="font-mono font-bold text-slate-800" dir="ltr">
                        {copy.printerName || "الطابعة الافتراضية"}
                      </div>
                      {copy.printerWhere && copy.printerWhere !== copy.printerName && (
                        <div className="text-[10px] font-mono text-slate-500" dir="ltr">{copy.printerWhere}</div>
                      )}
                    </td>
                    <td className="p-2 border-l border-slate-200 text-center">
                      <span className="font-mono text-[11px]">{copy.paperSize || "80mm"}</span>
                      <span className="text-[10px] text-slate-500 mr-1">
                        ({copy.orientation === "landscape" ? "أفقي" : "عمودي"})
                      </span>
                    </td>
                    <td className="p-2 border-l border-slate-200 text-center font-mono font-bold">{copy.copies ?? 1}</td>
                    <td className="p-2 border-l border-slate-200 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1.5">
                        <Switch checked={Boolean(copy.enabled)} onCheckedChange={() => handleToggle(copy)} />
                      </div>
                    </td>
                    <td className="p-2 border-l border-slate-200 text-center font-mono" title={copy.updatedByName || copy.createdByName || ""}>
                      {copy.updatedByUserId ?? copy.createdByUserId ?? 1}
                    </td>
                    <td className="p-2 text-center font-mono text-[11px] text-slate-700" dir="ltr">
                      {formatPrintDateTime(copy.updatedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="bg-slate-200/80 border-t-2 border-slate-300 p-2.5 flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            onClick={openAddCopyModal}
            className="h-9 px-5 bg-white hover:bg-blue-50 text-slate-900 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4 text-emerald-700" />
            إضافة نسخة
          </Button>
          <Button
            type="button"
            onClick={() => openEditCopyModal()}
            disabled={!selectedCopy}
            className="h-9 px-5 bg-white hover:bg-amber-50 text-slate-900 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs disabled:opacity-50"
          >
            <Pencil className="w-4 h-4 text-amber-700" />
            تعديل
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (!selectedCopy) {
                toast({ variant: "destructive", title: "يرجى تحديد نسخة للحذف" });
                return;
              }
              setConfirmDeleteCopy(selectedCopy);
            }}
            disabled={!selectedCopy}
            className="h-9 px-5 bg-white hover:bg-rose-50 text-rose-700 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            حذف
          </Button>
          <Button
            type="button"
            onClick={handlePrintCopiesReport}
            className="h-9 px-5 bg-white hover:bg-indigo-50 text-indigo-900 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs"
          >
            <Printer className="w-4 h-4" />
            طباعة
          </Button>
          <Button
            type="button"
            onClick={() => setSelectedCopyId(null)}
            className="h-9 px-5 bg-white hover:bg-slate-100 text-slate-800 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs"
          >
            <LogOut className="w-4 h-4" />
            إلغاء التحديد
          </Button>
        </div>
      </div>

      {/* Add / Edit Copy Modal */}
      <Dialog open={showCopyModal} onOpenChange={setShowCopyModal}>
        <DialogContent dir="rtl" className="max-w-xl p-0 overflow-hidden border-2 border-sky-400">
          <DialogHeader className="bg-sky-100 border-b border-sky-300 px-4 py-2.5">
            <DialogTitle className="text-sm font-black text-sky-950 flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-700" />
              {editingCopy ? `تعديل نسخة الفاتورة: ${editingCopy.label}` : "إضافة نسخة فاتورة جديدة"}
            </DialogTitle>
          </DialogHeader>
          <div className="bg-sky-50/70 p-4 space-y-4 text-xs">
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-3 space-y-1">
                <label className="font-bold text-sky-950 block">رقم النسخة *</label>
                <Input
                  type="number"
                  min={1}
                  value={copyForm.copyNumber}
                  onChange={(e) => setCopyForm((p) => ({ ...p, copyNumber: Math.max(1, Number(e.target.value) || 1) }))}
                  className="h-9 bg-white border-sky-300 font-mono font-bold text-center"
                />
              </div>
              <div className="col-span-9 space-y-1">
                <label className="font-bold text-sky-950 block">اسم النسخة / الغرض *</label>
                <Input
                  value={copyForm.label}
                  onChange={(e) => setCopyForm((p) => ({ ...p, label: e.target.value }))}
                  placeholder="مثال: نسخة العميل، نسخة المحاسبة، نسخة الأرشيف..."
                  className="h-9 bg-white border-sky-300 font-bold"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-bold text-sky-950 block">الطابعة المخصصة للنسخة</label>
              <div className="flex gap-2">
                <Input
                  value={copyForm.printerName}
                  onChange={(e) => setCopyForm((p) => ({ ...p, printerName: e.target.value }))}
                  placeholder="اتركه فارغاً لاستخدام الطابعة الافتراضية أو اضغط «إعداد الطابعة»"
                  className="flex-1 h-9 bg-white border-sky-300 font-mono font-bold"
                  dir="ltr"
                />
                <Button
                  type="button"
                  onClick={() => setShowPrintSetup(true)}
                  className="h-9 bg-sky-700 hover:bg-sky-800 text-white font-bold gap-1.5 shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  إعداد الطابعة (Print Setup)
                </Button>
              </div>
              {(copyForm.printerWhere || copyForm.printerType || copyForm.printerName) && (
                <div className="flex flex-wrap gap-2 text-[10px] text-slate-700 bg-white border border-sky-200 rounded px-2.5 py-1.5">
                  <span>الحالة: <strong>{copyForm.printerStatus || "Ready"}</strong></span>
                  <span>| النوع: <strong>{copyForm.printerType || "—"}</strong></span>
                  <span>| المنفذ/IP: <strong className="font-mono" dir="ltr">{copyForm.printerWhere || "—"}</strong></span>
                  <span>| الورق: <strong>{copyForm.paperSize} ({copyForm.orientation === "landscape" ? "أفقي" : "عمودي"})</strong></span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-sky-200 rounded-md px-3 py-2">
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-700">عدد النسخ</label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={copyForm.copies}
                  onChange={(e) => setCopyForm((p) => ({ ...p, copies: Math.max(1, Number(e.target.value) || 1) }))}
                  className="h-8 w-16 bg-white font-mono text-center font-bold"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                <Switch checked={copyForm.enabled} onCheckedChange={(c) => setCopyForm((p) => ({ ...p, enabled: c }))} />
                <span>تفعيل النسخة</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-800">
                <Switch checked={copyForm.isFavorite} onCheckedChange={(c) => setCopyForm((p) => ({ ...p, isFavorite: c }))} />
                <span>المفضلة</span>
              </label>
            </div>
          </div>
          <DialogFooter className="bg-slate-200 border-t border-slate-300 px-4 py-2.5 flex justify-center gap-2">
            <Button
              type="button"
              onClick={handleSaveCopyModal}
              disabled={createCopy.isPending || updateCopy.isPending}
              className="h-9 px-6 bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-1.5"
            >
              <Save className="w-4 h-4" />
              {createCopy.isPending || updateCopy.isPending ? "جاري الحفظ..." : "حفظ - F10"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setShowCopyModal(false)} className="h-9 px-5 bg-white border-slate-400 font-bold">
              إلغاء - F8
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reusable Windows-style Print Setup Dialog */}
      <PrintSetupDialog
        open={showPrintSetup}
        onOpenChange={setShowPrintSetup}
        initialValue={{
          printerName: copyForm.printerName,
          paperSize: copyForm.paperSize,
          paperSource: copyForm.paperSource,
          orientation: copyForm.orientation,
          printerComment: copyForm.printerComment,
        }}
        onApply={handleApplyPrintSetup}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!confirmDeleteCopy} onOpenChange={(o) => !o && setConfirmDeleteCopy(null)}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-rose-700">تأكيد حذف نسخة الفاتورة</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-700">
            هل أنت متأكد من حذف النسخة <strong>«{confirmDeleteCopy?.label}»</strong>؟
          </p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDeleteCopy(null)}>إلغاء</Button>
            <Button type="button" variant="destructive" size="sm" onClick={handleDeleteConfirm}>نعم، حذف</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── إعداد طابعات الأقسام والمجموعات (Print Setup) ─── */}
      <DepartmentPrintersSetup />
    </div>
  );
}

// ─────────────────────────────────────────────
// Departments Tab
// ─────────────────────────────────────────────
function DepartmentsTab() {
  const { data: depts = [], isLoading } = useGetDepartmentPrintConfigs();
  const { data: categories = [] } = useGetCategories();
  const { data: systemPrinters = [] } = useGetPrintersList();
  const updateDept = useUpdateDepartmentPrintConfig();
  const createDept = useCreateDepartmentPrintConfig();
  const deleteDept = useDeleteDepartmentPrintConfig();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [editItem, setEditItem] = useState<DepartmentPrintConfig | null>(null);
  const [editForm, setEditForm] = useState({ categoryId: "", printerName: "", copies: 1, enabled: true, printOrder: 0 });
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ categoryId: "", printerName: "", copies: 1, enabled: true, printOrder: 0 });

  const openEdit = (item: DepartmentPrintConfig) => {
    setEditItem(item);
    setEditForm({
      categoryId: item.categoryId ? String(item.categoryId) : "",
      printerName: item.printerName ?? "",
      copies: item.copies,
      enabled: item.enabled,
      printOrder: item.printOrder,
    });
  };

  const handleEditSave = () => {
    if (!editItem) return;
    updateDept.mutate({
      id: editItem.id,
      data: {
        categoryId: editForm.categoryId ? Number(editForm.categoryId) : null,
        printerName: editForm.printerName || null,
        copies: editForm.copies,
        enabled: editForm.enabled,
        printOrder: editForm.printOrder,
      }
    }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetDepartmentPrintConfigsQueryKey() });
        setEditItem(null);
        toast({ title: "تم التعديل" });
      },
    });
  };

  const handleAdd = () => {
    createDept.mutate({
      data: {
        categoryId: addForm.categoryId ? Number(addForm.categoryId) : null,
        printerName: addForm.printerName || null,
        copies: addForm.copies,
        enabled: addForm.enabled,
        printOrder: addForm.printOrder,
      }
    }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetDepartmentPrintConfigsQueryKey() });
        setShowAdd(false);
        setAddForm({ categoryId: "", printerName: "", copies: 1, enabled: true, printOrder: 0 });
        toast({ title: "تمت الإضافة" });
      },
    });
  };

  const handleToggle = (item: DepartmentPrintConfig) => {
    updateDept.mutate({
      id: item.id,
      data: {
        categoryId: item.categoryId ?? null,
        printerName: item.printerName ?? null,
        copies: item.copies,
        enabled: !item.enabled,
        printOrder: item.printOrder,
      }
    }, {
      onSuccess: () => qc.invalidateQueries({ queryKey: getGetDepartmentPrintConfigsQueryKey() }),
    });
  };

  const handleDelete = (id: number) => {
    deleteDept.mutate({ id }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetDepartmentPrintConfigsQueryKey() });
        toast({ title: "تم الحذف" });
      },
    });
  };

  const DeptForm = ({ form, onChange }: { form: typeof addForm, onChange: (f: typeof addForm) => void }) => (
    <div className="space-y-3">
      <div className="space-y-1">
        <label className="text-sm font-medium">القسم (التصنيف)</label>
        <Select value={form.categoryId} onValueChange={v => onChange({ ...form, categoryId: v })}>
          <SelectTrigger>
            <SelectValue placeholder="اختر قسماً" />
          </SelectTrigger>
          <SelectContent>
            {categories.map(c => (
              <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">الطابعة</label>
        {systemPrinters.length > 0 ? (
          <Select value={form.printerName || "__none__"} onValueChange={v => onChange({ ...form, printerName: v === "__none__" ? "" : v })}>
            <SelectTrigger dir="ltr">
              <SelectValue placeholder="اختر طابعة" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">بدون طابعة</SelectItem>
              {systemPrinters.map((p: string) => (
                <SelectItem key={p} value={p}>{p}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="space-y-1">
            <Input value={form.printerName} onChange={e => onChange({ ...form, printerName: e.target.value })} placeholder="اسم الطابعة أو عنوان IP (مثال: 192.168.1.100)" dir="ltr" />
            <p className="text-xs text-muted-foreground">لم يتم اكتشاف طابعات. أدخل اسم الطابعة يدوياً أو عنوان IP الشبكي</p>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">عدد النسخ</label>
          <Input type="number" value={form.copies} onChange={e => onChange({ ...form, copies: Number(e.target.value) })} min={1} max={10} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">ترتيب الطباعة</label>
          <Input type="number" value={form.printOrder} onChange={e => onChange({ ...form, printOrder: Number(e.target.value) })} min={0} />
        </div>
      </div>
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium">تفعيل الطباعة</label>
        <Switch checked={form.enabled} onCheckedChange={v => onChange({ ...form, enabled: v })} />
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>فواتير الأقسام</CardTitle>
            <CardDescription>
              بعد طباعة الفاتورة الرئيسية، يُرسل النظام تلقائياً فاتورة مستقلة لكل قسم تحتوي فقط على الأصناف الخاصة به
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setShowAdd(true)} className="gap-2 shrink-0">
            <Plus className="w-4 h-4" />
            إضافة قسم
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">جاري التحميل...</div>
          ) : (
            <div className="space-y-2">
              {depts.map(dept => (
                <div key={dept.id} className={`flex items-center gap-3 p-3 rounded-lg border bg-card transition-opacity ${!dept.enabled ? "opacity-50" : ""}`}>
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary shrink-0">
                    {dept.printOrder}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{dept.categoryName ?? "قسم غير محدد"}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-muted-foreground">
                        {dept.printerName ? `🖨️ ${dept.printerName}` : "بدون طابعة محددة"}
                      </span>
                      <span className="text-xs text-muted-foreground">•</span>
                      <span className="text-xs text-muted-foreground">{dept.copies} نسخة</span>
                    </div>
                  </div>
                  <Badge variant={dept.enabled ? "default" : "secondary"}>
                    {dept.enabled ? "مفعّل" : "معطّل"}
                  </Badge>
                  <Switch checked={dept.enabled} onCheckedChange={() => handleToggle(dept)} />
                  <Button variant="ghost" size="sm" onClick={() => openEdit(dept)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => handleDelete(dept.id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
              {depts.length === 0 && (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  لا توجد أقسام مضافة. أضف قسماً لتفعيل طباعة فواتير الأقسام.
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog open={!!editItem} onOpenChange={o => !o && setEditItem(null)}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader><DialogTitle>تعديل إعدادات القسم</DialogTitle></DialogHeader>
          <DeptForm form={editForm} onChange={setEditForm} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditItem(null)}>إلغاء</Button>
            <Button onClick={handleEditSave} disabled={updateDept.isPending}>حفظ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Dialog */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader><DialogTitle>إضافة قسم جديد</DialogTitle></DialogHeader>
          <DeptForm form={addForm} onChange={setAddForm} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAdd(false)}>إلغاء</Button>
            <Button onClick={handleAdd} disabled={createDept.isPending}>إضافة</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─────────────────────────────────────────────
// Smooth numeric/decimal input supporting 0 & negative margins + +/- steppers
// ─────────────────────────────────────────────
function DecimalMarginInput({
  value,
  onCommit,
  min,
  max,
  step,
  unit,
}: {
  value: number;
  onCommit: (val: number) => void;
  min: number;
  max: number;
  step: number;
  unit: string;
}) {
  const [draft, setDraft] = useState<string>(String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(String(value));
    }
  }, [value, isFocused]);

  const clampVal = (n: number) => {
    const rounded = Math.round(n * 100) / 100;
    return Math.max(min, Math.min(max, rounded));
  };

  const handleNudge = (delta: number) => {
    const base = Number.isFinite(Number(draft)) ? Number(draft) : value;
    const next = clampVal(base + delta);
    setDraft(String(next));
    onCommit(next);
  };

  return (
    <div className="flex items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-8 p-0 font-bold"
        onClick={() => handleNudge(-step)}
        title={`إنقاص ${step}`}
      >
        −
      </Button>
      <Input
        type="text"
        inputMode="decimal"
        dir="ltr"
        value={draft}
        onFocus={() => setIsFocused(true)}
        onChange={e => {
          const raw = e.target.value.replace(/٫/g, ".");
          if (!/^-?\d*\.?\d*$/.test(raw)) return;
          setDraft(raw);
          if (raw === "" || raw === "-" || raw === "." || raw === "-.") return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onCommit(clampVal(parsed));
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          const parsed = Number(draft);
          if (draft.trim() === "" || draft === "-" || draft === "." || draft === "-." || !Number.isFinite(parsed)) {
            const safeFallback = clampVal(draft.trim() === "" ? 0 : value);
            setDraft(String(safeFallback));
            onCommit(safeFallback);
          } else {
            const clamped = clampVal(parsed);
            setDraft(String(clamped));
            onCommit(clamped);
          }
        }}
        className="w-20 h-8 text-center font-mono font-bold"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-8 p-0 font-bold"
        onClick={() => handleNudge(step)}
        title={`زيادة ${step}`}
      >
        +
      </Button>
      <span className="text-xs text-muted-foreground w-8 font-medium">{unit}</span>
    </div>
  );
}

// ─────────────────────────────────────────────
// Printer Layout Settings Tab
// ─────────────────────────────────────────────
function PrinterLayoutTab() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: saved } = useGetPrinterSettings();
  const { data: generalSettings } = useGetSettings();
  const updateMutation = useUpdatePrinterSettings();

  const defaults: PrinterSettingsInput & { mainPrinterName?: string | null } = {
    paperWidth: 80, leftMargin: 1, rightMargin: 1,
    topMargin: 1, bottomMargin: 1, fontSize: 11,
    lineSpacing: 2, charactersPerLine: 48, mainPrinterName: null,
  };

  const [form, setForm] = useState<PrinterSettingsInput & { mainPrinterName?: string | null }>(() => {
    try {
      const cached = localStorage.getItem("pos_printer_settings_v1");
      if (cached) {
        return { ...defaults, ...JSON.parse(cached) };
      }
    } catch {}
    return defaults;
  });

  const [previewSlipType, setPreviewSlipType] = useState<"customer" | "dept">("customer");
  const [previewZoom, setPreviewZoom] = useState<number>(1);

  useEffect(() => {
    if (saved) {
      const merged = {
        ...defaults,
        ...(saved as any),
      };
      setForm(merged);
      syncThermalPrinterSettingsCache(merged);
    }
  }, [saved]);

  const set = (k: any, v: number | string | null) =>
    setForm(f => {
      const next = { ...f, [k]: v };
      syncThermalPrinterSettingsCache(next);
      return next;
    });

  const applyPreset = (type: "80mm_72_1" | "58mm_compact") => {
    let next: any;
    if (type === "80mm_72_1") {
      next = {
        ...form,
        paperWidth: 80,
        leftMargin: 1,
        rightMargin: 1,
        topMargin: 1,
        bottomMargin: 1,
        fontSize: 11,
        lineSpacing: 2,
        charactersPerLine: 48,
      };
      setForm(next);
      syncThermalPrinterSettingsCache(next);
      toast({ title: "تم تطبيق وحفظ ضبط رول حراري مستمر 80mm (هوامش 1mm لكل الاتجاهات) بنجاح" });
    } else {
      next = {
        ...form,
        paperWidth: 58,
        leftMargin: 1,
        rightMargin: 1,
        topMargin: 1,
        bottomMargin: 1,
        fontSize: 9.5,
        lineSpacing: 1.5,
        charactersPerLine: 32,
      };
      setForm(next);
      syncThermalPrinterSettingsCache(next);
      toast({ title: "تم تطبيق وحفظ معايرة طابعات 58mm الصغيرة (هوامش 1mm لكل الاتجاهات) بنجاح" });
    }
    updateMutation.mutate({ data: next }, {
      onSuccess: (updatedData) => {
        if (updatedData) {
          syncThermalPrinterSettingsCache(updatedData);
        }
        qc.invalidateQueries({ queryKey: getGetPrinterSettingsQueryKey() });
      },
    });
  };

  const handleSave = () => {
    syncThermalPrinterSettingsCache(form);
    updateMutation.mutate({ data: form }, {
      onSuccess: (updatedData) => {
        if (updatedData) {
          syncThermalPrinterSettingsCache(updatedData);
        }
        qc.invalidateQueries({ queryKey: getGetPrinterSettingsQueryKey() });
        toast({ title: "تم حفظ وتثبيت إعدادات الطابعة والهوامش بنجاح" });
      },
      onError: () => toast({ variant: "destructive", title: "فشل حفظ الإعدادات" }),
    });
  };

  useEffect(() => {
    const onGlobalSave = () => {
      syncThermalPrinterSettingsCache(form);
      updateMutation.mutate({ data: form }, {
        onSuccess: (updatedData) => {
          if (updatedData) syncThermalPrinterSettingsCache(updatedData);
          qc.invalidateQueries({ queryKey: getGetPrinterSettingsQueryKey() });
        },
      });
    };
    window.addEventListener("pos:save-printer-settings", onGlobalSave);
    return () => window.removeEventListener("pos:save-printer-settings", onGlobalSave);
  }, [form, qc, updateMutation]);

  const cfg = getThermalPrinterConfig(form);
  const pw = cfg.paperWidth;
  const ew = cfg.effectivePaperWidth;
  const lm = cfg.leftMargin;
  const rm = cfg.rightMargin;
  const tm = cfg.topMargin;
  const bm = cfg.bottomMargin;
  const fs = cfg.fontSize;
  const ls = cfg.lineSpacing;
  const printableAreaCalc = cfg.printableWidth;

  const sampleOrder: any = {
    id: 1,
    invoiceNumber: "1",
    dailyOrderNumber: 6,
    orderType: "takeout",
    tableNumber: null,
    createdAt: new Date().toISOString(),
    subtotal: 44,
    discount: 0,
    tax: 0,
    total: 44,
    currency: (generalSettings as any)?.currency || "ريال",
    status: "completed",
    paymentMethod: "cash",
    note: "اختبار معايرة الهوامش والأطراف",
    items: [
      { id: 1, productName: "سكر أبيض ناعم (كيس 10 كجم)", quantity: 1, unitPrice: 44, total: 44 },
      { id: 2, productName: "شاي عدني بالحليب سبيشل", quantity: 2, unitPrice: 150, total: 300 },
    ],
  };
  const sampleDept = {
    id: 1,
    categoryId: 1,
    categoryName: "المواد الغذائية والتموينية",
    copies: 1,
    enabled: true,
    printOrder: 1,
  };
  const liveMergedSettings = {
    ...((generalSettings as any) || {}),
    paperWidth: pw,
    leftMargin: lm,
    rightMargin: rm,
    topMargin: tm,
    bottomMargin: bm,
    fontSize: fs,
    lineSpacing: ls,
  };

  const handleTestPrint = async () => {
    const receiptArea = document.getElementById("printer-layout-live-paper");
    const bodyContent = receiptArea ? receiptArea.innerHTML : "";

    const fullHtml = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8" />
  <title>اختبار معايرة الطابعة الحرارية (${pw}mm / ${ew}mm)</title>
  <style>
    @page { size: ${ew}mm auto; margin: 0mm !important; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body {
      width: ${ew}mm !important;
      max-width: ${ew}mm !important;
      margin: 0 auto !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      overflow: visible !important;
      font-family: 'Tajawal', Arial, sans-serif;
    }
    .test-paper-frame {
      width: ${ew}mm;
      margin: 0 auto;
      padding: 0;
      display: flow-root;
      overflow: visible;
    }
    .test-receipt-slip {
      font-family: 'Tajawal', Arial, sans-serif !important;
      font-size: ${fs}px !important;
      line-height: ${1 + ls / 10} !important;
      padding-top: ${tm > 0 ? tm : 0}mm !important;
      padding-bottom: ${bm > 0 ? bm : 0}mm !important;
      padding-left: 0mm !important;
      padding-right: 0mm !important;
      margin-top: ${tm < 0 ? tm : 0}mm !important;
      margin-bottom: ${bm < 0 ? bm : 0}mm !important;
      margin-left: ${lm}mm !important;
      margin-right: ${rm}mm !important;
      box-sizing: border-box !important;
      width: auto !important;
      max-width: none !important;
      color: #000 !important;
      direction: rtl !important;
      text-align: right !important;
    }
    .test-receipt-slip table { width: 100% !important; border-collapse: collapse !important; }
    .test-receipt-slip th, .test-receipt-slip td { border: 1px solid #000 !important; }
  </style>
</head>
<body>
  <div class="test-paper-frame">
    <div class="test-receipt-slip" dir="rtl">
      <div style="text-align: center; border-bottom: 2px dashed #000; padding-bottom: 4px; margin-bottom: 4px;">
        <h3 style="font-size: 14px; font-weight: 900; margin: 0;">اختبار معايرة الطابعة الحرارية</h3>
        <p style="font-size: 10px; margin: 2px 0;">الرول: ${pw}mm | رأس الطباعة: ${ew}mm | الصافي: ${printableAreaCalc}mm</p>
      </div>
      <div style="font-size: 10px; margin: 4px 0; border: 1.5px solid #000; padding: 4px;">
        <div><strong>الهامش الأيسر:</strong> ${lm}mm | <strong>الأيمن:</strong> ${rm}mm</div>
        <div><strong>العلوي:</strong> ${tm}mm | <strong>السفلي:</strong> ${bm}mm</div>
        <div><strong>الخط:</strong> ${fs}px | <strong>التباعد:</strong> ${ls}</div>
      </div>
      <table style="width: 100%; border-collapse: collapse; margin: 4px 0; font-size: 10px;">
        <thead>
          <tr>
            <th style="text-align: right; padding: 2px;">الصنف</th>
            <th style="text-align: center; padding: 2px;">الكمية</th>
            <th style="text-align: left; padding: 2px;">السعر</th>
          </tr>
        </thead>
        <tbody>
          <tr><td style="padding: 2px;">صنف اختباري تجريبي 1</td><td style="text-align: center; padding: 2px;">2</td><td style="text-align: left; padding: 2px;">50.00</td></tr>
          <tr><td style="padding: 2px;">صنف اختباري تجريبي 2</td><td style="text-align: center; padding: 2px;">1</td><td style="text-align: left; padding: 2px;">120.00</td></tr>
        </tbody>
      </table>
      <div style="border-top: 1.5px dashed #000; padding-top: 4px; display: flex; justify-content: space-between; font-weight: 900; font-size: 12px;">
        <span>الإجمالي:</span>
        <span>170.00 ريال</span>
      </div>
      <div style="text-align: center; margin-top: 6px; font-size: 9px; border-top: 1px solid #000; padding-top: 2px;">
        الحدود الخارجية تحاذي الحافة الفعلية للطباعة
      </div>
    </div>
  </div>
</body>
</html>`;

    const electron = (window as any).electronAPI;
    const autoSilentEnabled = (generalSettings as any)?.autoSilentPrint !== false;
    if (electron && typeof electron.printHtml === "function") {
      try {
        const res = await electron.printHtml({
          html: fullHtml,
          title: "اختبار معايرة الطابعة الحرارية",
          silent: autoSilentEnabled,
          printerName: form.mainPrinterName || "",
          deviceName: form.mainPrinterName || "",
          paperWidthMm: ew,
        });
        if (res?.success) {
          toast({ title: "تم إرسال صفحة الاختبار بالمقاسات الفعلية بنجاح" });
          return;
        }
      } catch {}
    }

    if (autoSilentEnabled) {
      const srvRes = await tryBackendSilentHtmlPrint({
        jobs: [{
          printerName: form.mainPrinterName || "",
          html: fullHtml,
          title: "اختبار معايرة الطابعة الحرارية",
          copies: 1,
        }],
        paperWidth: ew,
      });
      if (srvRes.ok) {
        toast({ title: "تم إرسال صفحة الاختبار صامتاً عبر الخادم بنجاح" });
        return;
      }
      if (electron || srvRes.reason === "no_local_printer") {
        toast({
          variant: "destructive",
          title: "تعذر الطباعة الصامتة",
          description: srvRes.message || "تحقق من توصيل الطابعة بالنظام أو شغّل النظام محلياً.",
        });
        return;
      }
    }

    // Browser iframe fallback (guaranteed clean CSS isolation & 0 double margins)
    let iframe = document.getElementById("__printer-test-iframe__") as HTMLIFrameElement;
    if (iframe) iframe.remove();
    iframe = document.createElement("iframe");
    iframe.id = "__printer-test-iframe__";
    iframe.style.position = "fixed";
    iframe.style.top = "0";
    iframe.style.left = "0";
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    iframe.style.zIndex = "-99999";
    iframe.style.border = "none";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (doc) {
      doc.open();
      doc.write(fullHtml);
      doc.close();
      setTimeout(() => {
        const win = iframe.contentWindow;
        if (!win) return;
        win.requestAnimationFrame(() => {
          win.requestAnimationFrame(() => {
            win.focus();
            win.print();
          });
        });
      }, 60);
    }
    void bodyContent;
  };

  const numField = (label: string, key: keyof PrinterSettingsInput, unit = "mm", min = 0, max = 99, step = 0.5, helper?: string) => (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between py-3 border-b last:border-0 gap-2">
      <div>
        <span className="text-sm font-bold text-slate-800 dark:text-slate-200">{label}</span>
        {helper && <p className="text-[11px] text-muted-foreground">{helper}</p>}
      </div>
      <DecimalMarginInput
        value={form[key] !== undefined && form[key] !== null ? Number(form[key]) : 1}
        onCommit={(val) => set(key, val)}
        min={min}
        max={max}
        step={step}
        unit={unit}
      />
    </div>
  );

  // Build millimeter ruler marks every 10mm across paper width
  const rulerTicks: number[] = [];
  for (let m = 0; m <= pw; m += 10) rulerTicks.push(m);

  return (
    <div className="space-y-4">
      {/* ── Guidance Banner ── */}
      <Card className="border-blue-500/30 bg-blue-50/30 dark:bg-blue-950/20 shadow-xs">
        <CardContent className="p-4 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-slate-100 font-bold block text-sm">
              معايرة دقيقة بالمليمتر الفعلي لطابعات الفواتير الحرارية {pw}mm
            </strong>
            <p>
              تعرض المعاينة بالأسفل ورقة الطابعة الحرارية بالمقاس الحقيقي <strong>({pw}mm)</strong> مع إظهار حدود الهوامش الفعلية
              (يسار <strong>{lm}mm</strong>، يمين <strong>{rm}mm</strong>، علوي <strong>{tm}mm</strong>، سفلي <strong>{bm}mm</strong>)
              والمساحة القابلة للطباعة الفعلية = <strong>{printableAreaCalc}mm</strong>. أي تغيير هنا يظهر لحظياً ويُطبّق فعلياً في فواتير نقطة البيع والتقارير الحرارية.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* ── Live True-Scale Thermal Receipt Preview ── */}
      <Card className="border-emerald-500/30 bg-emerald-50/10 dark:bg-emerald-950/10">
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Eye className="w-5 h-5 text-emerald-600" />
              معاينة حية حقيقية لشكل وحدود الفاتورة الحرارية ({pw}mm)
            </CardTitle>
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                type="button"
                size="sm"
                variant={previewSlipType === "customer" ? "default" : "outline"}
                className="h-7 text-xs font-bold"
                onClick={() => setPreviewSlipType("customer")}
              >
                فاتورة الطلب
              </Button>
              <Button
                type="button"
                size="sm"
                variant={previewSlipType === "dept" ? "default" : "outline"}
                className="h-7 text-xs font-bold"
                onClick={() => setPreviewSlipType("dept")}
              >
                فاتورة القسم
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs font-mono font-bold"
                onClick={() => setPreviewZoom(z => z === 1 ? 1.25 : 1)}
              >
                {previewZoom === 1 ? "🔍 1:1 فعلي" : "🔍 125%"}
              </Button>
              <Badge className="bg-emerald-600 text-white font-bold">
                فعلي: {printableAreaCalc}mm من {pw}mm
              </Badge>
            </div>
          </div>
          <CardDescription className="flex flex-wrap gap-x-4 gap-y-1 text-xs pt-1">
            <span>الورق: <strong>{pw}mm</strong></span>
            <span>يسار: <strong dir="ltr">{lm}mm</strong></span>
            <span>يمين: <strong dir="ltr">{rm}mm</strong></span>
            <span>علوي: <strong dir="ltr">{tm}mm</strong></span>
            <span>سفلي: <strong dir="ltr">{bm}mm</strong></span>
            <span>الخط: <strong>{fs}px</strong></span>
            <span>التباعد: <strong>{ls}</strong></span>
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col items-center bg-slate-900 dark:bg-slate-950 p-6 rounded-b-xl overflow-x-auto gap-3">
          {/* Live Warnings if negative or tight */}
          {(lm < 0 || rm < 0 || tm < 0 || bm < 0) && (
            <div className="text-[11px] bg-amber-500/20 text-amber-200 border border-amber-400/40 px-3 py-1 rounded-md font-bold">
              إزاحة سالبة مفعّلة: الحافة الحمراء توضح مقدار السحب خارج حدود الرأس الافتراضية ({lm < 0 ? `يسار ${lm}mm ` : ""}{rm < 0 ? `يمين ${rm}mm ` : ""}{tm < 0 ? `علوي ${tm}mm ` : ""}{bm < 0 ? `سفلي ${bm}mm` : ""})
            </div>
          )}

          {/* Millimeter Ruler + Physical Paper Sheet */}
          <div
            style={{
              transform: `scale(${previewZoom})`,
              transformOrigin: "top center",
              marginBottom: previewZoom > 1 ? "40px" : "0px",
              transition: "transform 150ms ease",
            }}
          >
            {/* Top Millimeter Ruler (LTR physical 0 -> pw mm) */}
            <div
              dir="ltr"
              className="mx-auto mb-1 bg-slate-800 border border-slate-600 text-[9px] text-slate-300 font-mono relative select-none"
              style={{ width: `${pw}mm`, height: "16px", boxSizing: "border-box" }}
            >
              {rulerTicks.map(tick => (
                <div
                  key={tick}
                  style={{
                    position: "absolute",
                    left: `${(tick / pw) * 100}%`,
                    top: 0,
                    bottom: 0,
                    borderLeft: "1px solid #94a3b8",
                    paddingLeft: "2px",
                    lineHeight: "15px",
                  }}
                >
                  {tick < pw ? tick : ""}
                </div>
              ))}
              <span style={{ position: "absolute", right: "2px", top: 0, lineHeight: "15px" }}>{pw}mm</span>
            </div>

            {/* Physical Paper Roll Surface (exact pw mm width) */}
            <div
              id="printer-layout-live-paper"
              className="bg-white text-black shadow-2xl relative mx-auto"
              style={{
                width: `${pw}mm`,
                boxSizing: "border-box",
                display: "flow-root",
                overflow: "visible",
                outline: "2px solid #38bdf8",
              }}
            >
              {/* Visual Margin Overlay Bands */}
              {lm > 0 && (
                <div
                  title={`الهامش الأيسر: ${lm}mm`}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: `${lm}mm`,
                    background: "rgba(59, 130, 246, 0.14)",
                    borderRight: "1px dashed #2563eb",
                    pointerEvents: "none",
                    zIndex: 20,
                  }}
                />
              )}
              {lm < 0 && (
                <div
                  title={`سحب أيسر سالب: ${lm}mm`}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: `${lm}mm`,
                    width: `${Math.abs(lm)}mm`,
                    background: "rgba(239, 68, 68, 0.14)",
                    borderLeft: "1px dashed #ef4444",
                    pointerEvents: "none",
                    zIndex: 20,
                  }}
                />
              )}
              {rm > 0 && (
                <div
                  title={`الهامش الأيمن: ${rm}mm`}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    right: 0,
                    width: `${rm}mm`,
                    background: "rgba(59, 130, 246, 0.14)",
                    borderLeft: "1px dashed #2563eb",
                    pointerEvents: "none",
                    zIndex: 20,
                  }}
                />
              )}
              {rm < 0 && (
                <div
                  title={`سحب أيمن سالب: ${rm}mm`}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    right: `${rm}mm`,
                    width: `${Math.abs(rm)}mm`,
                    background: "rgba(239, 68, 68, 0.14)",
                    borderRight: "1px dashed #ef4444",
                    pointerEvents: "none",
                    zIndex: 20,
                  }}
                />
              )}
              {tm > 0 && (
                <div
                  title={`الهامش العلوي: ${tm}mm`}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    height: `${tm}mm`,
                    background: "rgba(245, 158, 11, 0.16)",
                    borderBottom: "1px dashed #d97706",
                    pointerEvents: "none",
                    zIndex: 20,
                  }}
                />
              )}
              {bm > 0 && (
                <div
                  title={`الهامش السفلي: ${bm}mm`}
                  style={{
                    position: "absolute",
                    bottom: 0,
                    left: 0,
                    right: 0,
                    height: `${bm}mm`,
                    background: "rgba(245, 158, 11, 0.16)",
                    borderTop: "1px dashed #d97706",
                    pointerEvents: "none",
                    zIndex: 20,
                  }}
                />
              )}

              {/* Actual Receipt Component Rendered with Live Settings */}
              {previewSlipType === "customer" ? (
                <MasterReceiptSlip
                  order={sampleOrder}
                  settings={liveMergedSettings}
                  cashierName="مدير النظام"
                  copyLabel="معاينة حية للطباعة"
                />
              ) : (
                <DeptReceiptSlip
                  order={sampleOrder}
                  dept={sampleDept}
                  items={sampleOrder.items}
                  settings={liveMergedSettings}
                  cashierName="كاشير نقطة البيع"
                />
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 text-[10px] text-slate-300 flex-wrap justify-center pt-1">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-xs border border-sky-400 bg-white" />
              حد الورق الكلي ({pw}mm)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-xs border border-dashed border-blue-400 bg-blue-500/30" />
              هامش جانبي (يسار {lm}mm / يمين {rm}mm)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-xs border border-dashed border-amber-400 bg-amber-500/30" />
              هامش رأسي (علوي {tm}mm / سفلي {bm}mm)
            </span>
          </div>
        </CardContent>
      </Card>

      {/* ── Presets Selector ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">القوالب الجاهزة والمعايرة الموصى بها</CardTitle>
          <CardDescription>اختر الإعداد الموصى به لنوع طابعتك أو عدّل الهوامش يدوياً بالأسفل</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant={(form.paperWidth === 80 && form.leftMargin === 1 && form.rightMargin === 1) ? "default" : "outline"}
            className="gap-2 text-xs font-bold"
            onClick={() => applyPreset("80mm_72_1")}
          >
            <Printer className="w-4 h-4" />
            🌟 رول حراري 80mm القياسي (هوامش 1mm لكل الاتجاهات)
          </Button>
          <Button
            type="button"
            variant={(form.paperWidth === 58) ? "default" : "outline"}
            className="gap-2 text-xs font-bold"
            onClick={() => applyPreset("58mm_compact")}
          >
            <Printer className="w-4 h-4" />
            طابعات 58mm الصغيرة (هوامش 1mm لكل الاتجاهات)
          </Button>
        </CardContent>
      </Card>

      {/* ── Paper Type ── */}
      <Card>
        <CardHeader>
          <CardTitle>نوع وحجم ورق الطابعة</CardTitle>
          <CardDescription>حجم ورق الطابعة الحرارية المعتمد في النظام</CardDescription>
        </CardHeader>
        <CardContent className="flex gap-6 flex-wrap">
          {[80, 58].map(w => (
            <label key={w} className="flex items-center gap-2 cursor-pointer p-2.5 rounded-lg border hover:bg-slate-50 transition-colors">
              <input
                type="radio"
                name="paperWidth"
                value={w}
                checked={(form.paperWidth ?? 80) === w}
                onChange={() => set("paperWidth", w)}
                className="w-4 h-4 accent-primary"
              />
              <span className="text-sm font-bold">
                {w === 80 ? "رول حراري 80mm (القياسي المعتمد - مستمر)" : "58mm (رول حراري صغير)"}
              </span>
            </label>
          ))}
        </CardContent>
      </Card>

      {/* ── Margins ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle>هوامش رأس الطباعة</CardTitle>
            <Badge className="bg-emerald-600 text-white font-bold">
              الهامش الأيسر الحالي: {lm}mm
            </Badge>
          </div>
          <CardDescription>
            المساحة القابلة للطباعة الفعلية = {pw}mm − {lm}mm (يسار) − {rm}mm (يمين) ={" "}
            <strong className="text-slate-900 font-black">{printableAreaCalc}mm</strong>
            {" "}• متلائم مع مقاس الورق <strong>80(72.1) × 297 mm</strong>
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 px-6">
          {numField("الهامش الأيسر (Left Margin)", "leftMargin", "mm", -50, 50, 0.5, "تحديد الهامش الأيسر (يمكن إدخال صفر أو قيم سالبة لمنع المسافات الزائدة)")}
          {numField("الهامش الأيمن (Right Margin)", "rightMargin", "mm", -50, 50, 0.5, "تحديد الهامش الأيمن (يمكن إدخال صفر أو قيم سالبة لمنع المسافات الزائدة)")}
          {numField("الهامش العلوي (Top Margin)", "topMargin", "mm", -50, 50, 0.5, "المسافة قبل بداية طباعة الترويسة والشعار (يمكن إدخال صفر أو قيم سالبة لتسريع وشحن الترويسة برأس الورق مباشرة)")}
          {numField("الهامش السفلي (Bottom Margin)", "bottomMargin", "mm", -50, 50, 0.5, "المسافة بعد نهاية الفاتورة (يمكن إدخال صفر أو قيم سالبة لتوفير واقتصاد استخدام الورق)")}
        </CardContent>
      </Card>

      {/* ── Typography ── */}
      <Card>
        <CardHeader><CardTitle>الخط والسطر والتباعد</CardTitle></CardHeader>
        <CardContent className="p-0 px-6">
          {numField("حجم الخط (Font Size)", "fontSize", "px", 8, 20, 1, "الحجم المثالي 11px للقراءة الواضحة")}
          {numField("مسافة السطر (Line Spacing)", "lineSpacing", "px", 0.5, 10, 0.5, "المسافة بين أسطر النصوص والأصناف")}
          {numField("عدد الأحرف بالسطر (ESC/POS Mode)", "charactersPerLine", "حرف", 20, 80, 1, "مخصص للطباعة المباشرة الصامتة بدون متصفح")}
        </CardContent>
      </Card>

      {/* ── Main Printer Direct Network / Silent ── */}
      <Card>
        <CardHeader>
          <CardTitle>طابعة الفاتورة الرئيسية المباشرة</CardTitle>
          <CardDescription>
            عند إدخال اسم الطابعة أو عنوان IP الخاص بها، سيقوم النظام بالطباعة المباشرة عليها تلقائياً.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <label className="text-sm font-medium">اسم الطابعة أو عنوان IP (اختياري)</label>
            <Input
              value={(form as any).mainPrinterName ?? ""}
              onChange={e => set("mainPrinterName", e.target.value || null)}
              placeholder="مثال: 192.168.1.100 أو Xprinter XP-80C"
              dir="ltr"
            />
            <p className="text-xs text-muted-foreground">
              اتركه فارغاً لاستخدام الطابعة الافتراضية بالنظام مع كامل التنسيقات والشعار.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-3 flex-wrap pt-2">
        <Button onClick={handleSave} disabled={updateMutation.isPending} className="gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold">
          <Save className="w-4 h-4" />
          حفظ وتطبيق إعدادات الطابعة
        </Button>
        <Button variant="outline" onClick={handleTestPrint} className="gap-2 font-bold border-slate-300">
          <Printer className="w-4 h-4" />
          طباعة تجريبية بالهوامش الحالية ({lm}mm / {printableAreaCalc}mm)
        </Button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Business Day & Rollover Tab Component
// ─────────────────────────────────────────────
function BusinessDaySettingsTab({
  form,
  setField,
  handleSave,
  isSaving,
}: {
  form: any;
  setField: (field: string, val: any) => void;
  handleSave: () => void;
  isSaving: boolean;
}) {
  const { toast } = useToast();
  const [simulatedTime, setSimulatedTime] = useState("01:30");
  const [testResult, setTestResult] = useState<any>(null);
  const [isTestingServer, setIsTestingServer] = useState(false);

  const { data: serverStatus } = useQuery<any>({
    queryKey: ["business-day-status"],
    queryFn: () => fetchWithAuth("/api/business-day-settings").then(r => r.json()).catch(() => null),
    refetchInterval: 15000,
  });

  const enabled = form.businessDayCutoffEnabled !== false;
  const cutoffTime = form.businessDayCutoffTime || "03:00";

  // Calculate live current status
  const now = new Date();
  const currentHour = now.getHours();
  const currentMin = now.getMinutes();
  const [cutoffH, cutoffM] = cutoffTime.split(":").map((v: string) => parseInt(v, 10) || 0);
  const currentTotalMin = currentHour * 60 + currentMin;
  const cutoffTotalMin = cutoffH * 60 + cutoffM;
  const isPastMidnight = enabled && currentTotalMin < cutoffTotalMin;

  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const calendarDate = `${y}-${m}-${d}`;

  const targetDateObj = new Date(now);
  if (isPastMidnight) {
    targetDateObj.setDate(targetDateObj.getDate() - 1);
  }
  const busY = targetDateObj.getFullYear();
  const busM = String(targetDateObj.getMonth() + 1).padStart(2, "0");
  const busD = String(targetDateObj.getDate()).padStart(2, "0");
  const currentBusinessDate = `${busY}-${busM}-${busD}`;

  // Calculate simulated test result
  const [simH, simM] = simulatedTime.split(":").map(v => parseInt(v, 10) || 0);
  const simTotalMin = simH * 60 + simM;
  const simIsPastMidnight = enabled && simTotalMin < cutoffTotalMin;
  const simTargetObj = new Date(now);
  if (simIsPastMidnight) {
    simTargetObj.setDate(simTargetObj.getDate() - 1);
  }
  const simBusDate = `${simTargetObj.getFullYear()}-${String(simTargetObj.getMonth() + 1).padStart(2, "0")}-${String(simTargetObj.getDate()).padStart(2, "0")}`;

  const presetTimes = [
    { label: "12:00 منتصف الليل (الافتراضي)", time: "00:00" },
    { label: "01:00 فجراً (+1 ساعة)", time: "01:00" },
    { label: "02:00 فجراً (+2 ساعة)", time: "02:00" },
    { label: "03:00 فجراً (موصى به لوكالات السفر)", time: "03:00" },
    { label: "04:00 فجراً (+4 ساعات)", time: "04:00" },
    { label: "05:00 فجراً (+5 ساعات)", time: "05:00" },
    { label: "06:00 صباحاً (+6 ساعات)", time: "06:00" },
  ];

  const handleTestServer = async () => {
    setIsTestingServer(true);
    try {
      const res = await fetchWithAuth("/api/settings/business-day");
      setTestResult(res);
      toast({
        title: "تم التحقق من الخادم وقاعدة البيانات بنجاح",
        description: `تاريخ يوم العمل النشط على السيرفر هو: ${res?.businessDate}`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "فشل التحقق من الخادم",
        description: err?.message || "حدث خطأ أثناء الاتصال بالخادم",
      });
    } finally {
      setIsTestingServer(false);
    }
  };

  const handleApplyPreset = (time: string) => {
    setField("businessDayCutoffTime", time);
    const hour = parseInt(time.split(":")[0], 10) || 0;
    setField("businessDayRolloverHour", hour);
  };

  return (
    <div className="space-y-6 bg-slate-50/50 p-3 sm:p-5 rounded-2xl">
      {/* ── Header Summary Card (Fresh & Modern Light Style) ── */}
      <Card className="border-amber-400/40 bg-gradient-to-br from-amber-50 via-white to-amber-50/30 shadow-md text-slate-900">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-700 shrink-0 shadow-sm">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <CardTitle className="text-xl font-black flex items-center gap-2 text-slate-900">
                  إدارة وتحديد وقت تقليب يوم جديد للنظام بعد الساعة 12 ليلاً
                  <Badge className="bg-amber-600 text-white font-black text-[11px] shadow-2xs">ميزة مستمرة يومياً</Badge>
                </CardTitle>
                <CardDescription className="text-xs text-slate-600 mt-0.5">
                  ضبط ساعة إغلاق وتقليب اليوم المالي تلقائياً ومستمراً لضمان بقاء الفواتير والسندات والحجوزات والورديات الليلية ضمن نفس يوم العمل المعتمد.
                </CardDescription>
              </div>
            </div>
            <Button
              onClick={handleSave}
              disabled={isSaving}
              className="gap-2 bg-amber-600 hover:bg-amber-700 text-white font-black shadow-md self-start sm:self-auto shrink-0"
            >
              <Save className="w-4 h-4" />
              حفظ وتطبيق الإعدادات
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Live Status Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-slate-500 font-medium block mb-1">يوم العمل المعتمد بالنظام:</span>
              <div className="font-mono font-black text-emerald-600 text-base flex items-center gap-1.5">
                <CalendarCheck className="w-4 h-4 text-emerald-600" />
                {currentBusinessDate}
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-slate-500 font-medium block mb-1">التاريخ التقويمي الفعلي:</span>
              <div className="font-mono font-bold text-slate-800 text-base">
                {calendarDate}
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-slate-500 font-medium block mb-1">وقت تقليب اليوم المحدد:</span>
              <div className="font-mono font-bold text-amber-600 text-base flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-600" />
                {cutoffTime} فجراً
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-slate-500 font-medium block mb-1">الحالة التشغيلية الآن:</span>
              <div className="flex items-center gap-1.5">
                {isPastMidnight ? (
                  <span className="inline-flex items-center gap-1 text-amber-700 font-bold bg-amber-50 px-2.5 py-1 rounded-md border border-amber-300 shadow-2xs">
                    <Moon className="w-3.5 h-3.5 text-amber-600" />
                    فترة تمديد ليلي نشطة (مستمرة)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-300 shadow-2xs">
                    <Sun className="w-3.5 h-3.5 text-emerald-600" />
                    ساعات عمل نهارية اعتيادية
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* POS Daily Invoice Counter Auto-Reset Banner */}
          <div className="bg-emerald-50/90 border border-emerald-300 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="font-black text-emerald-950 flex items-center gap-1.5 text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>تصفير عداد فواتير نقطة المبيعات تلقائياً مع تقليب يوم العمل</span>
              </div>
              <p className="text-emerald-800 leading-relaxed">
                يبدأ عداد فواتير نقطة المبيعات تلقائياً من الرقم <strong className="font-mono bg-white px-1.5 py-0.5 rounded border border-emerald-300">1</strong> عند دخول يوم عمل جديد بحسب وقت التقليب المحدد أعلاه (<strong className="font-mono">{cutoffTime}</strong> بعد منتصف الليل).
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0 bg-white px-3.5 py-2 rounded-lg border border-emerald-200 shadow-2xs">
              <div>
                <span className="text-[10px] text-slate-500 block">الفاتورة القادمة لليوم ({currentBusinessDate}):</span>
                <span className="font-mono font-black text-base text-emerald-700">
                  #{serverStatus?.nextInvoiceNumber || "1"}
                </span>
              </div>
              <div className="border-r border-slate-200 pr-3">
                <span className="text-[10px] text-slate-500 block">فواتير يوم العمل الحالي:</span>
                <span className="font-mono font-bold text-sm text-slate-800">
                  {serverStatus?.todayInvoicesCount ?? 0} فاتورة
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Main Configuration Card ── */}
      <Card className="bg-white border-slate-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-slate-900">
            <Settings2 className="w-5 h-5 text-primary" />
            ضبط موعد وتوقيت التقليب المستمر (Cutoff Time)
          </CardTitle>
          <CardDescription>
            حدد بدقة متى يتم اعتبار اليوم المنصرم منتهياً والانتقال لتاريخ اليوم الجديد، ويتم تطبيق هذه الإعدادات بصفة مستمرة يومياً دون انقطاع إلى أن يتم تعديلها أو إيقافها.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Master Toggle */}
          <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 bg-slate-50/80">
            <div className="space-y-1">
              <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                تفعيل ميزة تحديد وقت تقليب اليوم بعد 12:00 ليلاً واستمرارها يومياً
                {enabled && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                عند التفعيل، يضمن النظام بصفة مستمرة يومياً عدم تقليب التاريخ عند منتصف الليل، بل يثبت على يوم العمل الحالي حتى حلول الساعة المحددة أدناه تلقائياً.
              </p>
            </div>
            <Switch
              checked={enabled}
              onCheckedChange={v => setField("businessDayCutoffEnabled", v)}
            />
          </div>

          {/* Quick Presets */}
          <div className="space-y-2">
            <label className="text-sm font-bold text-slate-800 block">
              اختيار سريع لوقت تقليب اليوم الجديد (مستمر يومياً):
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {presetTimes.map(p => {
                const isSelected = form.businessDayCutoffTime === p.time;
                return (
                  <button
                    key={p.time}
                    type="button"
                    onClick={() => handleApplyPreset(p.time)}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer flex items-center justify-between shadow-2xs ${
                      isSelected
                        ? "bg-amber-50 border-amber-500 text-amber-900 font-bold ring-2 ring-amber-400/30"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900">{p.label}</div>
                      <div className="font-mono text-xs font-bold text-amber-600 mt-1">{p.time}</div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Manual Input */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/80">
            <div className="space-y-1 flex-1">
              <label className="text-sm font-bold text-slate-900">
                تحديد وقت التقليب بدقة مخصصة (ساعة : دقيقة)
              </label>
              <p className="text-xs text-slate-600">
                يمكنك كتابة أي وقت بصيغة (HH:mm) مثل 02:30 أو 03:00 أو 04:00 ليتم اعتماده يومياً بشكل مستمر ودائم.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="time"
                value={form.businessDayCutoffTime || "03:00"}
                onChange={e => {
                  const val = e.target.value || "03:00";
                  setField("businessDayCutoffTime", val);
                  const h = parseInt(val.split(":")[0], 10) || 0;
                  setField("businessDayRolloverHour", h);
                }}
                className="w-36 text-center font-mono font-bold text-base bg-white text-slate-900 border-slate-300 shadow-2xs"
              />
              <span className="text-xs font-semibold text-slate-600">فجراً / صباحاً</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Subsystems Scope Checklist ── */}
      <Card className="bg-white border-slate-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-slate-900">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            نطاق سريان وتطبيق وقت التقليب المستمر على أنظمة ووظائف البرنامج
          </CardTitle>
          <CardDescription>
            حدد الأنظمة والوظائف التي يُطبق عليها توقيت يوم العمل المالي الجديد بصفة مستمرة ودائمة:
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {[
            {
              field: "applyCutoffToAccounting",
              title: "1. نظام الحسابات العامة والقيود والسندات",
              desc: "يسري على القيود اليومية التلقائية، سندات الصرف، سندات القبض، ميزان المراجعة، اليوميات العامة والتقارير المالية.",
              icon: FileSpreadsheet,
              color: "text-blue-600 bg-blue-50 border-blue-200",
            },
            {
              field: "applyCutoffToTravel",
              title: "2. نظام إدارة المخازن والمستودعات الشامل",
              desc: "يسري على أذونات التوريد والصرف المخزني، التحويل بين المستودعات، الجرد الدوري، تسويات التالف، وإحصائيات لوحة المخازن.",
              icon: Plane,
              color: "text-sky-600 bg-sky-50 border-sky-200",
            },
            {
              field: "applyCutoffToTravelServices",
              title: "3. نظام عروض الأسعار والطلبيات والعقود التجارية",
              desc: "يسري على عروض الأسعار التجارية، طلبيات التوريد، العقود التجارية، وسندات دفعات الوكلاء والموزعين.",
              icon: Briefcase,
              color: "text-emerald-600 bg-emerald-50 border-emerald-200",
            },
            {
              field: "applyCutoffToSales",
              title: "4. نظام المبيعات والفواتير ونقاط البيع",
              desc: "يسري على فواتير المبيعات، شاشات الكاشير POS، الورديات الليلية، كشف حساب الكاشير، وتقارير المبيعات اليومية.",
              icon: DollarSign,
              color: "text-amber-600 bg-amber-50 border-amber-200",
            },
            {
              field: "applyCutoffToPurchases",
              title: "5. نظام المشتريات والمصروفات",
              desc: "يسري على أوامر الشراء، فواتير المشتريات، تسجيل المصروفات النثرية والتشغيلية، سندات سداد الموردين ومرتجعات الشراء.",
              icon: ShoppingCart,
              color: "text-purple-600 bg-purple-50 border-purple-200",
            },
            {
              field: "applyCutoffToHR",
              title: "6. نظام شؤون الموظفين والرواتب",
              desc: "يسري على إثبات الحضور والانصراف الليلي، ساعات العمل الإضافي، السلف، الجزاءات، وإغلاق مسير الرواتب الشهري.",
              icon: Users,
              color: "text-rose-600 bg-rose-50 border-rose-200",
            },
          ].map(item => {
            const Icon = item.icon;
            const checked = form[item.field] !== false;
            return (
              <div
                key={item.field}
                className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50/80 transition-colors shadow-2xs"
              >
                <div className="flex items-start gap-3">
                  <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${item.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-slate-900">{item.title}</div>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
                <Switch
                  checked={checked}
                  onCheckedChange={v => setField(item.field, v)}
                />
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* ── Interactive Simulator & Testing Sandbox ── */}
      <Card className="border-blue-200 bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-blue-700">
            <Sparkles className="w-5 h-5 text-blue-600" />
            محاكي واختبار دقة تقليب تاريخ النظام المستمر (Testing & Simulation Sandbox)
          </CardTitle>
          <CardDescription>
            جرّب واختبر مباشرة كيف سيتعامل النظام مع العمليات التي تُجرى في أي ساعة من الليل والنهار بصفة يومية مستمرة.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="text-xs font-bold text-blue-900">اختر ساعة تجريبية لاختبارها:</span>
                <p className="text-[11px] text-slate-600">
                  مثال: حدد الساعة 01:30 ليلاً لترى ما إذا كان النظام سينسبها لليوم المنصرم أو يقلب ليوم جديد.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  value={simulatedTime}
                  onChange={e => setSimulatedTime(e.target.value)}
                  className="w-32 font-mono font-bold text-center bg-white text-blue-900 border-blue-300 shadow-2xs"
                />
              </div>
            </div>

            {/* Simulation Output */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-blue-200">
              <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs">
                <span className="text-slate-500 block mb-0.5">الساعة المختارة للتجربة:</span>
                <span className="font-mono font-bold text-slate-900 text-sm">{simulatedTime}</span>
              </div>
              <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs">
                <span className="text-slate-500 block mb-0.5">التاريخ الذي سيُسجل بالعملية:</span>
                <span className="font-mono font-black text-emerald-700 text-sm">{simBusDate}</span>
              </div>
              <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs">
                <span className="text-slate-500 block mb-0.5">النتيجة والتقييم:</span>
                <span className={`font-bold ${simIsPastMidnight ? "text-amber-700" : "text-emerald-700"}`}>
                  {simIsPastMidnight
                    ? `تمديد تابع لتاريخ الأمس (${simBusDate})`
                    : `يوم جديد مستقل (${simBusDate})`}
                </span>
              </div>
            </div>

            <div className="text-xs leading-relaxed text-slate-700 bg-white p-3.5 rounded-lg border border-slate-200 shadow-2xs">
              <strong>شرح السلوك المعتمد (مستمر يومياً):</strong>{" "}
              {simIsPastMidnight ? (
                <span>
                  نظراً لأن الساعة <span className="font-mono font-bold text-amber-700">{simulatedTime}</span> تأتي بعد 12:00 منتصف الليل وتسبق وقت التقليب المحدد (<span className="font-mono font-bold text-amber-700">{cutoffTime}</span>)، فإن كافة الفواتير والسندات وحركات المخازن والورديات ستُسجل تلقائياً تحت تاريخ{" "}
                  <strong className="text-emerald-700 font-mono">{simBusDate}</strong>.
                </span>
              ) : (
                <span>
                  نظراً لأن الساعة <span className="font-mono font-bold text-emerald-700">{simulatedTime}</span> بعد موعد التقليب (<span className="font-mono font-bold text-emerald-700">{cutoffTime}</span>)، فإن النظام قد قلب التاريخ بنجاح وسيسجل العمليات على اليوم الجديد{" "}
                  <strong className="text-emerald-700 font-mono">{simBusDate}</strong>.
                </span>
              )}
            </div>

            {/* Test Server Direct Endpoint */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleTestServer}
                disabled={isTestingServer}
                className="gap-2 border-blue-300 text-blue-700 hover:bg-blue-50 bg-white"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isTestingServer ? "animate-spin" : ""}`} />
                اختبار فحص الاتصال بالخادم وقاعدة البيانات مباشرة
              </Button>
              {testResult && (
                <div className="text-xs font-mono text-emerald-700 flex items-center gap-1.5 bg-emerald-50 px-3 py-1.5 rounded-md border border-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  تم التحقق من الخادم: يوم العمل = {testResult.businessDate} | وقت التقليب = {testResult.cutoffTime} (مستمر يومياً)
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Save Settings Action ── */}
      <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-2 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <p className="text-xs text-slate-600 font-medium">
          ✓ يتم تطبيق هذه الإعدادات بصفة مستمرة ودائمة يومياً بشكل آلي ودقيق على مدار الساعة إلى أن يتم إيقافها أو تعديلها.
        </p>
        <Button
          onClick={handleSave}
          disabled={isSaving}
          className="gap-2 bg-amber-600 hover:bg-amber-700 text-white font-black px-6 shadow-md shrink-0"
        >
          <Save className="w-4 h-4" />
          حفظ وتفعيل إعدادات التقليب المستمر
        </Button>
      </div>
    </div>
  );
}

