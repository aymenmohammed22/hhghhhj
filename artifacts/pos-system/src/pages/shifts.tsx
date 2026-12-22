import { useState, useEffect } from "react";
import { AdminLayout } from "@/components/admin-layout";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { DollarSign, ShieldAlert, Lock, Unlock, ArrowLeftRight, Calculator, Printer, FileText, CheckCircle2, AlertTriangle } from "lucide-react";
import { useSystemCurrency } from "@/lib/currency";

function fetchAuth(url: string, opts: RequestInit = {}) {
  const token = localStorage.getItem("pos_token") ?? sessionStorage.getItem("pos_token") ?? "";
  return fetch(url, { ...opts, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(opts.headers ?? {}) } });
}
async function apiGet(url: string) { const r = await fetchAuth(url); if (!r.ok) throw new Error(await r.text()); return r.json(); }
async function apiPost(url: string, body: any) { const r = await fetchAuth(url, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); return r.json(); }

function fmt(n?: number) { return Number(n ?? 0).toLocaleString("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

export default function ShiftsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { currencyCode: systemCurrency, activeCurrencies } = useSystemCurrency();

  const [startingBalances, setStartingBalances] = useState<Record<string, string>>({ YER: "50000", SAR: "500", USD: "100", JOD: "50" });
  const [activeTabCurrency, setActiveTabCurrency] = useState(systemCurrency || "YER");

  // Transfer modal state
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [fromCurr, setFromCurr] = useState(() => activeCurrencies.find((c) => (c.symbol || c.code) !== systemCurrency)?.symbol || "SAR");
  const [toCurr, setToCurr] = useState(systemCurrency || "YER");
  const [fromAmount, setFromAmount] = useState("");
  const [toAmount, setToAmount] = useState("");
  const [transferRate, setTransferRate] = useState("140");
  const [transferNotes, setTransferNotes] = useState("");

  // Denominations modal state
  const [showDenomModal, setShowDenomModal] = useState(false);
  const [denomCurr, setDenomCurr] = useState(systemCurrency || "YER");
  const [denomCounts, setDenomCounts] = useState<Record<string, string>>({});

  // Actual close balances state
  const [actualBalances, setActualBalances] = useState<Record<string, string>>({});

  useEffect(() => {
    if (systemCurrency) {
      setActiveTabCurrency(systemCurrency);
      setToCurr(systemCurrency);
      setDenomCurr(systemCurrency);
      if (!showTransferModal) {
        const alt = activeCurrencies.find((c) => (c.symbol || c.code) !== systemCurrency) || activeCurrencies[0];
        if (alt) {
          const altCode = alt.symbol || alt.code || "USD";
          setFromCurr(altCode);
          if (alt.exchange_rate) setTransferRate(String(alt.exchange_rate));
        }
      }
    }
  }, [systemCurrency, activeCurrencies, showTransferModal]);

  const { data: activeShift, isLoading } = useQuery({ queryKey: ["active-shift"], queryFn: () => apiGet("/api/shifts/active") });
  const { data: historyShifts } = useQuery({ queryKey: ["shifts-history"], queryFn: () => apiGet("/api/shifts/history") });

  const openShift = useMutation({
    mutationFn: () => {
      const numericBalances: Record<string, number> = {};
      Object.entries(startingBalances).forEach(([k, v]) => {
        numericBalances[k] = Number(v) || 0;
      });
      const defaultStartingCash = numericBalances[systemCurrency] ?? numericBalances["YER"] ?? 0;
      return apiPost("/api/shifts/open", { starting_balances: numericBalances, starting_cash: defaultStartingCash });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["active-shift"] }); toast({ title: "تم فتح الوردية متعددة العملات بنجاح" }); },
    onError: (e: any) => toast({ variant: "destructive", title: "فشل", description: e.message })
  });

  const transferMutation = useMutation({
    mutationFn: () => apiPost("/api/shifts/transfer", {
      shift_id: activeShift.id,
      from_currency: fromCurr,
      from_amount: Number(fromAmount),
      to_currency: toCurr,
      to_amount: Number(toAmount),
      exchange_rate: Number(transferRate),
      notes: transferNotes
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["active-shift"] });
      setShowTransferModal(false);
      setFromAmount("");
      setToAmount("");
      setTransferNotes("");
      toast({ title: "تم تنفيذ تحويل العملات داخل الصندوق بنجاح" });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "فشل التحويل", description: e.message })
  });

  const denomMutation = useMutation({
    mutationFn: (denomsArray: any[]) => apiPost("/api/shifts/denominations", {
      shift_id: activeShift.id,
      currency_code: denomCurr,
      denominations: denomsArray
    }),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ["active-shift"] });
      setShowDenomModal(false);
      toast({ title: "تم حفظ جرد الفئات النقدية بنجاح", description: `الإجمالي الفعلي (${denomCurr}): ${fmt(data.totalActual)}` });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "فشل الحفظ", description: e.message })
  });

  const closeShift = useMutation({
    mutationFn: () => {
      const numericActual: Record<string, number> = {};
      Object.entries(actualBalances).forEach(([k, v]) => {
        if (v !== "") numericActual[k] = Number(v) || 0;
      });
      return apiPost("/api/shifts/close", { shift_id: activeShift.id, actual_balances: numericActual });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["active-shift"] });
      qc.invalidateQueries({ queryKey: ["shifts-history"] });
      toast({ title: "تم إغلاق الوردية والمطابقة بنجاح", description: "تم تحديث الأرصدة وتسجيل القيود المحاسبية" });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "فشل الإغلاق", description: e.message })
  });

  if (isLoading) return <AdminLayout><div className="text-center py-20 text-muted-foreground">جاري التحميل...</div></AdminLayout>;

  const currencies = activeShift?.currencies || activeCurrencies.map((c) => ({
    symbol: c.symbol || c.code || systemCurrency,
    name: c.name || c.symbol || c.code || systemCurrency,
  }));

  return (
    <AdminLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black flex items-center gap-2 text-slate-900 dark:text-white">
              <DollarSign className="w-7 h-7 text-primary" />
              إدارة ورديات الصندوق وجرد الكاشير (متعدد العملات)
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              متابعة حركة النقدية، المبيعات، المرتجعات، جرد الفئات النقدية، وتحويل العملات لكل عملة بشكل مستقل
            </p>
          </div>
          {activeShift && (
            <div className="flex items-center gap-2">
              <Button onClick={() => setShowTransferModal(true)} variant="outline" className="gap-2 text-xs font-bold bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100">
                <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                تحويل عملة داخل الصندوق
              </Button>
              <Button onClick={() => { setDenomCurr(activeTabCurrency); setShowDenomModal(true); }} variant="outline" className="gap-2 text-xs font-bold">
                <Calculator className="w-4 h-4 text-primary" />
                جرد الفئات النقدية ({activeTabCurrency})
              </Button>
            </div>
          )}
        </div>

        {!activeShift ? (
          <Card className="border-2 border-primary/30 shadow-xl rounded-2xl overflow-hidden">
            <CardHeader className="bg-primary/5 pb-4">
              <CardTitle className="flex items-center gap-2 text-xl font-bold">
                <Unlock className="w-6 h-6 text-primary" />
                فتح وردية كاشير جديدة (متعددة العملات)
              </CardTitle>
              <CardDescription>
                قم بتحديد الرصيد الافتتاحي (العهدَة النقدية) لكل عملة متواجدة في درج الصندوق لبدء الوردية
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {currencies.map((c: any) => {
                  const code = c.symbol || c.code;
                  return (
                    <div key={code} className="p-4 border rounded-xl bg-slate-50 dark:bg-slate-900 space-y-2 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-slate-800 dark:text-slate-200">{c.name}</span>
                        <span className="px-2 py-0.5 bg-primary/10 text-primary rounded-full text-xs font-mono font-bold">{code}</span>
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">الرصيد الافتتاحي بالدرج</label>
                        <Input
                          type="number"
                          value={startingBalances[code] ?? ""}
                          onChange={e => setStartingBalances({ ...startingBalances, [code]: e.target.value })}
                          placeholder="0.00"
                          className="font-mono font-bold text-base"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <Button onClick={() => openShift.mutate()} disabled={openShift.isPending} className="w-full text-base py-6 gap-2 font-bold shadow-lg">
                <Unlock className="w-5 h-5" />
                {openShift.isPending ? "جاري فتح الوردية..." : "فتح الوردية وبدء مبيعات الكاشير"}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            <Card className="border-2 border-green-500/30 shadow-lg rounded-2xl bg-gradient-to-br from-emerald-50/50 to-white dark:from-slate-900 dark:to-slate-950">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <div className="flex items-center gap-2 text-emerald-700 font-bold text-base">
                    <Lock className="w-5 h-5 text-emerald-600 animate-pulse" />
                    الوردية الحالية نشطة (منذ {new Date(activeShift.start_time).toLocaleTimeString("ar-SA")})
                  </div>
                  <CardDescription className="mt-1">
                    الكاشير المسؤول: <span className="font-bold text-slate-800">{activeShift.user_name}</span> | رقم الوردية: #{activeShift.id}
                  </CardDescription>
                </div>
                <Button onClick={() => window.print()} variant="outline" size="sm" className="gap-1.5 text-xs">
                  <Printer className="w-4 h-4" />
                  طباعة التقرير المبدئي
                </Button>
              </CardHeader>
              <CardContent className="space-y-6 pt-4">
                <Tabs value={activeTabCurrency} onValueChange={setActiveTabCurrency} className="w-full">
                  <TabsList className="grid grid-cols-2 sm:grid-cols-4 h-auto p-1 bg-slate-200/60 dark:bg-slate-800">
                    {currencies.map((c: any) => {
                      const code = c.symbol || c.code;
                      const br = activeShift.currencyBreakdown?.[code];
                      return (
                        <TabsTrigger key={code} value={code} className="text-xs font-bold py-2.5 flex flex-col gap-0.5">
                          <span>{c.name} ({code})</span>
                          {br && <span className="text-[10px] font-mono opacity-80">مبيعات: {fmt(br.cashSales)}</span>}
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>

                  {currencies.map((c: any) => {
                    const code = c.symbol || c.code;
                    const br = activeShift.currencyBreakdown?.[code] || {
                      startingCash: 0, cashSales: 0, cardSales: 0, cashReturns: 0, cardReturns: 0,
                      transfersIn: 0, transfersOut: 0, withdrawals: 0, deposits: 0, expectedCash: 0, actualCash: 0, difference: 0, ordersCount: 0
                    };
                    const isMatched = Math.abs(br.difference) < 0.01;
                    const isExcess = br.difference > 0.01;

                    return (
                      <TabsContent key={code} value={code} className="space-y-4 pt-4">
                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                          <div className="p-3 bg-white dark:bg-slate-900 border rounded-xl shadow-xs">
                            <div className="text-[11px] text-muted-foreground">الرصيد الافتتاحي</div>
                            <div className="text-base font-black font-mono mt-1">{fmt(br.startingCash)}</div>
                          </div>
                          <div className="p-3 bg-white dark:bg-slate-900 border rounded-xl shadow-xs">
                            <div className="text-[11px] text-muted-foreground">إجمالي مبيعات نقدي</div>
                            <div className="text-base font-black font-mono text-emerald-600 mt-1">+{fmt(br.cashSales)}</div>
                          </div>
                          <div className="p-3 bg-white dark:bg-slate-900 border rounded-xl shadow-xs">
                            <div className="text-[11px] text-muted-foreground">مبيعات الشبكة/بطاقة</div>
                            <div className="text-base font-black font-mono text-blue-600 mt-1">+{fmt(br.cardSales)}</div>
                          </div>
                          <div className="p-3 bg-white dark:bg-slate-900 border rounded-xl shadow-xs">
                            <div className="text-[11px] text-muted-foreground">المرتجعات النقدية</div>
                            <div className="text-base font-black font-mono text-rose-600 mt-1">-{fmt(br.cashReturns)}</div>
                          </div>
                          <div className="p-3 bg-white dark:bg-slate-900 border rounded-xl shadow-xs">
                            <div className="text-[11px] text-muted-foreground">تحويلات داخلية (+/-)</div>
                            <div className="text-base font-black font-mono text-amber-600 mt-1">{(br.transfersIn - br.transfersOut) >= 0 ? `+${fmt(br.transfersIn - br.transfersOut)}` : fmt(br.transfersIn - br.transfersOut)}</div>
                          </div>
                          <div className="p-3 bg-primary/10 border border-primary/30 rounded-xl shadow-xs">
                            <div className="text-[11px] font-bold text-primary">الرصيد المتوقع بالدرج</div>
                            <div className="text-lg font-black font-mono text-primary mt-1">{fmt(br.expectedCash)}</div>
                          </div>
                        </div>

                        {/* Reconciliation Count Card */}
                        <div className="bg-slate-50 dark:bg-slate-900 border rounded-2xl p-5 space-y-4">
                          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                            <div>
                              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                <Calculator className="w-4 h-4 text-primary" />
                                جرد ومطابقة الرصيد الفعلي لعملة {c.name} ({code})
                              </h3>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                أدخل المبلغ الفعلي الموجود في درج الصندوق لهذه العملة أو استخدم شاشة جرد الفئات النقدية
                              </p>
                            </div>
                            <div className="flex items-center gap-2 w-full sm:w-auto">
                              <Input
                                type="number"
                                value={actualBalances[code] ?? (br.actualCash || "")}
                                onChange={e => setActualBalances({ ...actualBalances, [code]: e.target.value })}
                                placeholder="المبلغ الفعلي بالدرج"
                                className="w-full sm:w-48 font-mono font-bold text-lg bg-white dark:bg-slate-950"
                              />
                            </div>
                          </div>

                          <div className={`p-4 rounded-xl flex items-center justify-between text-sm font-bold ${isMatched ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : isExcess ? "bg-blue-50 text-blue-800 border border-blue-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}>
                            <div className="flex items-center gap-2">
                              {isMatched ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-rose-600" />}
                              <span>نتيجة المطابقة: {isMatched ? "مطابق تماماً (لا توجد فروقات)" : isExcess ? "زيادة نقدية في الصندوق" : "عجز نقدي في الصندوق"}</span>
                            </div>
                            <div className="font-mono text-base">
                              الفرق: {br.difference >= 0 ? `+${fmt(br.difference)}` : fmt(br.difference)} {code}
                            </div>
                          </div>
                        </div>
                      </TabsContent>
                    );
                  })}
                </Tabs>

                {/* Transfers & Audit summary */}
                {activeShift.transfers && activeShift.transfers.length > 0 && (
                  <div className="border rounded-xl p-4 bg-white dark:bg-slate-900 space-y-3">
                    <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300">سجل تحويلات العملات داخل الوردية الحالية:</h4>
                    <div className="space-y-2">
                      {activeShift.transfers.map((t: any) => (
                        <div key={t.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 font-mono">
                          <div>
                            تحويل <strong className="text-primary">{t.from_amount} {t.from_currency}</strong> إلى <strong className="text-emerald-600">{t.to_amount} {t.to_currency}</strong> (سعر الصرف: {t.exchange_rate})
                          </div>
                          <div className="text-muted-foreground text-[11px]">{new Date(t.created_at).toLocaleTimeString("ar-SA")}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <Button onClick={() => closeShift.mutate()} disabled={closeShift.isPending} variant="destructive" className="w-full text-base py-6 gap-2 font-bold shadow-lg">
                  <Lock className="w-5 h-5" />
                  {closeShift.isPending ? "جاري إغلاق الوردية وترحيل القيود..." : "إغلاق الوردية النهائية وترحيل التسويات المحاسبية لكل العملات"}
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Currency Transfer Modal */}
        <Dialog open={showTransferModal} onOpenChange={setShowTransferModal}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ArrowLeftRight className="w-5 h-5 text-primary" />
                تحويل عملة داخل الصندوق (متعدد العملات)
              </DialogTitle>
              <DialogDescription>
                تحويل مبلغ نقدي من عملة إلى عملة أخرى داخل الدرج دون التأثير على حسابات المبيعات أو الإيرادات
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium mb-1 block">من عملة</label>
                  <select value={fromCurr} onChange={e => setFromCurr(e.target.value)} className="w-full h-10 px-3 rounded-md border text-sm bg-background">
                    {currencies.map((c: any) => <option key={c.symbol || c.code} value={c.symbol || c.code}>{c.name} ({c.symbol || c.code})</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">إلى عملة</label>
                  <select value={toCurr} onChange={e => setToCurr(e.target.value)} className="w-full h-10 px-3 rounded-md border text-sm bg-background">
                    {currencies.map((c: any) => <option key={c.symbol || c.code} value={c.symbol || c.code}>{c.name} ({c.symbol || c.code})</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium mb-1 block">المبلغ المراد تحويله (العملة المصدر)</label>
                <Input type="number" value={fromAmount} onChange={e => setFromAmount(e.target.value)} placeholder="0.00" className="font-mono font-bold" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium mb-1 block">سعر الصرف</label>
                  <Input type="number" value={transferRate} onChange={e => setTransferRate(e.target.value)} placeholder="1.0" className="font-mono" />
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">المبلغ المستلم بالعملة الجديدة</label>
                  <Input
                    type="number"
                    value={toAmount || (Number(fromAmount || 0) * Number(transferRate || 1)).toFixed(2)}
                    onChange={e => setToAmount(e.target.value)}
                    placeholder="0.00"
                    className="font-mono font-bold text-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium mb-1 block">ملاحظات التحويل</label>
                <Input value={transferNotes} onChange={e => setTransferNotes(e.target.value)} placeholder="سبب التحويل أو تفاصيل إضافية..." />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowTransferModal(false)}>إلغاء</Button>
              <Button onClick={() => transferMutation.mutate()} disabled={transferMutation.isPending || !fromAmount} className="gap-2 font-bold">
                تنفيذ وتوثيق التحويل
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Denominations Counting Modal */}
        <Dialog open={showDenomModal} onOpenChange={setShowDenomModal}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-primary" />
                جرد الفئات النقدية لعملة ({denomCurr})
              </DialogTitle>
              <DialogDescription>
                أدخل عدد الأوراق النقدية لكل فئة لحساب إجمالي النقد الفعلي تلقائياً
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="flex gap-2 mb-3">
                {currencies.map((c: any) => (
                  <Button
                    key={c.symbol || c.code}
                    size="sm"
                    variant={denomCurr === (c.symbol || c.code) ? "default" : "outline"}
                    onClick={() => setDenomCurr(c.symbol || c.code)}
                    className="text-xs font-bold"
                  >
                    {c.symbol || c.code}
                  </Button>
                ))}
              </div>

              <div className="max-h-64 overflow-y-auto space-y-2 border rounded-xl p-3 bg-slate-50 dark:bg-slate-900">
                {(denomCurr === "SAR" ? [500, 200, 100, 50, 20, 10, 5, 1] : denomCurr === "USD" ? [100, 50, 20, 10, 5, 2, 1] : [1000, 500, 250, 100, 50, 20, 10]).map(val => (
                  <div key={val} className="flex items-center justify-between gap-4 py-1.5 border-b last:border-0">
                    <span className="font-bold font-mono text-sm w-24">{val} {denomCurr}</span>
                    <Input
                      type="number"
                      min={0}
                      value={denomCounts[val] ?? ""}
                      onChange={e => setDenomCounts({ ...denomCounts, [val]: e.target.value })}
                      placeholder="عدد الورقات"
                      className="w-32 font-mono text-center h-9"
                    />
                    <span className="font-mono font-bold text-xs text-muted-foreground w-28 text-left">
                      {fmt((Number(denomCounts[val] || 0)) * val)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowDenomModal(false)}>إلغاء</Button>
              <Button
                onClick={() => {
                  const valuesList = denomCurr === "SAR" ? [500, 200, 100, 50, 20, 10, 5, 1] : denomCurr === "USD" ? [100, 50, 20, 10, 5, 2, 1] : [1000, 500, 250, 100, 50, 20, 10];
                  const denomsArray = valuesList.map(v => ({ value: v, count: Number(denomCounts[v] || 0) })).filter(d => d.count > 0);
                  denomMutation.mutate(denomsArray);
                }}
                className="gap-2 font-bold"
              >
                اعتماد الجرد الفعلي وتحديث الرصيد
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
}
