import { useState } from "react";
import { Link } from "wouter";
import {
  Server,
  Wifi,
  Check,
  X,
  ExternalLink,
  Laptop,
  Radio,
  Printer,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { useLanSync, JoinRequestNotification } from "@/hooks/use-lan-sync";
import { useAuth } from "@/components/auth-provider";

export function LanConnectionBanner() {
  const { user } = useAuth();
  const {
    connectionState,
    serverInfo,
    isMainServer,
    deviceName,
    reconnectedNotice,
    pendingJoinRequest,
    lastPrintAlert,
    clearPendingJoinRequest,
    clearPrintAlert,
  } = useLanSync();

  const [isApproving, setIsApproving] = useState(false);
  const [showQuickDialog, setShowQuickDialog] = useState(false);

  const roleStr = ((user?.role as string) || "").toLowerCase();
  const isAdminOrDev =
    roleStr === "admin" ||
    roleStr === "developer" ||
    roleStr === "general_manager" ||
    roleStr === "manager" ||
    Boolean((user as any)?.is_system_admin) ||
    user?.username === "admin";

  const handleApprove = async (req: JoinRequestNotification) => {
    setIsApproving(true);
    try {
      const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token");
      const listRes = await fetch("/api/lan/devices", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (listRes.ok) {
        const data = await listRes.json();
        const found = data.devices?.find((d: any) => d.device_id === req.deviceId);
        if (found) {
          await fetch(`/api/lan/devices/${found.id}/approve`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
          });
        }
      }
      clearPendingJoinRequest();
    } catch (e) {
      console.error("Failed to approve device:", e);
    } finally {
      setIsApproving(false);
    }
  };

  const handleReject = async (req: JoinRequestNotification) => {
    setIsApproving(true);
    try {
      const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token");
      const listRes = await fetch("/api/lan/devices", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (listRes.ok) {
        const data = await listRes.json();
        const found = data.devices?.find((d: any) => d.device_id === req.deviceId);
        if (found) {
          await fetch(`/api/lan/devices/${found.id}/reject`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ reason: "تم الرفض بواسطة المدير" }),
          });
        }
      }
      clearPendingJoinRequest();
    } catch (e) {
      console.error("Failed to reject device:", e);
    } finally {
      setIsApproving(false);
    }
  };

  const isOffline =
    connectionState === "server_offline" ||
    connectionState === "connection_lost" ||
    connectionState === "network_unavailable";

  return (
    <>
      {/* Reconnected Toast Banner */}
      {reconnectedNotice && (
        <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-bold shadow-xs animate-in fade-in">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>تمت استعادة الاتصال بالجهاز الرئيسي</span>
        </div>
      )}

      {/* Print Failover / Missing Printer Live Notice */}
      {lastPrintAlert && (
        <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-amber-500 text-slate-950 rounded-lg text-[11px] font-black shadow-xs">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate max-w-[200px]" title={lastPrintAlert.message}>
            {lastPrintAlert.title}
          </span>
          <button
            type="button"
            onClick={clearPrintAlert}
            className="hover:bg-black/10 rounded p-0.5 cursor-pointer"
            title="إغلاق التنبيه"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Network Architecture Header Status Pill */}
      <div
        onClick={() => setShowQuickDialog(true)}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors shadow-2xs border select-none ${
          isOffline
            ? "bg-rose-700 hover:bg-rose-600 text-white border-rose-500"
            : "bg-slate-900 hover:bg-slate-800 text-white border-slate-700"
        }`}
        title="انقر لعرض حالة الجهاز الرئيسي والشبكة المحلية"
      >
        {isOffline ? (
          <>
            <WifiOff className="w-3.5 h-3.5 text-rose-200 animate-pulse shrink-0" />
            <span className="font-extrabold">انقطع الاتصال بالخادم</span>
          </>
        ) : isMainServer ? (
          <>
            <Server className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="hidden sm:inline text-emerald-300 font-extrabold">الجهاز الرئيسي</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="font-mono text-[10px] text-slate-300 dir-ltr hidden md:inline">
              {serverInfo?.primaryIp || "LAN"}
            </span>
          </>
        ) : (
          <>
            <Laptop className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="hidden sm:inline text-blue-300 font-extrabold">جهاز كاشير فرعي</span>
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                connectionState === "connected" ? "bg-emerald-400" : "bg-amber-400 animate-ping"
              } shrink-0`}
            />
            <span className="truncate max-w-[90px] text-[10px] text-slate-300 hidden md:inline">
              {deviceName}
            </span>
          </>
        )}
      </div>

      {/* Admin Real-Time Incoming Join Request Modal */}
      {isAdminOrDev && pendingJoinRequest && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-slate-900 border-2 border-amber-500 rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl text-white relative">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-800">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/40">
                <Radio className="w-5 h-5 animate-pulse" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-black text-amber-400">طلب ربط جهاز جديد للشبكة</h3>
                <p className="text-[11px] text-slate-400">
                  يوجد جهاز كاشير في الشبكة المحلية يطلب الاتصال بالجهاز الرئيسي
                </p>
              </div>
              <button
                type="button"
                onClick={clearPendingJoinRequest}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-2 text-xs text-slate-300">
              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">اسم الجهاز:</span>
                <span className="font-bold text-white">{pendingJoinRequest.deviceName}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">عنوان IP:</span>
                <span className="font-mono text-amber-300 dir-ltr">{pendingJoinRequest.ipAddress}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">نظام التشغيل:</span>
                <span>{pendingJoinRequest.osType || "Windows"}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800/60">
                <span className="text-slate-400">معرف الجهاز:</span>
                <span className="font-mono text-[10px] text-slate-400">{pendingJoinRequest.deviceId}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={isApproving}
                onClick={() => handleApprove(pendingJoinRequest)}
                className="flex-1 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-md cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>اعتماد الجهاز</span>
              </button>

              <button
                type="button"
                disabled={isApproving}
                onClick={() => handleReject(pendingJoinRequest)}
                className="py-2.5 px-3 bg-rose-600/30 hover:bg-rose-600 text-rose-200 hover:text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all border border-rose-500/40 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>رفض</span>
              </button>

              <Link
                href="/network-devices"
                onClick={clearPendingJoinRequest}
                className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-all border border-slate-700"
                title="إدارة أجهزة الكاشير والشبكة"
              >
                <ExternalLink className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Quick LAN & Print Status Dialog */}
      {showQuickDialog && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 max-w-md w-full text-white shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Wifi className="w-5 h-5 text-blue-400" />
                <h3 className="text-sm font-black">حالة الخادم المركزي والشبكة والطابعات</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickDialog(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">وضع هذا الجهاز:</span>
                <span className="font-bold text-amber-400">
                  {isMainServer ? "الجهاز الرئيسي (Central Server Mode)" : "جهاز كاشير فرعي (Client Mode)"}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">عنوان الخادم الرئيسي:</span>
                <span className="font-mono text-emerald-400 dir-ltr">
                  {serverInfo?.primaryIp || "127.0.0.1"}:{serverInfo?.port || 3000}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">قاعدة البيانات:</span>
                <span className="font-bold text-slate-200">مركزية موحدة على الجهاز الرئيسي فقط</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">الأجهزة المتصلة / المعتمدة:</span>
                <span className="font-bold text-blue-400">
                  {serverInfo?.stats?.onlineDevices ?? 0} متصل / {serverInfo?.stats?.approvedDevices ?? 1} معتمد
                </span>
              </div>
              {serverInfo?.printEngine && (
                <div className="flex justify-between py-1 border-b border-slate-800">
                  <span className="text-slate-400">الطابعات وقائمة الانتظار:</span>
                  <span className="font-bold text-emerald-300">
                    {serverInfo.printEngine.onlinePrinters}/{serverInfo.printEngine.totalPrinters} متاحة &bull;{" "}
                    {serverInfo.printEngine.waitingJobs + serverInfo.printEngine.pendingJobs} قيد الانتظار
                  </span>
                </div>
              )}
            </div>

            {isAdminOrDev && (
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Link
                  href="/main-server-settings"
                  onClick={() => setShowQuickDialog(false)}
                  className="py-2 px-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold text-center transition-colors"
                >
                  الجهاز الرئيسي
                </Link>
                <Link
                  href="/network-devices"
                  onClick={() => setShowQuickDialog(false)}
                  className="py-2 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold text-center transition-colors"
                >
                  أجهزة الكاشير
                </Link>
                <Link
                  href="/central-printers"
                  onClick={() => setShowQuickDialog(false)}
                  className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold text-center transition-colors flex items-center justify-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>الطابعات</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
