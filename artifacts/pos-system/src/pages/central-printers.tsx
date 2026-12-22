import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin-layout";
import { apiFetch } from "@/lib/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  Printer,
  Search,
  RefreshCw,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Activity,
  Network,
  ArrowRightLeft,
  Eye,
  RotateCcw,
  Ban,
  Play,
  Sliders,
  Server,
  Laptop,
  History,
  X,
  Send,
} from "lucide-react";

type TabId = "printers" | "routing" | "queue" | "dashboard";

export default function CentralPrintersPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabId>("printers");

  // Printers tab states
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [editingPrinter, setEditingPrinter] = useState<any>(null);
  const [discoveredResult, setDiscoveredResult] = useState<any>(null);
  const [previewData, setPreviewData] = useState<any>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ printer: any; dependencies: any } | null>(null);

  const [printerForm, setPrinterForm] = useState({
    printerName: "",
    ipOrPath: "",
    port: "9100",
    connectionType: "network_tcp",
    protocol: "escpos_tcp",
    driver: "ESC/POS",
    paperSize: "80mm",
    printerWidth: "80",
    departmentId: "",
    floorLocation: "",
    role: "kitchen",
    isActive: true,
    isDefault: false,
    fallbackPrinterId: "",
    notes: "",
  });

  // Queue filters & modals
  const [queueFilterStatus, setQueueFilterStatus] = useState("all");
  const [queueFilterType, setQueueFilterType] = useState("all");
  const [queueSearch, setQueueSearch] = useState("");
  const [reassignJob, setReassignJob] = useState<any>(null);
  const [reassignPrinterId, setReassignPrinterId] = useState("");
  const [reprintJob, setReprintJob] = useState<any>(null);
  const [reprintReason, setReprintReason] = useState("");
  const [attemptsJob, setAttemptsJob] = useState<any>(null);
  const [attemptsList, setAttemptsList] = useState<any[]>([]);

  // Data queries
  const { data: overview, refetch: refetchOverview } = useQuery({
    queryKey: ["central-printers-overview"],
    queryFn: () => apiFetch("/api/central-printers/overview"),
    refetchInterval: 8000,
  });

  const { data: printers = [], isLoading: loadingPrinters, refetch: refetchPrinters } = useQuery<any[]>({
    queryKey: ["central-printers-list"],
    queryFn: () => apiFetch("/api/central-printers"),
    refetchInterval: 10000,
  });

  const { data: routingData, refetch: refetchRouting } = useQuery({
    queryKey: ["central-printers-routing"],
    queryFn: () => apiFetch("/api/central-printers/routing"),
  });

  const { data: queueData, isLoading: loadingQueue, refetch: refetchQueue } = useQuery({
    queryKey: ["central-print-queue", queueFilterStatus, queueFilterType, queueSearch],
    queryFn: () => {
      const q = new URLSearchParams();
      if (queueFilterStatus !== "all") q.set("status", queueFilterStatus);
      if (queueFilterType !== "all") q.set("receiptType", queueFilterType);
      if (queueSearch.trim()) q.set("search", queueSearch.trim());
      return apiFetch(`/api/central-printers/queue?${q.toString()}`);
    },
    refetchInterval: 5000,
  });

  const { data: categories = [] } = useQuery<any[]>({
    queryKey: ["categories"],
    queryFn: () => apiFetch("/api/categories"),
  });

  // Mutations
  const discoverMutation = useMutation({
    mutationFn: () => apiFetch("/api/central-printers/discover", { method: "POST", body: JSON.stringify({}) }),
    onSuccess: (res) => {
      setDiscoveredResult(res);
      toast({
        title: "تم فحص واكتشاف الطابعات",
        description: `تم العثور على ${(res.osPrinters?.length || 0) + (res.lanPrinters?.length || 0)} طابعة متاحة`,
      });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "فشل الاكتشاف", description: err?.message }),
  });

  const savePrinterMutation = useMutation({
    mutationFn: async (payload: any) => {
      if (editingPrinter) {
        return apiFetch(`/api/central-printers/${editingPrinter.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      }
      return apiFetch("/api/central-printers", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setShowPrinterModal(false);
      setEditingPrinter(null);
      toast({ title: "تم حفظ بيانات الطابعة بنجاح" });
      queryClient.invalidateQueries({ queryKey: ["central-printers-list"] });
      queryClient.invalidateQueries({ queryKey: ["central-printers-overview"] });
      queryClient.invalidateQueries({ queryKey: ["central-printers-routing"] });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "تعذر الحفظ", description: err?.message }),
  });

  const deletePrinterMutation = useMutation({
    mutationFn: ({ id, force }: { id: number; force?: boolean }) =>
      apiFetch(`/api/central-printers/${id}${force ? "?force=true" : ""}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteConfirm(null);
      toast({ title: "تم حذف الطابعة بنجاح" });
      queryClient.invalidateQueries({ queryKey: ["central-printers-list"] });
      queryClient.invalidateQueries({ queryKey: ["central-printers-overview"] });
      queryClient.invalidateQueries({ queryKey: ["central-printers-routing"] });
    },
    onError: (err: any) => {
      if (err?.status === 409 && err?.data?.dependencies) {
        return;
      }
      toast({ variant: "destructive", title: "فشل الحذف", description: err?.message });
    },
  });

  const handleTryDeletePrinter = async (printer: any) => {
    try {
      await deletePrinterMutation.mutateAsync({ id: printer.id, force: false });
    } catch (err: any) {
      if (err?.status === 409 && err?.data?.dependencies) {
        setDeleteConfirm({ printer, dependencies: err.data.dependencies });
      }
    }
  };

  const healthCheckMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/central-printers/${id}/health-check`, { method: "POST" }),
    onSuccess: (res) => {
      toast({
        variant: res.online ? "default" : "destructive",
        title: `فحص حالة ${res.printerName}`,
        description: res.online
          ? `متاحة وجاهزة (${res.latencyMs ?? 0} ms)`
          : `غير متاحة: ${res.error || "تعذر الوصول"}`,
      });
      refetchPrinters();
      refetchOverview();
    },
  });

  const testPrintMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/central-printers/${id}/test-print`, { method: "POST" }),
    onSuccess: (res) => {
      toast({ title: "تم إرسال طباعة الاختبار", description: res?.message });
      refetchPrinters();
      refetchQueue();
    },
    onError: (err: any) => toast({ variant: "destructive", title: "فشلت طباعة الاختبار", description: err?.message }),
  });

  const updateRoutingMutation = useMutation({
    mutationFn: ({ categoryId, data }: { categoryId: number; data: any }) =>
      apiFetch(`/api/central-printers/routing/${categoryId}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: (res) => {
      toast({ title: "تم حفظ توجيه القسم", description: res?.message });
      refetchRouting();
      refetchOverview();
    },
    onError: (err: any) => toast({ variant: "destructive", title: "تعذر حفظ التوجيه", description: err?.message }),
  });

  const retryJobMutation = useMutation({
    mutationFn: (jobId: number) => apiFetch(`/api/central-printers/queue/${jobId}/retry`, { method: "POST" }),
    onSuccess: (res) => {
      toast({ title: "نتيجة إعادة المحاولة", description: `الحالة: ${res?.job?.status}` });
      refetchQueue();
      refetchOverview();
    },
  });

  const reassignJobMutation = useMutation({
    mutationFn: ({ jobId, targetPrinterId }: { jobId: number; targetPrinterId: number }) =>
      apiFetch(`/api/central-printers/queue/${jobId}/reassign`, {
        method: "POST",
        body: JSON.stringify({ targetPrinterId }),
      }),
    onSuccess: (res) => {
      setReassignJob(null);
      toast({ title: "تمت إعادة التوجيه للطابعة البديلة", description: `الحالة: ${res?.job?.status}` });
      refetchQueue();
      refetchOverview();
    },
    onError: (err: any) => toast({ variant: "destructive", title: "فشل التحويل", description: err?.message }),
  });

  const cancelJobMutation = useMutation({
    mutationFn: (jobId: number) =>
      apiFetch(`/api/central-printers/queue/${jobId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "إلغاء إداري من لوحة الطباعة المركزية" }),
      }),
    onSuccess: () => {
      toast({ title: "تم إلغاء مهمة الطباعة" });
      refetchQueue();
      refetchOverview();
    },
  });

  const reprintJobMutation = useMutation({
    mutationFn: ({ jobId, reason }: { jobId: number; reason: string }) =>
      apiFetch(`/api/central-printers/queue/${jobId}/reprint`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      setReprintJob(null);
      setReprintReason("");
      toast({ title: "تم إرسال إعادة الطباعة وتسجيل السبب" });
      refetchQueue();
    },
    onError: (err: any) => toast({ variant: "destructive", title: "تعذر إعادة الطباعة", description: err?.message }),
  });

  const openAddPrinter = (prefill?: any) => {
    setEditingPrinter(null);
    setPrinterForm({
      printerName: prefill?.printerName || "",
      ipOrPath: prefill?.ipOrPath || "",
      port: String(prefill?.port || 9100),
      connectionType: prefill?.connectionType || "network_tcp",
      protocol: prefill?.protocol || "escpos_tcp",
      driver: prefill?.driver || "ESC/POS",
      paperSize: "80mm",
      printerWidth: "80",
      departmentId: "",
      floorLocation: "",
      role: "kitchen",
      isActive: true,
      isDefault: false,
      fallbackPrinterId: "",
      notes: "",
    });
    setShowPrinterModal(true);
  };

  const openEditPrinter = (p: any) => {
    setEditingPrinter(p);
    setPrinterForm({
      printerName: p.printerName || "",
      ipOrPath: p.ipOrPath || "",
      port: String(p.port || 9100),
      connectionType: p.connectionType || "network_tcp",
      protocol: p.protocol || "escpos_tcp",
      driver: p.driver || "ESC/POS",
      paperSize: p.paperSize || "80mm",
      printerWidth: String(p.printerWidth || 80),
      departmentId: p.departmentId ? String(p.departmentId) : "",
      floorLocation: p.floorLocation || "",
      role: p.role || "kitchen",
      isActive: Boolean(p.isActive),
      isDefault: Boolean(p.isDefault),
      fallbackPrinterId: p.fallbackPrinterId ? String(p.fallbackPrinterId) : "",
      notes: p.notes || "",
    });
    setShowPrinterModal(true);
  };

  const openPreview = async (p: any) => {
    try {
      const data = await apiFetch(`/api/central-printers/${p.id}/preview`);
      setPreviewData(data);
    } catch {}
  };

  const openAttempts = async (job: any) => {
    setAttemptsJob(job);
    try {
      const data = await apiFetch(`/api/central-printers/queue/${job.id}/attempts`);
      setAttemptsList(data.attempts || []);
    } catch {
      setAttemptsList([]);
    }
  };

  const statusBadge = (status: string, isActive = true) => {
    if (!isActive || status === "disabled") {
      return <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-bold">معطلة</span>;
    }
    if (status === "online" || status === "Printed") {
      return <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded font-bold">{status === "online" ? "متصلة" : "تمت الطباعة"}</span>;
    }
    if (status === "Waiting for Printer" || status === "Pending" || status === "Processing") {
      return <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded font-bold">{status}</span>;
    }
    return <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded font-bold">{status}</span>;
  };

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-7xl mx-auto pb-12" dir="rtl">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md">
              <Printer className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900">
                إدارة الطابعات الشبكية والتوجيه المركزية (Central Printer Management)
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                اكتشاف الطابعات، توجيه فواتير الأقسام تلقائياً، قائمة انتظار الطباعة الدائمة، والتحويل التلقائي للطابعة الاحتياطية
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => discoverMutation.mutate()}
              disabled={discoverMutation.isPending}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Network className={`w-3.5 h-3.5 ${discoverMutation.isPending ? "animate-spin" : ""}`} />
              <span>{discoverMutation.isPending ? "جاري الاكتشاف..." : "اكتشاف الطابعات المتاحة"}</span>
            </button>

            <button
              type="button"
              onClick={() => openAddPrinter()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة طابعة</span>
            </button>
          </div>
        </div>

        {/* Unconfigured Department Warning Alert */}
        {(routingData?.unconfiguredCount || 0) > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-amber-900 font-bold">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                تنبيه: يوجد {routingData.unconfiguredCount} أقسام مفعّلة بدون طابعة مخصصة. عند طلب أصناف منها سيتم حفظها في قائمة الانتظار وإشعار المسؤول.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("routing")}
              className="px-3 py-1.5 bg-amber-500 text-slate-950 font-black rounded-lg cursor-pointer shrink-0"
            >
              ضبط توجيه الأقسام الآن
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab("printers")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "printers" ? "bg-emerald-600 text-white shadow-xs" : "bg-slate-100 text-slate-600"
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>سجل الطابعات ({printers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("routing")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "routing" ? "bg-blue-600 text-white shadow-xs" : "bg-slate-100 text-slate-600"
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>توجيه طابعات الأقسام</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "queue" ? "bg-indigo-600 text-white shadow-xs" : "bg-slate-100 text-slate-600"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>
              قائمة انتظار الطباعة ({(overview?.queue?.pending || 0) + (overview?.queue?.waiting || 0)})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("dashboard")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "dashboard" ? "bg-slate-900 text-white shadow-xs" : "bg-slate-100 text-slate-600"
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>لوحة التحكم الموحدة</span>
          </button>
        </div>

        {/* TAB 1: Printers Registry + Discovery */}
        {activeTab === "printers" && (
          <div className="space-y-4">
            {discoveredResult && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black text-indigo-900">نتائج الاكتشاف التلقائي على الشبكة ونظام التشغيل</span>
                  <button type="button" onClick={() => setDiscoveredResult(null)} className="text-indigo-700 font-bold">
                    إغلاق
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {[...(discoveredResult.lanPrinters || []), ...(discoveredResult.osPrinters || [])].map(
                    (cand: any, idx: number) => (
                      <div key={idx} className="bg-white p-3 rounded-xl border border-indigo-200 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-900">{cand.printerName || cand.name}</div>
                          <div className="font-mono text-[11px] text-slate-500 dir-ltr">
                            {cand.ipOrPath} {cand.port ? `:${cand.port}` : ""} ({cand.connectionType})
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAddPrinter(cand)}
                          className="px-2.5 py-1.5 bg-indigo-600 text-white rounded-lg font-bold cursor-pointer"
                        >
                          اعتماد وإضافة
                        </button>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                    <th className="p-3">الطابعة</th>
                    <th className="p-3">IP / المسار والمنفذ</th>
                    <th className="p-3">النوع والبروتوكول</th>
                    <th className="p-3">الدور والموقع</th>
                    <th className="p-3">الطابعة الاحتياطية</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3">آخر طباعة ناجحة</th>
                    <th className="p-3 text-center">التحكم والاختبار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingPrinters ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">جاري التحميل...</td>
                    </tr>
                  ) : printers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        لا توجد طابعات مسجلة. اضغط "اكتشاف الطابعات المتاحة" أو "إضافة طابعة".
                      </td>
                    </tr>
                  ) : (
                    printers.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="p-3">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{p.printerName}</span>
                            {p.isDefault && (
                              <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-black">
                                افتراضية
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">{p.printerCode}</div>
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-700 dir-ltr">
                          {p.ipOrPath}
                          {p.connectionType === "network_tcp" ? `:${p.port}` : ""}
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-800">{p.connectionType}</div>
                          <div className="text-[10px] text-slate-500">
                            {p.protocol} &bull; {p.paperSize}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-800">{p.role}</div>
                          <div className="text-[10px] text-slate-500">
                            {p.departmentName || p.floorLocation || "عام"}
                          </div>
                        </td>
                        <td className="p-3 text-slate-600">{p.fallbackPrinterName || "لا يوجد"}</td>
                        <td className="p-3">{statusBadge(p.status, p.isActive)}</td>
                        <td className="p-3 text-[11px] text-slate-500 dir-ltr">
                          {p.lastSuccessfulPrint ? new Date(p.lastSuccessfulPrint).toLocaleString("ar-SA") : "-"}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => healthCheckMutation.mutate(p.id)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                              title="فحص الاتصال"
                            >
                              <Activity className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => testPrintMutation.mutate(p.id)}
                              className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                              title="طباعة صفحة اختبار"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPreview(p)}
                              className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                              title="معاينة شكل الفاتورة والتذكرة"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditPrinter(p)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                              title="تعديل"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTryDeletePrinter(p)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="حذف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: Department Printer Routing */}
        {activeTab === "routing" && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm font-black text-slate-900">توجيه فواتير الأقسام تلقائياً (Department Routing)</h2>
              <p className="text-xs text-slate-500">
                يتم توجيه أصناف كل قسم تلقائياً إلى الطابعة المحددة هنا بغض النظر عن جهاز الكاشير الذي أنشأ الطلب.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                    <th className="p-3">القسم / التصنيف</th>
                    <th className="p-3">الطابعة الأساسية</th>
                    <th className="p-3">الطابعة الاحتياطية (Failover)</th>
                    <th className="p-3 text-center">النسخ</th>
                    <th className="p-3 text-center">إظهار الأسعار</th>
                    <th className="p-3 text-center">مفعّل</th>
                    <th className="p-3 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(routingData?.routing || []).map((row: any) => (
                    <tr key={row.categoryId} className="hover:bg-slate-50/70">
                      <td className="p-3 font-black text-slate-900">{row.categoryName}</td>
                      <td className="p-3">
                        <select
                          value={row.primaryPrinterId || ""}
                          onChange={(e) =>
                            updateRoutingMutation.mutate({
                              categoryId: row.categoryId,
                              data: {
                                primaryPrinterId: e.target.value ? Number(e.target.value) : null,
                                fallbackPrinterId: row.fallbackPrinterId,
                                copies: row.copies,
                                enabled: row.enabled,
                                showPrices: row.showPrices,
                              },
                            })
                          }
                          className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 font-bold w-full max-w-[220px]"
                        >
                          <option value="">-- بدون طابعة مخصصة --</option>
                          {printers.map((p: any) => (
                            <option key={p.id} value={p.id}>
                              {p.printerName} ({p.ipOrPath})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        <select
                          value={row.fallbackPrinterId || ""}
                          onChange={(e) =>
                            updateRoutingMutation.mutate({
                              categoryId: row.categoryId,
                              data: {
                                primaryPrinterId: row.primaryPrinterId,
                                fallbackPrinterId: e.target.value ? Number(e.target.value) : null,
                                copies: row.copies,
                                enabled: row.enabled,
                                showPrices: row.showPrices,
                              },
                            })
                          }
                          className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 font-bold w-full max-w-[220px]"
                        >
                          <option value="">-- بدون طابعة بديلة --</option>
                          {printers
                            .filter((p: any) => p.id !== row.primaryPrinterId)
                            .map((p: any) => (
                              <option key={p.id} value={p.id}>
                                {p.printerName}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          defaultValue={row.copies || 1}
                          onBlur={(e) =>
                            updateRoutingMutation.mutate({
                              categoryId: row.categoryId,
                              data: {
                                primaryPrinterId: row.primaryPrinterId,
                                fallbackPrinterId: row.fallbackPrinterId,
                                copies: Math.max(1, Number(e.target.value) || 1),
                                enabled: row.enabled,
                                showPrices: row.showPrices,
                              },
                            })
                          }
                          className="w-14 bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-center font-bold"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(row.showPrices)}
                          onChange={(e) =>
                            updateRoutingMutation.mutate({
                              categoryId: row.categoryId,
                              data: {
                                primaryPrinterId: row.primaryPrinterId,
                                fallbackPrinterId: row.fallbackPrinterId,
                                copies: row.copies,
                                enabled: row.enabled,
                                showPrices: e.target.checked,
                              },
                            })
                          }
                          className="w-4 h-4 accent-blue-600 cursor-pointer"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="checkbox"
                          checked={row.enabled !== false}
                          onChange={(e) =>
                            updateRoutingMutation.mutate({
                              categoryId: row.categoryId,
                              data: {
                                primaryPrinterId: row.primaryPrinterId,
                                fallbackPrinterId: row.fallbackPrinterId,
                                copies: row.copies,
                                enabled: e.target.checked,
                                showPrices: row.showPrices,
                              },
                            })
                          }
                          className="w-4 h-4 accent-emerald-600 cursor-pointer"
                        />
                      </td>
                      <td className="p-3 text-center">
                        {row.warning ? (
                          <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded font-bold">
                            غير مربوط بطابعة
                          </span>
                        ) : !row.enabled ? (
                          <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-bold">معطّل</span>
                        ) : (
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded font-bold">
                            جاهز
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Persistent Print Queue */}
        {activeTab === "queue" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
              {[
                { label: "بانتظار التنفيذ", val: queueData?.stats?.pending || 0, color: "text-blue-600", filter: "Pending" },
                { label: "بانتظار الطابعة", val: queueData?.stats?.waiting || 0, color: "text-amber-600", filter: "Waiting for Printer" },
                { label: "جاري الطباعة", val: queueData?.stats?.processing || 0, color: "text-indigo-600", filter: "Processing" },
                { label: "تمت الطباعة", val: queueData?.stats?.printed || 0, color: "text-emerald-600", filter: "Printed" },
                { label: "فشلت", val: queueData?.stats?.failed || 0, color: "text-rose-600", filter: "Failed" },
                { label: "ملغاة", val: queueData?.stats?.cancelled || 0, color: "text-slate-500", filter: "Cancelled" },
              ].map((s) => (
                <div
                  key={s.filter}
                  onClick={() => setQueueFilterStatus(queueFilterStatus === s.filter ? "all" : s.filter)}
                  className={`p-3.5 rounded-2xl border bg-white cursor-pointer ${
                    queueFilterStatus === s.filter ? "border-indigo-500 ring-2 ring-indigo-500/20" : "border-slate-200"
                  }`}
                >
                  <div className="text-slate-500 font-bold">{s.label}</div>
                  <div className={`text-xl font-black mt-1 ${s.color}`}>{s.val}</div>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    value={queueSearch}
                    onChange={(e) => setQueueSearch(e.target.value)}
                    placeholder="بحث برقم الفاتورة، القسم، الطابعة، الكاشير..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-3 py-1.5 font-bold outline-hidden"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={queueFilterType}
                    onChange={(e) => setQueueFilterType(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 font-bold"
                  >
                    <option value="all">جميع الأنواع</option>
                    <option value="customer">فاتورة عميل</option>
                    <option value="department">تذكرة قسم (KOT)</option>
                    <option value="reprint">إعادة طباعة</option>
                    <option value="test">صفحة اختبار</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => refetchQueue()}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? "animate-spin" : ""}`} />
                    <span>تحديث</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                      <th className="p-2.5">الفاتورة</th>
                      <th className="p-2.5">النوع / القسم</th>
                      <th className="p-2.5">مصدر الطلب</th>
                      <th className="p-2.5">الطابعة المستهدفة</th>
                      <th className="p-2.5">الحالة والتأكيد</th>
                      <th className="p-2.5">المحاولات والخطأ</th>
                      <th className="p-2.5 text-center">تحكم فوري</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(queueData?.jobs || []).map((job: any) => (
                      <tr key={job.id} className="hover:bg-slate-50">
                        <td className="p-2.5">
                          <div className="font-mono font-black text-slate-900">#{job.invoiceNumber}</div>
                          <div className="text-[10px] text-slate-400">
                            {new Date(job.createdAt).toLocaleTimeString("ar-SA")}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-800">{job.departmentName || "فاتورة عميل"}</div>
                          <span className="text-[10px] text-slate-500">{job.receiptType}</span>
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-700">{job.sourceDeviceName || job.sourceDeviceId}</div>
                          <div className="text-[10px] text-slate-500">{job.cashierName || "-"}</div>
                        </td>
                        <td className="p-2.5 font-bold text-indigo-700">
                          {job.printerName || "غير محددة"}
                          {job.fallbackUsed && (
                            <span className="block text-[10px] text-amber-600 font-bold">تحويل احتياطي</span>
                          )}
                        </td>
                        <td className="p-2.5">
                          <div>{statusBadge(job.status)}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5 font-mono">{job.deliveryConfirmation}</div>
                        </td>
                        <td className="p-2.5 max-w-[180px]">
                          <div className="font-mono text-[11px] font-bold">
                            {job.attemptsCount} / {job.maxAttempts}
                          </div>
                          {job.lastError && (
                            <div className="text-[10px] text-rose-600 truncate" title={job.lastError}>
                              {job.lastError}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {job.status !== "Printed" && job.status !== "Cancelled" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => retryJobMutation.mutate(job.id)}
                                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                                  title="إعادة المحاولة الآن"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReassignJob(job);
                                    setReassignPrinterId("");
                                  }}
                                  className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                                  title="إعادة توجيه لطابعة أخرى"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => cancelJobMutation.mutate(job.id)}
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                  title="إلغاء المهمة"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setReprintJob(job)}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg cursor-pointer"
                              title="إعادة طباعة مع ذكر السبب"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openAttempts(job)}
                              className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
                              title="سجل محاولات الطباعة"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: Unified Control Dashboard */}
        {activeTab === "dashboard" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2 font-black text-slate-900">
                  <Laptop className="w-5 h-5 text-indigo-600" />
                  <span>أجهزة الكاشير التابعة</span>
                </div>
                <div className="text-2xl font-black text-indigo-700">
                  {overview?.devices?.online ?? 0} متصل / {overview?.devices?.approved ?? 0} معتمد
                </div>
                <div className="text-slate-500">
                  بانتظار الموافقة: {overview?.devices?.pending ?? 0} &bull; معطل: {overview?.devices?.blocked ?? 0}
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2 font-black text-slate-900">
                  <Printer className="w-5 h-5 text-emerald-600" />
                  <span>الطابعات المركزية</span>
                </div>
                <div className="text-2xl font-black text-emerald-700">
                  {overview?.printers?.online ?? 0} متصلة / {overview?.printers?.total ?? 0} مسجلة
                </div>
                <div className="text-slate-500">
                  غير متصلة: {overview?.printers?.offline ?? 0} &bull; معطلة: {overview?.printers?.disabled ?? 0}
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2 font-black text-slate-900">
                  <Activity className="w-5 h-5 text-amber-600" />
                  <span>طابور الطباعة المركزي</span>
                </div>
                <div className="text-2xl font-black text-amber-700">
                  {(overview?.queue?.pending || 0) + (overview?.queue?.waiting || 0)} معلقة &bull;{" "}
                  {overview?.queue?.printed ?? 0} مطبوعة
                </div>
                <div className="text-slate-500">فشلت: {overview?.queue?.failed ?? 0}</div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 text-xs space-y-2">
              <div className="font-black text-slate-900">أحدث أحداث الخادم الرئيسي</div>
              {(overview?.recentLifecycle || []).map((l: any) => (
                <div key={l.id} className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="font-bold text-slate-700">
                    [{l.event_type}] {l.details}
                  </span>
                  <span className="font-mono text-slate-400 dir-ltr">
                    {new Date(l.created_at).toLocaleString("ar-SA")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Modal: Add / Edit Printer */}
        {showPrinterModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePrinterMutation.mutate({
                  ...printerForm,
                  port: Number(printerForm.port) || 9100,
                  printerWidth: Number(printerForm.printerWidth) || 80,
                  departmentId: printerForm.departmentId ? Number(printerForm.departmentId) : null,
                  fallbackPrinterId: printerForm.fallbackPrinterId ? Number(printerForm.fallbackPrinterId) : null,
                });
              }}
              className="bg-white rounded-2xl p-6 max-w-2xl w-full shadow-2xl space-y-4 text-xs max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="text-sm font-black text-slate-900">
                  {editingPrinter ? `تعديل الطابعة: ${editingPrinter.printerName}` : "إضافة طابعة شبكية أو محلية جديدة"}
                </h3>
                <button type="button" onClick={() => setShowPrinterModal(false)} className="text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">اسم الطابعة *</label>
                  <input
                    required
                    value={printerForm.printerName}
                    onChange={(e) => setPrinterForm({ ...printerForm, printerName: e.target.value })}
                    placeholder="طابعة المطبخ الساخن"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">نوع الاتصال *</label>
                  <select
                    value={printerForm.connectionType}
                    onChange={(e) => {
                      const ct = e.target.value;
                      setPrinterForm({
                        ...printerForm,
                        connectionType: ct,
                        protocol: ct === "network_tcp" ? "escpos_tcp" : ct === "cups_lp" ? "cups_lp" : "windows_spooler",
                      });
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="network_tcp">طابعة شبكة (Network TCP/IP :9100)</option>
                    <option value="windows_shared">طابعة Windows Shared Printer</option>
                    <option value="usb_host">طابعة USB متصلة بالجهاز المضيف</option>
                    <option value="cups_lp">طابعة CUPS / LP</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">عنوان IP أو مسار الطابعة *</label>
                  <input
                    required
                    dir="ltr"
                    value={printerForm.ipOrPath}
                    onChange={(e) => setPrinterForm({ ...printerForm, ipOrPath: e.target.value })}
                    placeholder="192.168.1.201 أو \\PC\Printer أو USB001"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">المنفذ (TCP Port)</label>
                  <input
                    type="number"
                    value={printerForm.port}
                    onChange={(e) => setPrinterForm({ ...printerForm, port: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">الدور / الوظيفة</label>
                  <select
                    value={printerForm.role}
                    onChange={(e) => setPrinterForm({ ...printerForm, role: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="cashier">طابعة فواتير الكاشير</option>
                    <option value="kitchen">طابعة المطبخ (KOT)</option>
                    <option value="bar">طابعة العصائر / المشروبات</option>
                    <option value="grill">طابعة المشاوي</option>
                    <option value="backup">طابعة احتياطية</option>
                    <option value="general">عامة</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">القسم المرتبط (اختياري)</label>
                  <select
                    value={printerForm.departmentId}
                    onChange={(e) => setPrinterForm({ ...printerForm, departmentId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="">-- عام / بدون تخصيص --</option>
                    {categories.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">الموقع / الدور</label>
                  <input
                    value={printerForm.floorLocation}
                    onChange={(e) => setPrinterForm({ ...printerForm, floorLocation: e.target.value })}
                    placeholder="المطبخ الأرضي / كاونتر 1"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">مقاس الورق والبروتوكول</label>
                  <div className="flex gap-2">
                    <select
                      value={printerForm.paperSize}
                      onChange={(e) =>
                        setPrinterForm({
                          ...printerForm,
                          paperSize: e.target.value,
                          printerWidth: e.target.value === "58mm" ? "58" : "80",
                        })
                      }
                      className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-2 py-2 font-bold"
                    >
                      <option value="80mm">80mm</option>
                      <option value="58mm">58mm</option>
                    </select>
                    <select
                      value={printerForm.protocol}
                      onChange={(e) => setPrinterForm({ ...printerForm, protocol: e.target.value })}
                      className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-2 py-2 font-bold"
                    >
                      <option value="escpos_tcp">ESC/POS TCP</option>
                      <option value="windows_spooler">Windows Spooler</option>
                      <option value="cups_lp">CUPS / LP</option>
                    </select>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold block mb-1">الطابعة الاحتياطية عند التوقف (Fallback)</label>
                  <select
                    value={printerForm.fallbackPrinterId}
                    onChange={(e) => setPrinterForm({ ...printerForm, fallbackPrinterId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="">-- بدون طابعة احتياطية --</option>
                    {printers
                      .filter((x: any) => !editingPrinter || x.id !== editingPrinter.id)
                      .map((x: any) => (
                        <option key={x.id} value={x.id}>
                          {x.printerName} ({x.ipOrPath})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printerForm.isActive}
                    onChange={(e) => setPrinterForm({ ...printerForm, isActive: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>الطابعة مفعّلة</span>
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printerForm.isDefault}
                    onChange={(e) => setPrinterForm({ ...printerForm, isDefault: e.target.checked })}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span>الطابعة الافتراضية لفواتير الكاشير</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button type="button" onClick={() => setShowPrinterModal(false)} className="px-4 py-2 text-slate-600 font-bold">
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savePrinterMutation.isPending}
                  className="px-5 py-2 bg-emerald-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ الطابعة
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Delete Dependency Confirmation */}
        {deleteConfirm && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 text-xs shadow-2xl">
              <div className="flex items-center gap-2 text-rose-700 font-black text-sm">
                <AlertTriangle className="w-5 h-5" />
                <span>تنبيه: الطابعة مرتبطة بعناصر نشطة</span>
              </div>
              <p className="text-slate-600">
                الطابعة <strong>{deleteConfirm.printer.printerName}</strong> مرتبطة حالياً بما يلي:
              </p>
              <ul className="list-disc pr-5 space-y-1 text-slate-700">
                {deleteConfirm.dependencies.departments?.length > 0 && (
                  <li>أقسام: {deleteConfirm.dependencies.departments.join("، ")}</li>
                )}
                {deleteConfirm.dependencies.devices?.length > 0 && (
                  <li>أجهزة كاشير: {deleteConfirm.dependencies.devices.join("، ")}</li>
                )}
                {deleteConfirm.dependencies.pendingJobsCount > 0 && (
                  <li>مهام طباعة قيد الانتظار: {deleteConfirm.dependencies.pendingJobsCount}</li>
                )}
              </ul>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setDeleteConfirm(null)} className="px-4 py-2 font-bold text-slate-600">
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => deletePrinterMutation.mutate({ id: deleteConfirm.printer.id, force: true })}
                  className="px-4 py-2 bg-rose-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  تأكيد الحذف وفك الارتباط
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Print Template Preview */}
        {previewData && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-3xl w-full max-h-[85vh] flex flex-col space-y-4 shadow-2xl">
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="text-sm font-black text-slate-900">
                  معاينة قوالب الطباعة على: {previewData.printer?.printerName}
                </h3>
                <button type="button" onClick={() => setPreviewData(null)} className="text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto text-xs">
                <div className="space-y-2">
                  <div className="font-bold text-blue-700">1. فاتورة العميل (شاملة الأسعار والضريبة والإجمالي)</div>
                  <pre className="bg-slate-950 text-emerald-300 p-4 rounded-xl font-mono text-[11px] whitespace-pre-wrap overflow-x-auto">
                    {previewData.customerReceiptPreview}
                  </pre>
                </div>
                <div className="space-y-2">
                  <div className="font-bold text-amber-700">2. تذكرة القسم / المطبخ (الأصناف والكميات بدون أسعار)</div>
                  <pre className="bg-slate-950 text-amber-200 p-4 rounded-xl font-mono text-[11px] whitespace-pre-wrap overflow-x-auto">
                    {previewData.kotPreview}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Reassign Print Job */}
        {reassignJob && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 text-xs shadow-2xl">
              <h3 className="text-sm font-black text-slate-900">
                إعادة توجيه مهمة الفاتورة #{reassignJob.invoiceNumber}
              </h3>
              <select
                value={reassignPrinterId}
                onChange={(e) => setReassignPrinterId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
              >
                <option value="">اختر الطابعة البديلة...</option>
                {printers.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.printerName} ({p.status})
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReassignJob(null)} className="px-4 py-2 font-bold text-slate-600">
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={!reassignPrinterId || reassignJobMutation.isPending}
                  onClick={() =>
                    reassignJobMutation.mutate({ jobId: reassignJob.id, targetPrinterId: Number(reassignPrinterId) })
                  }
                  className="px-4 py-2 bg-blue-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  تحويل وطباعة الآن
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Reprint Reason */}
        {reprintJob && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                reprintJobMutation.mutate({ jobId: reprintJob.id, reason: reprintReason });
              }}
              className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 text-xs shadow-2xl"
            >
              <h3 className="text-sm font-black text-slate-900">
                إعادة طباعة الفاتورة #{reprintJob.invoiceNumber}
              </h3>
              <div>
                <label className="font-bold block mb-1">سبب إعادة الطباعة (إلزامي للرقابة) *</label>
                <input
                  required
                  value={reprintReason}
                  onChange={(e) => setReprintReason(e.target.value)}
                  placeholder="مثال: انقطاع الورق / تلف التذكرة"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReprintJob(null)} className="px-4 py-2 font-bold text-slate-600">
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={!reprintReason.trim() || reprintJobMutation.isPending}
                  className="px-4 py-2 bg-amber-500 text-slate-950 rounded-xl font-black cursor-pointer"
                >
                  تأكيد وإعادة الطباعة
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Job Attempts History */}
        {attemptsJob && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-lg w-full space-y-4 text-xs shadow-2xl">
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="text-sm font-black">محاولات طباعة الفاتورة #{attemptsJob.invoiceNumber}</h3>
                <button type="button" onClick={() => setAttemptsJob(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto space-y-2">
                {attemptsList.length === 0 ? (
                  <p className="text-center text-slate-400 py-6">لا توجد محاولات مسجلة بعد</p>
                ) : (
                  attemptsList.map((a) => (
                    <div key={a.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                      <div className="flex justify-between font-bold">
                        <span>
                          محاولة #{a.attempt_number} — {a.printer_name}
                        </span>
                        <span className={a.status === "success" ? "text-emerald-600" : "text-rose-600"}>{a.status}</span>
                      </div>
                      <div className="text-slate-500 font-mono">
                        {a.protocol} &bull; {a.delivery_confirmation} &bull; {a.duration_ms}ms
                      </div>
                      {a.error_message && <div className="text-rose-600">{a.error_message}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
