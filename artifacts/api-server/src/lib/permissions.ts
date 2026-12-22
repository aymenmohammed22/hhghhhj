import { db } from "./sqlite";
import { getAuthUser, toBool } from "../routes/auth";

export interface SystemScreenDef {
  screen_number: number;
  screen_name: string;
  module_name: string;
  submodule_name: string;
  category_type: string;
  path: string;
  sort_order: number;
  parent_screen?: number;
}

export type PermissionAction =
  | "can_check"
  | "can_print"
  | "can_view_report"
  | "can_add"
  | "can_edit"
  | "can_delete"
  | "can_view"
  | "can_review"
  | "can_post";

export interface ScreenPermRow {
  can_check: number;
  can_print: number;
  can_view_report: number;
  can_add: number;
  can_edit: number;
  can_delete: number;
  can_view: number;
  can_review: number;
  can_post: number;
}

/**
 * Single Source of Truth mapping 1:1 with the Sidebar Systems & Screens
 */
export const SYSTEM_SCREENS_CATALOG: SystemScreenDef[] = [
  // ─── 1. نظام إدارة المخازن والمستودعات الشامل (sys_inventory) ───
  { screen_number: 49, screen_name: "متغيرات نظام المخازن والتهيئة (شاشة 49)", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تهيئة المخزون والأصناف", category_type: "تهيئة", path: "/inventory-variables", sort_order: 1 },
  { screen_number: 51, screen_name: "تهيئة وتعريف وحدات القياس (شاشة 51)", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تهيئة المخزون والأصناف", category_type: "تهيئة", path: "/units", sort_order: 2 },
  { screen_number: 511, screen_name: "أنواع الأصناف وتصنيفاتها الهرمية", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تهيئة المخزون والأصناف", category_type: "تهيئة", path: "/item-types", sort_order: 3, parent_screen: 51 },
  { screen_number: 512, screen_name: "المجموعات الفرعية والمساعدة وتصنيفات الشجرة (رتب)", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تهيئة المخزون والأصناف", category_type: "تهيئة", path: "/item-groups", sort_order: 4, parent_screen: 51 },
  { screen_number: 491, screen_name: "أنواع أوامر ومعاملات المخزون (تسوية، صرف، توريد، طلبات)", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تهيئة المخزون والأصناف", category_type: "تهيئة", path: "/inventory-types", sort_order: 5, parent_screen: 49 },
  { screen_number: 531, screen_name: "عمليات التحويل المتعدد والقياسي والاستلام والتسويات والأرشفة (شاشات 1-5)", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "عمليات وسندات المخزون", category_type: "عمليات", path: "/warehouse-operations", sort_order: 6, parent_screen: 53 },
  { screen_number: 50, screen_name: "بطاقة وقائمة الأصناف والمنتجات (شاشة 50)", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "مدخلات وبطاقات المخزون", category_type: "مدخلات", path: "/products", sort_order: 7 },
  { screen_number: 571, screen_name: "لوحة مؤشرات المخزون وحركة المواد", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تقارير ومراقبة المخزون", category_type: "تقارير", path: "/inventory?tab=dashboard", sort_order: 8, parent_screen: 57 },
  { screen_number: 501, screen_name: "أرصدة ومخزون الأصناف والبطاقات", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "مدخلات وبطاقات المخزون", category_type: "مدخلات", path: "/inventory?tab=stocks", sort_order: 9, parent_screen: 50 },
  { screen_number: 53, screen_name: "سندات التوريد والصرف والتحويلات المخزنية", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "عمليات وسندات المخزون", category_type: "عمليات", path: "/inventory?tab=vouchers", sort_order: 10 },
  { screen_number: 54, screen_name: "الجرد الدوري والتسويات المخزنية", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "عمليات وسندات المخزون", category_type: "عمليات", path: "/inventory?tab=stocktake", sort_order: 11 },
  { screen_number: 55, screen_name: "التالف والهالك ومردودات المخزون", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "عمليات وسندات المخزون", category_type: "عمليات", path: "/inventory?tab=waste", sort_order: 12 },
  { screen_number: 532, screen_name: "طلبات المخزون الداخلية بين الفروع", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "عمليات وسندات المخزون", category_type: "عمليات", path: "/inventory?tab=requests", sort_order: 13, parent_screen: 53 },
  { screen_number: 572, screen_name: "بطاقة مراقبة الصنف وتكلفة الـ Average", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تقارير ومراقبة المخزون", category_type: "تقارير", path: "/inventory?tab=costing", sort_order: 14, parent_screen: 57 },
  { screen_number: 56, screen_name: "استيكرات الباركود وطباعة الملصقات QR", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "عمليات وسندات المخزون", category_type: "عمليات", path: "/inventory?tab=barcode", sort_order: 15 },
  { screen_number: 573, screen_name: "سجل التدقيق والإلغاء العكسي للمخزون", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تقارير ومراقبة المخزون", category_type: "تقارير", path: "/inventory?tab=audit", sort_order: 16, parent_screen: 57 },
  { screen_number: 57, screen_name: "تقارير حركة المخزون الشاملة", module_name: "نظام إدارة المخازن والمستودعات الشامل", submodule_name: "تقارير ومراقبة المخزون", category_type: "تقارير", path: "/inventory?tab=reports", sort_order: 17 },

  // ─── 2. نظام المبيعات ونقاط البيع والعملاء (sys_sales) ───
  { screen_number: 60, screen_name: "نقطة البيع السريعة POS والكاشير", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "عمليات نقاط البيع والفواتير", category_type: "عمليات", path: "/pos", sort_order: 18 },
  { screen_number: 61, screen_name: "فاتورة المبيعات المخزنية (نقد / آجل)", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "عمليات نقاط البيع والفواتير", category_type: "عمليات", path: "/sales-invoices", sort_order: 19 },
  { screen_number: 62, screen_name: "فواتير المبيعات المركزية Invoices", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "عمليات نقاط البيع والفواتير", category_type: "عمليات", path: "/orders", sort_order: 20 },
  { screen_number: 63, screen_name: "مردودات ومرتجع المبيعات Returns", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "عمليات نقاط البيع والفواتير", category_type: "عمليات", path: "/returns", sort_order: 21 },
  { screen_number: 65, screen_name: "إدارة العملاء والشركات CRM", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "العملاء والتصنيفات والورديات والطاولات", category_type: "مدخلات", path: "/customers", sort_order: 22 },
  { screen_number: 64, screen_name: "عروض الأسعار والطلبيات Quotations", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "عمليات نقاط البيع والفواتير", category_type: "عمليات", path: "/travel-quotations", sort_order: 23 },
  { screen_number: 69, screen_name: "إضافة تصنيفات أو أقسام", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "العملاء والتصنيفات والورديات والطاولات", category_type: "مدخلات", path: "/categories", sort_order: 24, parent_screen: 60 },
  { screen_number: 691, screen_name: "إدارة وتصنيف وجبات تغذية العمال", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "العملاء والتصنيفات والورديات والطاولات", category_type: "مدخلات", path: "/staff-meals", sort_order: 24.5, parent_screen: 60 },
  { screen_number: 66, screen_name: "ورديات وشفتات الكاشير والصناديق", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "العملاء والتصنيفات والورديات والطاولات", category_type: "عمليات", path: "/shifts", sort_order: 25 },
  { screen_number: 67, screen_name: "إدارة الطاولات والجلسات (للمطاعم والمقاهي)", module_name: "نظام المبيعات ونقاط البيع والعملاء", submodule_name: "العملاء والتصنيفات والورديات والطاولات", category_type: "عمليات", path: "/tables", sort_order: 26 },

  // ─── 3. نظام المشتريات والموردين وسلسلة الإمداد (sys_purchases) ───
  { screen_number: 77, screen_name: "1. لوحة تحكم ومؤشرات المشتريات", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "تقارير المشتريات", category_type: "تقارير", path: "/suppliers?tab=dashboard", sort_order: 27, parent_screen: 76 },
  { screen_number: 70, screen_name: "2. طلبات الشراء الداخلية والطلب الآلي (PR)", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "عمليات المشتريات والاستلام", category_type: "عمليات", path: "/suppliers?tab=requests", sort_order: 28 },
  { screen_number: 71, screen_name: "3. عروض أسعار الموردين والمقارنة (RFQ)", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "عمليات المشتريات والاستلام", category_type: "عمليات", path: "/suppliers?tab=rfqs", sort_order: 29 },
  { screen_number: 72, screen_name: "4. أوامر شراء المنتجات والبضائع (PO)", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "عمليات المشتريات والاستلام", category_type: "عمليات", path: "/suppliers?tab=orders", sort_order: 30 },
  { screen_number: 52, screen_name: "5. سندات الاستلام المخزني والجودة (GRN)", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "عمليات المشتريات والاستلام", category_type: "عمليات", path: "/suppliers?tab=grn", sort_order: 31 },
  { screen_number: 73, screen_name: "6. فواتير المشتريات والمخزون الوارد", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "عمليات المشتريات والاستلام", category_type: "عمليات", path: "/suppliers?tab=invoices", sort_order: 32 },
  { screen_number: 74, screen_name: "7. إدارة الموردين والذمم الدائنة (21100)", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "مدخلات الموردين", category_type: "مدخلات", path: "/suppliers?tab=suppliers", sort_order: 33 },
  { screen_number: 75, screen_name: "8. سندات صرف الموردين والمرتجعات", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "عمليات المشتريات والاستلام", category_type: "عمليات", path: "/suppliers?tab=payments_returns", sort_order: 34 },
  { screen_number: 78, screen_name: "9. عقود التوريد وتحليلات الأسعار", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "تقارير المشتريات", category_type: "عمليات", path: "/suppliers?tab=contracts_analytics", sort_order: 35, parent_screen: 76 },
  { screen_number: 76, screen_name: "10. تقارير المشتريات والموردين الشاملة", module_name: "نظام المشتريات والموردين وسلسلة الإمداد", submodule_name: "تقارير المشتريات", category_type: "تقارير", path: "/suppliers?tab=reports", sort_order: 36 },

  // ─── 4. نظام الحسابات العامة وشجرة ودليل الحسابات (sys_accounting) ───
  { screen_number: 14, screen_name: "لوحة البيانات والمؤشرات المالية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تقارير الأستاذ العام", category_type: "تقارير", path: "/accounting?tab=dashboard", sort_order: 37, parent_screen: 10 },
  { screen_number: 10, screen_name: "شجرة الحسابات والدليل المحاسبي الموحد", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تهيئة الأستاذ العام", category_type: "تهيئة", path: "/accounting?tab=chart", sort_order: 38 },
  { screen_number: 20, screen_name: "دفتر اليومية العامة والقيود الآلية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام", category_type: "عمليات", path: "/accounting?tab=journal", sort_order: 39 },
  { screen_number: 22, screen_name: "سند قبض", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام", category_type: "عمليات", path: "/accounting?tab=receipt_vouchers", sort_order: 40 },
  { screen_number: 21, screen_name: "سند صرف", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام", category_type: "عمليات", path: "/accounting?tab=payment_vouchers", sort_order: 41 },
  { screen_number: 201, screen_name: "القيود اليومية (إدخال يدوي)", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام", category_type: "عمليات", path: "/accounting?tab=manual_journal_entry", sort_order: 42, parent_screen: 20 },
  { screen_number: 12, screen_name: "إدارة الصناديق والخزائن النقدية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تهيئة الأستاذ العام", category_type: "تهيئة", path: "/accounting?tab=safes", sort_order: 43 },
  { screen_number: 28, screen_name: "الحسابات البنكية والتحويلات المصرفية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام", category_type: "عمليات", path: "/accounting?tab=banks", sort_order: 44 },
  { screen_number: 11, screen_name: "مراكز التكلفة والمشاريع والفروع", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تهيئة الأستاذ العام", category_type: "تهيئة", path: "/accounting?tab=cost_centers", sort_order: 45 },
  { screen_number: 211, screen_name: "إدارة المصروفات العامة والنفقات", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام", category_type: "عمليات", path: "/expenses", sort_order: 46, parent_screen: 21 },
  { screen_number: 15, screen_name: "الأرصدة الافتتاحية للحسابات", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "مدخلات الأستاذ العام", category_type: "مدخلات", path: "/accounting?tab=opening_balances", sort_order: 47 },
  { screen_number: 13, screen_name: "إدارة الأصول الثابتة والإهلاكات", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "مدخلات الأستاذ العام", category_type: "مدخلات", path: "/accounting?tab=assets", sort_order: 48, parent_screen: 10 },
  { screen_number: 31, screen_name: "ميزان المراجعة والقوائم الختامية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تقارير الأستاذ العام", category_type: "تقارير", path: "/accounting?tab=trial_balance", sort_order: 49 },
  { screen_number: 40, screen_name: "الفترات المالية والإغلاقات الدورية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "نظام إدارة المراجعة والترحيلات", category_type: "عمليات", path: "/accounting?tab=periods", sort_order: 50 },
  { screen_number: 34, screen_name: "التقارير الحسابية وكشوف الحسابات", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تقارير الأستاذ العام", category_type: "تقارير", path: "/accounting?tab=reports", sort_order: 51 },
  // Extra General Ledger sub-operations retained
  { screen_number: 24, screen_name: "إشعارات مدينة", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=debit_notes", sort_order: 52, parent_screen: 20 },
  { screen_number: 25, screen_name: "إشعارات دائنة", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=credit_notes", sort_order: 53, parent_screen: 20 },
  { screen_number: 26, screen_name: "الشيكات المستحقة للسداد - آلياً", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=cheques_auto", sort_order: 54, parent_screen: 28 },
  { screen_number: 27, screen_name: "الشيكات المستحقة للسداد - يدوي", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=cheques_manual", sort_order: 55, parent_screen: 28 },
  { screen_number: 298, screen_name: "طلبات قيود اليومية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=journal_requests", sort_order: 56, parent_screen: 20 },
  { screen_number: 299, screen_name: "طلبات سندات الصرف", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=payment_requests", sort_order: 57, parent_screen: 21 },
  { screen_number: 300, screen_name: "طلبات سندات القبض", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "عمليات الأستاذ العام الإضافية", category_type: "عمليات", path: "/accounting?tab=receipt_requests", sort_order: 58, parent_screen: 22 },
  { screen_number: 32, screen_name: "قائمة الدخل والأرباح والخسائر", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تقارير الأستاذ العام", category_type: "تقارير", path: "/accounting?tab=income_statement", sort_order: 59, parent_screen: 31 },
  { screen_number: 33, screen_name: "الميزانية العمومية والمركز المالي", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "تقارير الأستاذ العام", category_type: "تقارير", path: "/accounting?tab=balance_sheet", sort_order: 60, parent_screen: 31 },
  { screen_number: 41, screen_name: "مراجعة وترحيل السندات المالية", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "نظام إدارة المراجعة والترحيلات", category_type: "عمليات", path: "/accounting?tab=vouchers_post", sort_order: 61, parent_screen: 40 },
  { screen_number: 42, screen_name: "إلغاء وفك ترحيل العمليات", module_name: "نظام الحسابات العامة وشجرة ودليل الحسابات", submodule_name: "نظام إدارة المراجعة والترحيلات", category_type: "عمليات", path: "/accounting?tab=unpost", sort_order: 62, parent_screen: 40 },

  // ─── 5. نظام شؤون الموظفين والرواتب (sys_hr) ───
  { screen_number: 80, screen_name: "سجل وبيانات الموظفين والكادر", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "مدخلات الموظفين والهيكل", category_type: "مدخلات", path: "/hr?view=employees", sort_order: 63 },
  { screen_number: 81, screen_name: "الحضور والانصراف والورديات", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "عمليات الرواتب والحضور والسلف", category_type: "عمليات", path: "/hr?view=attendance", sort_order: 64 },
  { screen_number: 82, screen_name: "مسير المرتبات والأجور الشهرية", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "عمليات الرواتب والحضور والسلف", category_type: "عمليات", path: "/hr?view=salaries", sort_order: 65 },
  { screen_number: 83, screen_name: "سلف ومستحقات وعهد الموظفين", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "عمليات الرواتب والحضور والسلف", category_type: "عمليات", path: "/hr?view=loans", sort_order: 66 },
  { screen_number: 84, screen_name: "الإجازات والجزاءات والمكافآت", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "عمليات الرواتب والحضور والسلف", category_type: "عمليات", path: "/hr?view=leaves", sort_order: 67 },
  { screen_number: 86, screen_name: "الهيكل الوظيفي وتكويد الوظائف", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "مدخلات الموظفين والهيكل", category_type: "مدخلات", path: "/hr?view=hr_coding_jobs", sort_order: 68, parent_screen: 80 },
  { screen_number: 85, screen_name: "تقارير ومؤشرات شؤون الموظفين", module_name: "نظام شؤون الموظفين والرواتب", submodule_name: "تقارير شؤون الموظفين", category_type: "تقارير", path: "/hr?view=reports_tab", sort_order: 69 },

  // ─── 6. نظام التقارير الإدارية والتحليلية (sys_reports) ───
  { screen_number: 1, screen_name: "لوحة القيادة والمؤشرات الرئيسية", module_name: "نظام التقارير الإدارية والتحليلية", submodule_name: "لوحات القيادة والتقارير", category_type: "تقارير", path: "/dashboard", sort_order: 70 },
  { screen_number: 301, screen_name: "لوحة التقارير والمؤشرات العامة وتقارير المبيعات", module_name: "نظام التقارير الإدارية والتحليلية", submodule_name: "لوحات القيادة والتقارير", category_type: "تقارير", path: "/reports", sort_order: 71, parent_screen: 30 },
  { screen_number: 30, screen_name: "كشف حساب المبيعات والعملاء والكاشير التفصيلي", module_name: "نظام التقارير الإدارية والتحليلية", submodule_name: "لوحات القيادة والتقارير", category_type: "تقارير", path: "/reports/cashier-statement", sort_order: 72 },

  // ─── 7. إدارة وتهيئة النظام والأمان (sys_admin) ───
  { screen_number: 110, screen_name: "بيانات المستخدمين (الرسمية)", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "تهيئة", path: "/users?tab=master_record", sort_order: 73 },
  { screen_number: 113, screen_name: "صلاحيات استخدام الشاشات للمستخدمين", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "تهيئة", path: "/users?tab=screen_permissions", sort_order: 74 },
  { screen_number: 111, screen_name: "عرض المستخدمين (العاملين حالياً)", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "عمليات", path: "/users?tab=active_users", sort_order: 75 },
  { screen_number: 1101, screen_name: "جدول وقائمة المستخدمين", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "تهيئة", path: "/users?tab=manage", sort_order: 76, parent_screen: 110 },
  { screen_number: 114, screen_name: "سجل التدقيق والرقابة والأمان", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "تقارير", path: "/audit", sort_order: 77 },
  { screen_number: 498, screen_name: "العملات وأسعار الصرف المتعددة", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "تهيئة الفروع والعملات والطباعة", category_type: "تهيئة", path: "/currencies", sort_order: 78 },
  { screen_number: 117, screen_name: "تصميم الترويسة والوثائق والسندات", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "تهيئة الفروع والعملات والطباعة", category_type: "تهيئة", path: "/document-print-settings", sort_order: 79 },
  { screen_number: 118, screen_name: "حالة وأشكال الفواتير الثلاث", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "تهيئة الفروع والعملات والطباعة", category_type: "تهيئة", path: "/receipt-formats", sort_order: 80, parent_screen: 117 },
  { screen_number: 16, screen_name: "إدارة الفروع والمواقع والمستودعات", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "تهيئة الفروع والعملات والطباعة", category_type: "تهيئة", path: "/branches", sort_order: 81 },
  { screen_number: 119, screen_name: "إدارة الأجهزة والشبكة (LAN Devices)", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إعدادات الشبكة والخادم والنظام", category_type: "تهيئة", path: "/network-devices", sort_order: 82, parent_screen: 116 },
  { screen_number: 120, screen_name: "إعدادات الخادم الرئيسي (Main Server)", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إعدادات الشبكة والخادم والنظام", category_type: "تهيئة", path: "/main-server-settings", sort_order: 83, parent_screen: 116 },
  { screen_number: 115, screen_name: "النسخ الاحتياطي واستعادة البيانات", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "عمليات", path: "/backup-restore", sort_order: 84 },
  { screen_number: 121, screen_name: "سجل الطباعة والتحكم", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "تهيئة الفروع والعملات والطباعة", category_type: "تقارير", path: "/print-log", sort_order: 85, parent_screen: 114 },
  { screen_number: 116, screen_name: "إعدادات النظام العامة", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إعدادات الشبكة والخادم والنظام", category_type: "تهيئة", path: "/settings", sort_order: 86 },
  { screen_number: 900, screen_name: "تراخيص التشغيل والتفعيل وحماية النظام (خاص بالمطور فقط)", module_name: "إدارة وتهيئة النظام والأمان", submodule_name: "إدارة المستخدمين والأمان", category_type: "تهيئة", path: "/licenses", sort_order: 99 },

  // ─── 8. المساعدة والدعم (sys_help) ───
  { screen_number: 901, screen_name: "برشورات وكتالوجات النظام", module_name: "المساعدة والدعم", submodule_name: "المساعدة والدعم", category_type: "تقارير", path: "/brochures", sort_order: 90 },
  { screen_number: 902, screen_name: "دليل الاستخدام والتشغيل التفصيلي", module_name: "المساعدة والدعم", submodule_name: "المساعدة والدعم", category_type: "تقارير", path: "/system-guide", sort_order: 91 },
];

export function isAdminRole(role?: string) {
  const r = String(role || "").trim().toLowerCase();
  return (
    r === "admin" ||
    r === "developer" ||
    r === "general_manager" ||
    r === "مدير" ||
    r === "مدير عام" ||
    r === "مدير عام النظام" ||
    r === "مدير عام الشركة"
  );
}

export function getDefaultScreenAllowed(role: string, isAdmin: boolean, scr: { screen_number: number; path?: string; module_name?: string }): boolean {
  const scrNum = Number(scr.screen_number);
  if (scrNum === 900 || scr.path === "/licenses") {
    return String(role || "").toLowerCase() === "developer";
  }
  // Help & guides enabled by default for all roles (can be turned off explicitly)
  if (scrNum === 901 || scrNum === 902) {
    return true;
  }
  if (isAdmin) return true;

  const r = String(role || "").trim().toLowerCase();
  const isCashier = r === "cashier" || r === "كاشير";
  const isAcc = r === "accountant" || r === "محاسب";
  const isInv = r === "inventory" || r === "storekeeper" || r === "أمين مخزن";
  const isPurch = r === "purchasing" || r === "موظف مشتريات";
  const isSales = r === "sales" || r === "موظف مبيعات";
  const isHr = r === "hr" || r === "شؤون موظفين";

  if (isCashier) {
    return [60, 66].includes(scrNum) || scr.path === "/pos" || scr.path === "/shifts";
  }
  if (isAcc) {
    return (
      [1, 10, 11, 12, 13, 14, 15, 20, 201, 21, 211, 22, 24, 25, 26, 27, 28, 30, 31, 32, 33, 34, 40, 41, 42, 298, 299, 300, 301, 498].includes(scrNum) ||
      Boolean(scr.module_name?.includes("الحسابات")) ||
      Boolean(scr.module_name?.includes("الأستاذ"))
    );
  }
  if (isInv) {
    return (
      [49, 491, 50, 501, 51, 511, 512, 52, 53, 531, 532, 54, 55, 56, 57, 571, 572, 573].includes(scrNum) ||
      Boolean(scr.module_name?.includes("المخازن"))
    );
  }
  if (isPurch) {
    return (
      [52, 70, 71, 72, 73, 74, 75, 76, 77, 78].includes(scrNum) ||
      Boolean(scr.module_name?.includes("المشتريات")) ||
      Boolean(scr.module_name?.includes("الموردين"))
    );
  }
  if (isSales) {
    return (
      [30, 301, 50, 60, 61, 62, 63, 64, 65, 66, 67, 69].includes(scrNum) ||
      Boolean(scr.module_name?.includes("المبيعات"))
    );
  }
  if (isHr) {
    return (
      [80, 81, 82, 83, 84, 85, 86].includes(scrNum) ||
      Boolean(scr.module_name?.includes("الموظفين"))
    );
  }
  return false;
}

/**
 * Idempotent startup sync: ensures system_screens matches SYSTEM_SCREENS_CATALOG
 * and backfills new split screens into existing users' user_screen_permissions from parent screens.
 */
export function syncSystemScreensCatalog() {
  try {
    // Clean any corrupted float strings in users.is_system_admin
    db.prepare("UPDATE users SET is_system_admin = 0 WHERE is_system_admin IN ('0.0', 'false', '')").run();
    db.prepare("DELETE FROM system_screens WHERE screen_number = 112").run();
    db.prepare("DELETE FROM user_screen_permissions WHERE screen_number = 112").run();

    const upsertScreen = db.prepare(`
      INSERT INTO system_screens (screen_number, screen_name, module_name, submodule_name, category_type, path, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(screen_number) DO UPDATE SET
        screen_name = excluded.screen_name,
        module_name = excluded.module_name,
        submodule_name = excluded.submodule_name,
        category_type = excluded.category_type,
        path = excluded.path,
        sort_order = excluded.sort_order
    `);

    const tx = db.transaction(() => {
      for (const scr of SYSTEM_SCREENS_CATALOG) {
        upsertScreen.run(
          scr.screen_number,
          scr.screen_name,
          scr.module_name,
          scr.submodule_name,
          scr.category_type,
          scr.path,
          scr.sort_order
        );
      }

      // Keep stored module_name/screen_name in user_screen_permissions synced cleanly
      const updatePermMeta = db.prepare(`
        UPDATE user_screen_permissions SET screen_name = ?, module_name = ?, submodule_name = ?
        WHERE screen_number = ?
      `);
      for (const scr of SYSTEM_SCREENS_CATALOG) {
        updatePermMeta.run(scr.screen_name, scr.module_name, scr.submodule_name, scr.screen_number);
      }

      // Enforce screen 900 lock for non-developer users
      db.prepare(`
        UPDATE user_screen_permissions
        SET can_check=0, can_print=0, can_view_report=0, can_add=0, can_edit=0, can_delete=0, can_view=0, can_review=0, can_post=0
        WHERE screen_number = 900 AND user_id NOT IN (SELECT id FROM users WHERE role = 'developer' OR LOWER(username) = 'developer')
      `).run();

      // Backfill newly added/split screens for users who already have saved rows in user_screen_permissions
      const usersWithPerms = db.prepare("SELECT DISTINCT user_id FROM user_screen_permissions WHERE user_id IS NOT NULL").all() as Array<{ user_id: number }>;
      const checkExist = db.prepare("SELECT 1 FROM user_screen_permissions WHERE user_id = ? AND screen_number = ?");
      const getParent = db.prepare("SELECT * FROM user_screen_permissions WHERE user_id = ? AND screen_number = ?");
      const getUser = db.prepare("SELECT id, role, username, is_system_admin FROM users WHERE id = ?");
      const insPerm = db.prepare(`
        INSERT INTO user_screen_permissions (
          user_id, screen_number, screen_name, module_name, submodule_name,
          can_check, can_print, can_view_report, can_add, can_edit, can_delete,
          can_view, can_review, can_post, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'تحديث النظام', datetime('now', 'localtime'))
      `);

      for (const { user_id } of usersWithPerms) {
        const u = getUser.get(user_id) as any;
        if (!u) continue;
        const isDev = u.role === "developer" || String(u.username || "").toLowerCase() === "developer";
        const isAdm = isDev || isAdminRole(u.role) || u.username === "admin" || toBool(u.is_system_admin);

        for (const scr of SYSTEM_SCREENS_CATALOG) {
          const exists = checkExist.get(user_id, scr.screen_number);
          if (exists) continue;

          if (scr.parent_screen) {
            const parentRow = getParent.get(user_id, scr.parent_screen) as any;
            if (parentRow) {
              insPerm.run(
                user_id,
                scr.screen_number,
                scr.screen_name,
                scr.module_name,
                scr.submodule_name,
                parentRow.can_check ? 1 : 0,
                parentRow.can_print ? 1 : 0,
                parentRow.can_view_report ? 1 : 0,
                parentRow.can_add ? 1 : 0,
                parentRow.can_edit ? 1 : 0,
                parentRow.can_delete ? 1 : 0,
                parentRow.can_view ? 1 : 0,
                parentRow.can_review ? 1 : 0,
                parentRow.can_post ? 1 : 0
              );
              continue;
            }
          }

          const allowed = getDefaultScreenAllowed(u.role, isAdm, scr);
          const full = isAdm && scr.screen_number !== 900;
          insPerm.run(
            user_id,
            scr.screen_number,
            scr.screen_name,
            scr.module_name,
            scr.submodule_name,
            allowed ? 1 : 0,
            allowed ? 1 : 0,
            allowed ? 1 : 0,
            allowed ? 1 : 0,
            allowed ? 1 : 0,
            full ? 1 : 0,
            allowed ? 1 : 0,
            full ? 1 : 0,
            full ? 1 : 0
          );
        }
      }
    });

    tx();
  } catch (err) {
    console.error("Failed to sync system_screens catalog:", err);
  }
}

export function getUserScreenPermissionsMap(user: any): {
  isAdmin: boolean;
  isDeveloper: boolean;
  hasCustomPermissions: boolean;
  permissions: Record<number, ScreenPermRow>;
} {
  if (!user) {
    return { isAdmin: false, isDeveloper: false, hasCustomPermissions: false, permissions: {} };
  }

  const isDev = user.role === "developer" || String(user.username || "").toLowerCase() === "developer";
  const isAdmin = isDev || isAdminRole(user.role) || user.username === "admin" || toBool(user.is_system_admin);
  const allScreens = db.prepare("SELECT screen_number, path, module_name FROM system_screens WHERE screen_number != 112").all() as any[];

  if (isDev) {
    const map: Record<number, ScreenPermRow> = {};
    for (const s of allScreens) {
      map[s.screen_number] = {
        can_check: 1, can_print: 1, can_view_report: 1, can_add: 1,
        can_edit: 1, can_delete: 1, can_view: 1, can_review: 1, can_post: 1
      };
    }
    return { isAdmin: true, isDeveloper: true, hasCustomPermissions: false, permissions: map };
  }

  const userPerms = db.prepare("SELECT * FROM user_screen_permissions WHERE user_id=?").all(user.id) as any[];
  const hasExplicitEditedPerms = userPerms.some((p) => p.updated_at != null);
  const map: Record<number, ScreenPermRow> = {};

  if (user.username === "admin" || (isAdmin && !hasExplicitEditedPerms)) {
    for (const s of allScreens) {
      const isScr900 = Number(s.screen_number) === 900;
      const val = isScr900 ? 0 : 1;
      map[s.screen_number] = {
        can_check: val, can_print: val, can_view_report: val, can_add: val,
        can_edit: val, can_delete: val, can_view: val, can_review: val, can_post: val
      };
    }
    return { isAdmin: true, isDeveloper: false, hasCustomPermissions: false, permissions: map };
  }

  if (userPerms.length > 0) {
    for (const p of userPerms) {
      const isScr900 = Number(p.screen_number) === 900;
      map[p.screen_number] = {
        can_check: isScr900 ? 0 : (p.can_check ? 1 : 0),
        can_print: isScr900 ? 0 : (p.can_print ? 1 : 0),
        can_view_report: isScr900 ? 0 : (p.can_view_report ? 1 : 0),
        can_add: isScr900 ? 0 : (p.can_add ? 1 : 0),
        can_edit: isScr900 ? 0 : (p.can_edit ? 1 : 0),
        can_delete: isScr900 ? 0 : (p.can_delete ? 1 : 0),
        can_view: isScr900 ? 0 : (p.can_view ? 1 : 0),
        can_review: isScr900 ? 0 : (p.can_review ? 1 : 0),
        can_post: isScr900 ? 0 : (p.can_post ? 1 : 0)
      };
    }
    for (const s of allScreens) {
      if (!map[s.screen_number]) {
        const allowed = hasExplicitEditedPerms ? false : getDefaultScreenAllowed(user.role, isAdmin, s);
        map[s.screen_number] = {
          can_check: allowed ? 1 : 0,
          can_print: allowed ? 1 : 0,
          can_view_report: allowed ? 1 : 0,
          can_add: allowed ? 1 : 0,
          can_edit: allowed ? 1 : 0,
          can_delete: (isAdmin && !hasExplicitEditedPerms && Number(s.screen_number) !== 900) ? 1 : 0,
          can_view: allowed ? 1 : 0,
          can_review: (isAdmin && !hasExplicitEditedPerms && Number(s.screen_number) !== 900) ? 1 : 0,
          can_post: (isAdmin && !hasExplicitEditedPerms && Number(s.screen_number) !== 900) ? 1 : 0
        };
      }
    }
  } else {
    for (const s of allScreens) {
      const allowed = getDefaultScreenAllowed(user.role, isAdmin, s);
      map[s.screen_number] = {
        can_check: allowed ? 1 : 0,
        can_print: allowed ? 1 : 0,
        can_view_report: allowed ? 1 : 0,
        can_add: allowed ? 1 : 0,
        can_edit: allowed ? 1 : 0,
        can_delete: (isAdmin && Number(s.screen_number) !== 900) ? 1 : 0,
        can_view: allowed ? 1 : 0,
        can_review: (isAdmin && Number(s.screen_number) !== 900) ? 1 : 0,
        can_post: (isAdmin && Number(s.screen_number) !== 900) ? 1 : 0
      };
    }
  }

  return {
    isAdmin,
    isDeveloper: false,
    hasCustomPermissions: hasExplicitEditedPerms || userPerms.length > 0,
    permissions: map
  };
}

export function checkUserScreenPermission(
  user: any,
  screens: number | number[],
  action: PermissionAction = "can_check"
): boolean {
  if (!user) return false;
  const list = Array.isArray(screens) ? screens : [screens];
  const { isDeveloper, isAdmin, hasCustomPermissions, permissions } = getUserScreenPermissionsMap(user);

  if (list.includes(900) && list.length === 1) {
    return isDeveloper;
  }
  if (isDeveloper) return true;
  if (user.username === "admin" || (isAdmin && !hasCustomPermissions)) return true;

  for (const scrId of list) {
    if (scrId === 900) continue;
    const p = permissions[scrId];
    if (!p) continue;
    const hasAccess = Boolean(p.can_check || p.can_view || p.can_add || p.can_edit);
    if (!hasAccess) continue;
    if (action === "can_check" || action === "can_view") {
      return true;
    }
    if (Boolean(p[action])) {
      return true;
    }
  }
  return false;
}

const PUBLIC_API_PREFIXES = [
  "/health",
  "/auth/login",
  "/auth/logout",
  "/auth/me",
  "/auth/change-password",
  "/auth/verify-supervisor",
  "/me/screen-permissions",
  "/system-screens",
  "/license/status",
  "/licenses/device-info",
  "/licenses/inspect-code",
  "/licenses/activate-with-code",
  "/lan/",
  "/settings/business-day",
];

interface ApiPermissionRule {
  prefix: string;
  readScreens: number[];
  writeScreens: number[];
  reviewPostScreens?: number[];
}

const API_PERMISSION_RULES: ApiPermissionRule[] = [
  // Security / System Admin
  { prefix: "/licenses", readScreens: [900], writeScreens: [900] },
  { prefix: "/users", readScreens: [110, 1101, 113, 111], writeScreens: [110, 1101, 113] },
  { prefix: "/user-groups", readScreens: [110, 1101, 113], writeScreens: [110, 1101, 113] },
  { prefix: "/onyx/sessions", readScreens: [111], writeScreens: [111] },
  { prefix: "/audit-logs", readScreens: [114], writeScreens: [114] },
  { prefix: "/audit", readScreens: [114], writeScreens: [114] },
  { prefix: "/onyx/audit_logs", readScreens: [114], writeScreens: [114] },
  { prefix: "/print-log", readScreens: [121, 114, 60], writeScreens: [121, 60, 61, 62, 63, 21, 22] },
  { prefix: "/system/backup", readScreens: [115], writeScreens: [115] },
  { prefix: "/system/backups", readScreens: [115], writeScreens: [115] },
  { prefix: "/system/restore", readScreens: [115], writeScreens: [115] },
  { prefix: "/system/reset-database", readScreens: [115], writeScreens: [115] },
  { prefix: "/system/sessions", readScreens: [111], writeScreens: [111] },
  { prefix: "/role-permissions", readScreens: [110, 1101, 113, 60], writeScreens: [110, 1101, 113] },
  { prefix: "/main-server", readScreens: [120, 116], writeScreens: [120, 116] },
  { prefix: "/network-devices", readScreens: [119, 116], writeScreens: [119, 116] },
  { prefix: "/lan-devices", readScreens: [119, 116], writeScreens: [119, 116] },
  { prefix: "/settings", readScreens: [116, 120, 60, 61, 1], writeScreens: [116, 120] },
  { prefix: "/onyx/currencies", readScreens: [498, 116, 10, 21, 22, 60, 61], writeScreens: [498] },
  { prefix: "/currencies", readScreens: [498, 116, 10, 21, 22, 60, 61], writeScreens: [498] },
  { prefix: "/document-print-settings", readScreens: [117, 60, 61, 62, 63, 21, 22, 53, 70, 71, 72, 52, 73, 74, 75, 76, 77, 78, 10, 14, 20, 28, 31, 34, 40], writeScreens: [117] },
  { prefix: "/receipt-formats", readScreens: [118, 117, 60, 61, 62], writeScreens: [118, 117] },
  { prefix: "/printers", readScreens: [117, 118, 116, 60, 61, 62], writeScreens: [117, 118, 116, 60] },
  { prefix: "/central-printers", readScreens: [117, 118, 116, 60, 61, 62], writeScreens: [117, 118, 116, 60] },
  { prefix: "/printer-settings", readScreens: [117, 118, 116, 60, 61, 62], writeScreens: [117, 118, 116] },
  { prefix: "/print-config", readScreens: [117, 118, 116, 60, 61, 62], writeScreens: [117, 118, 116] },
  { prefix: "/branches", readScreens: [16, 116, 60, 61, 50, 53, 531, 80, 110, 1101, 113], writeScreens: [16] },
  { prefix: "/warehouses", readScreens: [16, 49, 491, 50, 501, 53, 531, 532, 54, 55, 61, 72, 73], writeScreens: [16, 49] },
  { prefix: "/onyx/branches", readScreens: [16, 116], writeScreens: [16] },
  { prefix: "/whatsapp-service", readScreens: [116, 65, 60], writeScreens: [116, 65, 60] },

  // Warehouse / Inventory
  { prefix: "/warehouse-variables", readScreens: [49, 491, 50, 53, 531, 60, 61], writeScreens: [49] },
  { prefix: "/units-of-measurement", readScreens: [51, 50, 60, 61, 72, 73, 531], writeScreens: [51] },
  { prefix: "/units", readScreens: [51, 50, 60, 61, 72, 73, 531], writeScreens: [51] },
  { prefix: "/item-types", readScreens: [511, 51, 50], writeScreens: [511] },
  { prefix: "/item-groups", readScreens: [512, 51, 50], writeScreens: [512] },
  { prefix: "/inventory-types", readScreens: [491, 49, 53, 531, 54], writeScreens: [491] },
  { prefix: "/warehouse-hub", readScreens: [531, 53, 532, 54], writeScreens: [531, 53, 54], reviewPostScreens: [531, 53, 54] },
  { prefix: "/products", readScreens: [50, 501, 53, 531, 532, 54, 55, 56, 57, 572, 60, 61, 62, 63, 64, 70, 72, 73], writeScreens: [50, 501] },
  { prefix: "/recipes", readScreens: [50, 501, 60, 67], writeScreens: [50, 501, 60] },
  { prefix: "/modifiers", readScreens: [50, 60, 67], writeScreens: [50, 60] },
  { prefix: "/categories", readScreens: [69, 50, 501, 51, 511, 512, 54, 57, 571, 60, 61, 62, 70, 72, 73], writeScreens: [69, 60] },
  { prefix: "/inventory/stocktake", readScreens: [54, 571, 57], writeScreens: [54] },
  { prefix: "/inventory/waste", readScreens: [55, 571, 57], writeScreens: [55] },
  { prefix: "/inventory/purchase-return", readScreens: [55, 75, 571], writeScreens: [55, 75] },
  { prefix: "/inventory/return-voucher", readScreens: [55, 53, 571], writeScreens: [55, 53] },
  { prefix: "/inventory/internal-request", readScreens: [532, 53, 571], writeScreens: [532, 53] },
  { prefix: "/inventory/issue-voucher", readScreens: [53, 531, 571], writeScreens: [53, 531] },
  { prefix: "/inventory/receipt-voucher", readScreens: [53, 531, 52, 571], writeScreens: [53, 531, 52] },
  { prefix: "/inventory/transfer", readScreens: [53, 531, 571], writeScreens: [53, 531] },
  { prefix: "/inventory/movement", readScreens: [53, 501, 571], writeScreens: [53, 501] },
  { prefix: "/inventory/movements", readScreens: [573, 572, 571, 57, 53, 501], writeScreens: [573] },
  { prefix: "/inventory/cancel-operation", readScreens: [573, 53], writeScreens: [573, 53] },
  { prefix: "/inventory/reports", readScreens: [57, 571, 572, 573], writeScreens: [57] },
  { prefix: "/inventory/summary", readScreens: [571, 501, 53, 54, 55, 532, 572, 56, 573, 57], writeScreens: [571] },
  { prefix: "/inventory/products", readScreens: [501, 50, 571, 54, 55, 56], writeScreens: [501, 50] },
  { prefix: "/inventory", readScreens: [571, 501, 53, 54, 55, 532, 572, 56, 573, 57, 50, 51, 52, 531], writeScreens: [501, 53, 54, 55, 532, 56] },

  // Sales & POS
  { prefix: "/orders", readScreens: [60, 61, 62, 63, 30, 301, 1, 66], writeScreens: [60, 61, 62] },
  { prefix: "/sales-invoices", readScreens: [61, 60, 62], writeScreens: [61, 60, 62] },
  { prefix: "/warehouse-invoices", readScreens: [61, 60, 62], writeScreens: [61], reviewPostScreens: [61] },
  { prefix: "/returns-summary", readScreens: [63, 60, 62, 301], writeScreens: [63, 60] },
  { prefix: "/returns", readScreens: [63, 60, 62], writeScreens: [63, 60] },
  { prefix: "/shifts", readScreens: [66, 60, 30, 301], writeScreens: [66, 60] },
  { prefix: "/cashier-boxes", readScreens: [66, 60, 12], writeScreens: [66, 60, 12] },
  { prefix: "/kds", readScreens: [60, 67], writeScreens: [60, 67] },
  { prefix: "/queue", readScreens: [60, 67], writeScreens: [60, 67] },
  { prefix: "/tables", readScreens: [67, 60], writeScreens: [67] },
  { prefix: "/customers", readScreens: [65, 60, 61, 62, 63, 64, 22, 30, 10, 14, 20, 34], writeScreens: [65, 60] },
  { prefix: "/staff-meals", readScreens: [691, 60, 62, 30, 301], writeScreens: [691, 60] },
  { prefix: "/reports/cashier-statement", readScreens: [30, 60, 66, 301], writeScreens: [30] },
  { prefix: "/reports", readScreens: [301, 30, 1, 60], writeScreens: [301] },
  { prefix: "/dashboard", readScreens: [1, 301, 14], writeScreens: [1] },

  // Purchases & Suppliers
  { prefix: "/purchases/dashboard", readScreens: [77, 70, 71, 72, 52, 73, 74, 75, 76, 78], writeScreens: [77] },
  { prefix: "/purchases/requests", readScreens: [70, 77], writeScreens: [70] },
  { prefix: "/purchases/auto-reorder", readScreens: [70, 77], writeScreens: [70] },
  { prefix: "/purchases/rfqs", readScreens: [71, 77], writeScreens: [71] },
  { prefix: "/purchases/orders", readScreens: [72, 77, 52], writeScreens: [72], reviewPostScreens: [72] },
  { prefix: "/purchases/grn", readScreens: [52, 77, 53], writeScreens: [52] },
  { prefix: "/purchases/invoices", readScreens: [73, 77], writeScreens: [73] },
  { prefix: "/purchases/payments", readScreens: [75, 77], writeScreens: [75] },
  { prefix: "/purchases/returns", readScreens: [75, 77], writeScreens: [75] },
  { prefix: "/purchases/contracts", readScreens: [78, 77], writeScreens: [78] },
  { prefix: "/purchases/analytics", readScreens: [78, 76, 77], writeScreens: [78] },
  { prefix: "/purchases/reports", readScreens: [76, 77, 78], writeScreens: [76] },
  { prefix: "/purchases", readScreens: [73, 72, 74, 52, 77], writeScreens: [73, 72] },
  { prefix: "/suppliers", readScreens: [74, 70, 71, 72, 73, 75, 76, 77, 78, 52, 60, 21, 22, 14, 20, 34, 50], writeScreens: [74, 70, 71, 72, 52, 73, 75, 78] },
  { prefix: "/employees", readScreens: [80, 86, 110, 1101, 113, 60], writeScreens: [80, 86] },

  // Accounting & Safes & Expenses
  { prefix: "/accounting/dashboard-stats", readScreens: [14, 10, 20, 21, 22, 31, 34], writeScreens: [14] },
  { prefix: "/accounting/opening-balances", readScreens: [15, 10], writeScreens: [15] },
  { prefix: "/accounting/cost-centers", readScreens: [11, 10, 14, 20, 201, 21, 22, 28, 31, 32, 33, 34], writeScreens: [11] },
  { prefix: "/accounting/journal-entries", readScreens: [20, 201, 40, 41, 42, 34, 14], writeScreens: [20, 201], reviewPostScreens: [40, 41, 42, 20, 201] },
  { prefix: "/accounting/manual-entries", readScreens: [201, 20], writeScreens: [201, 20] },
  { prefix: "/accounting/vouchers", readScreens: [21, 22, 24, 25, 26, 27, 41, 42, 14, 34, 298, 299, 300], writeScreens: [21, 22, 24, 25, 26, 27, 298, 299, 300], reviewPostScreens: [41, 42, 21, 22] },
  { prefix: "/accounting/bank-accounts", readScreens: [28, 24, 25, 26, 27, 10, 14], writeScreens: [28, 24, 25, 26, 27] },
  { prefix: "/accounting/transfers", readScreens: [28, 12], writeScreens: [28] },
  { prefix: "/accounting/fixed-assets", readScreens: [13, 10], writeScreens: [13] },
  { prefix: "/accounting/run-depreciation", readScreens: [13], writeScreens: [13] },
  { prefix: "/accounting/fiscal-periods", readScreens: [40, 14], writeScreens: [40], reviewPostScreens: [40] },
  { prefix: "/accounting/trial-balance", readScreens: [31, 32, 33, 34, 14], writeScreens: [31] },
  { prefix: "/accounting/reports", readScreens: [31, 32, 33, 34, 14], writeScreens: [34] },
  { prefix: "/accounting/statement", readScreens: [30, 34, 10, 65, 74], writeScreens: [34] },
  { prefix: "/accounting/accounts", readScreens: [10, 11, 12, 13, 14, 15, 20, 201, 21, 22, 24, 25, 26, 27, 28, 30, 31, 32, 33, 34, 40, 41, 42, 211, 298, 299, 300], writeScreens: [10] },
  { prefix: "/accounting", readScreens: [14, 10, 11, 12, 13, 15, 20, 201, 21, 22, 24, 25, 26, 27, 28, 31, 32, 33, 34, 40, 41, 42, 298, 299, 300], writeScreens: [10, 11, 12, 13, 15, 20, 201, 21, 22, 28, 40] },
  { prefix: "/safes", readScreens: [12, 21, 22, 60, 61, 66, 75, 211, 14], writeScreens: [12] },
  { prefix: "/expenses", readScreens: [211, 21, 14, 301], writeScreens: [211, 21] },

  // HR & Payroll
  { prefix: "/hr/salaries", readScreens: [82, 85], writeScreens: [82] },
  { prefix: "/hr/salary-statement", readScreens: [82, 85], writeScreens: [82] },
  { prefix: "/hr/attendance", readScreens: [81, 85], writeScreens: [81] },
  { prefix: "/hr/loans", readScreens: [83, 85], writeScreens: [83] },
  { prefix: "/hr/leaves", readScreens: [84, 85], writeScreens: [84] },
  { prefix: "/hr/tools", readScreens: [84, 83, 80], writeScreens: [84, 83] },
  { prefix: "/hr/meal-deductions", readScreens: [82, 83, 60], writeScreens: [82, 83, 60] },
  { prefix: "/hr/employees", readScreens: [80, 81, 82, 83, 84, 85, 86, 60, 61, 110], writeScreens: [80, 86] },
  { prefix: "/hr/departments", readScreens: [80, 86, 110], writeScreens: [80, 86] },
  { prefix: "/hr/reports", readScreens: [85], writeScreens: [85] },
  { prefix: "/hr", readScreens: [80, 81, 82, 83, 84, 85, 86, 60], writeScreens: [80, 81, 82, 83, 84, 86] },
];

export function enforceApiPermissions(req: any, res: any, next: any) {
  const pathStr = String(req.path || req.url || "").split("?")[0];

  // Always allow public / auth / health endpoints
  if (PUBLIC_API_PREFIXES.some((p) => pathStr === p || pathStr.startsWith(p))) {
    return next();
  }

  // Allow GET /settings publicly (needed for /login branding before auth)
  if (pathStr === "/settings" && req.method === "GET") {
    return next();
  }

  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "انتهت الجلسة أو غير مصرح، يرجى تسجيل الدخول", code: "unauthorized" });
  }

  const isDev = user.role === "developer" || String(user.username || "").toLowerCase() === "developer";
  if (isDev) {
    return next();
  }

  const matched = API_PERMISSION_RULES.find((r) => pathStr === r.prefix || pathStr.startsWith(r.prefix + "/"));
  if (!matched) {
    return next();
  }

  const method = String(req.method || "GET").toUpperCase();
  const isPostOrReview = /\/(post|unpost|reverse|approve|review|close|convert)$/.test(pathStr);

  if (method === "GET" || method === "HEAD") {
    const ok = checkUserScreenPermission(user, matched.readScreens, "can_view");
    if (!ok) {
      return res.status(403).json({ error: "عفواً، ليس لديك صلاحية الوصول إلى هذه الشاشة أو البيانات", code: "screen_forbidden" });
    }
    return next();
  }

  if (isPostOrReview && matched.reviewPostScreens) {
    const okReview = checkUserScreenPermission(user, matched.reviewPostScreens, "can_post") || checkUserScreenPermission(user, matched.reviewPostScreens, "can_review");
    if (!okReview) {
      return res.status(403).json({ error: "عفواً، ليس لديك صلاحية المراجعة أو الترحيل في هذه الشاشة", code: "action_forbidden" });
    }
    return next();
  }

  if (method === "POST") {
    if ((pathStr === "/staff-meals/check-eligibility" || pathStr === "/staff-meals/record") && toBool(user.perm_pos_staff_meals)) {
      if (checkUserScreenPermission(user, [60, 691], "can_check") || checkUserScreenPermission(user, [60, 691], "can_view")) {
        return next();
      }
    }
    if (pathStr.startsWith("/products") && toBool(user.perm_pos_add_product)) {
      const permState = getUserScreenPermissionsMap(user);
      if (!permState.hasCustomPermissions && checkUserScreenPermission(user, [60], "can_check")) {
        return next();
      }
    }
    if (pathStr.startsWith("/categories") && toBool(user.perm_pos_add_category)) {
      const permState = getUserScreenPermissionsMap(user);
      if (!permState.hasCustomPermissions && checkUserScreenPermission(user, [60], "can_check")) {
        return next();
      }
    }
    const ok = checkUserScreenPermission(user, matched.writeScreens, "can_add");
    if (!ok) {
      return res.status(403).json({ error: "عفواً، ليس لديك صلاحية الإضافة في هذه الشاشة", code: "action_forbidden" });
    }
    return next();
  }

  if (method === "PUT" || method === "PATCH") {
    const ok = checkUserScreenPermission(user, matched.writeScreens, "can_edit");
    if (!ok) {
      return res.status(403).json({ error: "عفواً، ليس لديك صلاحية التعديل في هذه الشاشة", code: "action_forbidden" });
    }
    return next();
  }

  if (method === "DELETE") {
    const ok = checkUserScreenPermission(user, matched.writeScreens, "can_delete");
    if (!ok) {
      return res.status(403).json({ error: "عفواً، ليس لديك صلاحية الحذف في هذه الشاشة", code: "action_forbidden" });
    }
    return next();
  }

  return next();
}
