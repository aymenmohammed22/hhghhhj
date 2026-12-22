import { createContext, useContext, useEffect, useState, useMemo } from "react";
import { useLocation } from "wouter";
import { useGetMe, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import type { User } from "@workspace/api-client-react";
import { PageLoader } from "@/components/PageLoader";
import { ShieldAlert, LogOut, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export type ScreenPermissionDetail = {
  can_check: number;
  can_print: number;
  can_view_report: number;
  can_add: number;
  can_edit: number;
  can_delete: number;
  can_view: number;
  can_review: number;
  can_post: number;
};

export const PATH_TO_SCREEN_MAP: Record<string, number> = {
  // 1. نظام إدارة المخازن والمستودعات الشامل
  "/inventory-variables": 49,
  "/warehouse-variables": 49,
  "/inventory-settings": 49,
  "/units": 51,
  "/inventory-units": 51,
  "/item-types": 511,
  "/inventory-item-types": 511,
  "/item-groups": 512,
  "/inventory-groups": 512,
  "/item-classifications": 512,
  "/inventory-types": 491,
  "/transaction-types": 491,
  "/inventory-transaction-types": 491,
  "/warehouse-operations": 531,
  "/warehouse-transfers": 531,
  "/warehouse-adjustments": 531,
  "/warehouse-archiving": 531,
  "/products": 50,
  "/inventory?tab=dashboard": 571,
  "/inventory?tab=stocks": 501,
  "/inventory?tab=vouchers": 53,
  "/inventory?tab=stocktake": 54,
  "/inventory?tab=waste": 55,
  "/inventory?tab=returns": 55,
  "/inventory?tab=requests": 532,
  "/inventory?tab=costing": 572,
  "/inventory?tab=barcode": 56,
  "/inventory?tab=audit": 573,
  "/inventory?tab=reports": 57,
  "/inventory?tab=variables": 49,
  "/inventory?tab=units": 51,
  "/inventory?tab=reorder": 571,
  "/inventory?tab=fefo": 571,
  "/inventory?tab=suppliers": 74,

  // 2. نظام المبيعات ونقاط البيع والعملاء
  "/pos": 60,
  "/sales-invoices": 61,
  "/sales-invoice": 61,
  "/warehouse-sales": 61,
  "/orders": 62,
  "/returns": 63,
  "/travel-quotations": 64,
  "/customers": 65,
  "/categories": 69,
  "/staff-meals": 691,
  "/shifts": 66,
  "/tables": 67,

  // 3. نظام المشتريات والموردين وسلسلة الإمداد
  "/suppliers?tab=dashboard": 77,
  "/suppliers?tab=requests": 70,
  "/suppliers?tab=pr": 70,
  "/suppliers?tab=rfqs": 71,
  "/suppliers?tab=rfq": 71,
  "/suppliers?tab=orders": 72,
  "/suppliers?tab=po": 72,
  "/suppliers?tab=grn": 52,
  "/suppliers?tab=invoices": 73,
  "/suppliers?tab=unpost": 73,
  "/suppliers?tab=suppliers": 74,
  "/suppliers?tab=payments_returns": 75,
  "/suppliers?tab=payments": 75,
  "/suppliers?tab=returns": 75,
  "/suppliers?tab=contracts_analytics": 78,
  "/suppliers?tab=contracts": 78,
  "/suppliers?tab=reports": 76,
  "/purchases?tab=dashboard": 77,
  "/purchases?tab=requests": 70,
  "/purchases?tab=pr": 70,
  "/purchases?tab=rfqs": 71,
  "/purchases?tab=rfq": 71,
  "/purchases?tab=orders": 72,
  "/purchases?tab=po": 72,
  "/purchases?tab=grn": 52,
  "/purchases?tab=invoices": 73,
  "/purchases?tab=unpost": 73,
  "/purchases?tab=suppliers": 74,
  "/purchases?tab=payments_returns": 75,
  "/purchases?tab=contracts_analytics": 78,
  "/purchases?tab=reports": 76,

  // 4. نظام الحسابات العامة وشجرة ودليل الحسابات
  "/accounting?tab=dashboard": 14,
  "/accounting?tab=chart": 10,
  "/accounting?tab=journal": 20,
  "/accounting?tab=manual_journal_entry": 201,
  "/accounting?tab=receipt_vouchers": 22,
  "/accounting?tab=payment_vouchers": 21,
  "/accounting?tab=safes": 12,
  "/accounting?tab=banks": 28,
  "/accounting?tab=cost_centers": 11,
  "/expenses": 211,
  "/accounting?tab=opening_balances": 15,
  "/accounting?tab=assets": 13,
  "/accounting?tab=recurring": 211,
  "/accounting?tab=trial_balance": 31,
  "/accounting?tab=trial": 31,
  "/accounting?tab=financials": 31,
  "/accounting?tab=periods": 40,
  "/accounting?tab=fiscal_periods": 40,
  "/accounting?tab=reports": 34,
  "/accounting?tab=statements": 34,
  "/accounting?tab=debit_notes": 24,
  "/accounting?tab=credit_notes": 25,
  "/accounting?tab=cheques_auto": 26,
  "/accounting?tab=cheques_manual": 27,
  "/accounting?tab=journal_requests": 298,
  "/accounting?tab=payment_requests": 299,
  "/accounting?tab=receipt_requests": 300,
  "/accounting?tab=income_statement": 32,
  "/accounting?tab=balance_sheet": 33,
  "/accounting?tab=vouchers_post": 41,
  "/accounting?tab=unpost": 42,

  // 5. نظام شؤون الموظفين والرواتب
  "/hr?view=employees": 80,
  "/hr?tab=employees": 80,
  "/hr?view=departments": 80,
  "/hr?view=allowances_emp": 80,
  "/hr?view=emp_stats": 80,
  "/hr?view=admin_data": 80,
  "/hr?view=blacklist": 80,
  "/hr?view=temp_employees": 80,
  "/hr?view=notes": 80,
  "/hr?view=tools": 80,
  "/hr?view=custodies": 80,
  "/hr?view=attendance": 81,
  "/hr?tab=attendance": 81,
  "/hr?view=monthly_absence": 81,
  "/hr?view=overtime": 81,
  "/hr?view=salaries": 82,
  "/hr?tab=salaries": 82,
  "/hr?view=installments": 82,
  "/hr?view=payroll_posting": 82,
  "/hr?view=monthly_closure": 82,
  "/hr?view=entitlements": 82,
  "/hr?view=meals": 82,
  "/hr?view=loans": 83,
  "/hr?tab=loans": 83,
  "/hr?view=temp_loans": 83,
  "/hr?view=leaves": 84,
  "/hr?tab=leaves": 84,
  "/hr?view=penalties": 84,
  "/hr?view=hr_coding_jobs": 86,
  "/hr?view=hr_coding": 86,
  "/hr?view=reports_tab": 85,
  "/hr?tab=reports_tab": 85,

  // 6. نظام التقارير الإدارية والتحليلية
  "/": 1,
  "/dashboard": 1,
  "/reports": 301,
  "/reports/cashier-statement": 30,
  "/cashier-statement": 30,
  "/reports/delivery-sales": 30,
  "/delivery-sales": 30,

  // 7. إدارة وتهيئة النظام والأمان
  "/users?tab=master_record": 110,
  "/users?tab=screen_permissions": 113,
  "/users?tab=active_users": 111,
  "/users?tab=manage": 1101,
  "/audit": 114,
  "/currencies": 498,
  "/document-print-settings": 117,
  "/receipt-formats": 118,
  "/branches": 16,
  "/network-devices": 119,
  "/lan-devices": 119,
  "/central-printers": 119,
  "/pos-network-tests": 119,
  "/main-server-settings": 120,
  "/backup-restore": 115,
  "/backup": 115,
  "/system-backup": 115,
  "/print-log": 121,
  "/settings": 116,
  "/licenses": 900,

  // 8. المساعدة والدعم
  "/brochures": 901,
  "/system-guide": 902,

  // Travel modules permissions mapping
  "/travel-dashboard": 301,
  "/travel": 301,
  "/travel/dashboard": 301,
  "/travel-operations": 60,
  "/travel/operations": 60,
  "/travel-tasks": 60,
  "/travel/tasks": 60,
  "/travel-settings": 116,
  "/travel/settings": 116,
  "/passengers": 65,
  "/travel/passengers": 65,
  "/travel-documents": 65,
  "/travel/documents": 65,
  "/travel-airlines": 60,
  "/travel-airports": 60,
  "/travel-hotels-db": 50,
  "/travel-bookings": 62,
  "/travel/bookings": 62,
  "/travel-wizard": 60,
  "/travel/wizard": 60,
  "/travel-approvals": 62,
  "/travel-branches-hub": 16,
  "/travel-manager-dashboard": 301,
  "/travel-refunds": 63,
  "/travel/refunds": 63,
  "/travel-modifications": 62,
  "/travel-visas": 60,
  "/travel-hotels": 60,
  "/travel-packages": 60,
  "/travel-transport": 60,
  "/travel-bus-tickets": 60,
  "/travel-insurance": 60,
  "/travel-suppliers": 74,
  "/travel/suppliers": 74,
  "/travel-invoices": 61,
  "/travel-procurement": 70,
  "/travel-commissions": 301,
  "/travel-reports": 301,
  "/travel-gds-terminal": 60,
  "/travel-b2b-portal": 60,
  "/travel-b2c-portal": 60,
  "/travel-bsp-reconciliation": 10,
  "/travel-notifications-hub": 116,
  "/travel-atb-printing": 60,
  "/travel-ndc-hub": 60,
  "/travel-hotel-aggregator": 60,
  "/travel-charter-allotments": 60,
  "/travel-zatca-compliance": 116,
  "/travel-vcc-payments": 21,
  "/travel-smart-itinerary": 60,
};

export const MULTI_TAB_BASE_SCREENS: Record<string, number[]> = {
  "/inventory": [571, 501, 53, 54, 55, 532, 572, 56, 573, 57, 49, 51, 50],
  "/suppliers": [77, 70, 71, 72, 52, 73, 74, 75, 78, 76],
  "/purchases": [77, 70, 71, 72, 52, 73, 74, 75, 78, 76],
  "/accounting": [14, 10, 20, 22, 21, 201, 12, 28, 11, 15, 13, 31, 40, 34, 24, 25, 26, 27, 298, 299, 300, 32, 33, 41, 42],
  "/hr": [80, 81, 82, 83, 84, 86, 85],
  "/users": [110, 113, 111, 1101],
};

export const SCREEN_NAMES_MAP: Record<number, string> = {
  1: "لوحة القيادة والمؤشرات الرئيسية",
  10: "شجرة الحسابات والدليل المحاسبي الموحد",
  11: "مراكز التكلفة والمشاريع والفروع",
  12: "إدارة الصناديق والخزائن النقدية",
  13: "إدارة الأصول الثابتة والإهلاكات",
  14: "لوحة البيانات والمؤشرات المالية",
  15: "الأرصدة الافتتاحية للحسابات",
  16: "إدارة الفروع والمواقع والمستودعات",
  20: "دفتر اليومية العامة والقيود الآلية",
  201: "القيود اليومية (إدخال يدوي)",
  21: "سند صرف",
  211: "إدارة المصروفات العامة والنفقات",
  22: "سند قبض",
  24: "إشعارات مدينة",
  25: "إشعارات دائنة",
  26: "الشيكات المستحقة للسداد - آلياً",
  27: "الشيكات المستحقة للسداد - يدوي",
  28: "الحسابات البنكية والتحويلات المصرفية",
  30: "كشف حساب المبيعات والعملاء والكاشير التفصيلي",
  301: "لوحة التقارير والمؤشرات العامة وتقارير المبيعات",
  31: "ميزان المراجعة والقوائم الختامية",
  32: "قائمة الدخل والأرباح والخسائر",
  33: "الميزانية العمومية والمركز المالي",
  34: "التقارير الحسابية وكشوف الحسابات",
  40: "الفترات المالية والإغلاقات الدورية",
  41: "مراجعة وترحيل السندات المالية",
  42: "إلغاء وفك ترحيل العمليات",
  49: "متغيرات نظام المخازن والتهيئة (شاشة 49)",
  491: "أنواع أوامر ومعاملات المخزون",
  50: "بطاقة وقائمة الأصناف والمنتجات (شاشة 50)",
  501: "أرصدة ومخزون الأصناف والبطاقات",
  51: "تهيئة وتعريف وحدات القياس (شاشة 51)",
  511: "أنواع الأصناف وتصنيفاتها الهرمية",
  512: "المجموعات الفرعية والمساعدة وتصنيفات الشجرة",
  52: "سندات الاستلام المخزني والجودة (GRN)",
  53: "سندات التوريد والصرف والتحويلات المخزنية",
  531: "عمليات التحويل المتعدد والقياسي والاستلام والتسويات والأرشفة",
  532: "طلبات المخزون الداخلية بين الفروع",
  54: "الجرد الدوري والتسويات المخزنية",
  55: "التالف والهالك ومردودات المخزون",
  56: "استيكرات الباركود وطباعة الملصقات QR",
  57: "تقارير حركة المخزون الشاملة",
  571: "لوحة مؤشرات المخزون وحركة المواد",
  572: "بطاقة مراقبة الصنف وتكلفة الـ Average",
  573: "سجل التدقيق والإلغاء العكسي للمخزون",
  60: "نقطة البيع السريعة POS والكاشير",
  61: "فاتورة المبيعات المخزنية (نقد / آجل)",
  62: "فواتير المبيعات المركزية Invoices",
  63: "مردودات ومرتجع المبيعات Returns",
  64: "عروض الأسعار والطلبيات Quotations",
  65: "إدارة العملاء والشركات CRM",
  66: "ورديات وشفتات الكاشير والصناديق",
  67: "إدارة الطاولات والجلسات",
  69: "إضافة تصنيفات أو أقسام",
  691: "إدارة وتصنيف وجبات تغذية العمال",
  70: "طلبات الشراء الداخلية والطلب الآلي (PR)",
  71: "عروض أسعار الموردين والمقارنة (RFQ)",
  72: "أوامر شراء المنتجات والبضائع (PO)",
  73: "فواتير المشتريات والمخزون الوارد",
  74: "إدارة الموردين والذمم الدائنة (21100)",
  75: "سندات صرف الموردين والمرتجعات",
  76: "تقارير المشتريات والموردين الشاملة",
  77: "لوحة تحكم ومؤشرات المشتريات",
  78: "عقود التوريد وتحليلات الأسعار",
  80: "سجل وبيانات الموظفين والكادر",
  81: "الحضور والانصراف والورديات",
  82: "مسير المرتبات والأجور الشهرية",
  83: "سلف ومستحقات وعهد الموظفين",
  84: "الإجازات والجزاءات والمكافآت",
  85: "تقارير ومؤشرات شؤون الموظفين",
  86: "الهيكل الوظيفي وتكويد الوظائف",
  110: "بيانات المستخدمين (الرسمية)",
  1101: "جدول وقائمة المستخدمين",
  111: "عرض المستخدمين (العاملين حالياً)",
  113: "صلاحيات استخدام الشاشات للمستخدمين",
  114: "سجل التدقيق والرقابة والأمان",
  115: "النسخ الاحتياطي واستعادة البيانات",
  116: "إعدادات النظام العامة",
  117: "تصميم الترويسة والوثائق والسندات",
  118: "حالة وأشكال الفواتير الثلاث",
  119: "إدارة الأجهزة والشبكة (LAN Devices)",
  120: "إعدادات الخادم الرئيسي (Main Server)",
  121: "سجل الطباعة والتحكم",
  298: "طلبات قيود اليومية",
  299: "طلبات سندات الصرف",
  300: "طلبات سندات القبض",
  498: "العملات وأسعار الصرف المتعددة",
  900: "تراخيص التشغيل والتفعيل وحماية النظام (خاص بالمطور فقط)",
  901: "برشورات وكتالوجات النظام",
  902: "دليل الاستخدام والتشغيل التفصيلي",
};

export function resolveScreenIdsFromInput(screenIdOrPath: number | string): number[] {
  if (typeof screenIdOrPath === "number") {
    return [screenIdOrPath];
  }
  const raw = String(screenIdOrPath || "").trim();
  if (!raw) return [];

  if (PATH_TO_SCREEN_MAP[raw] !== undefined) {
    return [PATH_TO_SCREEN_MAP[raw]];
  }

  const [rawPath, rawSearch] = raw.split("?");
  const cleanPath = (rawPath || "/").trim();

  if (rawSearch) {
    try {
      const sp = new URLSearchParams(rawSearch);
      const tab = sp.get("tab");
      const view = sp.get("view");
      if (tab) {
        const key = `${cleanPath}?tab=${tab}`;
        if (PATH_TO_SCREEN_MAP[key] !== undefined) return [PATH_TO_SCREEN_MAP[key]];
      }
      if (view) {
        const key = `${cleanPath}?view=${view}`;
        if (PATH_TO_SCREEN_MAP[key] !== undefined) return [PATH_TO_SCREEN_MAP[key]];
      }
    } catch {}
  }

  if (MULTI_TAB_BASE_SCREENS[cleanPath]) {
    return MULTI_TAB_BASE_SCREENS[cleanPath];
  }

  if (PATH_TO_SCREEN_MAP[cleanPath] !== undefined) {
    return [PATH_TO_SCREEN_MAP[cleanPath]];
  }

  return [];
}

type AuthContextType = {
  user: User | null;
  isLoading: boolean;
  login: (token: string, user?: User) => void;
  logout: () => void;
  screenPermissions: Record<number, ScreenPermissionDetail>;
  isScreenPermsLoading: boolean;
  hasCustomPermissions: boolean;
  hasScreenAccess: (screenIdOrPath: number | string) => boolean;
  canPerformAction: (screenIdOrPath: number | string, action: keyof ScreenPermissionDetail) => boolean;
  isDeveloper: boolean;
  isAdmin: boolean;
};

const AuthContext = createContext<AuthContextType | null>(null);

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const urlToken = searchParams.get("auth_token") || searchParams.get("token");
    if (urlToken && urlToken.trim()) {
      const cleanToken = urlToken.trim();
      sessionStorage.setItem("pos_token", cleanToken);
      localStorage.setItem("pos_token", cleanToken);
      return cleanToken;
    }
  } catch (e) {}
  return sessionStorage.getItem("pos_token") || localStorage.getItem("pos_token");
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const [token, setToken] = useState<string | null>(getStoredToken);
  const queryClient = useQueryClient();

  const { data: user, isLoading, error } = useGetMe({
    query: {
      enabled: !!token,
      retry: false,
      queryKey: getGetMeQueryKey(),
    },
  });

  const { data: screenPermsData, isLoading: isScreenPermsLoading } = useQuery({
    queryKey: ["me-screen-permissions", user?.id],
    queryFn: async () => {
      const currentToken = getStoredToken();
      if (!currentToken) return { isAdmin: false, isDeveloper: false, hasCustomPermissions: false, permissions: {} };
      try {
        const res = await fetch("/api/me/screen-permissions", {
          headers: { Authorization: `Bearer ${currentToken}` }
        });
        if (!res.ok) return { isAdmin: false, isDeveloper: false, hasCustomPermissions: false, permissions: {} };
        return res.json();
      } catch {
        return { isAdmin: false, isDeveloper: false, hasCustomPermissions: false, permissions: {} };
      }
    },
    enabled: !!token && !!user,
    staleTime: 10000,
  });

  const role = (user?.role as string) || "";
  const isDeveloper =
    role.trim().toLowerCase() === "developer" &&
    String(user?.username || "").trim().toLowerCase() === "developer";
  const isAdmin = isDeveloper ||
    role === "admin" ||
    role === "general_manager" ||
    role === "manager" ||
    role === "مدير" ||
    role === "مدير عام" ||
    role === "مدير عام النظام" ||
    role === "مدير عام الشركة" ||
    Boolean((user as any)?.is_system_admin && Number((user as any).is_system_admin) === 1) ||
    user?.username === "admin";

  const hasCustomPermissions = Boolean(screenPermsData?.hasCustomPermissions);

  const screenPermissions: Record<number, ScreenPermissionDetail> = useMemo(() => {
    return screenPermsData?.permissions || {};
  }, [screenPermsData]);

  const checkFallbackByRole = (screenId: number): boolean => {
    if (screenId === 901 || screenId === 902) return true;
    const isCashier = role === "cashier" || role === "كاشير" || Boolean((user as any)?.perm_pos_only);
    if (isCashier) return [60, 66].includes(screenId);
    const isAccountant = role === "accountant" || role === "محاسب";
    if (isAccountant) {
      return [1, 10, 11, 12, 13, 14, 15, 20, 201, 21, 211, 22, 24, 25, 26, 27, 28, 30, 31, 32, 33, 34, 40, 41, 42, 298, 299, 300, 301, 498].includes(screenId);
    }
    const isStorekeeper = role === "storekeeper" || role === "inventory" || role === "أمين مخزن";
    if (isStorekeeper) {
      return [49, 491, 50, 501, 51, 511, 512, 52, 53, 531, 532, 54, 55, 56, 57, 571, 572, 573].includes(screenId);
    }
    const isPurchasing = role === "purchasing" || role === "موظف مشتريات";
    if (isPurchasing) return [52, 70, 71, 72, 73, 74, 75, 76, 77, 78].includes(screenId);
    const isSales = role === "sales" || role === "موظف مبيعات";
    if (isSales) return [30, 301, 50, 60, 61, 62, 63, 64, 65, 66, 67, 69].includes(screenId);
    const isHr = role === "hr" || role === "شؤون موظفين";
    if (isHr) return [80, 81, 82, 83, 84, 85, 86].includes(screenId);
    return false;
  };

  const hasScreenAccess = (screenIdOrPath: number | string): boolean => {
    const screenIds = resolveScreenIdsFromInput(screenIdOrPath);
    if (screenIds.length === 0) {
      return false;
    }

    if (screenIds.length === 1 && screenIds[0] === 900) {
      return isDeveloper;
    }

    if (isDeveloper) return true;

    // Master built-in admin account or unrestricted admins always have full non-dev access
    if (user?.username === "admin" || (isAdmin && !hasCustomPermissions)) {
      return screenIds.some((id) => id !== 900);
    }

    const hasPermsMap = Object.keys(screenPermissions).length > 0;
    for (const screenId of screenIds) {
      if (screenId === 900) continue;
      const perm = screenPermissions[screenId];
      if (perm) {
        if (Boolean(perm.can_check || perm.can_view || perm.can_add || perm.can_edit)) {
          return true;
        }
      } else if (!hasPermsMap && checkFallbackByRole(screenId)) {
        return true;
      }
    }

    return false;
  };

  const canPerformAction = (screenIdOrPath: number | string, action: keyof ScreenPermissionDetail): boolean => {
    const screenIds = resolveScreenIdsFromInput(screenIdOrPath);
    if (screenIds.length === 0) return false;

    if (screenIds.length === 1 && screenIds[0] === 900) return isDeveloper;
    if (isDeveloper) return true;
    if (user?.username === "admin" || (isAdmin && !hasCustomPermissions)) {
      return screenIds.some((id) => id !== 900);
    }

    for (const screenId of screenIds) {
      if (screenId === 900) continue;
      const perm = screenPermissions[screenId];
      if (perm) {
        const hasBase = Boolean(perm.can_check || perm.can_view || perm.can_add || perm.can_edit);
        if (hasBase && Boolean(perm[action])) {
          return true;
        }
      }
    }
    return false;
  };

  useEffect(() => {
    const handlePermissionsRefresh = () => {
      queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
      queryClient.invalidateQueries({ queryKey: ["me-screen-permissions"] });
    };
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === "pos_perms_updated") {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        queryClient.invalidateQueries({ queryKey: ["me-screen-permissions"] });
      }
    };
    window.addEventListener("pos-permissions-updated", handlePermissionsRefresh);
    window.addEventListener("storage", handleStorageEvent);
    return () => {
      window.removeEventListener("pos-permissions-updated", handlePermissionsRefresh);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, [queryClient]);

  useEffect(() => {
    const clearSession = () => {
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("pos_token");
        localStorage.removeItem("pos_token");
      }
      setToken(null);
      queryClient.setQueryData(getGetMeQueryKey(), null);
      queryClient.setQueryData(["me-screen-permissions"], null);
      if (location !== "/login") {
        setLocation("/login");
      }
    };
    const handleAuthExpired = () => {
      clearSession();
    };
    window.addEventListener("pos-auth-expired", handleAuthExpired);
    return () => {
      window.removeEventListener("pos-auth-expired", handleAuthExpired);
    };
  }, [location, setLocation, queryClient]);

  useEffect(() => {
    if (error && token) {
      const errStatus = (error as any)?.status || (error as any)?.statusCode;
      const errCode = (error as any)?.code;
      const isAuthFailure =
        errStatus === 401 ||
        errCode === "unauthorized" ||
        (errStatus === 403 && !String(errCode || "").startsWith("license_"));
      if (isAuthFailure) {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("pos_token");
          localStorage.removeItem("pos_token");
        }
        setToken(null);
        queryClient.setQueryData(getGetMeQueryKey(), null);
        if (location !== "/login") {
          setLocation("/login");
        }
      }
    }
  }, [error, token, location, setLocation, queryClient]);

  const login = (newToken: string, newUser?: User) => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("pos_token", newToken);
      localStorage.setItem("pos_token", newToken);
    }
    setToken(newToken);
    if (newUser) {
      queryClient.setQueryData(getGetMeQueryKey(), newUser);
    }
    queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
    queryClient.invalidateQueries({ queryKey: ["me-screen-permissions"] });
  };

  const logout = () => {
    const activeToken = getStoredToken();
    if (activeToken) {
      fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` }
      }).catch(() => {});
    }
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("pos_token");
      localStorage.removeItem("pos_token");
    }
    setToken(null);
    queryClient.setQueryData(getGetMeQueryKey(), null);
    queryClient.setQueryData(["me-screen-permissions"], null);
    setLocation("/login");
  };

  return (
    <AuthContext.Provider
      value={{
        user: user ?? null,
        isLoading: !!token && isLoading,
        login,
        logout,
        screenPermissions,
        isScreenPermsLoading,
        hasCustomPermissions,
        hasScreenAccess,
        canPerformAction,
        isDeveloper,
        isAdmin
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function ProtectedRoute({
  children,
  requireAdmin = false,
  requireDeveloper = false,
  screenNumber
}: {
  children: React.ReactNode;
  requireAdmin?: boolean;
  requireDeveloper?: boolean;
  screenNumber?: number;
}) {
  const { user, isLoading, isScreenPermsLoading, hasScreenAccess, isDeveloper, isAdmin, logout } = useAuth();
  const [location, setLocation] = useLocation();

  const role = (user?.role as string) || "";
  const storedToken = getStoredToken();

  const path = location ? location.split("?")[0].trim() : (typeof window !== "undefined" ? window.location.pathname : "");
  const fullSearch = typeof window !== "undefined" ? window.location.search : "";
  const fullPath = path + (fullSearch || "");
  const resolvedScreenIds = screenNumber !== undefined ? [screenNumber] : resolveScreenIdsFromInput(fullPath);
  const targetScreenId = resolvedScreenIds.length === 1 ? resolvedScreenIds[0] : resolvedScreenIds[0];
  const screenTitle = targetScreenId ? SCREEN_NAMES_MAP[targetScreenId] : undefined;

  const isPosOnlyUser = !isAdmin && (
    (user as any)?.perm_pos_only !== undefined
      ? Boolean((user as any)?.perm_pos_only)
      : role === "cashier" || role === "كاشير" || (user as any)?.default_screen === "pos"
  );

  const fallbackCandidatePaths = [
    "/dashboard",
    "/pos",
    "/accounting",
    "/inventory",
    "/suppliers",
    "/hr",
    "/users",
    "/reports",
    "/brochures",
    "/system-guide",
  ];
  const firstAllowedHome = fallbackCandidatePaths.find((p) => hasScreenAccess(p)) || "/system-guide";
  const homePath = isPosOnlyUser && hasScreenAccess("/pos")
    ? "/pos"
    : hasScreenAccess("/dashboard")
      ? "/dashboard"
      : firstAllowedHome;

  useEffect(() => {
    if (!storedToken && !isLoading) {
      setLocation("/login");
    }
  }, [storedToken, isLoading, setLocation]);

  if (!storedToken) {
    return null;
  }

  if (isLoading || !user || isScreenPermsLoading) {
    return <PageLoader message="جاري التحقق من الصلاحيات وتجهيز بيئة العمل..." />;
  }

  // Developer only guard
  if (requireDeveloper || path.startsWith("/licenses") || targetScreenId === 900) {
    if (!isDeveloper) {
      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-8 max-w-lg w-full text-center shadow-2xl">
            <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto mb-4 text-amber-400">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-white mb-2">منطقة محمية خاصة بمطور النظام</h2>
            <p className="text-slate-300 text-sm mb-6 leading-relaxed">
              شاشة إدارة التراخيص وحماية النظام (شاشة 900) مقصورة حصرياً على مطور النظام (Developer) ولا يمكن الوصول إليها من قبل المستخدمين أو المدراء العاديين.
            </p>
            <div className="flex items-center justify-center gap-3">
              <Button onClick={() => setLocation(homePath)} className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-6">
                <ArrowRight className="w-4 h-4 ml-2" />
                العودة للصفحة المصرحة
              </Button>
              <Button onClick={logout} variant="outline" className="border-slate-700 text-slate-300 hover:bg-slate-800">
                <LogOut className="w-4 h-4 ml-2" />
                تسجيل الخروج
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return <>{children}</>;
  }

  // Root path "/" delegates to HomeRedirect which selects the first permitted screen for the user
  if (path !== "/" && resolvedScreenIds.length > 0) {
    const allowed = screenNumber !== undefined ? hasScreenAccess(screenNumber) : hasScreenAccess(fullPath);
    if (!allowed) {
      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-slate-900 border border-red-500/30 rounded-2xl p-8 max-w-lg w-full text-center shadow-2xl">
            <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center mx-auto mb-4 text-red-400">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-white mb-2">عفواً، ليس لديك صلاحية للوصول لهذه الشاشة</h2>
            <p className="text-slate-300 text-sm mb-4 leading-relaxed">
              تم حظر الوصول إلى <strong className="text-red-400">[{screenTitle || `الشاشة رقم ${targetScreenId}`}]</strong> وفقاً لصلاحيات حسابك المحددة من إدارة النظام.
            </p>
            <div className="bg-slate-800/80 rounded-lg p-3 text-xs text-slate-400 mb-6 border border-slate-700 text-right">
              <div><strong>المستخدم:</strong> {user.name} ({user.username})</div>
              <div><strong>الدور الوظيفي:</strong> {role}</div>
              <div><strong>رقم الشاشة:</strong> {targetScreenId}</div>
            </div>
            <div className="flex items-center justify-center gap-3">
              <Button onClick={() => setLocation(homePath)} className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-6">
                <ArrowRight className="w-4 h-4 ml-2" />
                العودة للصفحة المسموحة
              </Button>
              <Button onClick={logout} variant="outline" className="border-slate-700 text-slate-300 hover:bg-slate-800">
                <LogOut className="w-4 h-4 ml-2" />
                تسجيل الخروج
              </Button>
            </div>
          </div>
        </div>
      );
    }
  }

  // Admin strict check (still allows users explicitly granted the specific screen permission)
  const hasExplicitScreenGrant = resolvedScreenIds.length > 0 && hasScreenAccess(fullPath);
  if (requireAdmin && !isAdmin && !hasExplicitScreenGrant) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4" dir="rtl">
        <div className="bg-slate-900 border border-red-500/30 rounded-2xl p-8 max-w-lg w-full text-center shadow-2xl">
          <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center mx-auto mb-4 text-red-400">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">صلاحية مدير عام مطلوبة</h2>
          <p className="text-slate-300 text-sm mb-6 leading-relaxed">
            هذه الشاشة مخصصة لإدارة النظام والمدراء المخولين فقط. لا يمكنك فتح هذه الوظيفة بحسابك الحالي.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Button onClick={() => setLocation(homePath)} className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-6">
              <ArrowRight className="w-4 h-4 ml-2" />
              العودة للرئيسية
            </Button>
            <Button onClick={logout} variant="outline" className="border-slate-700 text-slate-300 hover:bg-slate-800">
              <LogOut className="w-4 h-4 ml-2" />
              تسجيل الخروج
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
