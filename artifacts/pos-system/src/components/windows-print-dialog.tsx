import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer, Check, X } from "lucide-react";
import { PrintSetupDialog, type PrintSetupResult } from "@/components/department-printers-setup";
import { useToast } from "@/hooks/use-toast";

export interface AvailablePrintDevice {
  id: number | null;
  name: string;
  ipOrPath?: string | null;
  port?: number;
  connectionType?: string;
  protocol?: string;
  driver?: string;
  status?: string;
  statusLabel?: string;
  type?: string;
  where?: string;
  comment?: string;
  paperSize?: string;
  source?: string;
  registeredId?: number | null;
  departmentId?: number | null;
  floorLocation?: string | null;
  isDefault?: boolean;
}

export interface WindowsPrintOptions {
  printerName: string; // "" means browser/system default
  isBrowserDefault: boolean;
  copies: number;
  collate: boolean;
  pageRangeMode: "all" | "pages";
  pageRangeText: string;
  paperSize?: string;
  paperSource?: string;
  orientation?: "portrait" | "landscape";
}

interface WindowsPrintDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirmPrint: (options: WindowsPrintOptions) => void;
  defaultPrinterName?: string | null;
  defaultCopies?: number;
  defaultPaperSize?: string | null;
  invoiceSummary?: {
    totalLabel?: string;
    itemCount?: number;
    paymentLabel?: string;
    partyName?: string | null;
  };
  isSubmitting?: boolean;
}

export const BROWSER_DEFAULT_PRINTER_VALUE = "__BROWSER_DEFAULT__";

function authHeaders(): HeadersInit {
  const token = sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token") || "";
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Parses classic Windows page range expressions like "1,3-5" into 0-based indices.
 * Falls back to all pages if input is empty or yields no valid page numbers.
 */
export function parsePageRangeIndices(
  pageRangeMode: "all" | "pages",
  pageRangeText: string,
  totalPages: number
): number[] {
  if (totalPages <= 0) return [];
  const all = Array.from({ length: totalPages }, (_, i) => i);
  if (pageRangeMode !== "pages") return all;

  const trimmed = pageRangeText.trim();
  if (!trimmed) return all;

  const picked: number[] = [];
  const seen = new Set<number>();

  for (const part of trimmed.split(",")) {
    const seg = part.trim();
    if (!seg) continue;
    if (seg.includes("-")) {
      const [startStr, endStr] = seg.split("-");
      const start = parseInt(startStr.trim(), 10);
      const end = parseInt(endStr.trim(), 10);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const lo = Math.max(1, Math.min(start, end));
        const hi = Math.min(totalPages, Math.max(start, end));
        for (let p = lo; p <= hi; p++) {
          if (!seen.has(p - 1)) {
            seen.add(p - 1);
            picked.push(p - 1);
          }
        }
      }
    } else {
      const p = parseInt(seg, 10);
      if (Number.isFinite(p) && p >= 1 && p <= totalPages && !seen.has(p - 1)) {
        seen.add(p - 1);
        picked.push(p - 1);
      }
    }
  }

  return picked.length > 0 ? picked : all;
}

/**
 * Expands a list of rendered receipt pages according to page range, copies, and collate.
 */
export function expandPagesWithPrintOptions<T>(
  pages: T[],
  options?: Pick<WindowsPrintOptions, "copies" | "collate" | "pageRangeMode" | "pageRangeText">
): T[] {
  if (!options || pages.length === 0) return pages;
  const indices = parsePageRangeIndices(options.pageRangeMode, options.pageRangeText, pages.length);
  const copies = Math.max(1, Math.min(99, Number(options.copies) || 1));
  const selected = indices.map((idx) => pages[idx]);
  if (copies === 1) return selected;

  const out: T[] = [];
  if (options.collate) {
    for (let c = 0; c < copies; c++) {
      out.push(...selected);
    }
  } else {
    for (const page of selected) {
      for (let c = 0; c < copies; c++) {
        out.push(page);
      }
    }
  }
  return out;
}

function CollateIllustration({ collated }: { collated: boolean }) {
  const stackStyle = (offsetX: number, offsetY: number): React.CSSProperties => ({
    transform: `translate(${offsetX}px, ${offsetY}px)`,
  });

  if (collated) {
    return (
      <svg width="78" height="36" viewBox="0 0 78 36" aria-hidden="true" className="shrink-0">
        {[0, 1].map((group) => {
          const baseX = group * 38;
          return (
            <g key={group} transform={`translate(${baseX}, 0)`}>
              {[2, 1, 0].map((idx) => (
                <g key={idx} style={stackStyle(idx * 9, (2 - idx) * 4)}>
                  <rect
                    x="2"
                    y="4"
                    width="16"
                    height="22"
                    fill="#ffffff"
                    stroke="#6b6b6b"
                    strokeWidth="1"
                  />
                  <text
                    x="10"
                    y="19"
                    fontSize="10"
                    textAnchor="middle"
                    fill="#222222"
                    fontFamily="Tahoma, Arial, sans-serif"
                  >
                    {idx + 1}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
    );
  }

  return (
    <svg width="78" height="36" viewBox="0 0 78 36" aria-hidden="true" className="shrink-0">
      {[0, 1, 2].map((group) => {
        const baseX = group * 25;
        return (
          <g key={group} transform={`translate(${baseX}, 0)`}>
            {[1, 0].map((idx) => (
              <g key={idx} style={stackStyle(idx * 5, (1 - idx) * 5)}>
                <rect
                  x="2"
                  y="4"
                  width="15"
                  height="22"
                  fill="#ffffff"
                  stroke="#6b6b6b"
                  strokeWidth="1"
                />
                <text
                  x="9.5"
                  y="19"
                  fontSize="10"
                  textAnchor="middle"
                  fill="#222222"
                  fontFamily="Tahoma, Arial, sans-serif"
                >
                  {group + 1}
                </text>
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export function WindowsPrintDialog({
  open,
  onCancel,
  onConfirmPrint,
  defaultPrinterName,
  defaultCopies = 1,
  defaultPaperSize,
  invoiceSummary,
  isSubmitting = false,
}: WindowsPrintDialogProps) {
  const { toast } = useToast();
  const printBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const [selectedPrinterKey, setSelectedPrinterKey] = useState<string>("");
  const [pageRangeMode, setPageRangeMode] = useState<"all" | "pages">("all");
  const [pageRangeText, setPageRangeText] = useState("1-2");
  const [copies, setCopies] = useState<number>(Math.max(1, defaultCopies || 1));
  const [collate, setCollate] = useState<boolean>(true);
  const [isDirty, setIsDirty] = useState(false);

  const [paperSize, setPaperSize] = useState<string>(defaultPaperSize || "80mm");
  const [paperSource, setPaperSource] = useState<string>("Auto Select");
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [showPreferences, setShowPreferences] = useState(false);
  const [isFinding, setIsFinding] = useState(false);

  const { data: apiPrinters = [], refetch: refetchPrinters } = useQuery<AvailablePrintDevice[]>({
    queryKey: ["available-printers-detailed"],
    enabled: open,
    queryFn: async () => {
      const r = await fetch("/api/print-config/available-printers", { headers: authHeaders() });
      if (!r.ok) return [];
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    },
  });

  // Merge configured printers from backend with configured defaultPrinterName (if any) and system default fallback
  const printerList = useMemo<AvailablePrintDevice[]>(() => {
    const out: AvailablePrintDevice[] = [];
    const seen = new Set<string>();

    for (const p of apiPrinters) {
      if (!p?.name) continue;
      const key = p.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }

    const configured = (defaultPrinterName || "").trim();
    if (configured && !seen.has(configured.toLowerCase())) {
      seen.add(configured.toLowerCase());
      out.unshift({
        id: null,
        name: configured,
        status: "online",
        statusLabel: "جاهز",
        where: configured,
        comment: "الطابعة الرئيسية المحددة في إعدادات النظام",
        paperSize: defaultPaperSize || "80mm",
        source: "configured",
        isDefault: true,
      });
    }

    if (out.length === 0) {
      out.push({
        id: null,
        name: BROWSER_DEFAULT_PRINTER_VALUE,
        status: "online",
        statusLabel: "جاهز",
        where: "طابعة النظام الافتراضية",
        comment: "تُستخدم للطباعة المباشرة عند عدم ربط طابعة شبكية أو محلية بالخادم",
        paperSize: defaultPaperSize || "80mm",
        source: "browser_default",
        isDefault: true,
      });
    } else if (!seen.has(BROWSER_DEFAULT_PRINTER_VALUE.toLowerCase())) {
      out.push({
        id: null,
        name: BROWSER_DEFAULT_PRINTER_VALUE,
        status: "online",
        statusLabel: "جاهز",
        where: "طابعة المتصفح / النظام الافتراضية",
        comment: "خيار بديل للطباعة عبر المتصفح",
        paperSize: defaultPaperSize || "80mm",
        source: "browser_default",
        isDefault: false,
      });
    }

    return out;
  }, [apiPrinters, defaultPrinterName, defaultPaperSize]);

  // Reset form each time dialog opens
  useEffect(() => {
    if (!open) return;
    setCopies(Math.max(1, defaultCopies || 1));
    setCollate(true);
    setPageRangeMode("all");
    setPageRangeText("1-2");
    setPaperSize(defaultPaperSize || "80mm");
    setPaperSource("Auto Select");
    setOrientation("portrait");
    setIsDirty(false);
    setShowPreferences(false);

    // Focus the Print button immediately so pressing Enter prints right away
    const t = setTimeout(() => {
      printBtnRef.current?.focus();
    }, 30);
    return () => clearTimeout(t);
  }, [open, defaultCopies, defaultPaperSize]);

  // Select default printer once list is ready
  useEffect(() => {
    if (!open || printerList.length === 0) return;
    const configured = (defaultPrinterName || "").trim().toLowerCase();
    const matchConfigured = configured
      ? printerList.find((p) => p.name.trim().toLowerCase() === configured)
      : undefined;
    const matchDefault = printerList.find((p) => p.isDefault);
    setSelectedPrinterKey((prev) => {
      if (prev && printerList.some((p) => p.name === prev)) return prev;
      return matchConfigured?.name || matchDefault?.name || printerList[0].name;
    });
  }, [open, printerList, defaultPrinterName]);

  const selectedPrinter = useMemo(
    () => printerList.find((p) => p.name === selectedPrinterKey) || printerList[0] || null,
    [printerList, selectedPrinterKey]
  );

  const buildCurrentOptions = (): WindowsPrintOptions => {
    const isBrowserDef = !selectedPrinter || selectedPrinter.name === BROWSER_DEFAULT_PRINTER_VALUE;
    return {
      printerName: isBrowserDef ? "" : selectedPrinter.name,
      isBrowserDefault: isBrowserDef,
      copies: Math.max(1, Math.min(99, Number(copies) || 1)),
      collate,
      pageRangeMode,
      pageRangeText,
      paperSize,
      paperSource,
      orientation,
    };
  };

  const handleConfirm = () => {
    if (isSubmitting) return;
    onConfirmPrint(buildCurrentOptions());
  };

  const handleFindPrinter = async () => {
    setIsFinding(true);
    try {
      const r = await fetch("/api/central-printers/discover", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await r.json();
      await refetchPrinters();
      if (!r.ok) {
        toast({ variant: "destructive", title: "تعذر البحث عن الطابعات", description: data.error || "حاول مرة أخرى" });
        return;
      }
      const count = Array.isArray(data.discovered) ? data.discovered.length : 0;
      toast({
        title: "اكتمل البحث عن الطابعات",
        description: count > 0 ? `تم العثور على ${count} طابعة` : "تم تحديث قائمة الطابعات المسجلة",
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "تعذر البحث عن الطابعات", description: err.message });
    } finally {
      setIsFinding(false);
    }
  };

  const handleApplyPreferences = (res: PrintSetupResult) => {
    if (res.printerName) {
      setSelectedPrinterKey(res.printerName);
    }
    if (res.paperSize) setPaperSize(res.paperSize);
    if (res.paperSource) setPaperSource(res.paperSource);
    if (res.orientation) setOrientation(res.orientation);
    setIsDirty(true);
  };

  // Keyboard handling inside the classic Print dialog (capture phase so global POS listeners don't intercept)
  useEffect(() => {
    if (!open || showPreferences) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === "Enter") {
        const active = document.activeElement as HTMLElement | null;
        const tag = active?.tagName;
        // Let Preferences / Find Printer / Cancel / Apply handle Enter if specifically focused
        if (tag === "BUTTON" && active !== printBtnRef.current) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        handleConfirm();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const active = document.activeElement as HTMLElement | null;
        if (active?.tagName === "INPUT") return;
        e.preventDefault();
        e.stopPropagation();
        const idx = printerList.findIndex((p) => p.name === selectedPrinterKey);
        if (idx >= 0) {
          const next = e.key === "ArrowDown"
            ? Math.min(printerList.length - 1, idx + 1)
            : Math.max(0, idx - 1);
          setSelectedPrinterKey(printerList[next].name);
          setIsDirty(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  if (!open) return null;

  const displayName = (p: AvailablePrintDevice) =>
    p.name === BROWSER_DEFAULT_PRINTER_VALUE ? "الطابعة الافتراضية للنظام (Default Printer)" : p.name;

  const statusText = selectedPrinter
    ? selectedPrinter.status === "offline"
      ? "غير متصلة"
      : selectedPrinter.status === "disabled"
      ? "معطلة"
      : "جاهز"
    : "جاهز";

  return (
    <>
      <div
        className="fixed inset-0 z-[45] flex items-center justify-center bg-black/35 select-none"
        role="dialog"
        aria-modal="true"
        aria-label="Print"
        dir="ltr"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            onCancel();
          }
        }}
      >
        <div
          ref={dialogRef}
          className="w-[468px] max-w-[96vw] bg-[#f0f0f0] border border-[#707070] shadow-[0_8px_28px_rgba(0,0,0,0.38)] text-[#000000] font-sans"
          style={{ fontFamily: "'Segoe UI', Tahoma, Arial, sans-serif", fontSize: "12px" }}
        >
          {/* Classic Windows Title Bar */}
          <div className="h-[30px] bg-white border-b border-[#d9d9d9] flex items-center justify-between pl-2.5">
            <div className="flex items-center gap-1.5 text-[12px] text-[#000000]">
              <Printer className="w-3.5 h-3.5 text-[#335c85]" />
              <span>Print</span>
              {invoiceSummary?.totalLabel && (
                <span className="ml-2 text-[11px] text-[#555555] font-semibold" dir="rtl">
                  — {invoiceSummary.totalLabel}
                  {invoiceSummary.paymentLabel ? ` (${invoiceSummary.paymentLabel})` : ""}
                  {invoiceSummary.partyName ? ` • ${invoiceSummary.partyName}` : ""}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close"
              className="w-[42px] h-full flex items-center justify-center hover:bg-[#e81123] hover:text-white text-[#333333] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Content Body */}
          <div className="p-[10px] pb-[8px]">
            {/* Tab Strip */}
            <div className="flex items-end relative z-10 -mb-[1px]">
              <div className="px-3 py-[3px] bg-white border border-[#acacac] border-b-white text-[11px] leading-[16px]">
                General
              </div>
            </div>

            {/* Tab Panel */}
            <div className="bg-white border border-[#acacac] p-[10px] space-y-[10px]">
              {/* GroupBox: Select Printer */}
              <fieldset className="border border-[#d5d5d5] px-[10px] pt-[6px] pb-[10px]">
                <legend className="px-1 text-[11px] text-[#000000]">Select Printer</legend>

                {/* Printer ListBox */}
                <div className="border border-[#7a7a7a] bg-white h-[108px] overflow-y-auto overflow-x-auto p-[2px]">
                  <div className="flex flex-wrap flex-col content-start h-full min-w-full gap-[1px]">
                    {printerList.map((p) => {
                      const isSelected = selectedPrinter?.name === p.name;
                      const isDefault = p.isDefault || p.name === (defaultPrinterName || "");
                      return (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() => {
                            setSelectedPrinterKey(p.name);
                            setIsDirty(true);
                          }}
                          onDoubleClick={() => {
                            setSelectedPrinterKey(p.name);
                            onConfirmPrint({
                              ...buildCurrentOptions(),
                              printerName: p.name === BROWSER_DEFAULT_PRINTER_VALUE ? "" : p.name,
                              isBrowserDefault: p.name === BROWSER_DEFAULT_PRINTER_VALUE,
                            });
                          }}
                          className={`flex items-center gap-1.5 px-1.5 py-[3px] text-left text-[11px] leading-[16px] whitespace-nowrap min-w-[240px] cursor-default ${
                            isSelected
                              ? "bg-[#cce8ff] outline-1 outline-dotted outline-[#0078d7]"
                              : "hover:bg-[#e5f3ff]"
                          }`}
                        >
                          <span className="relative inline-flex items-center justify-center w-[18px] h-[18px] shrink-0">
                            <Printer className="w-4 h-4 text-[#4b5563]" />
                            {(isDefault || isSelected) && p.status !== "offline" && p.status !== "disabled" && (
                              <span className="absolute -bottom-[1px] -right-[1px] w-[9px] h-[9px] rounded-full bg-[#16a34a] border border-white flex items-center justify-center">
                                <Check className="w-[6px] h-[6px] text-white" strokeWidth={3} />
                              </span>
                            )}
                          </span>
                          <span className="truncate max-w-[290px]">{displayName(p)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Printer Info + Preferences / Find Printer Buttons */}
                <div className="mt-2.5 flex items-start justify-between gap-3">
                  <div className="space-y-[3px] text-[11px] leading-[16px] flex-1 min-w-0">
                    <div className="flex">
                      <span className="w-[74px] text-[#000000] shrink-0">Status:</span>
                      <span
                        className={`font-semibold truncate ${
                          selectedPrinter?.status === "offline" || selectedPrinter?.status === "disabled"
                            ? "text-[#b91c1c]"
                            : "text-[#000000]"
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>
                    <div className="flex">
                      <span className="w-[74px] text-[#000000] shrink-0">Location:</span>
                      <span className="text-[#333333] truncate">
                        {selectedPrinter?.floorLocation || selectedPrinter?.where || ""}
                      </span>
                    </div>
                    <div className="flex">
                      <span className="w-[74px] text-[#000000] shrink-0">Comment:</span>
                      <span className="text-[#333333] truncate">
                        {selectedPrinter?.comment || ""}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-[6px] shrink-0 w-[92px]">
                    <button
                      type="button"
                      onClick={() => setShowPreferences(true)}
                      className="h-[23px] bg-[#e1e1e1] hover:bg-[#e5f1fb] border border-[#adadad] hover:border-[#0078d7] text-[11px] text-[#000000] px-2 cursor-default"
                    >
                      <u>P</u>references
                    </button>
                    <button
                      type="button"
                      disabled={isFinding}
                      onClick={handleFindPrinter}
                      className="h-[23px] bg-[#e1e1e1] hover:bg-[#e5f1fb] disabled:opacity-60 border border-[#adadad] hover:border-[#0078d7] text-[11px] text-[#000000] px-2 cursor-default"
                    >
                      {isFinding ? "Searching..." : <><u>F</u>ind Printer...</>}
                    </button>
                  </div>
                </div>
              </fieldset>

              {/* Bottom 2-Column GroupBoxes */}
              <div className="grid grid-cols-12 gap-[10px]">
                {/* Page Range */}
                <fieldset className="col-span-7 border border-[#d5d5d5] px-[10px] pt-[6px] pb-[10px]">
                  <legend className="px-1 text-[11px] text-[#000000]">Page Range</legend>

                  <div className="space-y-[5px] text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-default">
                      <input
                        type="radio"
                        name="win-page-range"
                        checked={pageRangeMode === "all"}
                        onChange={() => {
                          setPageRangeMode("all");
                          setIsDirty(true);
                        }}
                        className="accent-[#000000] m-0"
                      />
                      <span><u>A</u>ll</span>
                    </label>

                    <div className="grid grid-cols-2 gap-1">
                      <label className="flex items-center gap-1.5 text-[#888888] cursor-default">
                        <input type="radio" disabled className="m-0" />
                        <span><u>S</u>election</span>
                      </label>
                      <label className="flex items-center gap-1.5 text-[#888888] cursor-default">
                        <input type="radio" disabled className="m-0" />
                        <span>C<u>u</u>rrent Page</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 cursor-default shrink-0">
                        <input
                          type="radio"
                          name="win-page-range"
                          checked={pageRangeMode === "pages"}
                          onChange={() => {
                            setPageRangeMode("pages");
                            setIsDirty(true);
                          }}
                          className="accent-[#000000] m-0"
                        />
                        <span>Pa<u>g</u>es:</span>
                      </label>
                      <input
                        type="text"
                        value={pageRangeText}
                        disabled={pageRangeMode !== "pages"}
                        onChange={(e) => {
                          setPageRangeText(e.target.value);
                          setIsDirty(true);
                        }}
                        placeholder="1-2"
                        className="h-[21px] w-[108px] border border-[#7a7a7a] px-1.5 text-[11px] bg-white disabled:bg-[#f0f0f0] disabled:text-[#777777]"
                      />
                    </div>

                    <p className="text-[10.5px] leading-[13.5px] text-[#222222] pt-0.5">
                      Enter page numbers and/or page ranges separated by commas. For example, 1,5-12
                    </p>
                  </div>
                </fieldset>

                {/* Number of copies */}
                <fieldset className="col-span-5 border border-[#d5d5d5] px-[10px] pt-[6px] pb-[10px] flex flex-col justify-between">
                  <legend className="px-1 text-[11px] text-[#000000]">Number of <u>c</u>opies</legend>

                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label htmlFor="win-print-copies" className="shrink-0">
                        Number of <u>c</u>opies:
                      </label>
                      <input
                        id="win-print-copies"
                        type="number"
                        min={1}
                        max={99}
                        value={copies}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          setCopies(Number.isFinite(v) ? Math.max(1, Math.min(99, v)) : 1);
                          setIsDirty(true);
                        }}
                        className="w-[52px] h-[22px] border border-[#7a7a7a] px-1 text-[11px] bg-white"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <label
                        className={`flex items-center gap-1.5 text-[11px] cursor-default ${
                          copies <= 1 ? "text-[#888888]" : "text-[#000000]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={collate}
                          disabled={copies <= 1}
                          onChange={(e) => {
                            setCollate(e.target.checked);
                            setIsDirty(true);
                          }}
                          className="m-0 accent-[#0078d7]"
                        />
                        <span>Collate</span>
                      </label>
                      <CollateIllustration collated={collate} />
                    </div>
                  </div>
                </fieldset>
              </div>
            </div>

            {/* Footer Action Buttons (matching screenshot layout: تطبيق | إلغاء الأمر | Print) */}
            <div className="mt-[10px] flex items-center justify-start gap-[8px]" dir="ltr">
              <button
                type="button"
                disabled={!isDirty}
                onClick={() => setIsDirty(false)}
                className="w-[78px] h-[24px] bg-[#e1e1e1] disabled:bg-[#f0f0f0] disabled:text-[#888888] disabled:border-[#c0c0c0] border border-[#adadad] hover:border-[#0078d7] text-[11px] text-[#000000] cursor-default"
              >
                تطبيق
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onCancel}
                className="w-[78px] h-[24px] bg-[#e1e1e1] hover:bg-[#e5f1fb] border border-[#adadad] hover:border-[#0078d7] text-[11px] text-[#000000] cursor-default"
              >
                إلغاء الأمر
              </button>
              <button
                ref={printBtnRef}
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirm}
                className="w-[78px] h-[24px] bg-[#e1e1e1] hover:bg-[#e5f1fb] disabled:opacity-60 border-2 border-[#0078d7] text-[11px] text-[#000000] font-normal cursor-default focus:outline-none focus:ring-1 focus:ring-[#0078d7]"
              >
                {isSubmitting ? "..." : "Print"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Preferences sub-dialog reusing existing PrintSetupDialog */}
      <PrintSetupDialog
        open={showPreferences}
        onOpenChange={setShowPreferences}
        initialValue={{
          printerName: selectedPrinter?.name === BROWSER_DEFAULT_PRINTER_VALUE ? "" : selectedPrinter?.name,
          paperSize,
          paperSource,
          orientation,
          printerComment: selectedPrinter?.comment || "",
        }}
        onApply={handleApplyPreferences}
      />
    </>
  );
}
