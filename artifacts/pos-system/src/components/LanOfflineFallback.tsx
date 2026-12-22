import { useState } from "react";
import {
  WifiOff,
  RefreshCw,
  Server,
  Settings,
  AlertTriangle,
  ShieldAlert,
  Clock,
  CheckCircle2,
  KeyRound,
  Link2,
} from "lucide-react";
import { AppIcon } from "./AppLogo";
import { setStoredServerUrl, setClientDeviceName } from "@/lib/lan-client";
import { LanConnectionState, LanServerInfo } from "@/hooks/use-lan-sync";

interface Props {
  state: LanConnectionState;
  serverUrl: string;
  serverInfo: LanServerInfo | null;
  lastConnectedAt: Date | null;
  deviceId: string;
  deviceName: string;
  onRetry: () => void | Promise<any>;
  onSubmitJoin?: () => Promise<any>;
  onRedeemPairingCode?: (code: string, customName?: string) => Promise<any>;
}

const EXACT_OFFLINE_MESSAGE =
  "تعذر الاتصال بالجهاز الرئيسي. يرجى التأكد من تشغيل الجهاز الرئيسي واتصاله بالشبكة المحلية، ثم إعادة المحاولة.";

export function LanOfflineFallback({
  state,
  serverUrl,
  lastConnectedAt,
  deviceId,
  deviceName,
  onRetry,
  onSubmitJoin,
  onRedeemPairingCode,
}: Props) {
  const [showConfig, setShowConfig] = useState(false);
  const [showPairingBox, setShowPairingBox] = useState(
    state === "device_not_approved" || state === "rejected"
  );
  const [customIp, setCustomIp] = useState(serverUrl);
  const [customName, setCustomName] = useState(deviceName);
  const [pairingCodeInput, setPairingCodeInput] = useState("");
  const [isRetrying, setIsRetrying] = useState(false);
  const [joinSubmitted, setJoinSubmitted] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (customIp.trim()) {
      setStoredServerUrl(customIp.trim());
    }
    if (customName.trim()) {
      setClientDeviceName(customName.trim());
    }
    setShowConfig(false);
    onRetry();
  };

  const handleRetryClick = async () => {
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setTimeout(() => setIsRetrying(false), 600);
    }
  };

  const handleJoinClick = async () => {
    if (!onSubmitJoin) return;
    setIsRetrying(true);
    try {
      const res = await onSubmitJoin();
      setJoinSubmitted(true);
      setStatusMessage({
        ok: Boolean(res?.success),
        text: res?.message || "تم إرسال طلب الانضمام إلى الجهاز الرئيسي بنجاح.",
      });
    } finally {
      setIsRetrying(false);
    }
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRedeemPairingCode || !pairingCodeInput.trim()) return;
    setIsRetrying(true);
    setStatusMessage(null);
    try {
      const res = await onRedeemPairingCode(pairingCodeInput.trim(), customName);
      if (res?.success) {
        setStatusMessage({ ok: true, text: "تم ربط الجهاز واعتماده بنجاح، جاري الدخول للنظام..." });
      } else {
        setStatusMessage({
          ok: false,
          text: res?.message || "رمز الربط غير صحيح أو منتهي الصلاحية. اطلب رمزاً جديداً من المسؤول.",
        });
      }
    } finally {
      setIsRetrying(false);
    }
  };

  const stateDetails: Record<
    LanConnectionState,
    { title: string; desc: string; badge: string; color: string }
  > = {
    connected: {
      title: "متصل بالجهاز الرئيسي",
      desc: "الاتصال يعمل بشكل سليم.",
      badge: "متصل",
      color: "bg-emerald-500",
    },
    connecting: {
      title: "جارٍ الاتصال بالجهاز الرئيسي...",
      desc: "يرجى الانتظار ريثما يتم التحقق من جاهزية الخادم المركزي.",
      badge: "جارٍ الاتصال",
      color: "bg-blue-500",
    },
    server_offline: {
      title: "الجهاز الرئيسي غير متصل",
      desc: EXACT_OFFLINE_MESSAGE,
      badge: "الجهاز الرئيسي متوقف",
      color: "bg-rose-500",
    },
    network_unavailable: {
      title: "الشبكة المحلية غير متاحة",
      desc: EXACT_OFFLINE_MESSAGE,
      badge: "الشبكة غير متاحة",
      color: "bg-rose-500",
    },
    authentication_required: {
      title: "يلزم تسجيل الدخول",
      desc: "يرجى تسجيل الدخول بحساب مصرح له للوصول إلى النظام.",
      badge: "تسجيل دخول مطلوب",
      color: "bg-amber-500",
    },
    device_not_approved: {
      title: "هذا الجهاز غير مرتبط أو بانتظار الاعتماد",
      desc: "يمنع الدخول للأجهزة غير المسجلة. أدخل رمز الربط المؤقت الصادر من الجهاز الرئيسي أو أرسل طلب انضمام للمسؤول.",
      badge: "بانتظار الربط",
      color: "bg-amber-500",
    },
    device_revoked: {
      title: "تم تعطيل أو حظر هذا الجهاز",
      desc: "تم إيقاف هذا الجهاز من لوحة التحكم المركزية. لا يُسمح بالوصول حتى إعادة تفعيله أو إعادة ربطه من الجهاز الرئيسي.",
      badge: "الجهاز معطل",
      color: "bg-rose-600",
    },
    rejected: {
      title: "تم رفض طلب انضمام هذا الجهاز",
      desc: "تم رفض طلب الاتصال من قِبل إدارة النظام على الجهاز الرئيسي. استخدم رمز ربط جديد إذا تم استبدال الجهاز.",
      badge: "تم الرفض",
      color: "bg-rose-600",
    },
    connection_lost: {
      title: "انقطع الاتصال بالجهاز الرئيسي أثناء العمل",
      desc: EXACT_OFFLINE_MESSAGE,
      badge: "انقطاع الاتصال",
      color: "bg-amber-500",
    },
  };

  const currentDetails = stateDetails[state] || stateDetails.server_offline;
  const isOfflineState =
    state === "server_offline" || state === "connection_lost" || state === "network_unavailable";

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full bg-slate-950 flex flex-col items-center justify-center p-4 text-slate-100 select-none font-sans"
    >
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden backdrop-blur-xl">
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top Header */}
        <div className="flex items-center justify-between pb-6 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <AppIcon className="w-12 h-12 rounded-2xl bg-white p-1 border border-slate-700 shadow-md" />
            <div>
              <h1 className="text-lg font-black text-white tracking-wide">OmniFly Pro</h1>
              <p className="text-xs text-slate-400 font-medium">
                نظام التحكم المركزي للأجهزة الفرعية (Client Mode)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-700">
            <span className={`w-2.5 h-2.5 rounded-full ${currentDetails.color} animate-pulse`} />
            <span className="text-xs font-bold text-slate-200">{currentDetails.badge}</span>
          </div>
        </div>

        {/* Status Icon & Exact Message */}
        <div className="text-center py-6">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-amber-400 shadow-inner mb-4">
            {state === "device_not_approved" || state === "rejected" ? (
              <ShieldAlert className="w-8 h-8 text-amber-400" />
            ) : state === "device_revoked" ? (
              <AlertTriangle className="w-8 h-8 text-rose-400" />
            ) : (
              <WifiOff className="w-8 h-8 text-rose-400" />
            )}
          </div>

          <h2 className="text-xl font-black text-white mb-2">{currentDetails.title}</h2>
          <p className="text-sm text-slate-200 leading-relaxed max-w-md mx-auto font-medium">
            {currentDetails.desc}
          </p>

          {isOfflineState && (
            <p className="text-[11px] text-amber-300/90 mt-2 font-bold">
              سيتم استعادة الاتصال تلقائياً فور تشغيل الجهاز الرئيسي.
            </p>
          )}

          {statusMessage && (
            <div
              className={`mt-4 p-3 rounded-xl text-xs font-bold flex items-center gap-2 justify-center border ${
                statusMessage.ok
                  ? "bg-emerald-900/40 border-emerald-600/50 text-emerald-200"
                  : "bg-rose-900/40 border-rose-600/50 text-rose-200"
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage.text}</span>
            </div>
          )}
        </div>

        {/* Connection Diagnostics Grid */}
        <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 space-y-2.5 text-xs text-slate-300 mb-5">
          <div className="flex items-center justify-between">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-slate-400" />
              عنوان الجهاز الرئيسي:
            </span>
            <span className="font-mono font-bold text-amber-300 dir-ltr">{serverUrl}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              آخر وقت اتصال معروف:
            </span>
            <span className="font-bold text-slate-200">
              {lastConnectedAt
                ? lastConnectedAt.toLocaleString("ar-SA")
                : "لم يتم الاتصال بعد"}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">معرف هذا الجهاز:</span>
            <span className="font-mono text-slate-300">{deviceId}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">اسم الجهاز:</span>
            <span className="font-bold text-slate-200">{deviceName}</span>
          </div>
        </div>

        {/* Pairing Code Input (for unregistered / replaced device binding) */}
        {!isOfflineState && onRedeemPairingCode && (
          <div className="mb-5">
            {!showPairingBox ? (
              <button
                type="button"
                onClick={() => setShowPairingBox(true)}
                className="w-full py-2.5 px-4 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <KeyRound className="w-4 h-4" />
                <span>لدي رمز ربط مؤقت من الجهاز الرئيسي (إدخال الرمز)</span>
              </button>
            ) : (
              <form
                onSubmit={handlePairSubmit}
                className="bg-slate-950/80 border border-amber-500/40 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                    <Link2 className="w-4 h-4" />
                    ربط الجهاز باستخدام رمز الربط المؤقت
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPairingBox(false)}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    إخفاء
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={pairingCodeInput}
                    onChange={(e) => setPairingCodeInput(e.target.value.toUpperCase())}
                    placeholder="OMNI-XXXX-XXXX"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white text-center tracking-widest focus:border-amber-400 outline-hidden"
                  />
                  <button
                    type="submit"
                    disabled={isRetrying || !pairingCodeInput.trim()}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black rounded-xl text-xs cursor-pointer transition-colors"
                  >
                    تفعيل الربط الآن
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-center gap-3">
          {state === "device_not_approved" && !joinSubmitted && onSubmitJoin && (
            <button
              type="button"
              onClick={handleJoinClick}
              disabled={isRetrying}
              className="w-full sm:flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer text-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>إرسال طلب اعتماد للمدير</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleRetryClick}
            disabled={isRetrying}
            className="w-full sm:flex-1 py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer text-sm"
          >
            <RefreshCw className={`w-4 h-4 ${isRetrying ? "animate-spin" : ""}`} />
            <span>إعادة المحاولة</span>
          </button>

          <button
            type="button"
            onClick={() => setShowConfig(!showConfig)}
            className="w-full sm:w-auto py-3 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl transition-all border border-slate-700 flex items-center justify-center gap-2 cursor-pointer text-sm"
          >
            <Settings className="w-4 h-4 text-slate-400" />
            <span>إعدادات الاتصال</span>
          </button>
        </div>

        {/* Connection Config Drawer */}
        {showConfig && (
          <form
            onSubmit={handleSaveConfig}
            className="mt-6 pt-5 border-t border-slate-800 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200"
          >
            <h3 className="text-xs font-bold text-slate-200">
              إعداد عنوان الجهاز الرئيسي واسم هذا الجهاز:
            </h3>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                عنوان الجهاز الرئيسي (مثال: http://192.168.1.50:3000):
              </label>
              <input
                type="text"
                dir="ltr"
                value={customIp}
                onChange={(e) => setCustomIp(e.target.value)}
                placeholder="http://192.168.1.100:3000"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:border-amber-400 outline-hidden"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                اسم هذا الجهاز للتعريف به في الشبكة:
              </label>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="كاشير 1 - الصالة"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 outline-hidden"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowConfig(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg cursor-pointer shadow-sm"
              >
                حفظ وإعادة المحاولة
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="mt-4 text-[11px] text-slate-500 text-center">
        <span>OmniFly Pro Centralized LAN &bull; قاعدة البيانات المركزية على الجهاز الرئيسي فقط</span>
      </div>
    </div>
  );
}
