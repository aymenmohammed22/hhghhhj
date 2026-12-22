import React, { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Star,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Search,
  Undo2,
  Eraser,
  LogOut,
  FileSearch,
  Landmark,
  Package,
  Truck,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface PurchaseUnpostScreenProps {
  initialDocType?: number;
  initialNumber?: string | number | null;
  onExit: () => void;
  onOpenInvoiceInEditor?: (invoiceId: number) => void;
  onRefreshAll: () => void;
}

function fetchAuth(url: string, opts: RequestInit = {}) {
  const token =
    (typeof window !== "undefined"
      ? sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token")
      : "") ?? "";
  return fetch(url, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(opts.headers ?? {}),
    },
  });
}

async function apiGet(url: string) {
  const r = await fetchAuth(url);
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try {
      const d = await r.json();
      msg = d.error || d.message || msg;
    } catch {}
    throw new Error(msg);
  }
  return r.json();
}

async function apiPost(url: string, body: any) {
  const r = await fetchAuth(url, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try {
      const d = await r.json();
      msg = d.error || d.message || msg;
    } catch {}
    throw new Error(msg);
  }
  return r.json();
}

function fmtNum(n?: number | null, dec = 2) {
  return Number(n ?? 0).toLocaleString("en-US", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

const DOC_TYPES = [
  { value: 1, code: "BIL_M", label: "فاتورة مشتريات" },
  { value: 2, code: "RET_M", label: "مرتجع مشتريات" },
  { value: 3, code: "GRN_M", label: "سند استلام مشتريات" },
  { value: 4, code: "PO_M", label: "أمر شراء" },
];

const PAYMENT_LABEL_MAP: Record<string, string> = {
  cash: "1-نقداً",
  check: "2-شيك",
  credit: "3-أجل",
  card: "8-بطاقة ائتمان",
  credit_card: "8-بطاقة ائتمان",
  bank_transfer: "9-حواله",
};

const STATUS_LABEL_MAP: Record<string, string> = {
  final: "نهائي",
  approved: "معتمد",
  draft: "مسودة (غير مرحل)",
  accepted: "معتمد ومستلم",
  pending: "قيد الانتظار",
  received: "مستلم",
  partially_received: "مستلم جزئياً",
};

export const PurchaseUnpostScreen: React.FC<PurchaseUnpostScreenProps> = ({
  initialDocType = 1,
  initialNumber = "",
  onExit,
  onOpenInvoiceInEditor,
  onRefreshAll,
}) => {
  const { toast } = useToast();

  const { data: lookups } = useQuery({
    queryKey: ["purchases-lookups"],
    queryFn: () => apiGet("/api/purchases/lookups"),
    staleTime: 30_000,
  });

  const { data: favData, refetch: refetchFav } = useQuery({
    queryKey: ["favorite-purchase-unpost"],
    queryFn: () => apiGet("/api/purchases/favorites/purchase_unpost"),
  });

  const branches: any[] = lookups?.branches?.length ? lookups.branches : [];
  const [branchId, setBranchId] = useState<number>(1);
  const [docType, setDocType] = useState<number>(initialDocType || 1);
  const [docNumberInput, setDocNumberInput] = useState<string>(initialNumber ? String(initialNumber) : "");
  const [loadedData, setLoadedData] = useState<any | null>(null);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [unpostReason, setUnpostReason] = useState("إلغاء ترحيل للمراجعة والتعديل");
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);

  const selectedDocMeta = DOC_TYPES.find((d) => d.value === docType) || DOC_TYPES[0];
  const selectedBranch = branches.find((b) => Number(b.id) === Number(branchId));

  useEffect(() => {
    if (branches.length > 0 && !branches.some((b) => Number(b.id) === Number(branchId))) {
      setBranchId(Number(branches[0].id));
    }
  }, [branches, branchId]);

  const handleLookup = useCallback(
    async (overrideNum?: string, overrideType?: number) => {
      const targetNum = (overrideNum !== undefined ? overrideNum : docNumberInput).trim();
      const targetType = overrideType !== undefined ? overrideType : docType;
      if (!targetNum) {
        setLookupError("يرجى إدخال رقم الفاتورة أو المستند أولاً ثم الضغط على اظهار (F7).");
        return;
      }
      setLookupError(null);
      setIsLoadingDoc(true);
      try {
        const res = await apiGet(
          `/api/purchases/unpost/lookup?branch_id=${branchId}&doc_type=${targetType}&number=${encodeURIComponent(targetNum)}`
        );
        setLoadedData(res);
      } catch (e: any) {
        setLoadedData(null);
        setLookupError(e.message || "تعذر استدعاء المستند");
        toast({ variant: "destructive", title: "لم يتم العثور على المستند", description: e.message });
      } finally {
        setIsLoadingDoc(false);
      }
    },
    [branchId, docNumberInput, docType, toast]
  );

  // Auto-load when opened with a pre-selected invoice number/id
  useEffect(() => {
    if (initialNumber && String(initialNumber).trim()) {
      setDocType(initialDocType || 1);
      setDocNumberInput(String(initialNumber));
      handleLookup(String(initialNumber), initialDocType || 1);
    }
  }, [initialNumber, initialDocType]);

  const executeUnpost = useMutation({
    mutationFn: () =>
      apiPost("/api/purchases/unpost/execute", {
        doc_type: loadedData.doc_type,
        id: loadedData.document.id,
        reason: unpostReason.trim() || "إلغاء ترحيل للمراجعة والتعديل",
      }),
    onSuccess: (res: any) => {
      setConfirmOpen(false);
      onRefreshAll();
      toast({ title: "تم إلغاء الترحيل بنجاح ✅", description: res.message });
      // Refresh document state to show draft/unposted status immediately
      handleLookup(String(loadedData.document.id), loadedData.doc_type);
    },
    onError: (e: any) => {
      setConfirmOpen(false);
      toast({ variant: "destructive", title: "تعذر إلغاء الترحيل", description: e.message });
    },
  });

  const toggleFav = useMutation({
    mutationFn: () =>
      apiPost("/api/purchases/favorites/toggle", {
        screen_key: "purchase_unpost",
        screen_title: "إلغاء ترحيل فواتير المشتريات",
      }),
    onSuccess: (res: any) => {
      refetchFav();
      toast({
        title: res.is_favorite ? "تمت إضافة شاشة إلغاء الترحيل إلى المفضلة ⭐" : "تمت إزالة الشاشة من المفضلة",
      });
    },
  });

  const handleClear = useCallback(() => {
    setDocNumberInput("");
    setLoadedData(null);
    setLookupError(null);
    setUnpostReason("إلغاء ترحيل للمراجعة والتعديل");
  }, []);

  const triggerUnpostModal = useCallback(() => {
    if (!loadedData?.document) {
      toast({ variant: "destructive", title: "استدعِ الفاتورة أولاً بالضغط على اظهار (F7)" });
      return;
    }
    if (!loadedData.can_unpost) {
      const msg = loadedData.blockers?.[0] || (loadedData.already_unposted ? "المستند غير مرحل بالفعل." : "لا يمكن إلغاء الترحيل حالياً.");
      toast({ variant: "destructive", title: "غير مسموح بإلغاء الترحيل", description: msg });
      return;
    }
    setConfirmOpen(true);
  }, [loadedData, toast]);

  // Keyboard shortcuts: F7 (Show), F10 (Unpost), F8 (Exit)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmOpen || detailsModalOpen) return;
      if (e.key === "F7") {
        e.preventDefault();
        handleLookup();
      } else if (e.key === "F10") {
        e.preventDefault();
        triggerUnpostModal();
      } else if (e.key === "F8") {
        e.preventDefault();
        onExit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmOpen, detailsModalOpen, handleLookup, triggerUnpostModal, onExit]);

  const doc = loadedData?.document || null;
  const returnsList: any[] = loadedData?.returns || [];
  const movementsList: any[] = loadedData?.affecting_movements || [];
  const installmentsList: any[] = loadedData?.installments || [];
  const serialsList: any[] = loadedData?.serial_numbers || [];
  const journalEntries: any[] = loadedData?.journal_entries || [];
  const isFav = Boolean(favData?.is_favorite);

  const readField =
    "h-7 px-2 text-xs bg-white dark:bg-slate-900 border border-slate-400/80 dark:border-slate-600 rounded-sm text-slate-900 dark:text-slate-100 flex items-center min-w-0 truncate";
  const lbl = "text-[11px] font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0";

  return (
    <div dir="rtl" className="w-full rounded-md border border-slate-500/70 dark:border-slate-700 bg-[#b8dff2] dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm overflow-hidden">
      {/* ─── TOP TITLE BAR ─── */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-gradient-to-b from-[#d8e9f5] to-[#b5d6eb] dark:from-slate-800 dark:to-slate-900 border-b border-slate-400/80 dark:border-slate-700">
        <div className="bg-rose-300/70 dark:bg-rose-950/60 px-2 py-0.5 rounded-sm border border-rose-400/70 dark:border-rose-800">
          <button
            type="button"
            onClick={() => toggleFav.mutate()}
            className={`h-7 px-3 rounded-sm border text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              isFav
                ? "bg-amber-400 border-amber-600 text-slate-950"
                : "bg-[#f4f5f7] hover:bg-white border-slate-400 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isFav ? "fill-slate-950" : ""}`} />
            المفضله
          </button>
        </div>

        <div className="flex items-center gap-2 px-6 py-1 bg-[#c5d7e8] dark:bg-slate-800 border border-slate-500/80 dark:border-slate-600 rounded-sm">
          <Undo2 className="w-4 h-4 text-slate-800 dark:text-sky-300" />
          <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">الغاء ترحيل</h2>
        </div>

        <div className="w-24 flex justify-end">
          {doc && doc.status === "draft" && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-sm bg-amber-100 text-amber-900 border border-amber-400 whitespace-nowrap">
              غير مرحل
            </span>
          )}
          {doc && doc.status !== "draft" && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-sm bg-emerald-100 text-emerald-900 border border-emerald-500 whitespace-nowrap">
              مرحل
            </span>
          )}
        </div>
      </div>

      <div className="p-2.5 space-y-2.5">
        {/* ─── UPPER GREEN SEARCH & ACTION SECTION ─── */}
        <div className="rounded-md border border-emerald-700/60 dark:border-emerald-800 bg-[#b3d4aa] dark:bg-emerald-950/40 p-2.5 space-y-2.5">
          <div className="grid grid-cols-12 gap-3 items-center">
            {/* Right Filters: الفرع | النوع | الرقم */}
            <div className="col-span-12 md:col-span-8 space-y-1.5">
              {/* الفرع */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-rose-800 dark:text-rose-300 w-12">الفرع</span>
                <input
                  type="text"
                  readOnly
                  value={branchId}
                  className="h-7 w-16 text-center font-mono font-bold text-xs bg-white dark:bg-slate-900 border border-slate-400 rounded-sm tabular-nums"
                />
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(Number(e.target.value))}
                  className="h-7 flex-1 max-w-xs px-2 text-xs font-bold bg-white/80 dark:bg-slate-900 border border-slate-400 rounded-sm"
                >
                  {branches.length === 0 && <option value={1}>المركز الرئيسي</option>}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {selectedBranch && <span className="hidden lg:inline text-[11px] font-bold text-slate-800 dark:text-slate-200">{selectedBranch.name}</span>}
              </div>

              {/* النوع */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 w-12">النوع</span>
                <input
                  type="text"
                  readOnly
                  value={docType}
                  className="h-7 w-16 text-center font-mono font-bold text-xs bg-white dark:bg-slate-900 border border-slate-400 rounded-sm tabular-nums"
                />
                <select
                  value={docType}
                  onChange={(e) => {
                    setDocType(Number(e.target.value));
                    setLoadedData(null);
                    setLookupError(null);
                  }}
                  className="h-7 flex-1 max-w-xs px-2 text-xs font-bold bg-white/80 dark:bg-slate-900 border border-slate-400 rounded-sm"
                >
                  {DOC_TYPES.map((dt) => (
                    <option key={dt.value} value={dt.value}>
                      {dt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* الرقم */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 w-12">الرقم</span>
                <input
                  type="text"
                  value={docNumberInput}
                  onChange={(e) => setDocNumberInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleLookup();
                    }
                  }}
                  placeholder="أدخل رقم الفاتورة (مثل: 1 أو 2)"
                  className="h-7 w-56 px-2.5 text-center font-mono font-bold text-xs bg-white dark:bg-slate-900 border border-slate-500 rounded-sm focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>
            </div>

            {/* Left Document Code Indicator (BIL_M) */}
            <div className="col-span-12 md:col-span-4 flex justify-center md:justify-end">
              <div className="border border-rose-400/80 dark:border-rose-700 p-2 rounded-sm bg-emerald-200/30 dark:bg-slate-900/50">
                <div className="min-w-[160px] h-10 px-4 flex items-center justify-center bg-[#f1f3f5] dark:bg-slate-800 border border-slate-400 dark:border-slate-600 rounded-sm font-mono font-black text-base text-slate-500 dark:text-sky-300 tracking-wider">
                  {loadedData?.doc_code || selectedDocMeta.code}
                </div>
              </div>
            </div>
          </div>

          {/* Action Toolbar Strip (exact 5 buttons from screenshot) */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-sm bg-[#70787b] dark:bg-slate-900 border border-slate-700">
            <button
              type="button"
              disabled={isLoadingDoc}
              onClick={() => handleLookup()}
              className="h-9 flex-1 min-w-[120px] px-3 rounded-sm border border-slate-400 bg-gradient-to-b from-white to-[#e6e9ed] hover:from-sky-50 hover:to-sky-100 text-slate-900 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Search className="w-4 h-4 text-sky-700" />
              {isLoadingDoc ? "جارٍ البحث..." : "اظهار - F7"}
            </button>

            <button
              type="button"
              disabled={!loadedData?.can_unpost || executeUnpost.isPending}
              onClick={triggerUnpostModal}
              className="h-9 flex-1 min-w-[130px] px-3 rounded-sm border border-amber-700 bg-gradient-to-b from-amber-50 to-amber-200 hover:from-amber-100 hover:to-amber-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-4 h-4 text-rose-700" />
              الغاء ترحيل - F10
            </button>

            <button
              type="button"
              onClick={handleClear}
              className="h-9 flex-1 min-w-[100px] px-3 rounded-sm border border-slate-400 bg-gradient-to-b from-white to-[#e6e9ed] hover:from-slate-50 hover:to-slate-200 text-slate-900 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Eraser className="w-4 h-4 text-slate-700" />
              مسح
            </button>

            <button
              type="button"
              onClick={onExit}
              className="h-9 flex-1 min-w-[110px] px-3 rounded-sm border border-slate-400 bg-gradient-to-b from-white to-[#e6e9ed] hover:from-rose-50 hover:to-rose-100 text-slate-900 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 text-rose-700" />
              خروج - F8
            </button>

            <button
              type="button"
              disabled={!loadedData}
              onClick={() => setDetailsModalOpen(true)}
              className="h-9 flex-[1.3] min-w-[165px] px-3 rounded-sm border border-slate-400 bg-gradient-to-b from-white to-[#e6e9ed] hover:from-sky-50 hover:to-sky-100 disabled:opacity-45 disabled:cursor-not-allowed text-slate-900 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSearch className="w-4 h-4 text-indigo-700" />
              تفاصيل الحركه-فاتوره,امر...
            </button>
          </div>
        </div>

        {/* Inline Error / Blocker / Warning Banners */}
        {lookupError && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-sm border border-rose-500 bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 text-xs font-bold">
            <XCircle className="w-4 h-4 shrink-0" />
            <span>{lookupError}</span>
          </div>
        )}
        {loadedData?.blockers?.length > 0 && (
          <div className="px-3 py-2 rounded-sm border border-rose-500 bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 text-xs space-y-1">
            {loadedData.blockers.map((b: string, i: number) => (
              <div key={i} className="flex items-center gap-2 font-bold">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{b}</span>
              </div>
            ))}
          </div>
        )}
        {loadedData?.warnings?.length > 0 && (
          <div className="px-3 py-2 rounded-sm border border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs space-y-1">
            {loadedData.warnings.map((w: string, i: number) => (
              <div key={i} className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
        {loadedData && loadedData.can_unpost && loadedData.warnings?.length === 0 && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-sm border border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 text-xs font-bold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>المستند جاهز لإلغاء الترحيل — لا توجد مردودات أو أقساط أو حركات مانعة.</span>
            </div>
            {doc && docType === 1 && onOpenInvoiceInEditor && (
              <button
                type="button"
                onClick={() => onOpenInvoiceInEditor(Number(doc.id))}
                className="underline text-sky-800 dark:text-sky-300 cursor-pointer whitespace-nowrap"
              >
                فتح الفاتورة
              </button>
            )}
          </div>
        )}
        {doc && doc.status === "draft" && docType === 1 && onOpenInvoiceInEditor && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-sm border border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200 text-xs font-bold">
            <span>
              تم إلغاء ترحيل الفاتورة {doc.unposted_by ? `بواسطة ${doc.unposted_by}` : ""} {doc.unposted_at ? `بتاريخ ${doc.unposted_at}` : ""} — يمكنك الآن تعديلها وإعادة ترحيلها.
            </span>
            <button
              type="button"
              onClick={() => onOpenInvoiceInEditor(Number(doc.id))}
              className="px-2.5 py-0.5 rounded-sm bg-sky-700 text-white hover:bg-sky-800 cursor-pointer whitespace-nowrap"
            >
              تعديل وإعادة ترحيل
            </button>
          </div>
        )}

        {/* ─── MIDDLE BLUE READ-ONLY DOCUMENT METADATA PANEL ─── */}
        <div className="rounded-md border border-amber-600/60 dark:border-slate-700 bg-[#9ed3ee] dark:bg-slate-900 p-2.5 space-y-1.5">
          {/* Row 1: الرقم | الدفع | التاريخ | رقم الطلب/الامر | الحاله | الصندوق */}
          <div className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={`${lbl} w-10`}>الرقم</span>
              <div className={`${readField} flex-1 justify-center font-mono font-bold tabular-nums`}>{doc?.number || doc?.id || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>الدفع</span>
              <div className={`${readField} flex-1 justify-center font-bold bg-[#d4eaf5] dark:bg-slate-800`}>
                {doc ? (PAYMENT_LABEL_MAP[String(doc.payment_method)] || doc.payment_method) : ""}
              </div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>التاريخ</span>
              <div className={`${readField} flex-1 justify-center font-mono tabular-nums`}>{doc?.invoice_date || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>رقم الطلب/الامر</span>
              <div className={`${readField} flex-1 justify-center font-mono`}>{doc?.order_ref || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>الحاله</span>
              <div className={`${readField} flex-1 justify-center font-bold bg-[#d4eaf5] dark:bg-slate-800`}>
                {doc ? (STATUS_LABEL_MAP[String(doc.status)] || doc.status) : ""}
              </div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>الصندوق</span>
              <div className={`${readField} flex-1 justify-center font-semibold`}>{doc?.safe_name || ""}</div>
            </div>
          </div>

          {/* Row 2: رقم الحساب + الاسم | المخزن | س.ع. المخزون */}
          <div className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-12 md:col-span-6 flex items-center gap-1">
              <span className={`${lbl} w-16`}>رقم الحساب</span>
              <div className={`${readField} w-28 justify-center font-mono font-bold`}>{doc?.account_code || ""}</div>
              <div className={`${readField} flex-1 font-bold bg-[#d4eaf5] dark:bg-slate-800`}>{doc?.supplier_name || ""}</div>
            </div>
            <div className="col-span-8 md:col-span-4 flex items-center gap-1">
              <span className={lbl}>المخزن</span>
              <div className={`${readField} w-12 justify-center font-mono`}>{doc?.warehouse_id || ""}</div>
              <div className="text-xs font-bold truncate">{doc?.warehouse_name || ""}</div>
            </div>
            <div className="col-span-4 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>س.ع. المخزون</span>
              <div className={`${readField} flex-1 justify-center font-mono font-bold tabular-nums`}>
                {doc ? fmtNum(doc.inventory_rate, 3) : ""}
              </div>
            </div>
          </div>

          {/* Row 3: العمله | س.تحويل | البنك | رقم شيك | تاريخ الاستحقاق | المستخدم */}
          <div className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-6 md:col-span-3 flex items-center gap-1">
              <span className={`${lbl} w-10`}>العمله</span>
              <div className={`${readField} w-10 justify-center font-mono`}>{doc?.currency_id || ""}</div>
              <div className="text-xs font-bold truncate">{doc?.currency_name || doc?.currency || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>س.تحويل</span>
              <div className={`${readField} flex-1 justify-center font-mono font-bold tabular-nums`}>
                {doc ? fmtNum(doc.exchange_rate, 3) : ""}
              </div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>البنك</span>
              <div className={`${readField} flex-1`}>{doc?.bank_name || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>رقم شيك</span>
              <div className={`${readField} flex-1 font-mono`}>{doc?.check_number || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>تاريخ الاستحقاق</span>
              <div className={`${readField} flex-1 justify-center font-mono tabular-nums`}>{doc?.due_date || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-1 flex items-center gap-1">
              <span className={lbl}>المستخدم</span>
              <div className={`${readField} flex-1 justify-center font-mono`}>{doc?.user_id || ""}</div>
            </div>
          </div>

          {/* Row 4: تفاصيل | تكاليف/مصاريف | م.تكلفه */}
          <div className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-12 md:col-span-6 flex items-center gap-1">
              <span className={`${lbl} w-12`}>تفاصيل</span>
              <div className={`${readField} flex-1 font-semibold`}>{doc?.details || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-3 flex items-center gap-1">
              <span className={lbl}>تكاليف/مصاريف</span>
              <div className={`${readField} flex-1 justify-center font-mono font-bold tabular-nums`}>
                {doc ? fmtNum(doc.landed_costs_total) : ""}
              </div>
            </div>
            <div className="col-span-6 md:col-span-3 flex items-center gap-1">
              <span className={lbl}>م.تكلفه</span>
              <div className={`${readField} w-12 justify-center font-mono`}>{doc?.cost_center_code || ""}</div>
              <div className="text-xs font-bold truncate">{doc?.cost_center_name || ""}</div>
            </div>
          </div>

          {/* Row 5: الرقم اليدوي | الرقم اليدوي2 | المحصل/المندوب | نسبة التخفيض | التخفيض */}
          <div className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-6 md:col-span-3 flex items-center gap-1">
              <span className={lbl}>الرقم اليدوي:</span>
              <div className={`${readField} flex-1 font-mono`}>{doc?.manual_ref || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-3 flex items-center gap-1">
              <span className={lbl}>الرقم اليدوي2:</span>
              <div className={`${readField} flex-1 font-mono`}>{doc?.manual_ref_2 || ""}</div>
            </div>
            <div className="col-span-6 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>المحصل/المندوب</span>
              <div className={`${readField} flex-1`}>{doc?.delegate_name || ""}</div>
            </div>
            <div className="col-span-3 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>نسبة التخفيض</span>
              <div className={`${readField} flex-1 justify-center font-mono tabular-nums`}>
                {doc ? fmtNum(doc.discount_percent, 2) : ""}
              </div>
            </div>
            <div className="col-span-3 md:col-span-2 flex items-center gap-1">
              <span className={lbl}>التخفيض</span>
              <div className={`${readField} flex-1 justify-center font-mono font-bold tabular-nums bg-[#d4eaf5] dark:bg-slate-800`}>
                {doc ? fmtNum(doc.discount) : ""}
              </div>
            </div>
          </div>
        </div>

        {/* ─── BOTTOM PURPLE SAFETY & DEPENDENCIES PANEL ─── */}
        <div className="rounded-md border border-indigo-400/70 dark:border-slate-700 bg-[#b3b6df] dark:bg-slate-900/90 p-2.5 grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Right Box: مردودات للفاتوره */}
          <div className="lg:col-span-4 space-y-1">
            <div className="text-xs font-black text-blue-900 dark:text-sky-300 underline decoration-blue-800/60">
              مردودات للفاتوره ({returnsList.length})
            </div>
            <div className="border border-rose-400/80 dark:border-slate-700 bg-[#96a9db] dark:bg-slate-800 overflow-hidden">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-slate-200/90 dark:bg-slate-700 text-slate-900 dark:text-white border-b border-slate-400">
                  <tr>
                    <th className="p-1.5 border-l border-slate-400 text-center">الرقم</th>
                    <th className="p-1.5 text-center">مسلسل / المبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {returnsList.map((r: any) => (
                    <tr key={r.id} className="bg-white dark:bg-slate-900 border-b border-slate-300 dark:border-slate-700">
                      <td className="p-1.5 border-l border-slate-300 text-center font-mono font-bold text-rose-800 dark:text-rose-300">
                        {r.return_number}
                      </td>
                      <td className="p-1.5 text-center font-mono tabular-nums">
                        #{r.id} | {fmtNum(r.total_amount)}
                      </td>
                    </tr>
                  ))}
                  {returnsList.length === 0 && (
                    <tr>
                      <td colSpan={2} className="p-4 text-center text-slate-700 dark:text-slate-400 bg-white/80 dark:bg-slate-900 font-semibold">
                        لا توجد مردودات مرتبطة بالفاتورة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Center Box: حركات اثرت على اصناف الفاتوره */}
          <div className="lg:col-span-5 space-y-1">
            <div className="text-xs font-black text-blue-900 dark:text-sky-300 text-center underline decoration-blue-800/60">
              حركات اثرت على اصناف الفاتوره ({movementsList.length})
            </div>
            <div className="border border-rose-400/80 dark:border-slate-700 bg-[#96a9db] dark:bg-slate-800 max-h-40 overflow-y-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-slate-200/90 dark:bg-slate-700 text-slate-900 dark:text-white sticky top-0 border-b border-slate-400">
                  <tr>
                    <th className="p-1.5 border-l border-slate-400 text-center">النوع</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">الرقم</th>
                    <th className="p-1.5 text-center">التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {movementsList.map((m: any) => (
                    <tr key={m.id} className="bg-white dark:bg-slate-900 border-b border-slate-300 dark:border-slate-700">
                      <td className="p-1.5 border-l border-slate-300 text-center font-bold">
                        {m.type === "in" ? "وارد" : m.type === "out" ? "منصرف/بيع" : "تسوية"} ({m.quantity})
                      </td>
                      <td className="p-1.5 border-l border-slate-300 text-center font-mono">
                        {m.reference_id || m.id}
                      </td>
                      <td className="p-1.5 text-center font-mono">
                        {String(m.created_at || "").slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                  {movementsList.length === 0 && (
                    <tr>
                      <td colSpan={3} className="p-4 text-center text-slate-700 dark:text-slate-400 bg-white/80 dark:bg-slate-900 font-semibold">
                        لا توجد حركات لاحقة أثرت على أصناف الفاتورة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Left Box: DIS_B & S.N stacked */}
          <div className="lg:col-span-3 flex flex-col gap-2 justify-between">
            {/* DIS_B: Installments / Payments */}
            <div className="border border-amber-700/60 dark:border-slate-700 rounded-sm p-2 bg-[#b8c4e8] dark:bg-slate-800 space-y-1">
              <div className="text-xs font-black text-center font-mono tracking-wider text-slate-900 dark:text-sky-200">
                DIS_B
              </div>
              <div className="border border-slate-400 bg-white/90 dark:bg-slate-900 p-1.5 min-h-[42px] max-h-24 overflow-y-auto text-[11px] text-center">
                {installmentsList.length === 0 ? (
                  <span className="font-bold text-slate-600 dark:text-slate-400">لا توجد اقساط للفاتوره</span>
                ) : (
                  <div className="space-y-1 text-right">
                    {installmentsList.map((p: any) => (
                      <div key={p.id} className="flex items-center justify-between gap-1 border-b border-slate-200 dark:border-slate-800 pb-0.5">
                        <span className="font-mono font-bold text-[10px]">{p.payment_number}</span>
                        <span className="font-mono tabular-nums font-bold">{fmtNum(p.amount)}</span>
                        <span className={`text-[9px] font-bold px-1 rounded-sm ${p.is_auto_invoice_payment ? "bg-sky-100 text-sky-900" : "bg-rose-100 text-rose-900"}`}>
                          {p.is_auto_invoice_payment ? "آلي" : "مستقل"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* S.N: Serial Numbers */}
            <div className="border border-amber-700/60 dark:border-slate-700 rounded-sm p-2 bg-[#b8c4e8] dark:bg-slate-800 space-y-1">
              <div className="text-xs font-black text-center font-mono tracking-wider text-slate-900 dark:text-sky-200">
                S.N
              </div>
              <div className="border border-slate-400 bg-white/90 dark:bg-slate-900 p-1.5 min-h-[42px] max-h-24 overflow-y-auto text-[11px] text-center">
                {serialsList.length === 0 ? (
                  <span className="font-bold text-slate-600 dark:text-slate-400">لا توجد S.N مدخله للفاتوره</span>
                ) : (
                  <div className="flex flex-wrap gap-1 justify-center">
                    {serialsList.map((sn: any, idx: number) => (
                      <span key={idx} className="px-1.5 py-0.5 rounded-sm bg-amber-100 dark:bg-amber-900/50 border border-amber-400 font-mono text-[10px] font-bold">
                        {sn.serial}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── MODAL: CONFIRM UNPOST (F10) ─── */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent dir="rtl" className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 text-rose-700">
              <Undo2 className="w-4 h-4" /> تأكيد إلغاء ترحيل {loadedData?.doc_type_name} رقم {doc?.number}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              سيقوم النظام بعكس كافة الآثار المرتبطة بهذا المستند (المخزون السلعي، أرصدة المخازن، رصيد المورد، الصندوق/البنك، والقيود المحاسبية اليومية) وتحويله إلى حالة <strong>مسودة (غير مرحل)</strong> لتتمكن من تعديله أو إعادة ترحيله.
            </p>
            <div>
              <label className="font-bold block mb-1">سبب إلغاء الترحيل (يُسجل في سجل التدقيق)</label>
              <Textarea
                value={unpostReason}
                onChange={(e) => setUnpostReason(e.target.value)}
                rows={2}
                placeholder="مثال: خطأ في السعر أو الكمية أو اختيار المورد..."
                className="text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConfirmOpen(false)}>إلغاء</Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={executeUnpost.isPending}
              onClick={() => executeUnpost.mutate()}
            >
              {executeUnpost.isPending ? "جارٍ التنفيذ..." : "تأكيد إلغاء الترحيل"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: DETAILS (تفاصيل الحركه-فاتوره,امر...) ─── */}
      <Dialog open={detailsModalOpen} onOpenChange={setDetailsModalOpen}>
        <DialogContent dir="rtl" className="max-w-3xl max-h-[82vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <FileSearch className="w-4 h-4 text-sky-700" />
              تفاصيل الحركة المحاسبية والمخزنية — {loadedData?.doc_type_name} ({doc?.number})
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            {/* Items */}
            <div>
              <h4 className="font-bold mb-1.5 flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-sky-700" /> الأصناف ({(loadedData?.items || []).length})
              </h4>
              <div className="border rounded-sm overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="p-1.5 text-right">الصنف</th>
                      <th className="p-1.5 text-center">الكمية</th>
                      <th className="p-1.5 text-center">مجاني</th>
                      <th className="p-1.5 text-center">السعر</th>
                      <th className="p-1.5 text-center">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(loadedData?.items || []).map((it: any, idx: number) => (
                      <tr key={idx} className="border-t">
                        <td className="p-1.5 font-semibold">{it.product_name}</td>
                        <td className="p-1.5 text-center font-mono tabular-nums">{it.quantity ?? it.accepted_qty ?? it.received_qty ?? 0}</td>
                        <td className="p-1.5 text-center font-mono tabular-nums">{it.bonus_qty ?? 0}</td>
                        <td className="p-1.5 text-center font-mono tabular-nums">{fmtNum(it.unit_price ?? 0)}</td>
                        <td className="p-1.5 text-center font-mono font-bold tabular-nums">{fmtNum(it.total ?? it.total_price ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Landed Expenses */}
            {(loadedData?.expenses || []).length > 0 && (
              <div>
                <h4 className="font-bold mb-1.5 flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-amber-700" /> التكاليف والمصاريف ({loadedData.expenses.length})
                </h4>
                <div className="border rounded-sm overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-100 dark:bg-slate-800">
                      <tr>
                        <th className="p-1.5 text-right">النوع</th>
                        <th className="p-1.5 text-right">البيان</th>
                        <th className="p-1.5 text-center">الحالة</th>
                        <th className="p-1.5 text-center">المبلغ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadedData.expenses.map((ex: any, idx: number) => (
                        <tr key={idx} className="border-t">
                          <td className="p-1.5 font-bold">{ex.expense_type}</td>
                          <td className="p-1.5">{ex.description || "—"}</td>
                          <td className="p-1.5 text-center">{ex.expense_kind === "paid" ? "مدفوع" : "غير مدفوع"}</td>
                          <td className="p-1.5 text-center font-mono font-bold tabular-nums">{fmtNum(ex.amount_local ?? ex.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Journal Entries */}
            <div>
              <h4 className="font-bold mb-1.5 flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-emerald-700" /> القيود المحاسبية المرتبطة ({journalEntries.length})
              </h4>
              {journalEntries.length === 0 ? (
                <div className="p-3 border rounded-sm text-center text-slate-500">لا توجد قيود محاسبية نشطة لهذا المستند.</div>
              ) : (
                <div className="space-y-2">
                  {journalEntries.map((je: any) => (
                    <div key={je.id} className="border rounded-sm overflow-hidden">
                      <div className="bg-slate-900 text-white px-2.5 py-1 flex items-center justify-between text-[11px]">
                        <span className="font-mono font-bold text-amber-300">{je.entry_number}</span>
                        <span className="truncate mx-2">{je.description}</span>
                        <span className="font-mono">{je.entry_date}</span>
                      </div>
                      <table className="w-full text-[11px]">
                        <thead className="bg-slate-100 dark:bg-slate-800">
                          <tr>
                            <th className="p-1 text-right">الحساب</th>
                            <th className="p-1 text-center">مدين</th>
                            <th className="p-1 text-center">دائن</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(je.lines || []).map((ln: any, lIdx: number) => (
                            <tr key={lIdx} className="border-t">
                              <td className="p-1">
                                <span className="font-mono font-bold ml-1">{ln.account_code}</span>
                                {ln.account_name}
                              </td>
                              <td className="p-1 text-center font-mono tabular-nums text-emerald-700">{ln.debit > 0 ? fmtNum(ln.debit) : "—"}</td>
                              <td className="p-1 text-center font-mono tabular-nums text-rose-700">{ln.credit > 0 ? fmtNum(ln.credit) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setDetailsModalOpen(false)}>إغلاق</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
