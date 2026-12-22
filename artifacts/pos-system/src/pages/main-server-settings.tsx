import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin-layout";
import { apiFetch } from "@/lib/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  Server,
  Database,
  HardDrive,
  Network,
  RefreshCw,
  Power,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Settings,
  Download,
  Terminal,
  Activity,
  Router,
  Printer,
  MonitorDown,
  Clock,
  Sliders,
} from "lucide-react";

export default function MainServerSettingsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [copiedIp, setCopiedIp] = useState(false);
  const [probeIp, setProbeIp] = useState("");
  const [probeResult, setProbeResult] = useState<any>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);

  // Editable config state
  const [serverName, setServerName] = useState("");
  const [serverMode, setServerMode] = useState("central_server");
  const [internalPort, setInternalPort] = useState("3000");
  const [staticIpHint, setStaticIpHint] = useState("");
  const [heartbeatIntervalSec, setHeartbeatIntervalSec] = useState("15");
  const [heartbeatTimeoutSec, setHeartbeatTimeoutSec] = useState("60");
  const [autoStartWindows, setAutoStartWindows] = useState(true);
  const [requireRegisteredClients, setRequireRegisteredClients] = useState(true);
  const [kotShowPrices, setKotShowPrices] = useState(false);
  const [installerPairingCode, setInstallerPairingCode] = useState("");

  const { data: serverData, isLoading, refetch } = useQuery({
    queryKey: ["lan-server-info"],
    queryFn: () => apiFetch("/api/lan/server-info"),
    refetchInterval: 10000,
  });

  useEffect(() => {
    if (serverData) {
      setServerName(serverData.serverName || "");
      setServerMode(serverData.config?.serverMode || serverData.serverMode || "central_server");
      setInternalPort(String(serverData.config?.internalPort || serverData.internalPort || 3000));
      setStaticIpHint(serverData.staticIpHint || "");
      setHeartbeatIntervalSec(String(serverData.config?.heartbeatIntervalSec ?? 15));
      setHeartbeatTimeoutSec(String(serverData.config?.heartbeatTimeoutSec ?? 60));
      setAutoStartWindows(Boolean(serverData.config?.autoStartWindows));
      setRequireRegisteredClients(serverData.config?.requireRegisteredClients !== false);
      setKotShowPrices(Boolean(serverData.config?.kotShowPrices));
    }
  }, [serverData]);

  const saveSettingsMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await apiFetch("/api/lan/server-settings", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      // Sync Windows Auto-Start inside Electron when running on Windows Desktop
      const electron = (window as any).electronAPI;
      if (electron && typeof electron.setAutoStart === "function" && payload.autoStartWindows !== undefined) {
        try {
          await electron.setAutoStart(Boolean(payload.autoStartWindows));
        } catch {}
      }
      return res;
    },
    onSuccess: (res) => {
      toast({
        title: "تم حفظ إعدادات الجهاز الرئيسي",
        description: res?.message || "تم تحديث إعدادات Central Server Mode بنجاح",
      });
      queryClient.invalidateQueries({ queryKey: ["lan-server-info"] });
      refetch();
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "خطأ في حفظ الإعدادات",
        description: err?.message || "تعذر حفظ إعدادات الخادم",
      });
    },
  });

  const restartMutation = useMutation({
    mutationFn: () => apiFetch("/api/lan/restart-service", { method: "POST" }),
    onSuccess: (res) => {
      setConfirmRestart(false);
      toast({
        title: "تمت إعادة تهيئة الخدمة بأمان",
        description: res?.message || "يعمل الخادم ومحرك الطباعة الآن بشكل طبيعي",
      });
      refetch();
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "تعذر إعادة التشغيل",
        description: err?.message || "حدث خطأ أثناء إعادة تشغيل خدمة الخادم",
      });
    },
  });

  const handleCopyIp = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIp(true);
    setTimeout(() => setCopiedIp(false), 2000);
  };

  const handleSaveAllSettings = (e: React.FormEvent) => {
    e.preventDefault();
    saveSettingsMutation.mutate({
      serverName,
      serverMode,
      internalPort: Number(internalPort) || 3000,
      staticIpHint,
      heartbeatIntervalSec: Number(heartbeatIntervalSec) || 15,
      heartbeatTimeoutSec: Number(heartbeatTimeoutSec) || 60,
      autoStartWindows,
      requireRegisteredClients,
      kotShowPrices,
    });
  };

  const handleDownloadClientInstaller = () => {
    const codeQuery = installerPairingCode.trim()
      ? `?pairingCode=${encodeURIComponent(installerPairingCode.trim().toUpperCase())}`
      : "";
    const url = `/api/lan/client-installer/script${codeQuery}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = "OmniFly-Pro-Client-Setup.bat";
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast({
      title: "تم تنزيل برنامج تثبيت الجهاز الفرعي",
      description: "قم بتشغيل الملف OmniFly-Pro-Client-Setup.bat على جهاز الكاشير لإنشاء الاختصار والربط بدون قاعدة بيانات محلية.",
    });
  };

  const handleCreateShortcut = async () => {
    const electron = (window as any).electronAPI;
    if (electron && typeof electron.createDesktopShortcut === "function") {
      try {
        const res = await electron.createDesktopShortcut({
          name: "OmniFly Pro Main Server",
          mode: "server",
          serverUrl: serverData?.serverUrl || `http://${serverData?.primaryIp || "127.0.0.1"}:${serverData?.port || 3000}`,
        });
        if (res?.ok) {
          toast({
            title: "تم إنشاء اختصار سطح المكتب بنجاح",
            description: res.path || "OmniFly Pro على سطح المكتب",
          });
          return;
        }
      } catch {}
    }
    handleDownloadClientInstaller();
  };

  const handleProbeIp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!probeIp.trim()) return;
    setIsProbing(true);
    try {
      const data = await apiFetch("/api/lan/probe", {
        method: "POST",
        body: JSON.stringify({ targetIp: probeIp.trim(), port: Number(internalPort) || 3000 }),
      });
      setProbeResult(data);
    } catch (err: any) {
      setProbeResult({ error: err.message, isReachable: false });
    } finally {
      setIsProbing(false);
    }
  };

  const formatUptime = (seconds: number) => {
    const days = Math.floor(seconds / 86400);
    const hrs = Math.floor((seconds % 86400) / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (days > 0) return `${days} يوم، ${hrs} ساعة، ${mins} دقيقة`;
    if (hrs > 0) return `${hrs} ساعة، ${mins} دقيقة`;
    return `${mins} دقيقة، ${secs} ثانية`;
  };

  const electronApi = typeof window !== "undefined" ? (window as any).electronAPI : null;

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-7xl mx-auto pb-12" dir="rtl">
        {/* Header Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md">
              <Server className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900">
                الجهاز الرئيسي وخدمة الخادم (Central Server Mode)
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                إدارة خادم النظام المحلي، قاعدة البيانات المركزية، توزيع تطبيق الكاشير، وسجل تشغيل الخدمة
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => refetch()}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span>تحديث الحالة</span>
            </button>

            {!confirmRestart ? (
              <button
                type="button"
                onClick={() => setConfirmRestart(true)}
                className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
              >
                <Power className="w-3.5 h-3.5 text-rose-600" />
                <span>إعادة تشغيل الخدمة</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-300 px-3 py-1.5 rounded-xl">
                <span className="text-[11px] font-bold text-rose-800">تأكيد إعادة التشغيل؟</span>
                <button
                  type="button"
                  onClick={() => restartMutation.mutate()}
                  disabled={restartMutation.isPending}
                  className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  نعم، أعد التشغيل
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRestart(false)}
                  className="px-2 py-1 text-slate-600 text-[11px] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}

            {electronApi?.quitMasterServer && (
              <button
                type="button"
                onClick={() => electronApi.quitMasterServer()}
                className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                title="إيقاف خدمة الخادم وإغلاق التطبيق إدارياً"
              >
                إيقاف إداري
              </button>
            )}
          </div>
        </div>

        {/* Top 4 Metric Overview Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-600">حالة الخادم والخدمة</span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <div className="text-xl font-black text-slate-900 mb-1 flex items-center gap-2">
              <Activity className="w-5 h-5 text-emerald-600" />
              <span>Central Server نشط</span>
            </div>
            <p className="text-[11px] text-slate-500">
              المنفذ: <span className="font-mono font-bold text-blue-600">{serverData?.port || 3000}</span> &bull; مستمر بالخلفية
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-600">عنوان الخادم (LAN IP)</span>
              <Network className="w-4 h-4 text-blue-500" />
            </div>
            <div className="text-lg font-mono font-black text-blue-600 mb-1 dir-ltr flex items-center justify-between">
              <span>{serverData?.primaryIp || "127.0.0.1"}</span>
              <button
                type="button"
                onClick={() =>
                  handleCopyIp(`http://${serverData?.primaryIp || "127.0.0.1"}:${serverData?.port || 3000}`)
                }
                className="p-1 hover:bg-blue-50 text-blue-600 rounded-md transition-colors cursor-pointer"
                title="نسخ رابط الخادم"
              >
                {copiedIp ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              المضيف: <span className="font-bold text-slate-700">{serverData?.hostname || "localhost"}</span>
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-600">قاعدة البيانات المركزية</span>
              <Database className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-xl font-black text-slate-900 mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <span>SQLite WAL سليم</span>
            </div>
            <p className="text-[11px] text-slate-500">
              الحجم: <span className="font-bold text-slate-700">{serverData?.database?.sizeMb ?? 0} MB</span> &bull;{" "}
              {serverData?.database?.integrityCheck || "ok"}
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-600">الأجهزة والطابعات</span>
              <Printer className="w-4 h-4 text-purple-500" />
            </div>
            <div className="text-lg font-black text-slate-900 mb-1 flex items-center gap-2">
              <span className="text-emerald-600">{serverData?.stats?.onlineDevices ?? 0} أجهزة</span>
              <span className="text-slate-300">/</span>
              <span className="text-blue-600">{serverData?.stats?.onlinePrinters ?? 0} طابعات</span>
            </div>
            <p className="text-[11px] text-slate-500">
              قيد انتظار الطباعة:{" "}
              <span className="font-bold text-amber-600">{serverData?.stats?.pendingPrintJobs ?? 0}</span> &bull; فاشلة:{" "}
              <span className="font-bold text-rose-600">{serverData?.stats?.failedPrintJobs ?? 0}</span>
            </p>
          </div>
        </div>

        {/* Central Server Mode Configuration Form */}
        <form onSubmit={handleSaveAllSettings} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-5 h-5 text-blue-600" />
              <h2 className="text-sm font-black text-slate-900">إعدادات وضع الخادم المركزي والتشغيل والاتصالات</h2>
            </div>
            <button
              type="submit"
              disabled={saveSettingsMutation.isPending}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition-colors shadow-xs cursor-pointer"
            >
              {saveSettingsMutation.isPending ? "جاري الحفظ..." : "حفظ جميع الإعدادات"}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">اسم الجهاز الرئيسي المخصص:</label>
              <input
                type="text"
                value={serverName}
                onChange={(e) => setServerName(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-hidden focus:border-blue-500"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">وضع التشغيل (Operating Mode):</label>
              <select
                value={serverMode}
                onChange={(e) => setServerMode(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-hidden focus:border-blue-500"
              >
                <option value="central_server">Central Server Mode (الجهاز الرئيسي المركزي)</option>
                <option value="standalone">تشغيل مفرد (Standalone)</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">عنوان IP ثابت مقترح (Static IP Hint):</label>
              <input
                type="text"
                dir="ltr"
                value={staticIpHint}
                onChange={(e) => setStaticIpHint(e.target.value)}
                placeholder="اختياري مثل 192.168.1.100"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 outline-hidden focus:border-blue-500"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">منفذ الاتصال الداخلي (Port):</label>
              <input
                type="number"
                min={1024}
                max={65535}
                value={internalPort}
                onChange={(e) => setInternalPort(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 outline-hidden focus:border-blue-500"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">فترة إرسال نبض الاتصال Heartbeat (ثانية):</label>
              <input
                type="number"
                min={5}
                max={120}
                value={heartbeatIntervalSec}
                onChange={(e) => setHeartbeatIntervalSec(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 outline-hidden focus:border-blue-500"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">مهلة اعتبار الجهاز غير متصل (ثانية):</label>
              <input
                type="number"
                min={15}
                max={600}
                value={heartbeatTimeoutSec}
                onChange={(e) => setHeartbeatTimeoutSec(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 outline-hidden focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={autoStartWindows}
                onChange={(e) => setAutoStartWindows(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <div>
                <div className="font-bold text-slate-800">تشغيل تلقائي مع بدء Windows</div>
                <div className="text-[11px] text-slate-500">تشغيل الخادم وواجهة النظام عند تسجيل الدخول</div>
              </div>
            </label>

            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={requireRegisteredClients}
                onChange={(e) => setRequireRegisteredClients(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <div>
                <div className="font-bold text-slate-800">منع الأجهزة غير المسجلة أو المعطلة</div>
                <div className="text-[11px] text-slate-500">إلزام الربط والموافقة من الجهاز الرئيسي</div>
              </div>
            </label>

            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={kotShowPrices}
                onChange={(e) => setKotShowPrices(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <div>
                <div className="font-bold text-slate-800">إظهار الأسعار في تذاكر الأقسام افتراضياً</div>
                <div className="text-[11px] text-slate-500">الافتراضي: تذاكر التحضير بدون أسعار</div>
              </div>
            </label>
          </div>

          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="flex justify-between sm:block">
              <span className="text-slate-500 block">مدة التشغيل المتواصل:</span>
              <span className="font-bold text-slate-800">{formatUptime(serverData?.uptimeSeconds || 0)}</span>
            </div>
            <div className="flex justify-between sm:block">
              <span className="text-slate-500 block">تاريخ بدء الخدمة الحالي:</span>
              <span className="font-mono text-slate-700 dir-ltr">
                {serverData?.startTime ? new Date(serverData.startTime).toLocaleString("ar-SA") : "-"}
              </span>
            </div>
            <div className="flex justify-between sm:block">
              <span className="text-slate-500 block">قفل النسخ المتعارضة (Single Instance):</span>
              <span className="font-bold text-emerald-700">مفعل &bull; لا يعتمد بقاء الخادم على إغلاق النافذة</span>
            </div>
          </div>
        </form>

        {/* Desktop Client Distribution & Shortcut Creation */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <MonitorDown className="w-5 h-5 text-emerald-600" />
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  توزيع تطبيق سطح المكتب للأجهزة التابعة وإنشاء الاختصارات (Desktop Client)
                </h2>
                <p className="text-[11px] text-slate-500">
                  نسخة Client خفيفة ترتبط مباشرة بالجهاز الرئيسي ولا تنشئ قاعدة بيانات محلية متعارضة
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCreateShortcut}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer border border-slate-200"
            >
              إعادة إنشاء اختصار سطح المكتب
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end text-xs">
            <div className="lg:col-span-4">
              <label className="font-bold text-slate-700 block mb-1">
                رابط التحميل والتشغيل الداخلي الآمن:
              </label>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="font-mono font-bold text-blue-700 dir-ltr truncate flex-1">
                  {serverData?.serverUrl || "http://127.0.0.1:3000"}/api/lan/client-installer/script
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyIp(
                      `${serverData?.serverUrl || "http://127.0.0.1:3000"}/api/lan/client-installer/script`
                    )
                  }
                  className="text-blue-600 hover:text-blue-800 p-1 cursor-pointer"
                  title="نسخ الرابط"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-4">
              <label className="font-bold text-slate-700 block mb-1">
                رمز ربط مؤقت مدمج مع المثبت (اختياري):
              </label>
              <input
                type="text"
                dir="ltr"
                value={installerPairingCode}
                onChange={(e) => setInstallerPairingCode(e.target.value.toUpperCase())}
                placeholder="مثال: OMNI-A1B2-C3D4"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 outline-hidden focus:border-emerald-500"
              />
            </div>

            <div className="lg:col-span-4">
              <button
                type="button"
                onClick={handleDownloadClientInstaller}
                className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تنزيل حزمة تثبيت Desktop Client (.bat)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Network Interfaces Table */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Network className="w-5 h-5 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">
              عناوين بطاقات الشبكة المتاحة على الجهاز الرئيسي
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                  <th className="p-3">كرت الشبكة</th>
                  <th className="p-3">عنوان IP</th>
                  <th className="p-3">قناع الشبكة</th>
                  <th className="p-3">MAC</th>
                  <th className="p-3 text-center">رابط الأجهزة الفرعية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {serverData?.networkInterfaces?.map((iface: any, idx: number) => {
                  const url = `http://${iface.address}:${serverData?.port || 3000}`;
                  const isPrimary = iface.address === serverData?.primaryIp;
                  return (
                    <tr key={`iface-${idx}`} className={isPrimary ? "bg-blue-50/40" : "hover:bg-slate-50/80"}>
                      <td className="p-3 font-bold text-slate-800 flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${isPrimary ? "bg-emerald-500" : "bg-slate-400"}`} />
                        <span>{iface.name}</span>
                        {isPrimary && (
                          <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-extrabold">
                            الرئيسي
                          </span>
                        )}
                      </td>
                      <td className="p-3 font-mono font-bold text-slate-900 dir-ltr">{iface.address}</td>
                      <td className="p-3 font-mono text-slate-600 dir-ltr">{iface.netmask}</td>
                      <td className="p-3 font-mono text-slate-500 dir-ltr">{iface.mac || "-"}</td>
                      <td className="p-3 text-center">
                        <div className="inline-flex items-center gap-2 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                          <span className="font-mono text-slate-800 dir-ltr">{url}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyIp(url)}
                            className="text-blue-600 hover:text-blue-700 p-0.5 cursor-pointer"
                            title="نسخ الرابط"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Probe & Server Lifecycle Logs */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Terminal className="w-5 h-5 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">فحص اتصال الأجهزة عبر الشبكة (LAN Probe)</h2>
            </div>
            <form onSubmit={handleProbeIp} className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                value={probeIp}
                onChange={(e) => setProbeIp(e.target.value)}
                placeholder="192.168.1.150"
                className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 outline-hidden focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={isProbing}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? "animate-spin" : ""}`} />
                <span>فحص الآن</span>
              </button>
            </form>

            {probeResult && (
              <div
                className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                  probeResult.isReachable
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-rose-50 border-rose-200 text-rose-900"
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {probeResult.isReachable ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                  )}
                  <span>
                    {probeResult.isReachable
                      ? `العنوان (${probeResult.ip}) متاح على الشبكة`
                      : `تعذر الوصول إلى (${probeResult.ip})`}
                  </span>
                </div>
                {probeResult.latencyMs !== undefined && (
                  <div>
                    زمن الاستجابة: <span className="font-bold font-mono">{probeResult.latencyMs} ms</span>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <Router className="w-4 h-4 text-amber-600" />
                <span>توصيات الشبكة المحلية:</span>
              </div>
              {serverData?.recommendations?.map((rec: string, i: number) => (
                <div key={i} className="flex items-start gap-2 text-[11px]">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                  <span>{rec}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Clock className="w-5 h-5 text-blue-600" />
              <h2 className="text-sm font-bold text-slate-900">سجل تشغيل وإعادة تشغيل الخادم (Lifecycle Logs)</h2>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {(serverData?.lifecycleLogs || []).length === 0 ? (
                <p className="text-center text-slate-400 py-8">لا توجد سجلات بعد</p>
              ) : (
                serverData.lifecycleLogs.map((log: any) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold ml-2">
                        {log.event_type}
                      </span>
                      <span className="font-bold text-slate-800">{log.details}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap dir-ltr">
                      {new Date(log.created_at).toLocaleString("ar-SA")}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
