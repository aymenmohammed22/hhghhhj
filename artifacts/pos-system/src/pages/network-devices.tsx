import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin-layout";
import { apiFetch } from "@/lib/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  Laptop,
  Search,
  RefreshCw,
  Edit2,
  Trash2,
  Ban,
  Radio,
  LogOut,
  History,
  Plus,
  Network,
  Check,
  X,
  UserCheck,
  KeyRound,
  Link2,
  Unlink,
  Copy,
  Printer,
  MapPin,
  Download,
} from "lucide-react";

export default function NetworkDevicesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeTab, setActiveTab] = useState<"devices" | "tokens" | "requests" | "discovery">("devices");

  const [selectedDevice, setSelectedDevice] = useState<any>(null);
  const [deviceLogs, setDeviceLogs] = useState<any>(null);
  const [showLogsModal, setShowLogsModal] = useState(false);

  // Add device modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    deviceName: "",
    deviceId: "",
    ipAddress: "",
    location: "صالة البيع",
    deviceRole: "cashier",
    assignedCashierName: "",
    assignedPrinterId: "",
    notes: "",
  });

  // Edit device modal
  const [editModalDev, setEditModalDev] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    deviceName: "",
    ipAddress: "",
    location: "",
    deviceRole: "cashier",
    assignedCashierName: "",
    assignedPrinterId: "",
    notes: "",
  });

  // Issued pairing code modal
  const [issuedCodeModal, setIssuedCodeModal] = useState<{ code: string; deviceName?: string; expiresAt?: string } | null>(
    null
  );

  // Generate standalone pairing token form
  const [tokenForm, setTokenForm] = useState({
    deviceName: "",
    location: "صالة البيع",
    deviceRole: "cashier",
    assignedCashierName: "",
    assignedPrinterId: "",
    expiresInMinutes: "120",
  });

  const { data: devicesData, isLoading, refetch } = useQuery({
    queryKey: ["lan-devices-list"],
    queryFn: () => apiFetch("/api/lan/devices"),
    refetchInterval: 8000,
  });

  const { data: printersList = [] } = useQuery<any[]>({
    queryKey: ["central-printers-list"],
    queryFn: () => apiFetch("/api/central-printers"),
  });

  const { data: discoveryData, isFetching: isScanning, refetch: scanNetwork } = useQuery({
    queryKey: ["lan-discovery-scan"],
    queryFn: () => apiFetch("/api/lan/discover"),
    enabled: activeTab === "discovery",
  });

  const addDeviceMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch("/api/lan/devices", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setShowAddModal(false);
      setAddForm({
        deviceName: "",
        deviceId: "",
        ipAddress: "",
        location: "صالة البيع",
        deviceRole: "cashier",
        assignedCashierName: "",
        assignedPrinterId: "",
        notes: "",
      });
      if (res?.pairingCode) {
        setIssuedCodeModal({ code: res.pairingCode, deviceName: res.device?.device_name });
      }
      toast({ title: "تمت إضافة الجهاز بنجاح", description: res?.message });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "تعذر إضافة الجهاز", description: err?.message });
    },
  });

  const updateDeviceMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) =>
      apiFetch(`/api/lan/devices/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      setEditModalDev(null);
      toast({ title: "تم تحديث بيانات الجهاز بنجاح" });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "فشل التحديث", description: err?.message });
    },
  });

  const createTokenMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch("/api/lan/pairing-tokens", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setIssuedCodeModal({
        code: res.tokenRecord?.token,
        deviceName: res.tokenRecord?.device_name,
        expiresAt: res.tokenRecord?.expires_at,
      });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "تعذر إنشاء رمز الربط", description: err?.message });
    },
  });

  const revokeTokenMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/pairing-tokens/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast({ title: "تم إلغاء رمز الربط" });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
  });

  const relinkMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/devices/${id}/relink`, { method: "POST" }),
    onSuccess: (res) => {
      setIssuedCodeModal({ code: res.pairingCode, expiresAt: res.expiresAt });
      toast({ title: "تم إصدار رمز إعادة الربط للجهاز الجديد", description: res?.message });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
  });

  const unlinkMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/devices/${id}/unlink`, { method: "POST" }),
    onSuccess: (res) => {
      toast({ title: "تم إلغاء ربط الجهاز", description: res?.message });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/devices/${id}/approve`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] }),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/api/lan/devices/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "تم الرفض بواسطة المدير" }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] }),
  });

  const toggleBlockMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/devices/${id}/toggle-block`, { method: "POST" }),
    onSuccess: (res) => {
      toast({ title: res?.message || "تم تغيير حالة الجهاز" });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
  });

  const deleteDeviceMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/devices/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast({ title: "تم حذف سجل الجهاز" });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
  });

  const terminateSessionMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/lan/devices/${id}/terminate-session`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "تم إنهاء الجلسة النشطة على الجهاز" });
      queryClient.invalidateQueries({ queryKey: ["lan-devices-list"] });
    },
  });

  const viewDeviceLogs = async (dev: any) => {
    setSelectedDevice(dev);
    try {
      const data = await apiFetch(`/api/lan/devices/${dev.id}/logs`);
      setDeviceLogs(data);
      setShowLogsModal(true);
    } catch {}
  };

  const devices: any[] = devicesData?.devices || [];
  const pairingTokens: any[] = devicesData?.pairingTokens || [];
  const pendingRequests: any[] = devices.filter((d) => d.status === "pending");

  const filteredDevices = devices.filter((d) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      !q ||
      d.device_name?.toLowerCase().includes(q) ||
      d.device_id?.toLowerCase().includes(q) ||
      d.ip_address?.includes(searchTerm) ||
      d.location?.toLowerCase().includes(q) ||
      d.assigned_cashier_name?.toLowerCase().includes(q) ||
      d.last_username?.toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (statusFilter === "all") return true;
    if (statusFilter === "online") return d.is_active_now === 1;
    if (statusFilter === "offline") return d.is_active_now === 0 && d.status === "approved";
    if (statusFilter === "pending") return d.status === "pending";
    if (statusFilter === "blocked") return d.status === "blocked" || d.status === "disabled";
    return true;
  });

  const totalCount = devices.length;
  const onlineCount = devices.filter((d) => d.is_active_now === 1).length;
  const offlineCount = devices.filter((d) => d.status === "approved" && d.is_active_now === 0).length;
  const pendingCount = pendingRequests.length;
  const blockedCount = devices.filter((d) => d.status === "blocked" || d.status === "disabled").length;

  const copyText = (txt: string) => {
    navigator.clipboard.writeText(txt);
    toast({ title: "تم النسخ إلى الحافظة", description: txt });
  };

  const downloadInstallerWithCode = (code?: string) => {
    const a = document.createElement("a");
    a.href = `/api/lan/client-installer/script${code ? `?pairingCode=${encodeURIComponent(code)}` : ""}`;
    a.download = "OmniFly-Pro-Client-Setup.bat";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-7xl mx-auto pb-12" dir="rtl">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md">
              <Laptop className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900">إدارة أجهزة الكاشير والشبكة</h1>
              <p className="text-xs text-slate-500 font-medium">
                إضافة أجهزة الكاشير، إصدار رموز الربط المؤقتة، تخصيص طابعات الفواتير، التفعيل/التعطيل وإعادة الربط
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة جهاز كاشير جديد</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("tokens")}
              className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>رموز الربط المؤقتة</span>
            </button>

            <button
              type="button"
              onClick={() => refetch()}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {/* 5 Stats Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          <div
            onClick={() => setStatusFilter("all")}
            className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${
              statusFilter === "all" ? "bg-blue-50/70 border-blue-300 ring-2 ring-blue-500/20" : "bg-white border-slate-200"
            }`}
          >
            <div className="text-slate-500 text-xs font-bold mb-1">إجمالي الأجهزة</div>
            <div className="text-2xl font-black text-slate-900">{totalCount}</div>
          </div>

          <div
            onClick={() => setStatusFilter("online")}
            className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${
              statusFilter === "online" ? "bg-emerald-50 border-emerald-300 ring-2 ring-emerald-500/20" : "bg-white border-slate-200"
            }`}
          >
            <div className="text-emerald-700 text-xs font-bold mb-1 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>متصل لحظياً</span>
            </div>
            <div className="text-2xl font-black text-emerald-600">{onlineCount}</div>
          </div>

          <div
            onClick={() => setStatusFilter("offline")}
            className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${
              statusFilter === "offline" ? "bg-slate-100 border-slate-300" : "bg-white border-slate-200"
            }`}
          >
            <div className="text-slate-500 text-xs font-bold mb-1">غير متصل</div>
            <div className="text-2xl font-black text-slate-600">{offlineCount}</div>
          </div>

          <div
            onClick={() => setStatusFilter("pending")}
            className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${
              statusFilter === "pending" || pendingCount > 0 ? "bg-amber-50 border-amber-300" : "bg-white border-slate-200"
            }`}
          >
            <div className="text-amber-800 text-xs font-bold mb-1">بانتظار الموافقة</div>
            <div className="text-2xl font-black text-amber-600">{pendingCount}</div>
          </div>

          <div
            onClick={() => setStatusFilter("blocked")}
            className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${
              statusFilter === "blocked" ? "bg-rose-50 border-rose-300" : "bg-white border-slate-200"
            }`}
          >
            <div className="text-rose-700 text-xs font-bold mb-1">معطل / ملغى الربط</div>
            <div className="text-2xl font-black text-rose-600">{blockedCount}</div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab("devices")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "devices" ? "bg-blue-600 text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            <span>أجهزة الكاشير ({devices.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("tokens")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "tokens" ? "bg-amber-600 text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>رموز الربط المؤقتة ({pairingTokens.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "requests" ? "bg-rose-600 text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>طلبات الانضمام ({pendingCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("discovery")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 ${
              activeTab === "discovery" ? "bg-indigo-600 text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>اكتشاف الشبكة</span>
          </button>
        </div>

        {/* TAB 1: Devices Table */}
        {activeTab === "devices" && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="بحث باسم الجهاز، الموقع، IP، أو اسم الكاشير..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-3 py-1.5 text-xs text-slate-900 outline-hidden focus:border-blue-500"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 outline-hidden"
              >
                <option value="all">كافة الحالات</option>
                <option value="online">متصل حالياً</option>
                <option value="offline">غير متصل</option>
                <option value="pending">بانتظار الموافقة</option>
                <option value="blocked">معطل / ملغى الربط</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                    <th className="p-3">الجهاز والمعرف</th>
                    <th className="p-3">عنوان IP</th>
                    <th className="p-3">الموقع / الدور</th>
                    <th className="p-3">الكاشير المعيّن / الحالي</th>
                    <th className="p-3">طابعة الكاشير</th>
                    <th className="p-3">حالة الاتصال والتطبيق</th>
                    <th className="p-3">آخر اتصال</th>
                    <th className="p-3 text-center">إجراءات الإدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDevices.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        لا توجد أجهزة مطابقة للبحث
                      </td>
                    </tr>
                  ) : (
                    filteredDevices.map((dev) => {
                      const isOnline = dev.is_active_now === 1;
                      const isApproved = dev.status === "approved";
                      const isBlocked = dev.status === "blocked" || dev.status === "disabled";
                      const isPending = dev.status === "pending";

                      return (
                        <tr key={dev.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                  isOnline
                                    ? "bg-emerald-500 animate-pulse"
                                    : isApproved
                                    ? "bg-slate-300"
                                    : isPending
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                                }`}
                              />
                              <div>
                                <div className="font-bold text-slate-900">{dev.device_name}</div>
                                <div className="font-mono text-[10px] text-slate-400">{dev.device_id}</div>
                              </div>
                            </div>
                          </td>
                          <td className="p-3 font-mono font-bold text-slate-700 dir-ltr">{dev.ip_address}</td>
                          <td className="p-3">
                            <div className="font-bold text-slate-800 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              <span>{dev.location || "صالة البيع"}</span>
                            </div>
                            <span className="text-[10px] text-slate-500">{dev.device_role || "cashier"}</span>
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-700 flex items-center gap-1">
                              <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                              <span>{dev.last_username || dev.assigned_cashier_name || "غير محدد"}</span>
                            </div>
                          </td>
                          <td className="p-3">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                              <Printer className="w-3 h-3 text-indigo-600" />
                              <span>{dev.resolved_printer_name || dev.assigned_printer_name || "الافتراضية"}</span>
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="space-y-1">
                              {isOnline ? (
                                <span className="inline-block bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md text-[11px] font-bold">
                                  متصل ({dev.app_status || "running"})
                                </span>
                              ) : isApproved ? (
                                <span className="inline-block bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md text-[11px]">
                                  غير متصل ({dev.app_status || "stopped"})
                                </span>
                              ) : isPending ? (
                                <span className="inline-block bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-md text-[11px] font-bold">
                                  بانتظار الاعتماد
                                </span>
                              ) : (
                                <span className="inline-block bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-md text-[11px] font-bold">
                                  معطل / ملغى الربط
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-slate-500 text-[11px] dir-ltr">
                            {dev.last_seen_at ? new Date(dev.last_seen_at).toLocaleString("ar-SA") : "-"}
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              {isPending ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => approveMutation.mutate(dev.id)}
                                    className="p-1.5 bg-emerald-600 text-white rounded-lg cursor-pointer"
                                    title="اعتماد الجهاز"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => rejectMutation.mutate(dev.id)}
                                    className="p-1.5 bg-rose-600 text-white rounded-lg cursor-pointer"
                                    title="رفض"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditModalDev(dev);
                                      setEditForm({
                                        deviceName: dev.device_name || "",
                                        ipAddress: dev.ip_address || "",
                                        location: dev.location || "صالة البيع",
                                        deviceRole: dev.device_role || "cashier",
                                        assignedCashierName: dev.assigned_cashier_name || "",
                                        assignedPrinterId: dev.assigned_printer_id ? String(dev.assigned_printer_id) : "",
                                        notes: dev.notes || "",
                                      });
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                                    title="تعديل بيانات الجهاز والطابعة"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => relinkMutation.mutate(dev.id)}
                                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                    title="إعادة ربط الجهاز عند تغيير الكمبيوتر"
                                  >
                                    <Link2 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => unlinkMutation.mutate(dev.id)}
                                    className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                    title="إلغاء ربط الجهاز"
                                  >
                                    <Unlink className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => toggleBlockMutation.mutate(dev.id)}
                                    className={`p-1.5 rounded-lg cursor-pointer ${
                                      isBlocked ? "text-emerald-600 hover:bg-emerald-50" : "text-amber-600 hover:bg-amber-50"
                                    }`}
                                    title={isBlocked ? "تفعيل الجهاز" : "تعطيل الجهاز"}
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>

                                  {isOnline && (
                                    <button
                                      type="button"
                                      onClick={() => terminateSessionMutation.mutate(dev.id)}
                                      className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                      title="إنهاء الجلسة النشطة"
                                    >
                                      <LogOut className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => viewDeviceLogs(dev)}
                                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                    title="سجل نشاط الجهاز"
                                  >
                                    <History className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => deleteDeviceMutation.mutate(dev.id)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                    title="حذف الجهاز"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: Temporary Pairing Tokens */}
        {activeTab === "tokens" && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
              <h2 className="text-sm font-black text-slate-900">إنشاء رمز ربط مؤقت لجهاز كاشير</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                <input
                  type="text"
                  placeholder="اسم الجهاز (مثال: كاشير 2)"
                  value={tokenForm.deviceName}
                  onChange={(e) => setTokenForm({ ...tokenForm, deviceName: e.target.value })}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold"
                />
                <input
                  type="text"
                  placeholder="الموقع (مثال: الدور الثاني)"
                  value={tokenForm.location}
                  onChange={(e) => setTokenForm({ ...tokenForm, location: e.target.value })}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                />
                <input
                  type="text"
                  placeholder="اسم الكاشير المعيّن"
                  value={tokenForm.assignedCashierName}
                  onChange={(e) => setTokenForm({ ...tokenForm, assignedCashierName: e.target.value })}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                />
                <select
                  value={tokenForm.assignedPrinterId}
                  onChange={(e) => setTokenForm({ ...tokenForm, assignedPrinterId: e.target.value })}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold"
                >
                  <option value="">طابعة الكاشير الافتراضية</option>
                  {printersList.map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.printerName}
                    </option>
                  ))}
                </select>
                <select
                  value={tokenForm.expiresInMinutes}
                  onChange={(e) => setTokenForm({ ...tokenForm, expiresInMinutes: e.target.value })}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold"
                >
                  <option value="30">صالح لمدة 30 دقيقة</option>
                  <option value="120">صالح لمدة ساعتين</option>
                  <option value="1440">صالح لمدة 24 ساعة</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    createTokenMutation.mutate({
                      ...tokenForm,
                      assignedPrinterId: tokenForm.assignedPrinterId ? Number(tokenForm.assignedPrinterId) : null,
                      expiresInMinutes: Number(tokenForm.expiresInMinutes),
                    })
                  }
                  disabled={createTokenMutation.isPending}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl px-4 py-2 cursor-pointer"
                >
                  إصدار رمز ربط الآن
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                    <th className="p-3">رمز الربط</th>
                    <th className="p-3">الجهاز المستهدف</th>
                    <th className="p-3">الموقع / الكاشير</th>
                    <th className="p-3">الطابعة</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3">ينتهي في</th>
                    <th className="p-3 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pairingTokens.map((t) => {
                    const used = Boolean(t.used_at);
                    const revoked = Boolean(t.is_revoked);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-black text-blue-700 dir-ltr">{t.token}</td>
                        <td className="p-3 font-bold text-slate-800">{t.device_name || "جهاز عام"}</td>
                        <td className="p-3 text-slate-600">
                          {t.location || "-"} {t.assigned_cashier_name ? `(${t.assigned_cashier_name})` : ""}
                        </td>
                        <td className="p-3 text-slate-600">{t.assigned_printer_name || "الافتراضية"}</td>
                        <td className="p-3">
                          {revoked ? (
                            <span className="bg-rose-50 text-rose-700 px-2 py-0.5 rounded font-bold">ملغى</span>
                          ) : used ? (
                            <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded font-bold">
                              مستخدم ({t.used_by_device_id})
                            </span>
                          ) : (
                            <span className="bg-amber-50 text-amber-700 px-2 py-0.5 rounded font-bold">متاح للربط</span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-slate-500 dir-ltr">{t.expires_at}</td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => copyText(t.token)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                              title="نسخ الرمز"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {!used && !revoked && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => downloadInstallerWithCode(t.token)}
                                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                                  title="تنزيل مثبت Client بهذا الرمز"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => revokeTokenMutation.mutate(t.id)}
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                  title="إلغاء الرمز"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Pending Join Requests */}
        {activeTab === "requests" && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-800">طلبات الانضمام الواردة</h2>
            {pendingRequests.length === 0 ? (
              <div className="p-8 text-center text-slate-400">لا توجد طلبات معلقة حالياً.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingRequests.map((req) => (
                  <div key={req.id} className="p-4 rounded-xl border border-amber-300 bg-amber-50/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{req.device_name}</span>
                      <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-bold">
                        بانتظار الاعتماد
                      </span>
                    </div>
                    <div className="text-xs space-y-1 text-slate-600">
                      <div>IP: <span className="font-mono font-bold dir-ltr">{req.ip_address}</span></div>
                      <div>Device ID: <span className="font-mono">{req.device_id}</span></div>
                    </div>
                    <div className="flex items-center gap-2 pt-2 border-t border-amber-200">
                      <button
                        type="button"
                        onClick={() => approveMutation.mutate(req.id)}
                        className="flex-1 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                      >
                        موافقة واعتماد
                      </button>
                      <button
                        type="button"
                        onClick={() => rejectMutation.mutate(req.id)}
                        className="py-2 px-4 bg-rose-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                      >
                        رفض
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Network Discovery */}
        {activeTab === "discovery" && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">اكتشاف أجهزة الشبكة المحلية (LAN Discovery)</h2>
                <p className="text-xs text-slate-500">فحص النطاق المحلي لاكتشاف الأجهزة المتاحة</p>
              </div>
              <button
                type="button"
                onClick={() => scanNetwork()}
                disabled={isScanning}
                className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? "animate-spin" : ""}`} />
                <span>{isScanning ? "جاري الفحص..." : "فحص الشبكة"}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {discoveryData?.activeNodes?.map((node: any, idx: number) => (
                <div key={idx} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-800 dir-ltr">{node.ip}</span>
                    <span className="text-[10px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded font-bold">
                      {node.isThisServer ? "الجهاز الرئيسي" : node.isOmniFlyClient ? "OmniFly Client" : "جهاز شبكة"}
                    </span>
                  </div>
                  {node.device && <div className="text-[11px] text-slate-600">الجهاز: {node.device.device_name}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Modal: Add Device */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addDeviceMutation.mutate({
                  ...addForm,
                  assignedPrinterId: addForm.assignedPrinterId ? Number(addForm.assignedPrinterId) : null,
                });
              }}
              className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="text-sm font-black text-slate-900">إضافة جهاز كاشير جديد وإصدار رمز ربط</h3>
                <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">اسم الجهاز *</label>
                  <input
                    required
                    value={addForm.deviceName}
                    onChange={(e) => setAddForm({ ...addForm, deviceName: e.target.value })}
                    placeholder="مثال: كاشير الصالة 1"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">عنوان IP (اختياري)</label>
                  <input
                    dir="ltr"
                    value={addForm.ipAddress}
                    onChange={(e) => setAddForm({ ...addForm, ipAddress: e.target.value })}
                    placeholder="192.168.1.110"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">الموقع / الدور</label>
                  <input
                    value={addForm.location}
                    onChange={(e) => setAddForm({ ...addForm, location: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">وظيفة الجهاز (Role)</label>
                  <select
                    value={addForm.deviceRole}
                    onChange={(e) => setAddForm({ ...addForm, deviceRole: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="cashier">نقطة كاشير</option>
                    <option value="waiter_station">محطة كابتن / طاولات</option>
                    <option value="admin_station">محطة إدارية</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">اسم الكاشير المعيّن</label>
                  <input
                    value={addForm.assignedCashierName}
                    onChange={(e) => setAddForm({ ...addForm, assignedCashierName: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">طابعة فواتير العملاء المخصصة</label>
                  <select
                    value={addForm.assignedPrinterId}
                    onChange={(e) => setAddForm({ ...addForm, assignedPrinterId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="">الطابعة الرئيسية الافتراضية</option>
                    {printersList.map((p: any) => (
                      <option key={p.id} value={p.id}>
                        {p.printerName} ({p.ipOrPath})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-slate-600 font-bold">
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={addDeviceMutation.isPending}
                  className="px-5 py-2 bg-indigo-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  حفظ وإصدار رمز الربط
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Edit Device */}
        {editModalDev && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateDeviceMutation.mutate({
                  id: editModalDev.id,
                  data: {
                    ...editForm,
                    assignedPrinterId: editForm.assignedPrinterId ? Number(editForm.assignedPrinterId) : null,
                  },
                });
              }}
              className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="text-sm font-black text-slate-900">تعديل إعدادات الجهاز ({editModalDev.device_id})</h3>
                <button type="button" onClick={() => setEditModalDev(null)} className="text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">اسم الجهاز</label>
                  <input
                    required
                    value={editForm.deviceName}
                    onChange={(e) => setEditForm({ ...editForm, deviceName: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">عنوان IP</label>
                  <input
                    dir="ltr"
                    value={editForm.ipAddress}
                    onChange={(e) => setEditForm({ ...editForm, ipAddress: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">الموقع</label>
                  <input
                    value={editForm.location}
                    onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">الكاشير المعيّن</label>
                  <input
                    value={editForm.assignedCashierName}
                    onChange={(e) => setEditForm({ ...editForm, assignedCashierName: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold block mb-1">طابعة فواتير العملاء المخصصة لهذا الجهاز</label>
                  <select
                    value={editForm.assignedPrinterId}
                    onChange={(e) => setEditForm({ ...editForm, assignedPrinterId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold"
                  >
                    <option value="">الطابعة الافتراضية العامة</option>
                    {printersList.map((p: any) => (
                      <option key={p.id} value={p.id}>
                        {p.printerName} ({p.ipOrPath})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setEditModalDev(null)} className="px-4 py-2 text-slate-600 font-bold">
                  إلغاء
                </button>
                <button type="submit" className="px-5 py-2 bg-blue-600 text-white rounded-xl font-bold cursor-pointer">
                  حفظ التعديلات
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Issued Pairing Code */}
        {issuedCodeModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-slate-900 border-2 border-amber-500 text-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-center">
              <KeyRound className="w-10 h-10 text-amber-400 mx-auto" />
              <h3 className="text-base font-black">تم إصدار رمز الربط المؤقت بنجاح</h3>
              {issuedCodeModal.deviceName && (
                <p className="text-xs text-slate-300">الجهاز المستهدف: {issuedCodeModal.deviceName}</p>
              )}
              <div className="bg-slate-950 border border-slate-700 rounded-2xl p-4 font-mono text-2xl font-black tracking-widest text-amber-300 dir-ltr">
                {issuedCodeModal.code}
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                <button
                  type="button"
                  onClick={() => copyText(issuedCodeModal.code)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ الرمز</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadInstallerWithCode(issuedCodeModal.code)}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل المثبت بالرمز</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIssuedCodeModal(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Device Logs */}
        {showLogsModal && selectedDevice && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-2xl w-full shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b">
                <h3 className="text-sm font-bold text-slate-900">
                  سجل نشاط الجهاز: {selectedDevice.device_name} ({selectedDevice.ip_address})
                </h3>
                <button type="button" onClick={() => setShowLogsModal(false)} className="text-slate-400 p-1">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2 text-xs">
                {(deviceLogs?.logs || []).length === 0 ? (
                  <p className="text-center text-slate-400 py-6">لا توجد سجلات أحداث لهذا الجهاز بعد</p>
                ) : (
                  deviceLogs.logs.map((log: any, idx: number) => (
                    <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex justify-between">
                      <div>
                        <div className="font-bold text-slate-800">{log.event_type}</div>
                        <div className="text-slate-600 mt-0.5">{log.details}</div>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {new Date(log.created_at).toLocaleString("ar-SA")}
                      </div>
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
