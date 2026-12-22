import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Printer, Plus, Pencil, Trash2, Star, RefreshCw, Network,
  Sliders, CheckCircle2, X, Search, FileText, Wifi, LogOut, Save
} from "lucide-react";

interface DeptPrintRow {
  id: number;
  categoryId: number | null;
  categoryName: string | null;
  printerName: string | null;
  primaryPrinterId: number | null;
  fallbackPrinterId: number | null;
  backupPrinterName: string | null;
  copies: number;
  enabled: boolean;
  printOrder: number;
  showPrices: boolean;
  floorLocation: string | null;
  paperSize: string;
  paperSource: string;
  orientation: "portrait" | "landscape";
  printerStatus: string | null;
  printerType: string | null;
  printerWhere: string | null;
  printerComment: string | null;
  isFavorite: boolean;
  createdByUserId: number | null;
  createdByName: string | null;
  updatedByUserId: number | null;
  updatedByName: string | null;
  updatedAt: string | null;
}

interface AvailablePrinter {
  id: number | null;
  name: string;
  ipOrPath: string;
  port: number;
  connectionType: string;
  protocol: string;
  driver: string;
  status: string;
  statusLabel: string;
  type: string;
  where: string;
  comment: string;
  paperSize: string;
  source: string;
  registeredId: number | null;
}

function authHeaders(): HeadersInit {
  const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token") || "";
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

function formatDateTime(ts?: string | null): string {
  if (!ts) return "—";
  const clean = String(ts).replace("T", " ").slice(0, 16);
  return clean;
}

export const PAPER_SIZES = [
  { value: "80mm", label: "80mm Thermal (رول 80 مم)" },
  { value: "58mm", label: "58mm Thermal (رول 58 مم)" },
  { value: "A4", label: "A4 (210 × 297 mm)" },
  { value: "A5", label: "A5 (148 × 210 mm)" },
  { value: "Letter", label: "Letter (8.5 × 11 in)" },
];

export const PAPER_SOURCES = [
  "Auto Select",
  "Roll Paper",
  "Tray 1",
  "Tray 2",
  "Manual Feed",
];

export interface PrintSetupResult {
  printerName: string;
  primaryPrinterId: number | null;
  paperSize: string;
  paperSource: string;
  orientation: "portrait" | "landscape";
  printerStatus: string;
  printerType: string;
  printerWhere: string;
  printerComment: string;
}

export function printHtmlInHiddenIframe(html: string): boolean {
  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return false;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {}
      setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {}
      }, 1500);
    }, 250);
    return true;
  } catch {
    return false;
  }
}

export function formatPrintDateTime(ts?: string | null): string {
  return formatDateTime(ts);
}

/**
 * Reusable Windows-style Print Setup Dialog with Properties (Health Check + Test Print)
 * and Network... (LAN 9100 discovery + Manual TCP/Shared Printer registration).
 */
export function PrintSetupDialog({
  open,
  onOpenChange,
  initialValue,
  categoryId,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialValue: {
    printerName?: string | null;
    paperSize?: string | null;
    paperSource?: string | null;
    orientation?: "portrait" | "landscape" | string | null;
    printerComment?: string | null;
  };
  categoryId?: number | null;
  onApply: (result: PrintSetupResult) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [setupPrinterName, setSetupPrinterName] = useState("");
  const [setupPaperSize, setSetupPaperSize] = useState("80mm");
  const [setupPaperSource, setSetupPaperSource] = useState("Auto Select");
  const [setupOrientation, setSetupOrientation] = useState<"portrait" | "landscape">("portrait");
  const [setupComment, setSetupComment] = useState("");

  const [showProperties, setShowProperties] = useState(false);
  const [isTestingPrint, setIsTestingPrint] = useState(false);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  const [showNetworkDialog, setShowNetworkDialog] = useState(false);
  const [subnetInput, setSubnetInput] = useState("");
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveredPrinters, setDiscoveredPrinters] = useState<any[]>([]);
  const [netName, setNetName] = useState("");
  const [netIp, setNetIp] = useState("");
  const [netPort, setNetPort] = useState("9100");
  const [netComment, setNetComment] = useState("");
  const [isAddingNetwork, setIsAddingNetwork] = useState(false);

  const { data: availablePrinters = [], refetch: refetchPrinters } = useQuery<AvailablePrinter[]>({
    queryKey: ["available-printers-detailed"],
    queryFn: async () => {
      const r = await fetch("/api/print-config/available-printers", { headers: authHeaders() });
      if (!r.ok) return [];
      const d = await r.json();
      return Array.isArray(d) ? d : [];
    },
  });

  useEffect(() => {
    if (open) {
      refetchPrinters();
      setSetupPrinterName(initialValue.printerName || availablePrinters[0]?.name || "");
      setSetupPaperSize(initialValue.paperSize || "80mm");
      setSetupPaperSource(initialValue.paperSource || "Auto Select");
      setSetupOrientation(initialValue.orientation === "landscape" ? "landscape" : "portrait");
      setSetupComment(initialValue.printerComment || "");
    }
  }, [open]);

  const selectedSetupPrinter = useMemo(
    () => availablePrinters.find((p) => p.name === setupPrinterName) || null,
    [availablePrinters, setupPrinterName]
  );

  const handleDiscoverLanPrinters = async () => {
    setIsDiscovering(true);
    try {
      const r = await fetch("/api/central-printers/discover", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ subnet: subnetInput.trim() || undefined }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل البحث عن الطابعات");
      setDiscoveredPrinters(Array.isArray(data.discovered) ? data.discovered : []);
      refetchPrinters();
      toast({
        title: "اكتمل فحص الجهاز والشبكة",
        description: `تم العثور على ${Array.isArray(data.discovered) ? data.discovered.length : 0} طابعة`,
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "تعذر الفحص", description: err.message });
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleRegisterNetworkPrinter = async () => {
    if (!netName.trim() || !netIp.trim()) {
      toast({ variant: "destructive", title: "يرجى إدخال اسم الطابعة وعنوان IP أو المسار الشبكي" });
      return;
    }
    setIsAddingNetwork(true);
    try {
      const r = await fetch("/api/central-printers", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          printerName: netName.trim(),
          ipOrPath: netIp.trim(),
          port: Number(netPort) || 9100,
          connectionType: /^\d{1,3}(\.\d{1,3}){3}$/.test(netIp.trim()) ? "network_tcp" : "windows_shared",
          driver: "ESC/POS Raw TCP",
          paperSize: setupPaperSize || "80mm",
          departmentId: categoryId || null,
          notes: netComment.trim() || "طابعة شبكية مضافة من إعداد الطابعة",
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل تسجيل الطابعة الشبكية");
      await refetchPrinters();
      qc.invalidateQueries({ queryKey: ["central-printers-list"] });
      setSetupPrinterName(data.printerName);
      setSetupComment(data.notes || netComment.trim());
      setNetName("");
      setNetIp("");
      setNetComment("");
      setShowNetworkDialog(false);
      toast({ title: "تم تسجيل الطابعة الشبكية واعتمادها بنجاح", description: `${data.printerName} (${data.ipOrPath}:${data.port})` });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في تسجيل الطابعة", description: err.message });
    } finally {
      setIsAddingNetwork(false);
    }
  };

  const handlePickDiscovered = async (d: any) => {
    try {
      if (d.alreadyRegistered || d.registeredId) {
        await refetchPrinters();
        setSetupPrinterName(d.name);
        setSetupComment(d.source || "");
        setShowNetworkDialog(false);
        return;
      }
      const r = await fetch("/api/central-printers", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          printerName: d.name,
          ipOrPath: d.ipOrPath || d.name,
          port: Number(d.port) || 9100,
          connectionType: d.connectionType || "network_tcp",
          protocol: d.protocol || "escpos_tcp",
          driver: d.driver || "ESC/POS",
          paperSize: setupPaperSize || "80mm",
          notes: d.source || "مكتشفة تلقائياً عبر الشبكة/الجهاز",
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل اعتماد الطابعة");
      await refetchPrinters();
      qc.invalidateQueries({ queryKey: ["central-printers-list"] });
      setSetupPrinterName(data.printerName || d.name);
      setShowNetworkDialog(false);
      toast({ title: "تم اعتماد الطابعة المكتشفة", description: data.printerName || d.name });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ", description: err.message });
    }
  };

  const handleHealthCheck = async () => {
    if (!selectedSetupPrinter?.registeredId) {
      toast({ description: "اختبار الشبكة متاح للطابعات الشبكية المسجلة." });
      return;
    }
    setIsCheckingHealth(true);
    try {
      const r = await fetch(`/api/central-printers/${selectedSetupPrinter.registeredId}/health-check`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل فحص الاتصال");
      refetchPrinters();
      toast({
        title: data.status === "online" ? "الطابعة متصلة وجاهزة" : "الطابعة غير متصلة حالياً",
        description: data.error || `الاستجابة: ${data.latencyMs ?? 0} ms`,
        variant: data.status === "online" ? "default" : "destructive",
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الفحص", description: err.message });
    } finally {
      setIsCheckingHealth(false);
    }
  };

  const handleTestPrint = async () => {
    if (!selectedSetupPrinter?.registeredId) {
      toast({ description: "يرجى حفظ/تسجيل الطابعة أولاً لإرسال صفحة اختبار من الخادم." });
      return;
    }
    setIsTestingPrint(true);
    try {
      const r = await fetch(`/api/central-printers/${selectedSetupPrinter.registeredId}/test-print`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await r.json();
      if (!r.ok || data.success === false) throw new Error(data.error || data.message || "فشلت طباعة الاختبار");
      toast({ title: "تم إرسال صفحة اختبار الطباعة بنجاح", description: selectedSetupPrinter.name });
    } catch (err: any) {
      toast({ variant: "destructive", title: "فشل اختبار الطباعة", description: err.message });
    } finally {
      setIsTestingPrint(false);
    }
  };

  const apply = () => {
    if (!setupPrinterName.trim()) {
      toast({ variant: "destructive", title: "يرجى اختيار طابعة من القائمة أو إضافتها عبر Network..." });
      return;
    }
    const matched = availablePrinters.find((p) => p.name === setupPrinterName);
    onApply({
      printerName: setupPrinterName,
      primaryPrinterId: matched?.registeredId ?? matched?.id ?? null,
      paperSize: setupPaperSize,
      paperSource: setupPaperSource,
      orientation: setupOrientation,
      printerStatus: matched?.statusLabel || "Ready",
      printerType: matched?.type || matched?.driver || "System Printer",
      printerWhere: matched?.where || matched?.ipOrPath || setupPrinterName,
      printerComment: setupComment || matched?.comment || "",
    });
    onOpenChange(false);
    toast({
      title: "تم تطبيق إعدادات الطابعة والورق",
      description: `${setupPrinterName} — ${setupPaperSize} (${setupOrientation === "portrait" ? "عمودي" : "أفقي"})`,
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent dir="ltr" className="max-w-lg p-0 overflow-hidden border-2 border-slate-400 bg-[#f0f0f0]">
          <DialogHeader className="bg-white border-b border-slate-300 px-3 py-2">
            <DialogTitle className="text-xs font-bold text-slate-900 flex items-center gap-2">
              <Printer className="w-4 h-4 text-slate-700" />
              Print Setup — إعداد الطابعة واكتشافها
            </DialogTitle>
          </DialogHeader>
          <div className="p-3.5 space-y-3 text-xs text-slate-900">
            <fieldset className="border border-slate-300 rounded px-3 pb-3 pt-1.5 bg-[#f7f7f7]">
              <legend className="px-1 text-[11px] font-bold text-slate-700">Printer</legend>
              <div className="flex items-center gap-2 mb-2.5">
                <label className="w-12 font-semibold">Name:</label>
                <select
                  value={setupPrinterName}
                  onChange={(e) => {
                    setSetupPrinterName(e.target.value);
                    const p = availablePrinters.find((x) => x.name === e.target.value);
                    if (p) {
                      setSetupPaperSize(p.paperSize || setupPaperSize);
                      setSetupComment(p.comment || "");
                    }
                  }}
                  className="flex-1 h-7 px-2 bg-white border border-slate-400 rounded-xs text-xs font-medium"
                >
                  <option value="">-- Select Printer --</option>
                  {availablePrinters.map((p) => (
                    <option key={`${p.source}-${p.name}`} value={p.name}>
                      {p.name} ({p.status === "offline" ? "Offline" : "Ready"})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowProperties(true)}
                  className="h-7 px-3 text-[11px] bg-white border-slate-400 rounded-xs"
                >
                  Properties...
                </Button>
              </div>
              <div className="space-y-1 text-[11px] pl-1">
                <div className="flex"><span className="w-16 text-slate-600">Status:</span><span className="font-semibold text-emerald-700">{selectedSetupPrinter?.statusLabel || "Ready"}</span></div>
                <div className="flex"><span className="w-16 text-slate-600">Type:</span><span className="truncate">{selectedSetupPrinter?.type || "—"}</span></div>
                <div className="flex"><span className="w-16 text-slate-600">Where:</span><span className="font-mono truncate">{selectedSetupPrinter?.where || "—"}</span></div>
                <div className="flex items-center gap-1">
                  <span className="w-16 text-slate-600 shrink-0">Comment:</span>
                  <Input
                    value={setupComment}
                    onChange={(e) => setSetupComment(e.target.value)}
                    placeholder="ملاحظة موقع الطابعة..."
                    className="h-6 text-[11px] bg-white border-slate-300"
                    dir="rtl"
                  />
                </div>
              </div>
            </fieldset>
            <div className="grid grid-cols-12 gap-3">
              <fieldset className="col-span-7 border border-slate-300 rounded px-3 pb-3 pt-1.5 bg-[#f7f7f7] space-y-2">
                <legend className="px-1 text-[11px] font-bold text-slate-700">Paper</legend>
                <div className="flex items-center gap-2">
                  <label className="w-12 text-[11px]">Size:</label>
                  <select
                    value={setupPaperSize}
                    onChange={(e) => setSetupPaperSize(e.target.value)}
                    className="flex-1 h-7 px-1.5 bg-white border border-slate-400 rounded-xs text-[11px]"
                  >
                    {PAPER_SIZES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <label className="w-12 text-[11px]">Source:</label>
                  <select
                    value={setupPaperSource}
                    onChange={(e) => setSetupPaperSource(e.target.value)}
                    className="flex-1 h-7 px-1.5 bg-white border border-slate-400 rounded-xs text-[11px]"
                  >
                    {PAPER_SOURCES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </fieldset>
              <fieldset className="col-span-5 border border-slate-300 rounded px-3 pb-3 pt-1.5 bg-[#f7f7f7]">
                <legend className="px-1 text-[11px] font-bold text-slate-700">Orientation</legend>
                <div className="flex items-center gap-3 pt-1">
                  <div className="w-10 h-11 flex items-center justify-center">
                    <div
                      className={`border-2 border-slate-700 bg-white flex items-center justify-center font-serif font-black text-slate-800 shadow-xs transition-all ${
                        setupOrientation === "portrait" ? "w-7 h-10 text-base" : "w-10 h-7 text-sm"
                      }`}
                    >
                      A
                    </div>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name="shared_orientation" checked={setupOrientation === "portrait"} onChange={() => setSetupOrientation("portrait")} />
                      <span>Portrait</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name="shared_orientation" checked={setupOrientation === "landscape"} onChange={() => setSetupOrientation("landscape")} />
                      <span>Landscape</span>
                    </label>
                  </div>
                </div>
              </fieldset>
            </div>
          </div>
          <div className="bg-[#e8e8e8] border-t border-slate-300 px-3.5 py-2.5 flex items-center justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShowNetworkDialog(true);
                if (discoveredPrinters.length === 0) handleDiscoverLanPrinters();
              }}
              className="h-7 px-3 text-[11px] bg-white border-slate-400 rounded-xs gap-1 font-bold"
            >
              <Network className="w-3.5 h-3.5 text-blue-700" />
              Network...
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" onClick={apply} className="h-7 px-6 text-[11px] bg-blue-700 hover:bg-blue-800 text-white rounded-xs font-bold">
                OK
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} className="h-7 px-4 text-[11px] bg-white border-slate-400 rounded-xs">
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showProperties} onOpenChange={setShowProperties}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-700" />
              خصائص واختبار الطابعة
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-xs">
            <div className="p-2.5 bg-slate-50 border rounded space-y-1">
              <div><strong>الاسم:</strong> <span dir="ltr" className="font-mono">{setupPrinterName || "—"}</span></div>
              <div><strong>النوع:</strong> {selectedSetupPrinter?.type || "—"}</div>
              <div><strong>المنفذ / IP:</strong> <span dir="ltr" className="font-mono">{selectedSetupPrinter?.where || "—"}</span></div>
              <div><strong>الحالة:</strong> {selectedSetupPrinter?.statusLabel || "Ready"}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={handleHealthCheck} disabled={isCheckingHealth} className="gap-1.5 font-bold">
                <Wifi className="w-3.5 h-3.5" />
                {isCheckingHealth ? "جاري الفحص..." : "فحص الاتصال"}
              </Button>
              <Button type="button" size="sm" onClick={handleTestPrint} disabled={isTestingPrint} className="gap-1.5 font-bold bg-indigo-700 hover:bg-indigo-800">
                <Printer className="w-3.5 h-3.5" />
                {isTestingPrint ? "جاري الإرسال..." : "طباعة اختبار"}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowProperties(false)}>إغلاق</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showNetworkDialog} onOpenChange={setShowNetworkDialog}>
        <DialogContent dir="rtl" className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Network className="w-4 h-4 text-blue-700" />
              البحث عن الطابعات عبر السويتش / الشبكة (LAN) أو إضافتها يدوياً
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-md space-y-2.5">
              <div className="font-bold text-blue-950">1. الفحص التلقائي للشبكة المحلية (منفذ 9100) وطابعات النظام</div>
              <div className="flex gap-2">
                <Input value={subnetInput} onChange={(e) => setSubnetInput(e.target.value)} placeholder="الشبكة (اختياري مثال: 192.168.1)" className="h-8 bg-white font-mono" dir="ltr" />
                <Button type="button" size="sm" onClick={handleDiscoverLanPrinters} disabled={isDiscovering} className="h-8 bg-blue-700 hover:bg-blue-800 gap-1.5 shrink-0 font-bold">
                  <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? "animate-spin" : ""}`} />
                  {isDiscovering ? "جاري الفحص..." : "فحص الآن"}
                </Button>
              </div>
              {discoveredPrinters.length > 0 ? (
                <div className="border rounded bg-white max-h-40 overflow-y-auto divide-y">
                  {discoveredPrinters.map((d, i) => (
                    <div key={`${d.name}-${i}`} className="flex items-center justify-between p-2 gap-2">
                      <div>
                        <div className="font-bold font-mono text-slate-900" dir="ltr">{d.name}</div>
                        <div className="text-[10px] text-slate-500 font-mono" dir="ltr">{d.ipOrPath} — {d.source}</div>
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={() => handlePickDiscovered(d)} className="h-7 text-[11px] font-bold gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        اختيار
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-600">
                  {isDiscovering ? "يتم الآن فحص الطابعات المعرّفة والشبكة المحلية..." : "لم تُكتشف طابعات جديدة بعد. يمكنك إضافتها يدوياً بعنوان IP أدناه."}
                </div>
              )}
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
              <div className="font-bold text-slate-900">2. إضافة طابعة متصلة عبر السويتش / الشبكة يدوياً (TCP/IP أو مشاركة Windows)</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input value={netName} onChange={(e) => setNetName(e.target.value)} placeholder="اسم الطابعة (مثال: طابعة المشاوي)" className="h-8 bg-white" />
                <Input value={netIp} onChange={(e) => setNetIp(e.target.value)} placeholder="IP أو \\\\PC\\Share" className="h-8 bg-white font-mono" dir="ltr" />
                <Input value={netPort} onChange={(e) => setNetPort(e.target.value)} placeholder="9100" className="h-8 bg-white font-mono text-center" dir="ltr" />
              </div>
              <Input value={netComment} onChange={(e) => setNetComment(e.target.value)} placeholder="ملاحظة / موقع الطابعة (اختياري)" className="h-8 bg-white" />
              <Button type="button" size="sm" onClick={handleRegisterNetworkPrinter} disabled={isAddingNetwork} className="w-full h-8 bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                {isAddingNetwork ? "جاري التسجيل..." : "تسجيل الطابعة الشبكية واعتمادها"}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowNetworkDialog(false)} className="gap-1">
              <X className="w-3.5 h-3.5" />
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DepartmentPrintersSetup() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [confirmDeleteRow, setConfirmDeleteRow] = useState<DeptPrintRow | null>(null);

  // Add / Edit Modal ("اضافة بيانات")
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingRow, setEditingRow] = useState<DeptPrintRow | null>(null);
  const [groupCodeInput, setGroupCodeInput] = useState("");
  const [formState, setFormState] = useState({
    categoryId: "",
    printerName: "",
    primaryPrinterId: null as number | null,
    fallbackPrinterId: null as number | null,
    backupPrinterName: "",
    copies: 1,
    printOrder: 1,
    enabled: true,
    showPrices: false,
    floorLocation: "",
    paperSize: "80mm",
    paperSource: "Auto Select",
    orientation: "portrait" as "portrait" | "landscape",
    printerStatus: "Ready",
    printerType: "",
    printerWhere: "",
    printerComment: "",
    isFavorite: false,
  });
  const [isSaving, setIsSaving] = useState(false);

  // Windows-style Print Setup Dialog
  const [showPrintSetup, setShowPrintSetup] = useState(false);
  const [setupPrinterName, setSetupPrinterName] = useState("");
  const [setupPaperSize, setSetupPaperSize] = useState("80mm");
  const [setupPaperSource, setSetupPaperSource] = useState("Auto Select");
  const [setupOrientation, setSetupOrientation] = useState<"portrait" | "landscape">("portrait");
  const [setupComment, setSetupComment] = useState("");

  // Properties Dialog
  const [showProperties, setShowProperties] = useState(false);
  const [isTestingPrint, setIsTestingPrint] = useState(false);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  // Network... Discovery & Manual Switch Printer Dialog
  const [showNetworkDialog, setShowNetworkDialog] = useState(false);
  const [subnetInput, setSubnetInput] = useState("");
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveredPrinters, setDiscoveredPrinters] = useState<any[]>([]);
  const [netName, setNetName] = useState("");
  const [netIp, setNetIp] = useState("");
  const [netPort, setNetPort] = useState("9100");
  const [netComment, setNetComment] = useState("");
  const [isAddingNetwork, setIsAddingNetwork] = useState(false);

  const { data: rows = [], isLoading, refetch: refetchRows } = useQuery<DeptPrintRow[]>({
    queryKey: ["dept-printers-setup-list"],
    queryFn: async () => {
      const r = await fetch("/api/print-config/departments", { headers: authHeaders() });
      if (!r.ok) return [];
      const d = await r.json();
      return Array.isArray(d) ? d : [];
    },
  });

  const { data: categories = [] } = useQuery<any[]>({
    queryKey: ["categories-for-printers"],
    queryFn: async () => {
      const r = await fetch("/api/categories", { headers: authHeaders() });
      if (!r.ok) return [];
      const d = await r.json();
      return Array.isArray(d) ? d : [];
    },
  });

  const { data: availablePrinters = [], refetch: refetchPrinters } = useQuery<AvailablePrinter[]>({
    queryKey: ["available-printers-detailed"],
    queryFn: async () => {
      const r = await fetch("/api/print-config/available-printers", { headers: authHeaders() });
      if (!r.ok) return [];
      const d = await r.json();
      return Array.isArray(d) ? d : [];
    },
  });

  const visibleRows = useMemo(() => {
    return rows.filter((r) => {
      if (favoritesOnly && !r.isFavorite) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const matchCat = String(r.categoryName || "").toLowerCase().includes(q) || String(r.categoryId || "").includes(q);
        const matchPrn = String(r.printerName || "").toLowerCase().includes(q) || String(r.printerWhere || "").toLowerCase().includes(q);
        return matchCat || matchPrn;
      }
      return true;
    });
  }, [rows, favoritesOnly, searchTerm]);

  const selectedRow = useMemo(
    () => rows.find((r) => r.id === selectedId) || null,
    [rows, selectedId]
  );

  const selectedSetupPrinter = useMemo(
    () => availablePrinters.find((p) => p.name === setupPrinterName) || null,
    [availablePrinters, setupPrinterName]
  );

  const resolvedCategory = useMemo(
    () => categories.find((c: any) => String(c.id) === String(formState.categoryId)) || null,
    [categories, formState.categoryId]
  );

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["dept-printers-setup-list"] });
    qc.invalidateQueries({ queryKey: ["department-print-configs"] });
    qc.invalidateQueries({ queryKey: ["available-printers-detailed"] });
    qc.invalidateQueries({ queryKey: ["central-printers-routing"] });
    qc.invalidateQueries({ queryKey: ["central-printers-list"] });
    qc.invalidateQueries({ queryKey: ["central-printers-overview"] });
  };

  const openAddModal = () => {
    setEditingRow(null);
    setGroupCodeInput("");
    setFormState({
      categoryId: "",
      printerName: "",
      primaryPrinterId: null,
      fallbackPrinterId: null,
      backupPrinterName: "",
      copies: 1,
      printOrder: rows.length + 1,
      enabled: true,
      showPrices: false,
      floorLocation: "",
      paperSize: "80mm",
      paperSource: "Auto Select",
      orientation: "portrait",
      printerStatus: "Ready",
      printerType: "",
      printerWhere: "",
      printerComment: "",
      isFavorite: false,
    });
    setShowEditModal(true);
  };

  const openEditModal = (target?: DeptPrintRow | null) => {
    const row = target || selectedRow;
    if (!row) {
      toast({ variant: "destructive", title: "يرجى تحديد صف من الجدول أولاً للتعديل" });
      return;
    }
    setEditingRow(row);
    setGroupCodeInput(row.categoryId ? String(row.categoryId) : "");
    setFormState({
      categoryId: row.categoryId ? String(row.categoryId) : "",
      printerName: row.printerName || "",
      primaryPrinterId: row.primaryPrinterId ?? null,
      fallbackPrinterId: row.fallbackPrinterId ?? null,
      backupPrinterName: row.backupPrinterName || "",
      copies: row.copies || 1,
      printOrder: row.printOrder || 1,
      enabled: row.enabled,
      showPrices: Boolean(row.showPrices),
      floorLocation: row.floorLocation || "",
      paperSize: row.paperSize || "80mm",
      paperSource: row.paperSource || "Auto Select",
      orientation: row.orientation === "landscape" ? "landscape" : "portrait",
      printerStatus: row.printerStatus || "Ready",
      printerType: row.printerType || "",
      printerWhere: row.printerWhere || "",
      printerComment: row.printerComment || "",
      isFavorite: Boolean(row.isFavorite),
    });
    setShowEditModal(true);
  };

  const openPrintSetupDialog = () => {
    refetchPrinters();
    const initialName = formState.printerName || availablePrinters[0]?.name || "";
    setSetupPrinterName(initialName);
    setSetupPaperSize(formState.paperSize || "80mm");
    setSetupPaperSource(formState.paperSource || "Auto Select");
    setSetupOrientation(formState.orientation || "portrait");
    setSetupComment(formState.printerComment || "");
    setShowPrintSetup(true);
  };

  const applyPrintSetup = () => {
    if (!setupPrinterName.trim()) {
      toast({ variant: "destructive", title: "يرجى اختيار طابعة من القائمة أو إضافتها عبر Network..." });
      return;
    }
    const matched = availablePrinters.find((p) => p.name === setupPrinterName);
    setFormState((prev) => ({
      ...prev,
      printerName: setupPrinterName,
      primaryPrinterId: matched?.registeredId ?? matched?.id ?? null,
      paperSize: setupPaperSize,
      paperSource: setupPaperSource,
      orientation: setupOrientation,
      printerStatus: matched?.statusLabel || "Ready",
      printerType: matched?.type || matched?.driver || "System Printer",
      printerWhere: matched?.where || matched?.ipOrPath || setupPrinterName,
      printerComment: setupComment || matched?.comment || "",
    }));
    setShowPrintSetup(false);
    toast({ title: "تم تطبيق إعدادات الطابعة والورق", description: `${setupPrinterName} — ${setupPaperSize} (${setupOrientation === "portrait" ? "عمودي" : "أفقي"})` });
  };

  const handleSave = async () => {
    const catId = formState.categoryId ? Number(formState.categoryId) : null;
    if (!catId) {
      toast({ variant: "destructive", title: "يرجى إدخال رقم أو اختيار المجموعة (القسم)" });
      return;
    }
    if (!formState.printerName.trim()) {
      toast({ variant: "destructive", title: "يرجى اختيار طابعة لهذا القسم عبر زر إعداد الطابعة" });
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        ...formState,
        categoryId: catId,
        copies: Math.max(1, Number(formState.copies) || 1),
        printOrder: Number(formState.printOrder) || catId,
      };
      const url = editingRow
        ? `/api/print-config/departments/${editingRow.id}`
        : "/api/print-config/departments";
      const method = editingRow ? "PUT" : "POST";

      const r = await fetch(url, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(data.error || "فشل حفظ إعداد طابعة القسم");
      }

      toast({
        title: editingRow ? "تم تعديل ربط الطابعة بنجاح" : "تم حفظ ربط الطابعة بالقسم بنجاح",
        description: `القسم: ${data.categoryName || catId} ← ${data.printerName || formState.printerName}`,
      });
      setSelectedId(data.id ?? selectedId);
      setShowEditModal(false);
      invalidateAll();
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الحفظ", description: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDeleteRow) return;
    try {
      const r = await fetch(`/api/print-config/departments/${confirmDeleteRow.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!r.ok && r.status !== 204) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || "فشل الحذف");
      }
      toast({ title: "تم حذف ربط طابعة القسم بنجاح" });
      if (selectedId === confirmDeleteRow.id) setSelectedId(null);
      setConfirmDeleteRow(null);
      invalidateAll();
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الحذف", description: err.message });
    }
  };

  const handleToggleFavorite = async (row: DeptPrintRow, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      const r = await fetch(`/api/print-config/departments/${row.id}/favorite`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || "تعذر تحديث المفضلة");
      }
      invalidateAll();
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ", description: err.message });
    }
  };

  const handleDiscoverLanPrinters = async () => {
    setIsDiscovering(true);
    try {
      const r = await fetch("/api/central-printers/discover", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ subnet: subnetInput.trim() || undefined }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل البحث عن الطابعات");
      setDiscoveredPrinters(Array.isArray(data.discovered) ? data.discovered : []);
      refetchPrinters();
      toast({
        title: "اكتمل فحص الجهاز والشبكة",
        description: `تم العثور على ${Array.isArray(data.discovered) ? data.discovered.length : 0} طابعة`,
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "تعذر الفحص", description: err.message });
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleRegisterNetworkPrinter = async () => {
    if (!netName.trim() || !netIp.trim()) {
      toast({ variant: "destructive", title: "يرجى إدخال اسم الطابعة وعنوان IP أو المسار الشبكي" });
      return;
    }
    setIsAddingNetwork(true);
    try {
      const r = await fetch("/api/central-printers", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          printerName: netName.trim(),
          ipOrPath: netIp.trim(),
          port: Number(netPort) || 9100,
          connectionType: /^\d{1,3}(\.\d{1,3}){3}$/.test(netIp.trim()) ? "network_tcp" : "windows_shared",
          driver: "ESC/POS Raw TCP",
          paperSize: setupPaperSize || "80mm",
          departmentId: formState.categoryId ? Number(formState.categoryId) : null,
          notes: netComment.trim() || "طابعة شبكية مضافة عبر السويتش من إعداد طابعات الأقسام",
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل تسجيل الطابعة الشبكية");
      await refetchPrinters();
      setSetupPrinterName(data.printerName);
      setSetupComment(data.notes || netComment.trim());
      setNetName("");
      setNetIp("");
      setNetComment("");
      setShowNetworkDialog(false);
      toast({ title: "تم تسجيل الطابعة الشبكية واختيارها بنجاح", description: `${data.printerName} (${data.ipOrPath}:${data.port})` });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في تسجيل الطابعة", description: err.message });
    } finally {
      setIsAddingNetwork(false);
    }
  };

  const handlePickDiscovered = async (d: any) => {
    try {
      if (d.alreadyRegistered || d.registeredId) {
        await refetchPrinters();
        setSetupPrinterName(d.name);
        setSetupComment(d.source || "");
        setShowNetworkDialog(false);
        return;
      }
      const r = await fetch("/api/central-printers", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          printerName: d.name,
          ipOrPath: d.ipOrPath || d.name,
          port: Number(d.port) || 9100,
          connectionType: d.connectionType || "network_tcp",
          protocol: d.protocol || "escpos_tcp",
          driver: d.driver || "ESC/POS",
          paperSize: setupPaperSize || "80mm",
          notes: d.source || "مكتشفة تلقائياً عبر الشبكة/الجهاز",
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل اعتماد الطابعة");
      await refetchPrinters();
      setSetupPrinterName(data.printerName || d.name);
      setShowNetworkDialog(false);
      toast({ title: "تم اعتماد الطابعة المكتشفة", description: data.printerName || d.name });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ", description: err.message });
    }
  };

  const handleHealthCheck = async () => {
    if (!selectedSetupPrinter?.registeredId) {
      toast({ description: "اختبار الشبكة متاح للطابعات الشبكية المسجلة." });
      return;
    }
    setIsCheckingHealth(true);
    try {
      const r = await fetch(`/api/central-printers/${selectedSetupPrinter.registeredId}/health-check`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "فشل فحص الاتصال");
      refetchPrinters();
      toast({
        title: data.status === "online" ? "الطابعة متصلة وجاهزة" : "الطابعة غير متصلة حالياً",
        description: data.error || `الاستجابة: ${data.latencyMs ?? 0} ms`,
        variant: data.status === "online" ? "default" : "destructive",
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الفحص", description: err.message });
    } finally {
      setIsCheckingHealth(false);
    }
  };

  const handleTestPrint = async () => {
    if (!selectedSetupPrinter?.registeredId) {
      toast({ description: "يرجى حفظ/تسجيل الطابعة أولاً لإرسال صفحة اختبار من الخادم." });
      return;
    }
    setIsTestingPrint(true);
    try {
      const r = await fetch(`/api/central-printers/${selectedSetupPrinter.registeredId}/test-print`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await r.json();
      if (!r.ok || data.success === false) throw new Error(data.error || data.message || "فشلت طباعة الاختبار");
      toast({ title: "تم إرسال صفحة اختبار الطباعة بنجاح", description: selectedSetupPrinter.name });
    } catch (err: any) {
      toast({ variant: "destructive", title: "فشل اختبار الطباعة", description: err.message });
    } finally {
      setIsTestingPrint(false);
    }
  };

  const handlePrintReport = () => {
    const htmlRows = visibleRows
      .map(
        (r) => `
          <tr>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;">${r.categoryId ?? ""} | ${r.categoryName ?? "—"}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;" dir="ltr">${r.printerName ?? "—"}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${r.paperSize || "80mm"} / ${r.orientation === "landscape" ? "أفقي" : "عمودي"}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${r.copies}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${r.updatedByUserId ?? r.createdByUserId ?? "—"} ${r.updatedByName ? `(${r.updatedByName})` : ""}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;" dir="ltr">${formatDateTime(r.updatedAt)}</td>
          </tr>
        `
      )
      .join("");
    const html = `
      <!doctype html>
      <html lang="ar" dir="rtl">
        <head>
          <meta charset="utf-8" />
          <title>إعداد طابعات الأقسام والمجموعات</title>
          <style>
            body { font-family: Tahoma, Arial, sans-serif; padding: 20px; color: #0f172a; }
            h2 { text-align: center; margin-bottom: 12px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th { background: #e2e8f0; border: 1px solid #94a3b8; padding: 8px; }
          </style>
        </head>
        <body>
          <h2>إعداد طابعات الأقسام والمجموعات</h2>
          <table>
            <thead>
              <tr>
                <th>المجموعة</th>
                <th>الطابعة</th>
                <th>حجم الورق والاتجاه</th>
                <th>النسخ</th>
                <th>المستخدم</th>
                <th>التاريخ</th>
              </tr>
            </thead>
            <tbody>${htmlRows}</tbody>
          </table>
        </body>
      </html>
    `;
    if (!printHtmlInHiddenIframe(html)) {
      window.print();
    }
  };

  // Real keyboard shortcuts: F5 (Add), F7 (Edit), F8 (Exit/Close), F10 (Save)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showProperties) {
        if (e.key === "Escape" || e.key === "F8") {
          e.preventDefault();
          setShowProperties(false);
        }
        return;
      }
      if (showNetworkDialog) {
        if (e.key === "Escape" || e.key === "F8") {
          e.preventDefault();
          setShowNetworkDialog(false);
        }
        return;
      }
      if (showPrintSetup) {
        if (e.key === "Escape" || e.key === "F8") {
          e.preventDefault();
          setShowPrintSetup(false);
        }
        return;
      }
      if (showEditModal) {
        if (e.key === "F10") {
          e.preventDefault();
          handleSave();
        } else if (e.key === "F8") {
          e.preventDefault();
          setShowEditModal(false);
        }
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }
      if (e.key === "F5") {
        e.preventDefault();
        openAddModal();
      } else if (e.key === "F7") {
        e.preventDefault();
        openEditModal();
      } else if (e.key === "F8") {
        e.preventDefault();
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleGroupCodeChange = (val: string) => {
    setGroupCodeInput(val);
    const trimmed = val.trim();
    if (!trimmed) {
      setFormState((p) => ({ ...p, categoryId: "" }));
      return;
    }
    const found = categories.find((c: any) => String(c.id) === trimmed);
    setFormState((p) => ({ ...p, categoryId: found ? String(found.id) : "" }));
  };

  return (
    <div className="border-2 border-slate-300 rounded-lg overflow-hidden bg-white shadow-sm" dir="rtl">
      {/* Classic ERP Header Bar matching screenshot */}
      <div className="bg-gradient-to-l from-indigo-100 via-blue-100 to-slate-100 border-b-2 border-slate-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded bg-indigo-700 text-white flex items-center justify-center shadow-xs">
            <Printer className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-black text-indigo-950 leading-tight">
              إعداد طابعات الأقسام والمجموعات
            </h3>
            <p className="text-[11px] text-slate-600">
              توجيه فواتير كل قسم بعيد أو مجموعة مباشرة إلى طابعتها المعرّفة على الجهاز أو عبر السويتش/الشبكة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="bg-white border-slate-300 text-slate-700 text-[11px] font-bold">
            الطابعات المكتشفة: {availablePrinters.length}
          </Badge>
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
            onClick={() => { refetchRows(); refetchPrinters(); }}
            className="h-8 text-xs bg-white border-slate-300 gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            تحديث
          </Button>
        </div>
      </div>

      {/* Quick Search Bar */}
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="بحث برقم/اسم المجموعة أو اسم الطابعة أو IP..."
            className="h-8 pr-8 text-xs bg-white border-slate-300"
          />
        </div>
        <div className="text-[11px] text-slate-500 font-semibold hidden sm:block">
          انقر لتحديد صف — نقر مزدوج للتعديل — اختصارات: F5 إضافة | F7 تعديل | F10 حفظ | F8 خروج
        </div>
      </div>

      {/* Main Data Grid matching screenshot columns */}
      <div className="overflow-x-auto min-h-[240px] max-h-[420px] overflow-y-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-200 text-slate-800 border-b-2 border-slate-300 z-10">
            <tr>
              <th className="w-10 p-2 border-l border-slate-300 text-center">★</th>
              <th className="p-2 border-l border-slate-300 text-right font-bold min-w-[200px]">المجموعة</th>
              <th className="p-2 border-l border-slate-300 text-right font-bold min-w-[240px]">الطابعة</th>
              <th className="p-2 border-l border-slate-300 text-center font-bold w-28">الورق / الاتجاه</th>
              <th className="p-2 border-l border-slate-300 text-center font-bold w-20">النسخ</th>
              <th className="p-2 border-l border-slate-300 text-center font-bold w-24">المستخدم</th>
              <th className="p-2 text-center font-bold w-36">التاريخ</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="text-center py-10 text-slate-500">جاري تحميل إعدادات طابعات الأقسام...</td>
              </tr>
            )}
            {!isLoading && visibleRows.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center py-12 text-slate-500">
                  لا توجد طابعات مربوطة بالأقسام بعد. اضغط على <span className="font-bold text-indigo-700">«إضافة - F5»</span> لربط قسم بطابعة.
                </td>
              </tr>
            )}
            {visibleRows.map((row) => {
              const isSelected = row.id === selectedId;
              return (
                <tr
                  key={row.id}
                  onClick={() => setSelectedId(row.id)}
                  onDoubleClick={() => openEditModal(row)}
                  className={`cursor-pointer border-b border-slate-200 transition-colors ${
                    isSelected
                      ? "bg-sky-200/80 text-slate-950 font-semibold"
                      : "hover:bg-slate-50 bg-white"
                  }`}
                >
                  <td className="p-2 border-l border-slate-200 text-center">
                    <button
                      type="button"
                      onClick={(e) => handleToggleFavorite(row, e)}
                      className="p-0.5 hover:scale-110 transition-transform"
                      title={row.isFavorite ? "إزالة من المفضلة" : "إضافة للمفضلة"}
                    >
                      <Star className={`w-3.5 h-3.5 ${row.isFavorite ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} />
                    </button>
                  </td>
                  <td className="p-2 border-l border-slate-200">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 min-w-[34px] text-center">
                        {row.categoryId ?? "—"}
                      </span>
                      <span className="font-bold text-slate-900">{row.categoryName || "قسم غير معروف"}</span>
                      {!row.enabled && (
                        <Badge variant="outline" className="text-[10px] border-rose-300 text-rose-600 bg-rose-50">معطل</Badge>
                      )}
                    </div>
                  </td>
                  <td className="p-2 border-l border-slate-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900" dir="ltr">
                        {row.printerName || "— بدون طابعة —"}
                      </span>
                      {row.printerWhere && row.printerWhere !== row.printerName && (
                        <span className="text-[10px] font-mono text-slate-500 bg-slate-100 rounded px-1.5 py-0.5" dir="ltr">
                          {row.printerWhere}
                        </span>
                      )}
                    </div>
                    {row.backupPrinterName && (
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        احتياطية: <span className="font-mono" dir="ltr">{row.backupPrinterName}</span>
                      </div>
                    )}
                  </td>
                  <td className="p-2 border-l border-slate-200 text-center">
                    <span className="font-mono text-[11px]">{row.paperSize || "80mm"}</span>
                    <span className="text-[10px] text-slate-500 mr-1">
                      ({row.orientation === "landscape" ? "أفقي" : "عمودي"})
                    </span>
                  </td>
                  <td className="p-2 border-l border-slate-200 text-center font-mono font-bold">{row.copies}</td>
                  <td className="p-2 border-l border-slate-200 text-center font-mono" title={row.updatedByName || row.createdByName || ""}>
                    {row.updatedByUserId ?? row.createdByUserId ?? 1}
                  </td>
                  <td className="p-2 text-center font-mono text-[11px] text-slate-700" dir="ltr">
                    {formatDateTime(row.updatedAt)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom Action Toolbar matching screenshot: اضافه-F5 | تعديل-F7 | حذف | طباعه | خروج-F8 */}
      <div className="bg-slate-200/80 border-t-2 border-slate-300 p-2.5 flex flex-wrap items-center justify-center gap-2">
        <Button
          type="button"
          onClick={openAddModal}
          className="h-9 px-5 bg-white hover:bg-blue-50 text-slate-900 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs"
        >
          <Plus className="w-4 h-4 text-emerald-700" />
          إضافة - F5
        </Button>

        <Button
          type="button"
          onClick={() => openEditModal()}
          disabled={!selectedRow}
          className="h-9 px-5 bg-white hover:bg-amber-50 text-slate-900 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs disabled:opacity-50"
        >
          <Pencil className="w-4 h-4 text-amber-700" />
          تعديل - F7
        </Button>

        <Button
          type="button"
          onClick={() => {
            if (!selectedRow) {
              toast({ variant: "destructive", title: "يرجى تحديد صف من الجدول أولاً للحذف" });
              return;
            }
            setConfirmDeleteRow(selectedRow);
          }}
          disabled={!selectedRow}
          className="h-9 px-5 bg-white hover:bg-rose-50 text-rose-700 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs disabled:opacity-50"
        >
          <Trash2 className="w-4 h-4" />
          حذف
        </Button>

        <Button
          type="button"
          onClick={handlePrintReport}
          className="h-9 px-5 bg-white hover:bg-indigo-50 text-indigo-900 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs"
        >
          <Printer className="w-4 h-4" />
          طباعة
        </Button>

        <Button
          type="button"
          onClick={() => setSelectedId(null)}
          className="h-9 px-5 bg-white hover:bg-slate-100 text-slate-800 border-2 border-slate-400 font-bold text-xs gap-1.5 shadow-xs"
        >
          <LogOut className="w-4 h-4" />
          خروج - F8
        </Button>
      </div>

      {/* ─── Add / Edit Modal ("اضافة بيانات") ─── */}
      <Dialog open={showEditModal} onOpenChange={setShowEditModal}>
        <DialogContent dir="rtl" className="max-w-xl p-0 overflow-hidden border-2 border-sky-400">
          <DialogHeader className="bg-sky-100 border-b border-sky-300 px-4 py-2.5">
            <DialogTitle className="text-sm font-black text-sky-950 flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-700" />
              {editingRow ? `تعديل بيانات طابعة القسم: ${editingRow.categoryName || ""}` : "إضافة بيانات طابعة قسم / مجموعة"}
            </DialogTitle>
          </DialogHeader>

          <div className="bg-sky-50/70 p-4 space-y-4 text-xs">
            {/* المجموعة (Code + Resolved Name + Dropdown) */}
            <div className="space-y-1.5">
              <label className="font-bold text-sky-950 block">المجموعة (القسم) *</label>
              <div className="grid grid-cols-12 gap-2">
                <Input
                  type="number"
                  value={groupCodeInput}
                  onChange={(e) => handleGroupCodeChange(e.target.value)}
                  placeholder="رقم"
                  className="col-span-3 h-9 bg-white border-sky-300 font-mono font-bold text-center"
                />
                <select
                  value={formState.categoryId}
                  onChange={(e) => {
                    setFormState((p) => ({ ...p, categoryId: e.target.value }));
                    setGroupCodeInput(e.target.value);
                  }}
                  className="col-span-9 h-9 px-2.5 bg-white border border-sky-300 rounded font-bold text-slate-900"
                >
                  <option value="">-- اختر المجموعة / القسم --</option>
                  {categories.map((c: any) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.id} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {resolvedCategory && (
                <div className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1">
                  القسم المحدد: {resolvedCategory.id} | {resolvedCategory.name}
                </div>
              )}
            </div>

            {/* الطابعة + زر Print Setup */}
            <div className="space-y-1.5">
              <label className="font-bold text-sky-950 block">الطابعة *</label>
              <div className="flex gap-2">
                <Input
                  value={formState.printerName}
                  onChange={(e) => setFormState((p) => ({ ...p, printerName: e.target.value }))}
                  placeholder="اضغط «إعداد الطابعة» لاختيار طابعة الجهاز أو الشبكة..."
                  className="flex-1 h-9 bg-white border-sky-300 font-mono font-bold"
                  dir="ltr"
                />
                <Button
                  type="button"
                  onClick={openPrintSetupDialog}
                  className="h-9 bg-sky-700 hover:bg-sky-800 text-white font-bold gap-1.5 shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  إعداد الطابعة (Print Setup)
                </Button>
              </div>
              {(formState.printerWhere || formState.printerType) && (
                <div className="flex flex-wrap gap-2 text-[10px] text-slate-700 bg-white border border-sky-200 rounded px-2.5 py-1.5">
                  <span>الحالة: <strong>{formState.printerStatus || "Ready"}</strong></span>
                  <span>| النوع: <strong>{formState.printerType || "—"}</strong></span>
                  <span>| المنفذ/IP: <strong className="font-mono" dir="ltr">{formState.printerWhere || "—"}</strong></span>
                  <span>| الورق: <strong>{formState.paperSize} ({formState.orientation === "landscape" ? "أفقي" : "عمودي"})</strong></span>
                </div>
              )}
            </div>

            {/* Secondary routing options */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
              <div className="space-y-1">
                <label className="font-bold text-slate-700">عدد النسخ</label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={formState.copies}
                  onChange={(e) => setFormState((p) => ({ ...p, copies: Math.max(1, Number(e.target.value) || 1) }))}
                  className="h-8 bg-white font-mono text-center font-bold"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-slate-700">ترتيب الطباعة</label>
                <Input
                  type="number"
                  min={0}
                  value={formState.printOrder}
                  onChange={(e) => setFormState((p) => ({ ...p, printOrder: Number(e.target.value) || 0 }))}
                  className="h-8 bg-white font-mono text-center"
                />
              </div>
              <div className="space-y-1 col-span-2 sm:col-span-1">
                <label className="font-bold text-slate-700">الموقع / الدور</label>
                <Input
                  value={formState.floorLocation}
                  onChange={(e) => setFormState((p) => ({ ...p, floorLocation: e.target.value }))}
                  placeholder="مثال: مطبخ الدور الثاني"
                  className="h-8 bg-white"
                />
              </div>
            </div>

            {/* Fallback / Backup Printer */}
            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">الطابعة الاحتياطية (عند انقطاع الأساسية)</label>
              <select
                value={formState.backupPrinterName}
                onChange={(e) => {
                  const name = e.target.value;
                  const matched = availablePrinters.find((p) => p.name === name);
                  setFormState((p) => ({
                    ...p,
                    backupPrinterName: name,
                    fallbackPrinterId: matched?.registeredId ?? matched?.id ?? null,
                  }));
                }}
                className="w-full h-8 px-2.5 bg-white border border-sky-300 rounded text-xs font-medium text-slate-900"
              >
                <option value="">-- بدون طابعة احتياطية --</option>
                {availablePrinters
                  .filter((p) => p.name !== formState.printerName)
                  .map((p) => (
                    <option key={`fb-${p.source}-${p.name}`} value={p.name}>
                      {p.name} {p.where ? `(${p.where})` : ""}
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-sky-200 rounded-md px-3 py-2">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                <Switch
                  checked={formState.enabled}
                  onCheckedChange={(c) => setFormState((p) => ({ ...p, enabled: c }))}
                />
                <span>تفعيل الطباعة للقسم</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                <Switch
                  checked={formState.showPrices}
                  onCheckedChange={(c) => setFormState((p) => ({ ...p, showPrices: c }))}
                />
                <span>إظهار الأسعار في الفاتورة</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-800">
                <Switch
                  checked={formState.isFavorite}
                  onCheckedChange={(c) => setFormState((p) => ({ ...p, isFavorite: c }))}
                />
                <span>المفضلة</span>
              </label>
            </div>
          </div>

          <DialogFooter className="bg-slate-200 border-t border-slate-300 px-4 py-2.5 flex justify-center gap-2">
            <Button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="h-9 px-6 bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-1.5"
            >
              <Save className="w-4 h-4" />
              {isSaving ? "جاري الحفظ..." : "حفظ - F10"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowEditModal(false)}
              className="h-9 px-5 bg-white border-slate-400 font-bold"
            >
              إلغاء - F8
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Windows-style Print Setup Dialog ─── */}
      <Dialog open={showPrintSetup} onOpenChange={setShowPrintSetup}>
        <DialogContent dir="ltr" className="max-w-lg p-0 overflow-hidden border-2 border-slate-400 bg-[#f0f0f0]">
          <DialogHeader className="bg-white border-b border-slate-300 px-3 py-2">
            <DialogTitle className="text-xs font-bold text-slate-900 flex items-center gap-2">
              <Printer className="w-4 h-4 text-slate-700" />
              Print Setup — إعداد الطابعة واكتشافها
            </DialogTitle>
          </DialogHeader>

          <div className="p-3.5 space-y-3 text-xs text-slate-900">
            {/* Printer GroupBox */}
            <fieldset className="border border-slate-300 rounded px-3 pb-3 pt-1.5 bg-[#f7f7f7]">
              <legend className="px-1 text-[11px] font-bold text-slate-700">Printer</legend>
              <div className="flex items-center gap-2 mb-2.5">
                <label className="w-12 font-semibold">Name:</label>
                <select
                  value={setupPrinterName}
                  onChange={(e) => {
                    setSetupPrinterName(e.target.value);
                    const p = availablePrinters.find((x) => x.name === e.target.value);
                    if (p) {
                      setSetupPaperSize(p.paperSize || setupPaperSize);
                      setSetupComment(p.comment || "");
                    }
                  }}
                  className="flex-1 h-7 px-2 bg-white border border-slate-400 rounded-xs text-xs font-medium"
                >
                  <option value="">-- Select Printer --</option>
                  {availablePrinters.map((p) => (
                    <option key={`${p.source}-${p.name}`} value={p.name}>
                      {p.name} ({p.status === "offline" ? "Offline" : "Ready"})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowProperties(true)}
                  className="h-7 px-3 text-[11px] bg-white border-slate-400 rounded-xs"
                >
                  Properties...
                </Button>
              </div>

              <div className="space-y-1 text-[11px] pl-1">
                <div className="flex"><span className="w-16 text-slate-600">Status:</span><span className="font-semibold text-emerald-700">{selectedSetupPrinter?.statusLabel || "Ready"}</span></div>
                <div className="flex"><span className="w-16 text-slate-600">Type:</span><span className="truncate">{selectedSetupPrinter?.type || "—"}</span></div>
                <div className="flex"><span className="w-16 text-slate-600">Where:</span><span className="font-mono truncate">{selectedSetupPrinter?.where || "—"}</span></div>
                <div className="flex items-center gap-1">
                  <span className="w-16 text-slate-600 shrink-0">Comment:</span>
                  <Input
                    value={setupComment}
                    onChange={(e) => setSetupComment(e.target.value)}
                    placeholder="ملاحظة موقع الطابعة..."
                    className="h-6 text-[11px] bg-white border-slate-300"
                    dir="rtl"
                  />
                </div>
              </div>
            </fieldset>

            {/* Paper + Orientation Row */}
            <div className="grid grid-cols-12 gap-3">
              {/* Paper GroupBox */}
              <fieldset className="col-span-7 border border-slate-300 rounded px-3 pb-3 pt-1.5 bg-[#f7f7f7] space-y-2">
                <legend className="px-1 text-[11px] font-bold text-slate-700">Paper</legend>
                <div className="flex items-center gap-2">
                  <label className="w-12 text-[11px]">Size:</label>
                  <select
                    value={setupPaperSize}
                    onChange={(e) => setSetupPaperSize(e.target.value)}
                    className="flex-1 h-7 px-1.5 bg-white border border-slate-400 rounded-xs text-[11px]"
                  >
                    {PAPER_SIZES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <label className="w-12 text-[11px]">Source:</label>
                  <select
                    value={setupPaperSource}
                    onChange={(e) => setSetupPaperSource(e.target.value)}
                    className="flex-1 h-7 px-1.5 bg-white border border-slate-400 rounded-xs text-[11px]"
                  >
                    {PAPER_SOURCES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </fieldset>

              {/* Orientation GroupBox */}
              <fieldset className="col-span-5 border border-slate-300 rounded px-3 pb-3 pt-1.5 bg-[#f7f7f7]">
                <legend className="px-1 text-[11px] font-bold text-slate-700">Orientation</legend>
                <div className="flex items-center gap-3 pt-1">
                  <div className="w-10 h-11 flex items-center justify-center">
                    <div
                      className={`border-2 border-slate-700 bg-white flex items-center justify-center font-serif font-black text-slate-800 shadow-xs transition-all ${
                        setupOrientation === "portrait" ? "w-7 h-10 text-base" : "w-10 h-7 text-sm"
                      }`}
                    >
                      A
                    </div>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="orientation"
                        checked={setupOrientation === "portrait"}
                        onChange={() => setSetupOrientation("portrait")}
                      />
                      <span>Portrait</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="orientation"
                        checked={setupOrientation === "landscape"}
                        onChange={() => setSetupOrientation("landscape")}
                      />
                      <span>Landscape</span>
                    </label>
                  </div>
                </div>
              </fieldset>
            </div>
          </div>

          {/* Print Setup Footer: Network... | OK | Cancel */}
          <div className="bg-[#e8e8e8] border-t border-slate-300 px-3.5 py-2.5 flex items-center justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShowNetworkDialog(true);
                if (discoveredPrinters.length === 0) handleDiscoverLanPrinters();
              }}
              className="h-7 px-3 text-[11px] bg-white border-slate-400 rounded-xs gap-1 font-bold"
            >
              <Network className="w-3.5 h-3.5 text-blue-700" />
              Network...
            </Button>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={applyPrintSetup}
                className="h-7 px-6 text-[11px] bg-blue-700 hover:bg-blue-800 text-white rounded-xs font-bold"
              >
                OK
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowPrintSetup(false)}
                className="h-7 px-4 text-[11px] bg-white border-slate-400 rounded-xs"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Properties Dialog (Health Check + Test Print) ─── */}
      <Dialog open={showProperties} onOpenChange={setShowProperties}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-700" />
              خصائص واختبار الطابعة
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-xs">
            <div className="p-2.5 bg-slate-50 border rounded space-y-1">
              <div><strong>الاسم:</strong> <span dir="ltr" className="font-mono">{setupPrinterName || "—"}</span></div>
              <div><strong>النوع:</strong> {selectedSetupPrinter?.type || "—"}</div>
              <div><strong>المنفذ / IP:</strong> <span dir="ltr" className="font-mono">{selectedSetupPrinter?.where || "—"}</span></div>
              <div><strong>الحالة:</strong> {selectedSetupPrinter?.statusLabel || "Ready"}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={handleHealthCheck} disabled={isCheckingHealth} className="gap-1.5 font-bold">
                <Wifi className="w-3.5 h-3.5" />
                {isCheckingHealth ? "جاري الفحص..." : "فحص الاتصال"}
              </Button>
              <Button type="button" size="sm" onClick={handleTestPrint} disabled={isTestingPrint} className="gap-1.5 font-bold bg-indigo-700 hover:bg-indigo-800">
                <Printer className="w-3.5 h-3.5" />
                {isTestingPrint ? "جاري الإرسال..." : "طباعة اختبار"}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowProperties(false)}>إغلاق</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Network... Discovery & Switch Printer Dialog ─── */}
      <Dialog open={showNetworkDialog} onOpenChange={setShowNetworkDialog}>
        <DialogContent dir="rtl" className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Network className="w-4 h-4 text-blue-700" />
              البحث عن الطابعات عبر السويتش / الشبكة (LAN) أو إضافتها يدوياً
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            {/* Scan LAN */}
            <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-md space-y-2.5">
              <div className="font-bold text-blue-950">1. الفحص التلقائي للشبكة المحلية (منفذ 9100) وطابعات النظام</div>
              <div className="flex gap-2">
                <Input
                  value={subnetInput}
                  onChange={(e) => setSubnetInput(e.target.value)}
                  placeholder="الشبكة (اختياري مثال: 192.168.1)"
                  className="h-8 bg-white font-mono"
                  dir="ltr"
                />
                <Button type="button" size="sm" onClick={handleDiscoverLanPrinters} disabled={isDiscovering} className="h-8 bg-blue-700 hover:bg-blue-800 gap-1.5 shrink-0 font-bold">
                  <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? "animate-spin" : ""}`} />
                  {isDiscovering ? "جاري الفحص..." : "فحص الآن"}
                </Button>
              </div>

              {discoveredPrinters.length > 0 ? (
                <div className="border rounded bg-white max-h-40 overflow-y-auto divide-y">
                  {discoveredPrinters.map((d, i) => (
                    <div key={`${d.name}-${i}`} className="flex items-center justify-between p-2 gap-2">
                      <div>
                        <div className="font-bold font-mono text-slate-900" dir="ltr">{d.name}</div>
                        <div className="text-[10px] text-slate-500 font-mono" dir="ltr">{d.ipOrPath} — {d.source}</div>
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={() => handlePickDiscovered(d)} className="h-7 text-[11px] font-bold gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        اختيار
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-600">
                  {isDiscovering ? "يتم الآن فحص الطابعات المعرّفة والشبكة المحلية..." : "لم تُكتشف طابعات جديدة بعد. يمكنك إضافتها يدوياً بعنوان IP أدناه."}
                </div>
              )}
            </div>

            {/* Manual add switch/network printer */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
              <div className="font-bold text-slate-900">2. إضافة طابعة متصلة عبر السويتش / الشبكة يدوياً (TCP/IP أو مشاركة Windows)</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  value={netName}
                  onChange={(e) => setNetName(e.target.value)}
                  placeholder="اسم الطابعة (مثال: طابعة المشاوي)"
                  className="h-8 bg-white"
                />
                <Input
                  value={netIp}
                  onChange={(e) => setNetIp(e.target.value)}
                  placeholder="IP أو \\\\PC\\Share"
                  className="h-8 bg-white font-mono"
                  dir="ltr"
                />
                <Input
                  value={netPort}
                  onChange={(e) => setNetPort(e.target.value)}
                  placeholder="9100"
                  className="h-8 bg-white font-mono text-center"
                  dir="ltr"
                />
              </div>
              <Input
                value={netComment}
                onChange={(e) => setNetComment(e.target.value)}
                placeholder="ملاحظة / موقع الطابعة (اختياري)"
                className="h-8 bg-white"
              />
              <Button type="button" size="sm" onClick={handleRegisterNetworkPrinter} disabled={isAddingNetwork} className="w-full h-8 bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                {isAddingNetwork ? "جاري التسجيل..." : "تسجيل الطابعة الشبكية واعتمادها"}
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowNetworkDialog(false)} className="gap-1">
              <X className="w-3.5 h-3.5" />
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Delete Confirmation Dialog ─── */}
      <Dialog open={!!confirmDeleteRow} onOpenChange={(o) => !o && setConfirmDeleteRow(null)}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-rose-700">تأكيد حذف ربط طابعة القسم</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-700">
            هل أنت متأكد من حذف ربط القسم <strong>«{confirmDeleteRow?.categoryName || confirmDeleteRow?.categoryId}»</strong> مع الطابعة <strong className="font-mono" dir="ltr">{confirmDeleteRow?.printerName}</strong>؟
          </p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDeleteRow(null)}>إلغاء</Button>
            <Button type="button" variant="destructive" size="sm" onClick={handleDeleteConfirm}>نعم، حذف</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
