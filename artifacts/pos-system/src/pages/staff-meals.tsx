import { useState } from "react";
import { Link } from "wouter";
import { AdminLayout } from "@/components/admin-layout";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchWithAuth } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useSystemCurrency } from "@/lib/currency";
import {
  Plus,
  Pencil,
  Trash2,
  Utensils,
  Clock,
  ShieldCheck,
  Search,
  Power,
  AlertTriangle,
  BarChart3,
  ShoppingBag,
  Repeat,
  Info,
} from "lucide-react";

interface StaffMealType {
  id: number;
  name: string;
  code: string;
  price: number;
  start_time: string | null;
  end_time: string | null;
  max_daily_count: number;
  allow_supervisor_override: number | boolean;
  is_active: number | boolean;
  notes: string | null;
  created_at?: string;
}

interface MealFormState {
  name: string;
  price: string;
  hasTimeLimit: boolean;
  start_time: string;
  end_time: string;
  max_daily_count: string;
  allow_supervisor_override: boolean;
  is_active: boolean;
  notes: string;
}

const DEFAULT_FORM: MealFormState = {
  name: "",
  price: "",
  hasTimeLimit: true,
  start_time: "07:00",
  end_time: "09:00",
  max_daily_count: "1",
  allow_supervisor_override: true,
  is_active: true,
  notes: "",
};

export default function StaffMealsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: mealTypes = [], isLoading } = useQuery<StaffMealType[]>({
    queryKey: ["staff-meal-types"],
    queryFn: () => fetchWithAuth("/api/staff-meals/types"),
  });

  const { currency } = useSystemCurrency();

  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");
  const [showDialog, setShowDialog] = useState(false);
  const [editingMeal, setEditingMeal] = useState<StaffMealType | null>(null);
  const [form, setForm] = useState<MealFormState>(DEFAULT_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StaffMealType | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["staff-meal-types"] });
  };

  const openAdd = () => {
    setEditingMeal(null);
    setForm({ ...DEFAULT_FORM });
    setShowDialog(true);
  };

  const openEdit = (meal: StaffMealType) => {
    setEditingMeal(meal);
    setForm({
      name: meal.name || "",
      price: meal.price && Number(meal.price) > 0 ? String(meal.price) : "",
      hasTimeLimit: Boolean(meal.start_time && meal.end_time),
      start_time: meal.start_time || "07:00",
      end_time: meal.end_time || "09:00",
      max_daily_count: String(meal.max_daily_count || 1),
      allow_supervisor_override: Boolean(meal.allow_supervisor_override),
      is_active: Boolean(meal.is_active),
      notes: meal.notes || "",
    });
    setShowDialog(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast({ variant: "destructive", title: "تنبيه", description: "يرجى إدخال اسم الوجبة (مثال: وجبة الصبوح، وجبة الغداء)" });
      return;
    }

    if (form.hasTimeLimit && (!form.start_time || !form.end_time)) {
      toast({ variant: "destructive", title: "تنبيه", description: "يرجى تحديد ساعة البداية وساعة النهاية أو إلغاء تقييد الوقت" });
      return;
    }

    setIsSaving(true);
    try {
      const token = localStorage.getItem("pos_token") ?? "";
      const payload = {
        name: form.name.trim(),
        price: form.price.trim() === "" ? 0 : Math.max(0, Number(form.price) || 0),
        start_time: form.hasTimeLimit ? form.start_time : null,
        end_time: form.hasTimeLimit ? form.end_time : null,
        max_daily_count: Math.max(1, parseInt(form.max_daily_count, 10) || 1),
        allow_supervisor_override: form.allow_supervisor_override ? 1 : 0,
        is_active: form.is_active ? 1 : 0,
        notes: form.notes.trim(),
      };

      const url = editingMeal
        ? `/api/staff-meals/types/${editingMeal.id}`
        : "/api/staff-meals/types";
      const res = await fetch(url, {
        method: editingMeal ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "فشل حفظ بيانات الوجبة");
      }

      invalidate();
      setShowDialog(false);
      toast({
        title: editingMeal ? "تم تحديث إعدادات الوجبة بنجاح" : "تمت إضافة وجبة تغذية العمال بنجاح",
        description: `${data.name} — الحد اليومي: ${data.max_daily_count} مرة${data.start_time ? ` (${data.start_time} إلى ${data.end_time})` : " (طوال اليوم)"}`,
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الحفظ", description: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (meal: StaffMealType) => {
    try {
      const token = localStorage.getItem("pos_token") ?? "";
      const nextActive = !Boolean(meal.is_active);
      const res = await fetch(`/api/staff-meals/types/${meal.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ is_active: nextActive ? 1 : 0 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "تعذر تحديث الحالة");
      invalidate();
      toast({
        title: nextActive ? "تم تفعيل الوجبة" : "تم إيقاف الوجبة",
        description: nextActive
          ? `أصبحت "${meal.name}" متاحة للصرف من نقطة البيع.`
          : `تم تعطيل "${meal.name}" مؤقتاً ولن تظهر للكاشير.`,
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "تعذر التحديث", description: err.message });
    }
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const token = localStorage.getItem("pos_token") ?? "";
      const res = await fetch(`/api/staff-meals/types/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الحذف");
      invalidate();
      toast({ title: "تم حذف نوع الوجبة", description: `تم حذف "${deleteTarget.name}" بنجاح.` });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({ variant: "destructive", title: "خطأ في الحذف", description: err.message });
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredMeals = mealTypes.filter((m) => {
    const matchesSearch =
      !searchTerm.trim() ||
      m.name.toLowerCase().includes(searchTerm.trim().toLowerCase()) ||
      (m.notes || "").toLowerCase().includes(searchTerm.trim().toLowerCase());
    const active = Boolean(m.is_active);
    const matchesStatus =
      filterStatus === "all" ||
      (filterStatus === "active" && active) ||
      (filterStatus === "inactive" && !active);
    return matchesSearch && matchesStatus;
  });

  const activeCount = mealTypes.filter((m) => Boolean(m.is_active)).length;
  const timedCount = mealTypes.filter((m) => m.start_time && m.end_time).length;

  return (
    <AdminLayout>
      <div className="space-y-5 max-w-6xl mx-auto pb-8" dir="rtl">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#0f1e3c] text-amber-400 flex items-center justify-center shrink-0">
                <Utensils className="w-5 h-5" />
              </div>
              <h1 className="text-2xl font-bold text-foreground">تصنيف وإعدادات وجبات تغذية العمال</h1>
            </div>
            <p className="text-xs text-muted-foreground">
              إضافة وجبات التغذية المجانية للعاملين (صبوح، غداء، عشاء...) وضبط أوقات السماح وعدد مرات الصرف اليومية — لا تُخصم من حساب الموظف.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Link href="/reports">
              <Button variant="outline" size="sm" className="gap-1.5 whitespace-nowrap">
                <BarChart3 className="w-4 h-4" />
                <span>تقارير تغذية العمال</span>
              </Button>
            </Link>
            <Link href="/pos">
              <Button variant="outline" size="sm" className="gap-1.5 whitespace-nowrap">
                <ShoppingBag className="w-4 h-4" />
                <span>نقطة البيع</span>
              </Button>
            </Link>
            <Button onClick={openAdd} className="gap-1.5 bg-[#0f1e3c] hover:bg-[#1a2e5a] text-white whitespace-nowrap">
              <Plus className="w-4 h-4 text-amber-400" />
              <span>إضافة وجبة تغذية عمال</span>
            </Button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-card border border-border rounded-lg p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">إجمالي أصناف التغذية</p>
              <p className="text-2xl font-bold mt-1 tabular-nums">{mealTypes.length}</p>
            </div>
            <Utensils className="w-5 h-5 text-muted-foreground" />
          </div>
          <div className="bg-card border border-border rounded-lg p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">الوجبات المفعلة حالياً</p>
              <p className="text-2xl font-bold mt-1 text-emerald-600 tabular-nums">{activeCount}</p>
            </div>
            <Power className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="bg-card border border-border rounded-lg p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground font-medium">الوجبات المقيدة بوقت صرف</p>
              <p className="text-2xl font-bold mt-1 text-amber-600 tabular-nums">{timedCount}</p>
            </div>
            <Clock className="w-5 h-5 text-amber-600" />
          </div>
        </div>

        {/* Info Banner */}
        <div className="bg-slate-50 dark:bg-slate-900/60 border border-border rounded-lg px-4 py-3 flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300">
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold text-foreground">آلية العمل والحماية التلقائية في نقطة البيع:</p>
            <p>
              عند تفعيل وقت محدد (مثلاً الصبوح من 07:00 إلى 09:00) يمنع النظام الكاشير من قطعها خارج هذا الوقت ويظهر رسالة منبثقة بالسبب، كما يمنع تكرار الصرف للموظف أكثر من الحد اليومي المحدد إلا بموافقة المدير/المشرف. جميع وجبات تغذية العمال مجانية ولا تُقيد ديناً على حساب الموظف.
            </p>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-2.5" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث باسم الوجبة أو الملاحظات..."
              className="pr-9 h-9 text-sm"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-muted rounded-lg w-fit">
            {(
              [
                { id: "all", label: "الكل" },
                { id: "active", label: "نشطة" },
                { id: "inactive", label: "معطلة" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterStatus(f.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterStatus === f.id
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Meal Types Table */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          {isLoading ? (
            <div className="p-8 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 bg-muted/60 rounded animate-pulse" />
              ))}
            </div>
          ) : filteredMeals.length === 0 ? (
            <div className="py-14 text-center space-y-3 px-4">
              <Utensils className="w-10 h-10 text-muted-foreground/40 mx-auto" />
              <div className="space-y-1">
                <p className="font-semibold text-foreground">لا توجد وجبات تغذية عمال مطابقة</p>
                <p className="text-xs text-muted-foreground">
                  قم بإضافة وجبات تغذية العمال مثل (الصبوح، الغداء، العشاء) وتحديد أوقات السماح وعدد المرات اليومية.
                </p>
              </div>
              <Button onClick={openAdd} size="sm" className="gap-1.5">
                <Plus className="w-4 h-4" />
                <span>إضافة أول وجبة</span>
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-muted/50 border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">اسم الوجبة</th>
                    <th className="py-3 px-4 font-semibold">القيمة المرجعية</th>
                    <th className="py-3 px-4 font-semibold">نطاق الوقت المسموح</th>
                    <th className="py-3 px-4 font-semibold text-center">الحد اليومي للعامل</th>
                    <th className="py-3 px-4 font-semibold text-center">تجاوز المدير</th>
                    <th className="py-3 px-4 font-semibold text-center">الحالة</th>
                    <th className="py-3 px-4 font-semibold text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredMeals.map((meal, idx) => {
                    const active = Boolean(meal.is_active);
                    const hasTime = Boolean(meal.start_time && meal.end_time);
                    const priceVal = Number(meal.price || 0);
                    return (
                      <tr key={meal.id} className="hover:bg-muted/30 transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-muted-foreground tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-foreground">{meal.name}</div>
                          {meal.notes && (
                            <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{meal.notes}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums">
                          {priceVal > 0 ? (
                            <span className="font-semibold text-foreground">
                              {priceVal.toLocaleString("en-US")} {currency}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">بدون سعر (مجانية)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {hasTime ? (
                            <span className="font-mono tabular-nums font-semibold text-foreground">
                              من {meal.start_time} إلى {meal.end_time}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">مفتوح طوال اليوم</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs font-semibold tabular-nums">
                          {meal.max_daily_count || 1} مرة / يوم
                        </td>
                        <td className="py-3 px-4 text-center text-xs">
                          {meal.allow_supervisor_override ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">مسموح بإذن</span>
                          ) : (
                            <span className="text-rose-600 font-medium">غير مسموح</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center text-xs">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(meal)}
                            className={`font-semibold underline-offset-4 hover:underline ${
                              active ? "text-emerald-600" : "text-muted-foreground"
                            }`}
                          >
                            {active ? "نشطة" : "معطلة"}
                          </button>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEdit(meal)}
                              className="h-8 px-2.5 text-xs gap-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>تعديل</span>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setDeleteTarget(meal)}
                              className="h-8 px-2.5 text-xs text-destructive hover:text-destructive gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Meal Type Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent dir="rtl" className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Utensils className="w-5 h-5 text-amber-600" />
              <span>{editingMeal ? `تعديل وجبة: ${editingMeal.name}` : "إضافة تصنيف وجبة تغذية عمال"}</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              حدد اسم الوجبة، السعر المرجعي (اتركه فارغاً إذا كانت بدون سعر)، ساعات السماح اليومية، وعدد مرات القطع المسموحة لكل عامل.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">اسم الوجبة *</label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="مثال: وجبة الصبوح، وجبة الغداء، وجبة العشاء"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">السعر المرجعي ({currency}) - اختياري</label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={form.price}
                  onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                  placeholder="اتركه فارغاً بدون سعر"
                  dir="ltr"
                  className="text-right tabular-nums"
                />
              </div>
            </div>

            <div className="border border-border rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>تحديد ساعات السماح لقطع الوجبة</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    عند التفعيل: يمنع الكاشير من صرف هذه الوجبة خارج الساعات المحددة وتظهر رسالة سبب المنع.
                  </p>
                </div>
                <Switch
                  checked={form.hasTimeLimit}
                  onCheckedChange={(checked) => setForm((f) => ({ ...f, hasTimeLimit: checked }))}
                />
              </div>

              {form.hasTimeLimit && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-muted-foreground">من الساعة</label>
                    <Input
                      type="time"
                      value={form.start_time}
                      onChange={(e) => setForm((f) => ({ ...f, start_time: e.target.value }))}
                      dir="ltr"
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-muted-foreground">إلى الساعة</label>
                    <Input
                      type="time"
                      value={form.end_time}
                      onChange={(e) => setForm((f) => ({ ...f, end_time: e.target.value }))}
                      dir="ltr"
                      className="font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5 text-blue-600" />
                  <span>عدد مرات السماح يومياً للعامل</span>
                </label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={form.max_daily_count}
                  onChange={(e) => setForm((f) => ({ ...f, max_daily_count: e.target.value }))}
                  dir="ltr"
                  className="text-right font-mono tabular-nums"
                />
                <p className="text-[11px] text-muted-foreground">
                  مثال: 1 يعني مرة واحدة فقط في اليوم لكل عامل.
                </p>
              </div>

              <div className="border border-border rounded-lg p-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-foreground flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>سماح موافقة المدير</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    السماح بتجاوز الوقت أو الحد اليومي عند إدخال موافقة المدير/المشرف.
                  </p>
                </div>
                <Switch
                  checked={form.allow_supervisor_override}
                  onCheckedChange={(checked) =>
                    setForm((f) => ({ ...f, allow_supervisor_override: checked }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">ملاحظات (اختياري)</label>
              <Input
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="مثال: وجبة الصبوح للوردية الصباحية..."
              />
            </div>

            <div className="flex items-center justify-between border border-border rounded-lg p-3">
              <span className="text-xs font-semibold text-foreground">تفعيل الوجبة وظهورها في نقطة البيع</span>
              <Switch
                checked={form.is_active}
                onCheckedChange={(checked) => setForm((f) => ({ ...f, is_active: checked }))}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowDialog(false)}>
              إلغاء
            </Button>
            <Button
              onClick={handleSave}
              disabled={isSaving}
              className="bg-[#0f1e3c] hover:bg-[#1a2e5a] text-white"
            >
              {isSaving ? "جاري الحفظ..." : editingMeal ? "حفظ التعديلات" : "إضافة وحفظ الإعدادات"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              <span>تأكيد حذف وجبة تغذية العمال</span>
            </DialogTitle>
            <DialogDescription className="text-xs pt-1">
              هل أنت متأكد من حذف وجبة <strong>"{deleteTarget?.name}"</strong>؟ لن يؤثر ذلك على التقارير التاريخية السابقة.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              إلغاء
            </Button>
            <Button variant="destructive" onClick={executeDelete} disabled={isDeleting}>
              {isDeleting ? "جاري الحذف..." : "تأكيد الحذف"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
