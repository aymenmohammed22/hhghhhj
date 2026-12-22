import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Star,
  Plus,
  Trash2,
  Printer,
  Search,
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  Save,
  RotateCcw,
  LogOut,
  Pencil,
  FilePlus2,
  X,
  Barcode,
  FileSpreadsheet,
  Truck,
  Landmark,
  AlertCircle,
  Download,
  Calculator,
  History,
  Warehouse,
  Info,
  ListFilter,
  ShoppingCart,
  Undo2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { generatePurchaseInvoiceA4Html } from "@/lib/printUtils";
import { useSystemCurrency } from "@/lib/currency";

interface HorizontalPurchaseInvoiceProps {
  suppliers: any[];
  products: any[];
  orders: any[];
  grns: any[];
  invoices: any[];
  docPrintSettings?: any;
  initialInvoiceId?: number | null;
  onExit: () => void;
  onPreviewHtml: (title: string, html: string) => void;
  onRefreshAll: () => void;
  onUnpostInvoice?: (invoiceId: number) => void;
}

export interface InvoiceLineItem {
  _key: string;
  product_id: string;
  product_code: string;
  product_name: string;
  category_name: string;
  unit: string;
  warehouse_id: number;
  quantity: number;
  bonus_qty: number;
  unit_price: number;
  discount_percent: number;
  discount_amount: number;
  expiry_date: string;
  batch_number: string;
  serial_numbers: string[];
  tax_rate: number;
  tax_amount: number;
  new_selling_price: string;
  update_selling_price: boolean;
  notes: string;
  current_cost: number;
  current_price: number;
}

export interface LandedExpenseRow {
  _key: string;
  expense_type: string;
  description: string;
  reference_no: string;
  beneficiary_name: string;
  supplier_id: string;
  payment_method: string;
  safe_id: string;
  currency: string;
  exchange_rate: number;
  amount: number;
  allocation_method: "by_value" | "by_qty" | "equal";
  notes: string;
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

async function apiSend(url: string, method: "POST" | "PUT" | "DELETE", body?: any) {
  const r = await fetchAuth(url, {
    method,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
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

function genKey(prefix = "r") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function fmtNum(n?: number | null, dec = 2) {
  return Number(n ?? 0).toLocaleString("en-US", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function createEmptyLine(warehouseId = 1, defaultTaxRate = 0): InvoiceLineItem {
  return {
    _key: genKey("item"),
    product_id: "",
    product_code: "",
    product_name: "",
    category_name: "",
    unit: "حبة",
    warehouse_id: warehouseId,
    quantity: 1,
    bonus_qty: 0,
    unit_price: 0,
    discount_percent: 0,
    discount_amount: 0,
    expiry_date: "",
    batch_number: "",
    serial_numbers: [],
    tax_rate: defaultTaxRate,
    tax_amount: 0,
    new_selling_price: "",
    update_selling_price: false,
    notes: "",
    current_cost: 0,
    current_price: 0,
  };
}

function createEmptyExpense(kind: "paid" | "unpaid", currency = "YER", rate = 1, safeId = ""): LandedExpenseRow {
  return {
    _key: genKey("exp"),
    expense_type: kind === "unpaid" ? "شحن ونقل" : "تحميل وتنزيل",
    description: "",
    reference_no: "",
    beneficiary_name: "",
    supplier_id: "",
    payment_method: kind === "paid" ? "cash" : "credit",
    safe_id: safeId,
    currency,
    exchange_rate: rate,
    amount: 0,
    allocation_method: "by_value",
    notes: "",
  };
}

const PAYMENT_OPTIONS = [
  { value: "cash", code: "1", label: "1-نقداً" },
  { value: "check", code: "2", label: "2-شيك" },
  { value: "credit", code: "3", label: "3-أجل" },
  { value: "card", code: "8", label: "8-بطاقة ائتمان" },
  { value: "bank_transfer", code: "9", label: "9-حواله" },
];

const STATUS_OPTIONS = [
  { value: "final", label: "1-نهائي" },
  { value: "draft", label: "2-مسودة" },
  { value: "approved", label: "3-معتمد" },
];

const EXPENSE_TYPES = [
  "شحن ونقل",
  "جمارك ورسوم",
  "تخليص جمركي",
  "تحميل وتنزيل",
  "تأمين بضاعة",
  "أرضيات وتخزين",
  "عمولة وسيط",
  "مصاريف أخرى",
];

type HeaderTab = "main" | "extra" | "details" | "unpaid_costs" | "paid_costs" | "bulk_items";
type GridSubTab = "qty_price" | "cost_details" | "price_adjust";
type InfoSubTab = "details" | "wh_qty" | "movements" | "item_card";
type EditorMode = "new" | "view" | "edit";

export const HorizontalPurchaseInvoice: React.FC<HorizontalPurchaseInvoiceProps> = ({
  suppliers,
  products,
  orders,
  grns,
  invoices,
  docPrintSettings,
  initialInvoiceId = null,
  onExit,
  onPreviewHtml,
  onRefreshAll,
  onUnpostInvoice,
}) => {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { currency: sysCurrency } = useSystemCurrency();

  // Lookups from real SQLite backend
  const { data: lookups, refetch: refetchLookups } = useQuery({
    queryKey: ["purchases-lookups"],
    queryFn: () => apiGet("/api/purchases/lookups"),
    staleTime: 30_000,
  });

  const branches: any[] = lookups?.branches?.length ? lookups.branches : [];
  const warehouses: any[] = lookups?.warehouses?.length ? lookups.warehouses : [];
  const safes: any[] = lookups?.safes?.length ? lookups.safes : [];
  const currencies: any[] = lookups?.currencies?.length ? lookups.currencies : [];
  const costCenters: any[] = lookups?.cost_centers?.length ? lookups.cost_centers : [];
  const delegates: any[] = lookups?.delegates?.length ? lookups.delegates : [];
  const categories: any[] = lookups?.categories?.length ? lookups.categories : [];
  const unitsList: any[] = lookups?.units?.length ? lookups.units : [];
  const defaultCurrency = lookups?.default_currency || sysCurrency || "YER";
  const defaultBusinessDate = lookups?.business_date || new Date().toISOString().slice(0, 10);

  const [isFavorite, setIsFavorite] = useState(false);
  useEffect(() => {
    if (lookups && typeof lookups.is_favorite === "boolean") {
      setIsFavorite(lookups.is_favorite);
    }
  }, [lookups?.is_favorite]);

  // View / Mode state
  const [mode, setMode] = useState<EditorMode>(initialInvoiceId ? "view" : "new");
  const [editingId, setEditingId] = useState<number | null>(initialInvoiceId ?? null);
  const [invoiceNumber, setInvoiceNumber] = useState<string>("");
  const [headerTab, setHeaderTab] = useState<HeaderTab>("main");
  const [gridSubTab, setGridSubTab] = useState<GridSubTab>("qty_price");
  const [infoSubTab, setInfoSubTab] = useState<InfoSubTab>("details");
  const [splitMode, setSplitMode] = useState<"balanced" | "expand_left" | "expand_right">("balanced");

  // Header Form
  const [branchId, setBranchId] = useState<number>(1);
  const [warehouseId, setWarehouseId] = useState<number>(1);
  const [supplierId, setSupplierId] = useState<string>("");
  const [supplierSearch, setSupplierSearch] = useState<string>("");
  const [showSupplierDrop, setShowSupplierDrop] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState<string>(defaultBusinessDate);
  const [dueDate, setDueDate] = useState<string>(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [status, setStatus] = useState<string>("final");
  const [paymentMethod, setPaymentMethod] = useState<string>("credit");
  const [safeId, setSafeId] = useState<string>("");
  const [currency, setCurrency] = useState<string>(defaultCurrency);
  const [exchangeRate, setExchangeRate] = useState<number>(1);
  const [manualRef, setManualRef] = useState<string>("");
  const [detailsText, setDetailsText] = useState<string>("");
  const [extraNotes, setExtraNotes] = useState<string>("");
  const [supplierInvoiceDate, setSupplierInvoiceDate] = useState<string>("");
  const [shippingRef, setShippingRef] = useState<string>("");
  const [invoiceType, setInvoiceType] = useState<string>("purchase");
  const [poId, setPoId] = useState<string>("");
  const [grnId, setGrnId] = useState<string>("");
  const [includeLandedCosts, setIncludeLandedCosts] = useState<boolean>(false);
  const [applyItemDiscount, setApplyItemDiscount] = useState<boolean>(true);
  const [costCenterId, setCostCenterId] = useState<string>("");
  const [delegateId, setDelegateId] = useState<string>("");
  const [delegateName, setDelegateName] = useState<string>("");
  const [checkNumber, setCheckNumber] = useState<string>("");
  const [bankName, setBankName] = useState<string>("");
  const [paidAmountOverride, setPaidAmountOverride] = useState<string>("");

  // Totals controls
  const [headerDiscount, setHeaderDiscount] = useState<number>(0);
  const [headerDiscountPct, setHeaderDiscountPct] = useState<number>(0);
  const [taxRate, setTaxRate] = useState<number>(0);
  const [taxAmountManual, setTaxAmountManual] = useState<number | null>(null);
  const [discountAfterTax, setDiscountAfterTax] = useState<number>(0);

  // Grid & Landed expenses
  const [items, setItems] = useState<InvoiceLineItem[]>(() => [createEmptyLine(1, 0), createEmptyLine(1, 0), createEmptyLine(1, 0), createEmptyLine(1, 0)]);
  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);
  const [unpaidExpenses, setUnpaidExpenses] = useState<LandedExpenseRow[]>([]);
  const [paidExpenses, setPaidExpenses] = useState<LandedExpenseRow[]>([]);

  // Bulk / product picker helper
  const [bulkSearch, setBulkSearch] = useState("");
  const [bulkGroupFilter, setBulkGroupFilter] = useState("");
  const [rowPickerIndex, setRowPickerIndex] = useState<number | null>(null);
  const [rowPickerQuery, setRowPickerQuery] = useState("");

  // Modals
  const [snModalRow, setSnModalRow] = useState<number | null>(null);
  const [snInput, setSnInput] = useState("");
  const [snBulkInput, setSnBulkInput] = useState("");
  const [quickSupplierOpen, setQuickSupplierOpen] = useState(false);
  const [quickSupForm, setQuickSupForm] = useState({ name: "", phone: "", mobile_number: "", address: "", tax_number: "", payment_terms: "30 يوم" });
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [browseModalOpen, setBrowseModalOpen] = useState(false);
  const [browseQuery, setBrowseQuery] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  // Backup snapshot for Revert ("تراجع")
  const snapshotRef = useRef<any>(null);

  const isReadOnly = mode === "view";

  // Sync defaults once lookups load on new invoice
  useEffect(() => {
    if (!lookups || mode !== "new" || editingId) return;
    if (branches.length > 0 && !branches.some((b) => Number(b.id) === Number(branchId))) {
      setBranchId(Number(branches[0].id));
    }
    if (warehouses.length > 0 && !warehouses.some((w) => Number(w.id) === Number(warehouseId))) {
      const defWh = Number(warehouses[0].id);
      setWarehouseId(defWh);
      setItems((prev) => prev.map((it) => (it.product_id ? it : { ...it, warehouse_id: defWh })));
    }
    if (safes.length > 0 && !safeId && paymentMethod !== "credit") {
      setSafeId(String(safes[0].id));
    }
    if (defaultCurrency && !currency) {
      setCurrency(defaultCurrency);
    }
    if (defaultBusinessDate && !invoiceDate) {
      setInvoiceDate(defaultBusinessDate);
    }
  }, [lookups, mode, editingId]);

  // Populate editor from an invoice record
  const loadInvoiceIntoForm = useCallback((inv: any, targetMode: EditorMode = "view") => {
    if (!inv) return;
    setEditingId(Number(inv.id));
    setInvoiceNumber(inv.invoice_number || "");
    setBranchId(Number(inv.branch_id) || Number(branches[0]?.id) || 1);
    const invWh = Number(inv.warehouse_id) || Number(warehouses[0]?.id) || 1;
    setWarehouseId(invWh);
    setSupplierId(inv.supplier_id ? String(inv.supplier_id) : "");
    setSupplierSearch(inv.supplier_name || "");
    setInvoiceDate(inv.invoice_date || defaultBusinessDate);
    setDueDate(inv.due_date || defaultBusinessDate);
    setStatus(inv.status || "final");
    const loadedPm = String(inv.payment_method || "credit");
    const loadedPaid = Number(inv.paid_amount) || 0;
    setPaymentMethod(loadedPm);
    setSafeId(
      loadedPm === "credit" && loadedPaid <= 0
        ? ""
        : inv.safe_id
        ? String(inv.safe_id)
        : safes[0]?.id
        ? String(safes[0].id)
        : ""
    );
    setCurrency(inv.currency || defaultCurrency);
    setExchangeRate(Number(inv.exchange_rate) || 1);
    setManualRef(inv.manual_ref || inv.supplier_invoice_ref || "");
    setDetailsText(inv.details_notes || inv.notes || "");
    setExtraNotes(inv.extra_details || "");
    setSupplierInvoiceDate(inv.supplier_invoice_date || "");
    setShippingRef(inv.shipping_ref || "");
    setInvoiceType(inv.invoice_type || "purchase");
    setPoId(inv.po_id ? String(inv.po_id) : "");
    setGrnId(inv.grn_id ? String(inv.grn_id) : "");
    setIncludeLandedCosts(Boolean(inv.include_landed_costs));
    setApplyItemDiscount(inv.apply_item_discount !== false);
    setCostCenterId(inv.cost_center_id ? String(inv.cost_center_id) : "");
    setDelegateId(inv.delegate_id ? String(inv.delegate_id) : "");
    setDelegateName(inv.delegate_name || "");
    setCheckNumber(inv.check_number || "");
    setBankName(inv.bank_name || "");
    setPaidAmountOverride(inv.paid_amount !== undefined && inv.paid_amount !== null ? String(inv.paid_amount) : "");
    setHeaderDiscount(Number(inv.discount) || 0);
    setHeaderDiscountPct(Number(inv.discount_percent) || 0);
    setTaxRate(Number(inv.tax_rate) || 0);
    setTaxAmountManual(Number(inv.tax) > 0 && !(Number(inv.tax_rate) > 0) ? Number(inv.tax) : null);
    setDiscountAfterTax(Number(inv.discount_after_tax) || 0);

    const mappedItems: InvoiceLineItem[] = (Array.isArray(inv.items) ? inv.items : []).map((it: any) => {
      const prod = products.find((p: any) => String(p.id) === String(it.product_id));
      return {
        _key: genKey("item"),
        product_id: it.product_id ? String(it.product_id) : "",
        product_code: it.product_code || (prod?.number !== undefined ? String(prod.number) : "") || "",
        product_name: it.product_name || prod?.name || "",
        category_name: it.category_name || prod?.categoryName || "",
        unit: it.unit || prod?.unit || "حبة",
        warehouse_id: Number(it.warehouse_id) || invWh,
        quantity: Number(it.quantity) || 0,
        bonus_qty: Number(it.bonus_qty) || 0,
        unit_price: Number(it.unit_price) || 0,
        discount_percent: Number(it.discount_percent) || 0,
        discount_amount: Number(it.discount_amount ?? it.discount) || 0,
        expiry_date: it.expiry_date || "",
        batch_number: it.batch_number || "",
        serial_numbers: Array.isArray(it.serial_numbers) ? it.serial_numbers : [],
        tax_rate: Number(it.tax_rate) || 0,
        tax_amount: Number(it.tax_amount ?? it.tax) || 0,
        new_selling_price: it.new_selling_price !== null && it.new_selling_price !== undefined ? String(it.new_selling_price) : (prod?.price !== undefined ? String(prod.price) : ""),
        update_selling_price: Boolean(it.update_selling_price),
        notes: it.notes || "",
        current_cost: Number(prod?.cost ?? it.unit_price ?? 0),
        current_price: Number(prod?.price ?? 0),
      };
    });
    setItems(mappedItems.length > 0 ? mappedItems : [createEmptyLine(invWh, 0)]);

    const mapExp = (arr: any[], kind: "paid" | "unpaid"): LandedExpenseRow[] =>
      (Array.isArray(arr) ? arr : []).map((e: any) => ({
        _key: genKey("exp"),
        expense_type: e.expense_type || (kind === "unpaid" ? "شحن ونقل" : "تحميل وتنزيل"),
        description: e.description || "",
        reference_no: e.reference_no || "",
        beneficiary_name: e.beneficiary_name || "",
        supplier_id: e.supplier_id ? String(e.supplier_id) : "",
        payment_method: e.payment_method || (kind === "paid" ? "cash" : "credit"),
        safe_id: e.safe_id ? String(e.safe_id) : "",
        currency: e.currency || defaultCurrency,
        exchange_rate: Number(e.exchange_rate) || 1,
        amount: Number(e.amount) || 0,
        allocation_method: e.allocation_method || "by_value",
        notes: e.notes || "",
      }));

    setUnpaidExpenses(mapExp(inv.unpaid_expenses, "unpaid"));
    setPaidExpenses(mapExp(inv.paid_expenses, "paid"));
    setActiveRowIndex(0);
    setMode(targetMode);
    snapshotRef.current = inv;
  }, [branches, warehouses, safes, products, defaultCurrency, defaultBusinessDate]);

  // Initial load if initialInvoiceId passed
  useEffect(() => {
    if (!initialInvoiceId) return;
    const found = invoices.find((i: any) => Number(i.id) === Number(initialInvoiceId));
    if (found) {
      loadInvoiceIntoForm(found, "view");
    } else {
      apiGet(`/api/purchases/invoices/${initialInvoiceId}`)
        .then((inv) => loadInvoiceIntoForm(inv, "view"))
        .catch(() => {});
    }
  }, [initialInvoiceId]);

  // Start new blank invoice (F5)
  const resetToNewInvoice = useCallback(() => {
    const defBranch = branches[0]?.id ? Number(branches[0].id) : 1;
    const defWh = warehouses[0]?.id ? Number(warehouses[0].id) : 1;
    const defSafe = safes[0]?.id ? String(safes[0].id) : "";
    const defCurObj = currencies.find((c) => c.type === "local") || currencies[0];
    setEditingId(null);
    setInvoiceNumber("");
    setBranchId(defBranch);
    setWarehouseId(defWh);
    setSupplierId("");
    setSupplierSearch("");
    setInvoiceDate(defaultBusinessDate);
    setDueDate(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
    setStatus("final");
    setPaymentMethod("credit");
    setSafeId("");
    setCurrency(defCurObj?.symbol || defaultCurrency);
    setExchangeRate(Number(defCurObj?.exchange_rate) || 1);
    setManualRef("");
    setDetailsText("");
    setExtraNotes("");
    setSupplierInvoiceDate("");
    setShippingRef("");
    setInvoiceType("purchase");
    setPoId("");
    setGrnId("");
    setIncludeLandedCosts(false);
    setApplyItemDiscount(true);
    setCostCenterId("");
    setDelegateId("");
    setDelegateName("");
    setCheckNumber("");
    setBankName("");
    setPaidAmountOverride("");
    setHeaderDiscount(0);
    setHeaderDiscountPct(0);
    setTaxRate(0);
    setTaxAmountManual(null);
    setDiscountAfterTax(0);
    setItems([createEmptyLine(defWh, 0), createEmptyLine(defWh, 0), createEmptyLine(defWh, 0), createEmptyLine(defWh, 0)]);
    setUnpaidExpenses([]);
    setPaidExpenses([]);
    setActiveRowIndex(0);
    setHeaderTab("main");
    setGridSubTab("qty_price");
    setMode("new");
    snapshotRef.current = null;
  }, [branches, warehouses, safes, currencies, defaultCurrency, defaultBusinessDate]);

  // Selected supplier & balance query
  const selectedSupplier = useMemo(
    () => suppliers.find((s: any) => String(s.id) === String(supplierId)),
    [suppliers, supplierId]
  );

  const { data: supplierBalanceData } = useQuery({
    queryKey: ["purchase-supplier-balance", supplierId, currency, exchangeRate],
    queryFn: () =>
      apiGet(`/api/purchases/supplier-balance/${supplierId}?currency=${encodeURIComponent(currency)}&exchange_rate=${exchangeRate}`),
    enabled: Boolean(supplierId && !isNaN(Number(supplierId))),
    staleTime: 10_000,
  });

  // Active row & live item intelligence query
  const activeItem = items[activeRowIndex] || null;
  const activeProductId = activeItem?.product_id ? Number(activeItem.product_id) : null;
  const activeWarehouseId = activeItem?.warehouse_id || warehouseId || 1;

  const { data: itemIntel } = useQuery({
    queryKey: ["purchase-item-intel", activeProductId, activeWarehouseId, supplierId, currency, exchangeRate],
    queryFn: () =>
      apiGet(
        `/api/purchases/item-intelligence/${activeProductId}?warehouse_id=${activeWarehouseId}${
          supplierId ? `&supplier_id=${supplierId}` : ""
        }&currency=${encodeURIComponent(currency)}&exchange_rate=${exchangeRate}`
      ),
    enabled: Boolean(activeProductId && !isNaN(activeProductId)),
    staleTime: 10_000,
  });

  // Live financial calculations & landed cost allocation
  const calc = useMemo(() => {
    const invRate = Math.max(0.0001, Number(exchangeRate) || 1);
    const unpaidTotal = unpaidExpenses.reduce((s, e) => s + (Number(e.amount) || 0) * ((Number(e.exchange_rate) || invRate) / invRate), 0);
    const paidTotal = paidExpenses.reduce((s, e) => s + (Number(e.amount) || 0) * ((Number(e.exchange_rate) || invRate) / invRate), 0);
    const landedTotal = unpaidTotal + paidTotal;

    let grossSubtotal = 0;
    let lineDiscountsTotal = 0;
    let bonusDiscount = 0;
    let totalPieces = 0;
    let sumItemTax = 0;

    const lineCalcs = items.map((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      const bonus = Math.max(0, Number(it.bonus_qty) || 0);
      const price = Math.max(0, Number(it.unit_price) || 0);
      const lineGross = qty * price;
      const discAmt = applyItemDiscount ? Math.min(lineGross, Math.max(0, Number(it.discount_amount) || 0)) : 0;
      const subAfterDisc = Math.max(0, lineGross - discAmt);
      const lineTax = it.tax_amount > 0 ? it.tax_amount : (taxRate > 0 ? (subAfterDisc * taxRate) / 100 : 0);

      if (it.product_id || it.product_name.trim()) {
        grossSubtotal += lineGross;
        lineDiscountsTotal += discAmt;
        bonusDiscount += bonus * price;
        totalPieces += qty + bonus;
        sumItemTax += lineTax;
      }

      return {
        qty,
        bonus,
        price,
        lineGross,
        discAmt,
        subAfterDisc,
        lineTax,
        lineTotalInclTax: subAfterDisc + lineTax,
      };
    });

    const subtotalAfterLineDisc = Math.max(0, grossSubtotal - lineDiscountsTotal);
    const hDisc = Math.min(subtotalAfterLineDisc, Math.max(0, Number(headerDiscount) || 0));
    const taxableBase = Math.max(0, subtotalAfterLineDisc - hDisc);
    const computedTax =
      taxAmountManual !== null
        ? Math.max(0, taxAmountManual)
        : taxRate > 0
        ? (taxableBase * taxRate) / 100
        : sumItemTax;
    const discAfterTax = Math.max(0, Number(discountAfterTax) || 0);
    const netTotal = Math.max(0, taxableBase + computedTax - discAfterTax);

    // Allocation across active item rows
    const validLines = lineCalcs.map((lc, i) => ({
      ...lc,
      valid: Boolean(items[i]?.product_id || items[i]?.product_name.trim()),
    }));
    const validCount = Math.max(1, validLines.filter((l) => l.valid).length);
    const totalVal = validLines.reduce((s, l) => s + (l.valid ? l.subAfterDisc : 0), 0);
    const totalQtyAll = validLines.reduce((s, l) => s + (l.valid ? l.qty + l.bonus : 0), 0);
    const allocMethod = unpaidExpenses[0]?.allocation_method || paidExpenses[0]?.allocation_method || "by_value";

    const rows = validLines.map((l) => {
      if (!l.valid) {
        return { ...l, allocUnpaid: 0, allocPaid: 0, allocTotal: 0, landedUnitCost: l.price, landedLineTotal: l.subAfterDisc };
      }
      let w = 1 / validCount;
      if (allocMethod === "by_qty" && totalQtyAll > 0) w = (l.qty + l.bonus) / totalQtyAll;
      else if (totalVal > 0) w = l.subAfterDisc / totalVal;
      else if (totalQtyAll > 0) w = (l.qty + l.bonus) / totalQtyAll;

      const allocUnpaid = unpaidTotal * w;
      const allocPaid = paidTotal * w;
      const allocTotal = allocUnpaid + allocPaid;
      const denom = l.qty + l.bonus;
      const landedUnitCost = denom > 0 ? (l.subAfterDisc + (includeLandedCosts ? allocTotal : 0)) / denom : l.price;
      const landedLineTotal = l.subAfterDisc + (includeLandedCosts ? allocTotal : 0);
      return { ...l, allocUnpaid, allocPaid, allocTotal, landedUnitCost, landedLineTotal };
    });

    return {
      rows,
      grossSubtotal,
      lineDiscountsTotal,
      bonusDiscount,
      subtotalAfterLineDisc,
      hDisc,
      taxableBase,
      computedTax,
      unpaidTotal,
      paidTotal,
      landedTotal,
      discAfterTax,
      netTotal,
      totalPieces,
    };
  }, [items, unpaidExpenses, paidExpenses, exchangeRate, applyItemDiscount, includeLandedCosts, headerDiscount, taxRate, taxAmountManual, discountAfterTax]);

  // Row helper updaters
  const updateItem = (idx: number, patch: Partial<InvoiceLineItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const selectProductForRow = (idx: number, prod: any) => {
    if (!prod) return;
    const price = Number(prod.cost) || 0;
    const row = items[idx];
    const qty = Math.max(1, Number(row?.quantity) || 1);
    const gross = qty * price;
    const lineTax = taxRate > 0 ? Number(((gross * taxRate) / 100).toFixed(2)) : 0;
    updateItem(idx, {
      product_id: String(prod.id),
      product_code: prod.number !== undefined && prod.number !== null ? String(prod.number) : prod.barcode || "",
      product_name: prod.name || "",
      category_name: prod.categoryName || categories.find((c) => Number(c.id) === Number(prod.categoryId))?.name || "",
      unit: prod.unit || unitsList[0]?.name || "حبة",
      unit_price: price,
      quantity: qty,
      tax_rate: taxRate,
      tax_amount: lineTax,
      current_cost: Number(prod.cost) || 0,
      current_price: Number(prod.price) || 0,
      new_selling_price: prod.price !== undefined ? String(prod.price) : "",
    });
    setActiveRowIndex(idx);
    setRowPickerIndex(null);
    setRowPickerQuery("");
    // Auto-add blank row when filling the last row
    if (idx === items.length - 1) {
      setItems((prev) => [...prev, createEmptyLine(warehouseId, taxRate)]);
    }
  };

  const handleQtyChange = (idx: number, qty: number) => {
    const it = items[idx];
    const gross = qty * (Number(it.unit_price) || 0);
    const discAmt = it.discount_percent > 0 ? Number(((gross * it.discount_percent) / 100).toFixed(2)) : it.discount_amount;
    const sub = Math.max(0, gross - discAmt);
    const taxAmt = it.tax_rate > 0 ? Number(((sub * it.tax_rate) / 100).toFixed(2)) : it.tax_amount;
    updateItem(idx, { quantity: qty, discount_amount: discAmt, tax_amount: taxAmt });
  };

  const handlePriceChange = (idx: number, price: number) => {
    const it = items[idx];
    const gross = (Number(it.quantity) || 0) * price;
    const discAmt = it.discount_percent > 0 ? Number(((gross * it.discount_percent) / 100).toFixed(2)) : it.discount_amount;
    const sub = Math.max(0, gross - discAmt);
    const taxAmt = it.tax_rate > 0 ? Number(((sub * it.tax_rate) / 100).toFixed(2)) : it.tax_amount;
    updateItem(idx, { unit_price: price, discount_amount: discAmt, tax_amount: taxAmt });
  };

  const handleLineDiscPct = (idx: number, pct: number) => {
    const it = items[idx];
    const safePct = Math.max(0, Math.min(100, pct));
    const gross = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
    const discAmt = Number(((gross * safePct) / 100).toFixed(2));
    const sub = Math.max(0, gross - discAmt);
    const taxAmt = it.tax_rate > 0 ? Number(((sub * it.tax_rate) / 100).toFixed(2)) : it.tax_amount;
    updateItem(idx, { discount_percent: safePct, discount_amount: discAmt, tax_amount: taxAmt });
  };

  const handleLineDiscAmt = (idx: number, amt: number) => {
    const it = items[idx];
    const gross = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
    const safeAmt = Math.max(0, Math.min(gross, amt));
    const pct = gross > 0 ? Number(((safeAmt / gross) * 100).toFixed(2)) : 0;
    const sub = Math.max(0, gross - safeAmt);
    const taxAmt = it.tax_rate > 0 ? Number(((sub * it.tax_rate) / 100).toFixed(2)) : it.tax_amount;
    updateItem(idx, { discount_amount: safeAmt, discount_percent: pct, tax_amount: taxAmt });
  };

  const handleHeaderDiscPct = (pct: number) => {
    const safePct = Math.max(0, Math.min(100, pct));
    setHeaderDiscountPct(safePct);
    setHeaderDiscount(Number(((calc.subtotalAfterLineDisc * safePct) / 100).toFixed(2)));
  };

  const handleHeaderDiscAmt = (amt: number) => {
    const safeAmt = Math.max(0, Math.min(calc.subtotalAfterLineDisc, amt));
    setHeaderDiscount(safeAmt);
    setHeaderDiscountPct(calc.subtotalAfterLineDisc > 0 ? Number(((safeAmt / calc.subtotalAfterLineDisc) * 100).toFixed(2)) : 0);
  };

  const handleGlobalTaxRate = (rate: number) => {
    const safeRate = Math.max(0, rate);
    setTaxRate(safeRate);
    setTaxAmountManual(null);
    setItems((prev) =>
      prev.map((it) => {
        if (!it.product_id && !it.product_name.trim()) return { ...it, tax_rate: safeRate };
        const gross = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
        const sub = Math.max(0, gross - (applyItemDiscount ? Number(it.discount_amount) || 0 : 0));
        return { ...it, tax_rate: safeRate, tax_amount: Number(((sub * safeRate) / 100).toFixed(2)) };
      })
    );
  };

  const handleCurrencyChange = (sym: string) => {
    setCurrency(sym);
    const curObj = currencies.find((c) => c.symbol === sym);
    if (curObj) setExchangeRate(Number(curObj.exchange_rate) || 1);
  };

  const removeRow = (idx: number) => {
    setItems((prev) => {
      if (prev.length <= 1) return [createEmptyLine(warehouseId, taxRate)];
      return prev.filter((_, i) => i !== idx);
    });
    setActiveRowIndex((prev) => Math.max(0, Math.min(prev, items.length - 2)));
  };

  // Save Mutation (POST or PUT)
  const saveMutation = useMutation({
    mutationFn: async () => {
      const validItems = items
        .filter((it) => it.product_id || it.product_name.trim())
        .map((it) => ({
          product_id: it.product_id ? Number(it.product_id) : null,
          product_code: it.product_code,
          product_name: it.product_name.trim() || "صنف مشتريات",
          category_name: it.category_name,
          unit: it.unit || "حبة",
          warehouse_id: it.warehouse_id || warehouseId,
          quantity: Number(it.quantity) || 0,
          bonus_qty: Number(it.bonus_qty) || 0,
          unit_price: Number(it.unit_price) || 0,
          discount_percent: Number(it.discount_percent) || 0,
          discount_amount: Number(it.discount_amount) || 0,
          expiry_date: it.expiry_date || null,
          batch_number: it.batch_number || null,
          serial_numbers: it.serial_numbers || [],
          tax_rate: Number(it.tax_rate) || taxRate || 0,
          tax_amount: Number(it.tax_amount) || 0,
          new_selling_price: it.new_selling_price !== "" ? Number(it.new_selling_price) : null,
          update_selling_price: Boolean(it.update_selling_price),
          notes: it.notes || null,
        }));

      if (validItems.length === 0) {
        throw new Error("يرجى إضافة صنف واحد على الأقل قبل حفظ الفاتورة");
      }

      const isCashLike = paymentMethod !== "credit";
      const computedPaid =
        paidAmountOverride.trim() !== ""
          ? Number(paidAmountOverride) || 0
          : isCashLike
          ? calc.netTotal
          : 0;

      const payload = {
        supplier_id: supplierId ? Number(supplierId) : null,
        supplier_name: selectedSupplier?.name || supplierSearch.trim() || "مورد نقدي عام",
        po_id: poId ? Number(poId) : null,
        grn_id: grnId ? Number(grnId) : null,
        supplier_invoice_ref: manualRef || null,
        manual_ref: manualRef || null,
        invoice_date: invoiceDate,
        due_date: dueDate,
        supplier_invoice_date: supplierInvoiceDate || null,
        shipping_ref: shippingRef || null,
        invoice_type: invoiceType,
        branch_id: branchId,
        warehouse_id: warehouseId,
        safe_id: paymentMethod === "credit" && computedPaid <= 0 ? null : (safeId ? Number(safeId) : null),
        cost_center_id: costCenterId ? Number(costCenterId) : null,
        delegate_id: delegateId ? Number(delegateId) : null,
        delegate_name: delegateName || delegates.find((d) => String(d.id) === String(delegateId))?.name || null,
        status,
        payment_method: paymentMethod,
        check_number: checkNumber || null,
        bank_name: bankName || null,
        currency,
        exchange_rate: exchangeRate,
        discount: calc.hDisc,
        discount_percent: headerDiscountPct,
        discount_after_tax: discountAfterTax,
        tax_rate: taxRate,
        tax: calc.computedTax,
        include_landed_costs: includeLandedCosts,
        apply_item_discount: applyItemDiscount,
        paid_amount: computedPaid,
        details_notes: detailsText || null,
        notes: detailsText || null,
        extra_details: extraNotes || null,
        is_direct_purchase: !poId && !grnId,
        items: validItems,
        unpaid_expenses: unpaidExpenses.filter((e) => Number(e.amount) > 0),
        paid_expenses: paidExpenses.filter((e) => Number(e.amount) > 0),
      };

      if (editingId) {
        return apiSend(`/api/purchases/invoices/${editingId}`, "PUT", payload);
      }
      return apiSend("/api/purchases/invoices", "POST", payload);
    },
    onSuccess: (saved) => {
      onRefreshAll();
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["purchase-invoices"] });
      qc.invalidateQueries({ queryKey: ["purchases-lookups"] });
      qc.invalidateQueries({ queryKey: ["purchase-item-intel"] });
      qc.invalidateQueries({ queryKey: ["purchase-supplier-balance"] });
      loadInvoiceIntoForm(saved, "view");
      toast({
        title: editingId
          ? `تم تعديل الفاتورة ${saved.invoice_number} بنجاح ✅`
          : `تم حفظ الفاتورة ${saved.invoice_number} وترحيل القيود والمخزون ✅`,
      });
    },
    onError: (e: any) => {
      toast({ variant: "destructive", title: "تعذر حفظ الفاتورة", description: e.message });
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiSend(`/api/purchases/invoices/${id}`, "DELETE"),
    onSuccess: () => {
      setDeleteConfirmOpen(false);
      onRefreshAll();
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["purchases-lookups"] });
      resetToNewInvoice();
      toast({ title: "تم حذف الفاتورة وعكس آثارها المخزنية والمحاسبية" });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "فشل الحذف", description: e.message }),
  });

  // Quick-Add Supplier mutation
  const quickAddSupplier = useMutation({
    mutationFn: () => apiSend("/api/suppliers", "POST", quickSupForm),
    onSuccess: (sup: any) => {
      qc.invalidateQueries({ queryKey: ["suppliers"] });
      onRefreshAll();
      setSupplierId(String(sup.id));
      setSupplierSearch(sup.name || "");
      setQuickSupplierOpen(false);
      setQuickSupForm({ name: "", phone: "", mobile_number: "", address: "", tax_number: "", payment_terms: "30 يوم" });
      toast({ title: `تمت إضافة المورد "${sup.name}" وتحديده بالفاتورة ✅` });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "خطأ في إضافة المورد", description: e.message }),
  });

  // Favorite toggle mutation
  const toggleFav = useMutation({
    mutationFn: () =>
      apiSend("/api/purchases/favorites/toggle", "POST", {
        screen_key: "purchase_invoices",
        screen_title: "فواتير المشتريات",
      }),
    onSuccess: (res: any) => {
      setIsFavorite(Boolean(res.is_favorite));
      refetchLookups();
      toast({ title: res.is_favorite ? "تمت إضافة شاشة فواتير المشتريات إلى المفضلة ⭐" : "تمت إزالة الشاشة من المفضلة" });
    },
  });

  // Revert changes
  const handleRevert = useCallback(() => {
    if (snapshotRef.current) {
      loadInvoiceIntoForm(snapshotRef.current, "view");
      toast({ title: "تم التراجع عن التعديلات" });
    } else {
      resetToNewInvoice();
      toast({ title: "تم تفريغ النموذج" });
    }
  }, [loadInvoiceIntoForm, resetToNewInvoice, toast]);

  // Keyboard shortcuts: F5 (Add), F7 (Edit), F8 (Exit), F10 (Save)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (snModalRow !== null || quickSupplierOpen || importModalOpen || browseModalOpen || deleteConfirmOpen) {
        return;
      }
      if (e.key === "F5") {
        e.preventDefault();
        resetToNewInvoice();
      } else if (e.key === "F7") {
        e.preventDefault();
        if (editingId && mode === "view") {
          setMode("edit");
          toast({ title: "تم تفعيل وضع التعديل على الفاتورة" });
        }
      } else if (e.key === "F10") {
        e.preventDefault();
        if (!isReadOnly && !saveMutation.isPending) {
          saveMutation.mutate();
        }
      } else if (e.key === "F8") {
        e.preventDefault();
        onExit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingId, mode, isReadOnly, saveMutation, resetToNewInvoice, onExit, snModalRow, quickSupplierOpen, importModalOpen, browseModalOpen, deleteConfirmOpen, toast]);

  // Record Navigation (First / Prev / Next / Last)
  const currentInvIdx = useMemo(
    () => (editingId ? invoices.findIndex((i: any) => Number(i.id) === Number(editingId)) : -1),
    [invoices, editingId]
  );

  const navigateInvoice = (dir: "first" | "prev" | "next" | "last") => {
    if (!invoices.length) return;
    let idx = currentInvIdx;
    if (dir === "first") idx = 0;
    else if (dir === "last") idx = invoices.length - 1;
    else if (dir === "prev") idx = idx > 0 ? idx - 1 : 0;
    else if (dir === "next") idx = idx >= 0 && idx < invoices.length - 1 ? idx + 1 : invoices.length - 1;
    if (invoices[idx]) loadInvoiceIntoForm(invoices[idx], "view");
  };

  // Print current invoice
  const handlePrintCurrent = () => {
    const payload = {
      invoice_number: invoiceNumber || "مسودة",
      invoice_date: invoiceDate,
      due_date: dueDate,
      supplier_name: selectedSupplier?.name || supplierSearch || "مورد عام",
      supplier_account_code: selectedSupplier?.account_code || "21100",
      payment_method: paymentMethod,
      currency,
      subtotal: calc.grossSubtotal,
      discount: calc.hDisc + calc.lineDiscountsTotal,
      tax: calc.computedTax,
      shipping_cost: calc.paidTotal,
      additional_expenses: calc.unpaidTotal,
      total: calc.netTotal,
      items: items
        .filter((it) => it.product_id || it.product_name.trim())
        .map((it, i) => ({
          product_name: it.product_name,
          unit: it.unit,
          quantity: it.quantity,
          bonus_qty: it.bonus_qty,
          unit_price: it.unit_price,
          discount: it.discount_amount,
          tax: it.tax_amount,
          total: calc.rows[i]?.lineTotalInclTax ?? it.quantity * it.unit_price,
        })),
      notes: detailsText,
    };
    const html = generatePurchaseInvoiceA4Html(payload, docPrintSettings);
    onPreviewHtml(`فاتورة شراء - ${invoiceNumber || "معاينة"}`, html);
  };

  // Import from PO or GRN
  const importFromPO = (po: any) => {
    setPoId(String(po.id));
    if (po.supplier_id) {
      setSupplierId(String(po.supplier_id));
      const sup = suppliers.find((s: any) => Number(s.id) === Number(po.supplier_id));
      setSupplierSearch(sup?.name || po.supplier_name || "");
    }
    const mapped: InvoiceLineItem[] = (po.items || []).map((it: any) => {
      const prod = products.find((p: any) => String(p.id) === String(it.product_id));
      return {
        _key: genKey("item"),
        product_id: it.product_id ? String(it.product_id) : "",
        product_code: prod?.number !== undefined ? String(prod.number) : "",
        product_name: it.product_name || prod?.name || "",
        category_name: prod?.categoryName || "",
        unit: prod?.unit || "حبة",
        warehouse_id: warehouseId,
        quantity: Number(it.quantity) || 1,
        bonus_qty: 0,
        unit_price: Number(it.unit_price) || Number(prod?.cost) || 0,
        discount_percent: 0,
        discount_amount: 0,
        expiry_date: "",
        batch_number: "",
        serial_numbers: [],
        tax_rate: taxRate,
        tax_amount: 0,
        new_selling_price: prod?.price !== undefined ? String(prod.price) : "",
        update_selling_price: false,
        notes: "",
        current_cost: Number(prod?.cost) || 0,
        current_price: Number(prod?.price) || 0,
      };
    });
    if (mapped.length > 0) setItems(mapped);
    setImportModalOpen(false);
    setMode(editingId ? "edit" : "new");
    toast({ title: `تم استيراد أصناف أمر الشراء ${po.po_number} ✅` });
  };

  const importFromGRN = (grn: any) => {
    setGrnId(String(grn.id));
    if (grn.po_id) setPoId(String(grn.po_id));
    if (grn.supplier_id) {
      setSupplierId(String(grn.supplier_id));
      setSupplierSearch(grn.supplier_name || "");
    }
    const mapped: InvoiceLineItem[] = (grn.items || []).map((it: any) => {
      const prod = products.find((p: any) => String(p.id) === String(it.product_id));
      return {
        _key: genKey("item"),
        product_id: it.product_id ? String(it.product_id) : "",
        product_code: prod?.number !== undefined ? String(prod.number) : "",
        product_name: it.product_name || prod?.name || "",
        category_name: prod?.categoryName || "",
        unit: prod?.unit || "حبة",
        warehouse_id: warehouseId,
        quantity: Number(it.accepted_qty || it.received_qty) || 1,
        bonus_qty: 0,
        unit_price: Number(it.unit_price || prod?.cost) || 0,
        discount_percent: 0,
        discount_amount: 0,
        expiry_date: it.expiry_date || "",
        batch_number: it.batch_number || "",
        serial_numbers: [],
        tax_rate: taxRate,
        tax_amount: 0,
        new_selling_price: prod?.price !== undefined ? String(prod.price) : "",
        update_selling_price: false,
        notes: "",
        current_cost: Number(prod?.cost) || 0,
        current_price: Number(prod?.price) || 0,
      };
    });
    if (mapped.length > 0) setItems(mapped);
    setImportModalOpen(false);
    setMode(editingId ? "edit" : "new");
    toast({ title: `تم استيراد أصناف محضر الاستلام ${grn.grn_number} ✅` });
  };

  // Filtered suppliers for inline search
  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return suppliers.slice(0, 30);
    return suppliers.filter(
      (s: any) =>
        String(s.name || "").toLowerCase().includes(q) ||
        String(s.id || "").includes(q) ||
        String(s.account_code || "").toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearch]);

  // Filtered products for row picker & bulk tab
  const filteredProductsBulk = useMemo(() => {
    const q = bulkSearch.trim().toLowerCase();
    return products.filter((p: any) => {
      if (bulkGroupFilter && String(p.categoryId) !== bulkGroupFilter) return false;
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.number || "").toLowerCase().includes(q) ||
        String(p.barcode || "").toLowerCase().includes(q)
      );
    });
  }, [products, bulkSearch, bulkGroupFilter]);

  const liveSupplierBalance = supplierBalanceData
    ? Number(supplierBalanceData.balance_in_currency)
    : selectedSupplier
    ? Number(selectedSupplier.balance || 0) / Math.max(0.0001, exchangeRate)
    : 0;

  // Bulk group summary
  const groupSummary = useMemo(() => {
    const map = new Map<string, { name: string; count: number; qty: number; total: number }>();
    items.forEach((it, idx) => {
      if (!it.product_id && !it.product_name.trim()) return;
      const g = it.category_name || "بدون مجموعة";
      const cur = map.get(g) || { name: g, count: 0, qty: 0, total: 0 };
      cur.count += 1;
      cur.qty += (Number(it.quantity) || 0) + (Number(it.bonus_qty) || 0);
      cur.total += calc.rows[idx]?.lineTotalInclTax || 0;
      map.set(g, cur);
    });
    return Array.from(map.values());
  }, [items, calc.rows]);

  // Double-entry journal preview
  const journalPreview = useMemo(() => {
    const supCode = selectedSupplier?.account_code || (supplierId ? `211${String(supplierId).padStart(2, "0")}` : "21100");
    const payCode = ["bank_transfer", "check", "card"].includes(paymentMethod) ? "11200" : "11100";
    const lines: { side: "debit" | "credit"; code: string; name: string; amount: number }[] = [];
    const netInv = Math.max(0, calc.netTotal - calc.computedTax);
    if (netInv > 0) lines.push({ side: "debit", code: "11300", name: "المخزون السلعي وبضاعة المستودعات", amount: netInv });
    if (calc.computedTax > 0) lines.push({ side: "debit", code: "11500", name: "ضريبة القيمة المضافة للمشتريات (مدخلات)", amount: calc.computedTax });
    if (supplierId) {
      lines.push({ side: "credit", code: supCode, name: `حساب المورد: ${selectedSupplier?.name || ""}`, amount: calc.netTotal });
    } else {
      lines.push({ side: "credit", code: paymentMethod === "credit" ? "21100" : payCode, name: paymentMethod === "credit" ? "ذمم الموردين" : (payCode === "11200" ? "البنك" : "الصندوق"), amount: calc.netTotal });
    }
    if (calc.landedTotal > 0) {
      lines.push({
        side: "debit",
        code: includeLandedCosts ? "11300" : "52100",
        name: includeLandedCosts ? "تحميل تكاليف ومصاريف على المخزون" : "مصاريف وتكاليف شراء إضافية",
        amount: calc.landedTotal,
      });
      if (calc.unpaidTotal > 0) lines.push({ side: "credit", code: "21100", name: "تكاليف ومصاريف مستحقة (غير مدفوعة)", amount: calc.unpaidTotal });
      if (calc.paidTotal > 0) lines.push({ side: "credit", code: payCode, name: "تكاليف ومصاريف مدفوعة (صندوق/بنك)", amount: calc.paidTotal });
    }
    return lines;
  }, [calc, supplierId, selectedSupplier, paymentMethod, includeLandedCosts]);

  const inputBase =
    "h-7 px-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-sm focus:outline-none focus:ring-1 focus:ring-sky-600 focus:border-sky-600 disabled:bg-slate-100 dark:disabled:bg-slate-800/70 disabled:text-slate-700 dark:disabled:text-slate-300";
  const labelRed = "text-[11px] font-bold text-rose-800 dark:text-rose-300 whitespace-nowrap shrink-0";
  const labelStd = "text-[11px] font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0";

  const selectedBranch = branches.find((b) => Number(b.id) === Number(branchId));
  const selectedWh = warehouses.find((w) => Number(w.id) === Number(warehouseId));
  const selectedSafe = safes.find((s) => String(s.id) === String(safeId));
  const selectedCostCenter = costCenters.find((c) => String(c.id) === String(costCenterId));
  const selectedCurrencyObj = currencies.find((c) => c.symbol === currency);

  const filteredBrowseInvoices = useMemo(() => {
    const q = browseQuery.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (i: any) =>
        String(i.invoice_number || "").toLowerCase().includes(q) ||
        String(i.manual_ref || i.supplier_invoice_ref || "").toLowerCase().includes(q) ||
        String(i.supplier_name || "").toLowerCase().includes(q)
    );
  }, [invoices, browseQuery]);

  return (
    <div dir="rtl" className="w-full rounded-md border border-slate-400/80 dark:border-slate-700 bg-[#e4ecf4] dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm overflow-hidden select-none">
      {/* ─── TOP ERP WINDOW BAR ─── */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-gradient-to-b from-[#d8e6f5] to-[#bfd3ea] dark:from-slate-800 dark:to-slate-900 border-b border-slate-400/70 dark:border-slate-700">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => toggleFav.mutate()}
            className={`h-7 px-3 rounded-sm border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              isFavorite
                ? "bg-amber-400/90 border-amber-600 text-slate-950"
                : "bg-[#f0f3f7] hover:bg-white border-slate-400 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isFavorite ? "fill-slate-950" : ""}`} />
            المفضله
          </button>

          <div className="flex items-center border border-slate-400/80 dark:border-slate-600 rounded-sm overflow-hidden bg-white/80 dark:bg-slate-800">
            <button type="button" onClick={() => navigateInvoice("first")} title="الأولى" className="h-7 w-7 flex items-center justify-center hover:bg-sky-100 dark:hover:bg-slate-700 cursor-pointer border-l border-slate-300 dark:border-slate-700">
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => navigateInvoice("prev")} title="السابقة" className="h-7 w-7 flex items-center justify-center hover:bg-sky-100 dark:hover:bg-slate-700 cursor-pointer border-l border-slate-300 dark:border-slate-700">
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => setBrowseModalOpen(true)} title="بحث وتصفح الفواتير" className="h-7 px-2.5 flex items-center gap-1 text-[11px] font-bold hover:bg-sky-100 dark:hover:bg-slate-700 cursor-pointer border-l border-slate-300 dark:border-slate-700 tabular-nums whitespace-nowrap">
              <Search className="w-3 h-3 text-sky-700 dark:text-sky-400" />
              {currentInvIdx >= 0 ? `${currentInvIdx + 1} / ${invoices.length}` : `${invoices.length} فاتورة`}
            </button>
            <button type="button" onClick={() => navigateInvoice("next")} title="التالية" className="h-7 w-7 flex items-center justify-center hover:bg-sky-100 dark:hover:bg-slate-700 cursor-pointer border-l border-slate-300 dark:border-slate-700">
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => navigateInvoice("last")} title="الأخيرة" className="h-7 w-7 flex items-center justify-center hover:bg-sky-100 dark:hover:bg-slate-700 cursor-pointer">
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 px-4 py-0.5 rounded-sm bg-slate-500/20 dark:bg-slate-800/80 border border-slate-400/60 dark:border-slate-600">
          <h2 className="text-base font-black tracking-tight text-slate-900 dark:text-white underline underline-offset-4 decoration-slate-500">
            فواتير المشتريات
          </h2>
          <span
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-sm border whitespace-nowrap ${
              mode === "new"
                ? "bg-sky-100 border-sky-400 text-sky-900 dark:bg-sky-950 dark:text-sky-200"
                : mode === "edit"
                ? "bg-amber-100 border-amber-500 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                : "bg-emerald-100 border-emerald-500 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
            }`}
          >
            {mode === "new" ? "جديد" : mode === "edit" ? "تعديل" : "عرض"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            disabled={isReadOnly}
            className="h-7 px-2.5 rounded-sm border border-slate-400 bg-[#f0f3f7] hover:bg-white disabled:opacity-50 text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
            استيراد PO / GRN
          </button>
          <button
            type="button"
            onClick={handlePrintCurrent}
            className="h-7 px-2.5 rounded-sm border border-slate-400 bg-[#f0f3f7] hover:bg-white text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300" />
            طباعة
          </button>
          {editingId && mode === "view" && status !== "draft" && onUnpostInvoice && (
            <button
              type="button"
              onClick={() => onUnpostInvoice(editingId)}
              className="h-7 px-2.5 rounded-sm border border-amber-500 bg-amber-50 hover:bg-amber-100 text-[11px] font-bold text-amber-900 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="الغاء ترحيل الفاتورة"
            >
              <Undo2 className="w-3.5 h-3.5" />
              الغاء ترحيل
            </button>
          )}
          {editingId && (
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="h-7 px-2 rounded-sm border border-rose-400 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-800 dark:bg-rose-950/60 dark:border-rose-700 dark:text-rose-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="حذف الفاتورة"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="h-7 w-7 rounded-sm border border-slate-500 bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center cursor-pointer"
            title="إغلاق الشاشة (F8)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ─── 6 MAIN HEADER TABS (RTL exact order from screenshot) ─── */}
      <div className="px-2 pt-2 bg-[#d7e2ee] dark:bg-slate-900">
        <div className="flex flex-wrap items-end gap-0.5 border-b border-slate-400 dark:border-slate-700">
          {(
            [
              { id: "main", label: "الرئيسيه" },
              { id: "extra", label: "بيانات اضافيه" },
              { id: "details", label: "تفاصيل" },
              { id: "unpaid_costs", label: `تكاليف/مصاريف غير مدفوعه${unpaidExpenses.length ? ` (${unpaidExpenses.length})` : ""}` },
              { id: "paid_costs", label: `تكاليف/مصاريف مدفوعه${paidExpenses.length ? ` (${paidExpenses.length})` : ""}` },
              { id: "bulk_items", label: "ج. اصناف" },
            ] as { id: HeaderTab; label: string }[]
          ).map((t) => {
            const active = headerTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setHeaderTab(t.id)}
                className={`px-3 py-1.5 text-xs font-bold border border-b-0 rounded-t-sm transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-[#f3f2ea] dark:bg-slate-900 border-slate-500 dark:border-slate-600 text-slate-950 dark:text-white -mb-px pb-[7px] z-10"
                    : "bg-[#c8ced6] hover:bg-[#dce2e9] dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-400/80 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* ─── TAB PANELS ─── */}
        <div className="bg-[#f3f2ea] dark:bg-slate-900 border border-t-0 border-slate-500/80 dark:border-slate-700 p-2.5 min-h-[168px]">
          {/* 1. الرئيسية */}
          {headerTab === "main" && (
            <div className="space-y-2">
              {/* Row 1: الفرع | المورد/المصنع (+) | التاريخ | الحاله */}
              <div className="grid grid-cols-12 gap-2 items-center">
                {/* الفرع */}
                <div className="col-span-12 md:col-span-3 flex items-center gap-1.5">
                  <span className={`${labelRed} w-12`}>الفرع</span>
                  <input
                    type="text"
                    readOnly
                    value={branchId}
                    className={`${inputBase} w-10 text-center font-mono tabular-nums bg-slate-100 dark:bg-slate-800`}
                  />
                  <select
                    disabled={isReadOnly}
                    value={branchId}
                    onChange={(e) => {
                      const bId = Number(e.target.value);
                      setBranchId(bId);
                      const matchingWh = warehouses.find((w) => Number(w.branch_id) === bId);
                      if (matchingWh) setWarehouseId(Number(matchingWh.id));
                    }}
                    className={`${inputBase} flex-1 min-w-0 font-semibold`}
                  >
                    {branches.length === 0 && <option value={1}>المركز الرئيسي</option>}
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* المورد/المصنع + Quick Add (+) */}
                <div className="col-span-12 md:col-span-5 flex items-center gap-1.5 relative">
                  <span className={`${labelRed} w-20`}>المورد/المصنع</span>
                  <input
                    type="text"
                    readOnly
                    value={supplierId || ""}
                    className={`${inputBase} w-10 text-center font-mono tabular-nums bg-slate-100 dark:bg-slate-800`}
                    placeholder="—"
                  />
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={supplierSearch}
                      onFocus={() => !isReadOnly && setShowSupplierDrop(true)}
                      onBlur={() => setTimeout(() => setShowSupplierDrop(false), 180)}
                      onChange={(e) => {
                        setSupplierSearch(e.target.value);
                        setShowSupplierDrop(true);
                        if (!e.target.value.trim()) setSupplierId("");
                      }}
                      placeholder="ابحث عن المورد أو اختر من القائمة..."
                      className={`${inputBase} w-full font-bold`}
                    />
                    {showSupplierDrop && !isReadOnly && (
                      <div className="absolute right-0 left-0 top-full mt-0.5 z-50 max-h-56 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-400 dark:border-slate-600 shadow-lg rounded-sm">
                        {filteredSuppliers.length === 0 ? (
                          <div className="px-3 py-2 text-xs text-slate-500">لا يوجد مورد مطابق — اضغط + للإضافة</div>
                        ) : (
                          filteredSuppliers.map((s: any) => (
                            <button
                              key={s.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setSupplierId(String(s.id));
                                setSupplierSearch(s.name || "");
                                setShowSupplierDrop(false);
                              }}
                              className="w-full px-2.5 py-1.5 text-right text-xs hover:bg-sky-100 dark:hover:bg-slate-800 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 cursor-pointer"
                            >
                              <span className="font-bold truncate">{s.name}</span>
                              <span className="font-mono text-[10px] text-slate-500 mr-2 shrink-0">
                                {s.id} | {s.account_code || `211${String(s.id).padStart(2, "0")}`}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setQuickSupplierOpen(true)}
                    title="إضافة مورد جديد سريع"
                    className="h-7 w-7 shrink-0 rounded-sm border border-slate-400 bg-[#e6eaf0] hover:bg-white disabled:opacity-50 flex items-center justify-center font-black text-sm cursor-pointer dark:bg-slate-800 dark:border-slate-600"
                  >
                    +
                  </button>
                </div>

                {/* التاريخ */}
                <div className="col-span-6 md:col-span-2 flex items-center gap-1.5">
                  <span className={labelRed}>التاريخ</span>
                  <input
                    type="date"
                    disabled={isReadOnly}
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className={`${inputBase} flex-1 min-w-0 font-mono font-bold tabular-nums`}
                  />
                </div>

                {/* الحاله */}
                <div className="col-span-6 md:col-span-2 flex items-center gap-1.5">
                  <span className={labelRed}>الحاله</span>
                  <select
                    disabled={isReadOnly}
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className={`${inputBase} flex-1 min-w-0 font-bold`}
                  >
                    {STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 2: الدفع | الرقم | المخزن | العمله */}
              <div className="grid grid-cols-12 gap-2 items-center">
                {/* الدفع */}
                <div className="col-span-12 md:col-span-3 flex items-center gap-1.5">
                  <span className={`${labelRed} w-12`}>الدفع</span>
                  <select
                    disabled={isReadOnly}
                    value={paymentMethod}
                    onChange={(e) => {
                      const pm = e.target.value;
                      setPaymentMethod(pm);
                      setPaidAmountOverride("");
                      if (pm === "credit") {
                        setSafeId("");
                      } else if (!safeId && safes[0]?.id) {
                        setSafeId(String(safes[0].id));
                      }
                    }}
                    className={`${inputBase} flex-1 min-w-0 font-bold bg-[#f5df86] dark:bg-amber-900/50 border-amber-500 text-slate-950 dark:text-amber-100`}
                  >
                    {PAYMENT_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* الرقم */}
                <div className="col-span-6 md:col-span-2 flex items-center gap-1.5">
                  <span className={`${labelRed} w-10`}>الرقم</span>
                  <input
                    type="text"
                    readOnly
                    value={invoiceNumber || (lookups?.next_invoice_number ? `${lookups.next_invoice_number}` : "تلقائي")}
                    title={invoiceNumber ? `رقم الفاتورة: ${invoiceNumber}` : "الرقم التسلسلي القادم للفاتورة (يُثبّت عند الحفظ)"}
                    className={`${inputBase} flex-1 min-w-0 font-mono font-bold text-center text-sky-900 dark:text-sky-300 bg-white dark:bg-slate-900`}
                  />
                </div>

                {/* المخزن */}
                <div className="col-span-6 md:col-span-3 flex items-center gap-1.5">
                  <span className={labelRed}>المخزن</span>
                  <input
                    type="text"
                    readOnly
                    value={warehouseId}
                    className={`${inputBase} w-10 text-center font-mono tabular-nums bg-slate-100 dark:bg-slate-800`}
                  />
                  <select
                    disabled={isReadOnly}
                    value={warehouseId}
                    onChange={(e) => {
                      const wId = Number(e.target.value);
                      setWarehouseId(wId);
                      setItems((prev) => prev.map((it) => ({ ...it, warehouse_id: wId })));
                    }}
                    className={`${inputBase} flex-1 min-w-0 font-semibold`}
                  >
                    {warehouses.length === 0 && <option value={1}>المخزن الرئيسي</option>}
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* العمله */}
                <div className="col-span-12 md:col-span-4 flex items-center gap-1.5">
                  <span className={labelRed}>العمله</span>
                  <input
                    type="text"
                    readOnly
                    value={selectedCurrencyObj?.id || 1}
                    className={`${inputBase} w-10 text-center font-mono tabular-nums bg-slate-100 dark:bg-slate-800`}
                  />
                  <select
                    disabled={isReadOnly}
                    value={currency}
                    onChange={(e) => handleCurrencyChange(e.target.value)}
                    className={`${inputBase} flex-1 min-w-0 font-bold`}
                  >
                    {currencies.length === 0 && <option value={defaultCurrency}>{defaultCurrency}</option>}
                    {currencies.map((c) => (
                      <option key={c.id} value={c.symbol}>
                        {c.name} ({c.symbol})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 3: الصندوق (مخفي عند الدفع الآجل بدون دفعة فورية) | س.تحويل | بيانات الدفع السريعة */}
              {(() => {
                const showSafeField = paymentMethod !== "credit" || Number(paidAmountOverride) > 0;
                return (
                  <div className="grid grid-cols-12 gap-2 items-center">
                    {showSafeField && (
                      <div className="col-span-12 md:col-span-4 flex items-center gap-1.5">
                        <span className={`${labelRed} w-12`}>الصندوق</span>
                        <select
                          disabled={isReadOnly}
                          value={safeId}
                          onChange={(e) => setSafeId(e.target.value)}
                          className={`${inputBase} flex-1 min-w-0 font-semibold`}
                        >
                          <option value="">— الصندوق الافتراضي —</option>
                          {safes.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                              {s.name} ({fmtNum(s.balance)} {s.currency || defaultCurrency})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className={`${showSafeField ? "col-span-6 md:col-span-2" : "col-span-6 md:col-span-3"} flex items-center gap-1.5`}>
                      <span className={labelRed}>س.تحويل</span>
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        disabled={isReadOnly}
                        value={exchangeRate}
                        onChange={(e) => setExchangeRate(Math.max(0.0001, Number(e.target.value) || 1))}
                        className={`${inputBase} ${showSafeField ? "w-20" : "flex-1 min-w-0"} text-center font-mono font-bold tabular-nums`}
                      />
                    </div>

                    {(paymentMethod === "check" || paymentMethod === "bank_transfer") ? (
                      <>
                        <div className="col-span-6 md:col-span-3 flex items-center gap-1.5">
                          <span className={labelStd}>{paymentMethod === "check" ? "رقم الشيك" : "رقم الحوالة"}</span>
                          <input
                            type="text"
                            disabled={isReadOnly}
                            value={checkNumber}
                            onChange={(e) => setCheckNumber(e.target.value)}
                            className={`${inputBase} flex-1 min-w-0 font-mono`}
                            placeholder="المرجع..."
                          />
                        </div>
                        <div className="col-span-12 md:col-span-3 flex items-center gap-1.5">
                          <span className={labelStd}>البنك</span>
                          <input
                            type="text"
                            disabled={isReadOnly}
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            className={`${inputBase} flex-1 min-w-0`}
                            placeholder="اسم البنك..."
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className={`${showSafeField ? "col-span-6 md:col-span-3" : "col-span-6 md:col-span-4"} flex items-center gap-1.5`}>
                          <span className={labelStd}>المدفوع فوراً</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={isReadOnly}
                            value={paidAmountOverride}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPaidAmountOverride(val);
                              if (paymentMethod === "credit") {
                                if (Number(val) > 0 && !safeId && safes[0]?.id) {
                                  setSafeId(String(safes[0].id));
                                } else if (!(Number(val) > 0)) {
                                  setSafeId("");
                                }
                              }
                            }}
                            placeholder={paymentMethod === "credit" ? "0.00" : fmtNum(calc.netTotal)}
                            className={`${inputBase} flex-1 min-w-0 font-mono text-center tabular-nums`}
                          />
                        </div>
                        <div className={`${showSafeField ? "col-span-6 md:col-span-3" : "col-span-12 md:col-span-5"} flex items-center gap-1.5`}>
                          <span className={labelStd}>الاستحقاق</span>
                          <input
                            type="date"
                            disabled={isReadOnly}
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            className={`${inputBase} flex-1 min-w-0 font-mono tabular-nums`}
                          />
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              {/* Row 4: تفاصيل | الرقم اليدوي */}
              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-12 md:col-span-8 flex items-center gap-1.5">
                  <span className={`${labelStd} w-12`}>تفاصيل</span>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={detailsText}
                    onChange={(e) => setDetailsText(e.target.value)}
                    placeholder="البيان العام للفاتورة أو وصف التوريد..."
                    className={`${inputBase} flex-1 min-w-0`}
                  />
                </div>
                <div className="col-span-12 md:col-span-4 flex items-center gap-1.5">
                  <span className={labelStd}>الرقم اليدوي:</span>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={manualRef}
                    onChange={(e) => setManualRef(e.target.value)}
                    placeholder="رقم فاتورة المورد الورقية"
                    className={`${inputBase} flex-1 min-w-0 font-mono`}
                  />
                </div>
              </div>

              {/* Row 5: تكاليف/مصاريف checkbox | م.تكلفه | المحصل/المندوب */}
              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-12 md:col-span-2 flex items-center gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={isReadOnly}
                      checked={includeLandedCosts}
                      onChange={(e) => setIncludeLandedCosts(e.target.checked)}
                      className="w-3.5 h-3.5 accent-sky-700"
                    />
                    <span className="text-[11px] font-bold text-blue-900 dark:text-sky-300 underline decoration-blue-700/60 whitespace-nowrap">
                      تكاليف/مصاريف
                    </span>
                  </label>
                </div>

                <div className="col-span-12 md:col-span-5 flex items-center gap-1.5">
                  <span className={labelStd}>م.تكلفه</span>
                  <input
                    type="text"
                    readOnly
                    value={selectedCostCenter?.code || ""}
                    placeholder="—"
                    className={`${inputBase} w-12 text-center font-mono tabular-nums bg-slate-100 dark:bg-slate-800`}
                  />
                  <select
                    disabled={isReadOnly}
                    value={costCenterId}
                    onChange={(e) => setCostCenterId(e.target.value)}
                    className={`${inputBase} flex-1 min-w-0 font-semibold`}
                  >
                    <option value="">— بدون مركز تكلفة —</option>
                    {costCenters.map((cc) => (
                      <option key={cc.id} value={String(cc.id)}>
                        {cc.code} | {cc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-12 md:col-span-5 flex items-center gap-1.5">
                  <span className={labelStd}>المحصل/المندوب</span>
                  <input
                    type="text"
                    readOnly
                    value={delegateId || ""}
                    placeholder="—"
                    className={`${inputBase} w-10 text-center font-mono tabular-nums bg-slate-100 dark:bg-slate-800`}
                  />
                  <select
                    disabled={isReadOnly}
                    value={delegateId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDelegateId(val);
                      const d = delegates.find((x) => String(x.id) === val);
                      setDelegateName(d?.name || "");
                    }}
                    className={`${inputBase} flex-1 min-w-0 font-semibold`}
                  >
                    <option value="">— اختيار المندوب / المشتري —</option>
                    {delegates.map((d) => (
                      <option key={d.id} value={String(d.id)}>
                        {d.name} {d.job_title ? `(${d.job_title})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* 2. بيانات اضافيه */}
          {headerTab === "extra" && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="font-bold block mb-1">تاريخ فاتورة المورد</label>
                <input type="date" disabled={isReadOnly} value={supplierInvoiceDate} onChange={(e) => setSupplierInvoiceDate(e.target.value)} className={`${inputBase} w-full font-mono`} />
              </div>
              <div>
                <label className="font-bold block mb-1">تاريخ الاستحقاق</label>
                <input type="date" disabled={isReadOnly} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`${inputBase} w-full font-mono`} />
              </div>
              <div>
                <label className="font-bold block mb-1">مرجع الشحن / البوليصة</label>
                <input type="text" disabled={isReadOnly} value={shippingRef} onChange={(e) => setShippingRef(e.target.value)} className={`${inputBase} w-full font-mono`} placeholder="AWB / BOL / Container" />
              </div>
              <div>
                <label className="font-bold block mb-1">نوع الفاتورة</label>
                <select disabled={isReadOnly} value={invoiceType} onChange={(e) => setInvoiceType(e.target.value)} className={`${inputBase} w-full font-semibold`}>
                  <option value="purchase">فاتورة شراء محلية</option>
                  <option value="import">فاتورة استيراد خارجية</option>
                  <option value="direct">شراء مباشر عاجل</option>
                  <option value="consignment">بضاعة أمانة</option>
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">أمر الشراء المرتبط (PO)</label>
                <select disabled={isReadOnly} value={poId} onChange={(e) => setPoId(e.target.value)} className={`${inputBase} w-full`}>
                  <option value="">— بدون ربط بأمر شراء —</option>
                  {orders.map((po: any) => (
                    <option key={po.id} value={String(po.id)}>
                      {po.po_number} - {po.supplier_name || ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">سند الاستلام المرتبط (GRN)</label>
                <select disabled={isReadOnly} value={grnId} onChange={(e) => setGrnId(e.target.value)} className={`${inputBase} w-full`}>
                  <option value="">— بدون ربط بسند استلام —</option>
                  {grns.map((g: any) => (
                    <option key={g.id} value={String(g.id)}>
                      {g.grn_number} - {g.supplier_name || ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="font-bold block mb-1">ملاحظات إضافية / شروط التسليم</label>
                <input type="text" disabled={isReadOnly} value={extraNotes} onChange={(e) => setExtraNotes(e.target.value)} className={`${inputBase} w-full`} placeholder="شروط الضمان، الاستبدال، التوصيل..." />
              </div>
            </div>
          )}

          {/* 3. تفاصيل & القيد المحاسبي */}
          {headerTab === "details" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold block mb-1 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-sky-700" /> البيان التفصيلي للفاتورة وملاحظات الترحيل
                </label>
                <Textarea
                  disabled={isReadOnly}
                  value={detailsText}
                  onChange={(e) => setDetailsText(e.target.value)}
                  rows={4}
                  placeholder="اكتب البيان المحاسبي المفصل أو شروط الاتفاق..."
                  className="text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                />
              </div>
              <div className="bg-slate-900 text-slate-100 rounded-sm border border-slate-700 p-2.5">
                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-700">
                  <span className="font-bold text-amber-400 flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5" /> معاينة القيد المحاسبي المزدوج
                  </span>
                  <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                    {currency} | س.تحويل: {exchangeRate}
                  </span>
                </div>
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="text-right py-1">الحساب</th>
                      <th className="text-right py-1">مدين</th>
                      <th className="text-right py-1">دائن</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journalPreview.map((jl, idx) => (
                      <tr key={idx} className="border-b border-slate-800/60">
                        <td className="py-1 font-medium">
                          <span className="font-mono text-amber-300 ml-1">{jl.code}</span>
                          {jl.name}
                        </td>
                        <td className="py-1 font-mono tabular-nums text-emerald-300">{jl.side === "debit" ? fmtNum(jl.amount) : "—"}</td>
                        <td className="py-1 font-mono tabular-nums text-rose-300">{jl.side === "credit" ? fmtNum(jl.amount) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. تكاليف/مصاريف غير مدفوعه */}
          {headerTab === "unpaid_costs" && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-amber-700" /> تكاليف ومصاريف شراء غير مدفوعة (آجلة / مستحقة للمخلص أو الشاحن)
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-amber-900 dark:text-amber-300 tabular-nums">
                    الإجمالي: {fmtNum(calc.unpaidTotal)} {currency}
                  </span>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setUnpaidExpenses((p) => [...p, createEmptyExpense("unpaid", currency, exchangeRate, safeId)])}
                    className="h-7 px-2.5 rounded-sm bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة مصروف
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-400/80 dark:border-slate-700 bg-white dark:bg-slate-900">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-200/80 dark:bg-slate-800 border-b border-slate-400/80">
                    <tr>
                      <th className="p-1.5 w-8"></th>
                      <th className="p-1.5 text-right">نوع المصروف</th>
                      <th className="p-1.5 text-right">البيان</th>
                      <th className="p-1.5 text-right">الجهة / المستفيد</th>
                      <th className="p-1.5 text-right">رقم المرجع</th>
                      <th className="p-1.5 text-right">التوزيع</th>
                      <th className="p-1.5 text-right">العملة</th>
                      <th className="p-1.5 text-right">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unpaidExpenses.map((e, idx) => (
                      <tr key={e._key} className="border-b border-slate-200 dark:border-slate-800">
                        <td className="p-1 text-center">
                          <button type="button" disabled={isReadOnly} onClick={() => setUnpaidExpenses((p) => p.filter((_, i) => i !== idx))} className="text-rose-700 hover:bg-rose-50 p-1 rounded cursor-pointer disabled:opacity-40">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.expense_type} onChange={(ev) => setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, expense_type: ev.target.value } : x)))} className={`${inputBase} w-32`}>
                            {EXPENSE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </td>
                        <td className="p-1">
                          <input disabled={isReadOnly} value={e.description} onChange={(ev) => setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, description: ev.target.value } : x)))} className={`${inputBase} w-full min-w-[140px]`} placeholder="تفاصيل المصروف" />
                        </td>
                        <td className="p-1">
                          <input disabled={isReadOnly} value={e.beneficiary_name} onChange={(ev) => setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, beneficiary_name: ev.target.value } : x)))} className={`${inputBase} w-32`} placeholder="اسم المخلص/الشركة" />
                        </td>
                        <td className="p-1">
                          <input disabled={isReadOnly} value={e.reference_no} onChange={(ev) => setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, reference_no: ev.target.value } : x)))} className={`${inputBase} w-24 font-mono`} />
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.allocation_method} onChange={(ev) => setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, allocation_method: ev.target.value as any } : x)))} className={`${inputBase} w-24`}>
                            <option value="by_value">بالقيمة</option>
                            <option value="by_qty">بالكمية</option>
                            <option value="equal">بالتساوي</option>
                          </select>
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.currency} onChange={(ev) => {
                            const c = currencies.find((x) => x.symbol === ev.target.value);
                            setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, currency: ev.target.value, exchange_rate: Number(c?.exchange_rate) || 1 } : x)));
                          }} className={`${inputBase} w-20`}>
                            {currencies.map((c) => <option key={c.id} value={c.symbol}>{c.symbol}</option>)}
                          </select>
                        </td>
                        <td className="p-1">
                          <input type="number" min="0" step="0.01" disabled={isReadOnly} value={e.amount} onChange={(ev) => setUnpaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, amount: Number(ev.target.value) || 0 } : x)))} className={`${inputBase} w-24 text-center font-mono font-bold tabular-nums`} />
                        </td>
                      </tr>
                    ))}
                    {unpaidExpenses.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-4 text-center text-slate-500">لا توجد تكاليف غير مدفوعة — اضغط "إضافة مصروف" لتسجيل شحن أو جمارك أو تخليص آجل.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5. تكاليف/مصاريف مدفوعه */}
          {headerTab === "paid_costs" && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Calculator className="w-4 h-4 text-emerald-700" /> تكاليف ومصاريف شراء مدفوعة (تُخصم مباشرة من الصندوق / البنك)
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                    الإجمالي: {fmtNum(calc.paidTotal)} {currency}
                  </span>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setPaidExpenses((p) => [...p, createEmptyExpense("paid", currency, exchangeRate, safeId || (safes[0]?.id ? String(safes[0].id) : ""))])}
                    className="h-7 px-2.5 rounded-sm bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة مصروف مدفوع
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-400/80 dark:border-slate-700 bg-white dark:bg-slate-900">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-200/80 dark:bg-slate-800 border-b border-slate-400/80">
                    <tr>
                      <th className="p-1.5 w-8"></th>
                      <th className="p-1.5 text-right">نوع المصروف</th>
                      <th className="p-1.5 text-right">البيان</th>
                      <th className="p-1.5 text-right">طريقة الدفع</th>
                      <th className="p-1.5 text-right">الصندوق</th>
                      <th className="p-1.5 text-right">التوزيع</th>
                      <th className="p-1.5 text-right">العملة</th>
                      <th className="p-1.5 text-right">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paidExpenses.map((e, idx) => (
                      <tr key={e._key} className="border-b border-slate-200 dark:border-slate-800">
                        <td className="p-1 text-center">
                          <button type="button" disabled={isReadOnly} onClick={() => setPaidExpenses((p) => p.filter((_, i) => i !== idx))} className="text-rose-700 hover:bg-rose-50 p-1 rounded cursor-pointer disabled:opacity-40">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.expense_type} onChange={(ev) => setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, expense_type: ev.target.value } : x)))} className={`${inputBase} w-32`}>
                            {EXPENSE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </td>
                        <td className="p-1">
                          <input disabled={isReadOnly} value={e.description} onChange={(ev) => setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, description: ev.target.value } : x)))} className={`${inputBase} w-full min-w-[140px]`} placeholder="تفاصيل المصروف" />
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.payment_method} onChange={(ev) => setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, payment_method: ev.target.value } : x)))} className={`${inputBase} w-28`}>
                            <option value="cash">نقداً</option>
                            <option value="bank_transfer">حوالة بنكية</option>
                            <option value="card">بطاقة ائتمان</option>
                            <option value="check">شيك</option>
                          </select>
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.safe_id} onChange={(ev) => setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, safe_id: ev.target.value } : x)))} className={`${inputBase} w-32`}>
                            <option value="">الافتراضي</option>
                            {safes.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                          </select>
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.allocation_method} onChange={(ev) => setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, allocation_method: ev.target.value as any } : x)))} className={`${inputBase} w-24`}>
                            <option value="by_value">بالقيمة</option>
                            <option value="by_qty">بالكمية</option>
                            <option value="equal">بالتساوي</option>
                          </select>
                        </td>
                        <td className="p-1">
                          <select disabled={isReadOnly} value={e.currency} onChange={(ev) => {
                            const c = currencies.find((x) => x.symbol === ev.target.value);
                            setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, currency: ev.target.value, exchange_rate: Number(c?.exchange_rate) || 1 } : x)));
                          }} className={`${inputBase} w-20`}>
                            {currencies.map((c) => <option key={c.id} value={c.symbol}>{c.symbol}</option>)}
                          </select>
                        </td>
                        <td className="p-1">
                          <input type="number" min="0" step="0.01" disabled={isReadOnly} value={e.amount} onChange={(ev) => setPaidExpenses((p) => p.map((x, i) => (i === idx ? { ...x, amount: Number(ev.target.value) || 0 } : x)))} className={`${inputBase} w-24 text-center font-mono font-bold tabular-nums`} />
                        </td>
                      </tr>
                    ))}
                    {paidExpenses.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-4 text-center text-slate-500">لا توجد تكاليف مدفوعة — اضغط "إضافة مصروف مدفوع" لتسجيل المصروفات النقدية أو البنكية.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. ج. اصناف (جملة أصناف / إضافة سريعة وملخص المجموعات) */}
          {headerTab === "bulk_items" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
              <div className="lg:col-span-7 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={bulkSearch}
                    onChange={(e) => setBulkSearch(e.target.value)}
                    placeholder="ابحث بالاسم أو الكود أو الباركود لإضافة سريعة..."
                    className={`${inputBase} flex-1 min-w-[160px]`}
                  />
                  <select value={bulkGroupFilter} onChange={(e) => setBulkGroupFilter(e.target.value)} className={`${inputBase} w-40`}>
                    <option value="">كل المجموعات</option>
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="max-h-32 overflow-y-auto border border-slate-400/80 bg-white dark:bg-slate-900">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-200/80 dark:bg-slate-800 sticky top-0">
                      <tr>
                        <th className="p-1 text-right">الكود</th>
                        <th className="p-1 text-right">اسم الصنف</th>
                        <th className="p-1 text-right">المخزون</th>
                        <th className="p-1 text-right">التكلفة</th>
                        <th className="p-1 w-16">إدراج</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProductsBulk.slice(0, 40).map((p: any) => (
                        <tr key={p.id} className="border-b border-slate-100 dark:border-slate-800 hover:bg-sky-50 dark:hover:bg-slate-800/60">
                          <td className="p-1 font-mono">{p.number || p.id}</td>
                          <td className="p-1 font-semibold">{p.name}</td>
                          <td className="p-1 font-mono tabular-nums">{p.stock ?? 0}</td>
                          <td className="p-1 font-mono tabular-nums">{fmtNum(p.cost)}</td>
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => {
                                const emptyIdx = items.findIndex((x) => !x.product_id && !x.product_name.trim());
                                if (emptyIdx >= 0) {
                                  selectProductForRow(emptyIdx, p);
                                } else {
                                  setItems((prev) => [...prev, createEmptyLine(warehouseId, taxRate)]);
                                  setTimeout(() => selectProductForRow(items.length, p), 0);
                                }
                              }}
                              className="px-2 py-0.5 rounded-sm bg-sky-700 text-white font-bold hover:bg-sky-800 disabled:opacity-40 cursor-pointer"
                            >
                              +
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="lg:col-span-5">
                <div className="font-bold mb-1 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" /> ملخص أصناف الفاتورة حسب المجموعة
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-400/80 bg-white dark:bg-slate-900">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-200/80 dark:bg-slate-800">
                      <tr>
                        <th className="p-1.5 text-right">المجموعة</th>
                        <th className="p-1.5 text-center">عدد البنود</th>
                        <th className="p-1.5 text-center">إجمالي الكمية</th>
                        <th className="p-1.5 text-right">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupSummary.map((g, idx) => (
                        <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="p-1.5 font-bold">{g.name}</td>
                          <td className="p-1.5 text-center font-mono tabular-nums">{g.count}</td>
                          <td className="p-1.5 text-center font-mono tabular-nums">{g.qty}</td>
                          <td className="p-1.5 font-mono font-bold tabular-nums">{fmtNum(g.total)}</td>
                        </tr>
                      ))}
                      {groupSummary.length === 0 && (
                        <tr><td colSpan={4} className="p-3 text-center text-slate-500">لا توجد أصناف مضافة بعد.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ─── SPLIT-PANE EXPAND BAR (>>  <<) ─── */}
      <div className="flex items-center justify-between px-2 py-1 bg-[#d7e2ee] dark:bg-slate-900 border-b border-slate-300 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => {
              setItems((prev) => [...prev, createEmptyLine(warehouseId, taxRate)]);
              setActiveRowIndex(items.length);
            }}
            className="h-6 px-2.5 rounded-sm bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> إضافة سطر صنف
          </button>
          <span className="text-[11px] text-slate-600 dark:text-slate-400">
            السطر النشط: <strong className="font-mono text-slate-900 dark:text-white">{activeRowIndex + 1}</strong>
            {activeItem?.product_name ? ` — ${activeItem.product_name}` : ""}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSplitMode((m) => (m === "expand_left" ? "balanced" : "expand_left"))}
            title="توسيع جدول الأسعار والكميات"
            className={`h-6 w-8 rounded-sm border text-xs font-black flex items-center justify-center cursor-pointer ${
              splitMode === "expand_left"
                ? "bg-sky-700 text-white border-sky-800"
                : "bg-[#f0f3f7] hover:bg-white border-slate-400 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
            }`}
          >
            &gt;&gt;
          </button>
          <button
            type="button"
            onClick={() => setSplitMode((m) => (m === "expand_right" ? "balanced" : "expand_right"))}
            title="توسيع جدول الأصناف"
            className={`h-6 w-8 rounded-sm border text-xs font-black flex items-center justify-center cursor-pointer ${
              splitMode === "expand_right"
                ? "bg-sky-700 text-white border-sky-800"
                : "bg-[#f0f3f7] hover:bg-white border-slate-400 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
            }`}
          >
            &lt;&lt;
          </button>
        </div>
      </div>

      {/* ─── HORIZONTAL SPLIT ITEMS GRID ─── */}
      <div className="grid grid-cols-12 gap-1.5 px-2 pb-2 bg-[#d7e2ee] dark:bg-slate-900">
        {/* RIGHT STATIC PANE: المجموعه | الصنف | اسم الصنف | الوحده */}
        <div
          className={`${
            splitMode === "expand_right" ? "col-span-12 lg:col-span-7" : splitMode === "expand_left" ? "col-span-12 lg:col-span-3" : "col-span-12 lg:col-span-5"
          } flex flex-col`}
        >
          <div className="h-[27px] flex items-center justify-between px-2 text-[11px] font-bold text-slate-700 dark:text-slate-300">
            <span>بيانات الأصناف ({items.filter((i) => i.product_id || i.product_name.trim()).length})</span>
          </div>
          <div className="border border-slate-500/80 dark:border-slate-700 bg-[#b8daf5] dark:bg-slate-900/90 overflow-x-auto max-h-[240px] overflow-y-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead className="sticky top-0 z-10 bg-gradient-to-b from-[#d9dbe0] to-[#c4c8d0] dark:from-slate-800 dark:to-slate-900 text-slate-900 dark:text-slate-100 border-b border-slate-500">
                <tr>
                  <th className="w-7 p-1 border-l border-slate-400"></th>
                  <th className="p-1 border-l border-slate-400 text-center w-20">المجموعه</th>
                  <th className="p-1 border-l border-slate-400 text-center w-20">الصنف</th>
                  <th className="p-1 border-l border-slate-400 text-center min-w-[160px]">اسم الصنف</th>
                  <th className="p-1 text-center w-20">الوحده</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const isActive = idx === activeRowIndex;
                  return (
                    <tr
                      key={it._key}
                      onClick={() => setActiveRowIndex(idx)}
                      className={`h-8 border-b border-slate-400/70 dark:border-slate-700 ${
                        isActive ? "bg-white dark:bg-sky-950/50 ring-1 ring-inset ring-sky-600" : idx % 2 === 0 ? "bg-[#c8e1f5] dark:bg-slate-900" : "bg-[#b6d6f0] dark:bg-slate-800/70"
                      }`}
                    >
                      <td className="p-0.5 border-l border-slate-400/70 text-center">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeRow(idx);
                          }}
                          title="حذف السطر"
                          className="w-5 h-5 mx-auto flex items-center justify-center text-rose-700 hover:bg-rose-100 rounded-sm disabled:opacity-40 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </td>
                      <td className="p-0.5 border-l border-slate-400/70 text-center text-[10px] font-semibold truncate max-w-[90px]" title={it.category_name}>
                        {it.category_name || "—"}
                      </td>
                      <td className="p-0.5 border-l border-slate-400/70">
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={it.product_code}
                          onChange={(e) => updateItem(idx, { product_code: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const q = it.product_code.trim();
                              const match = products.find(
                                (p: any) => String(p.number) === q || String(p.barcode || "") === q || String(p.id) === q
                              );
                              if (match) selectProductForRow(idx, match);
                              else {
                                setRowPickerIndex(idx);
                                setRowPickerQuery(q);
                              }
                            }
                          }}
                          placeholder="كود..."
                          className="w-full h-6 px-1 text-[11px] font-mono text-center bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                        />
                      </td>
                      <td className="p-0.5 border-l border-slate-400/70 relative">
                        <div className="flex items-center">
                          <input
                            type="text"
                            disabled={isReadOnly}
                            value={rowPickerIndex === idx ? rowPickerQuery : it.product_name}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              if (!isReadOnly) {
                                setRowPickerIndex(idx);
                                setRowPickerQuery(it.product_name);
                              }
                            }}
                            onBlur={() => setTimeout(() => setRowPickerIndex((c) => (c === idx ? null : c)), 180)}
                            onChange={(e) => {
                              setRowPickerIndex(idx);
                              setRowPickerQuery(e.target.value);
                              updateItem(idx, { product_name: e.target.value });
                            }}
                            placeholder="اختر أو ابحث عن الصنف..."
                            className="w-full h-6 px-1.5 text-[11px] font-bold bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </div>
                        {rowPickerIndex === idx && !isReadOnly && (
                          <div className="absolute right-0 left-0 top-full z-50 max-h-48 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-500 shadow-xl">
                            {products
                              .filter((p: any) => {
                                const q = rowPickerQuery.trim().toLowerCase();
                                if (!q) return true;
                                return (
                                  String(p.name || "").toLowerCase().includes(q) ||
                                  String(p.number || "").includes(q) ||
                                  String(p.barcode || "").toLowerCase().includes(q)
                                );
                              })
                              .slice(0, 25)
                              .map((p: any) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    selectProductForRow(idx, p);
                                  }}
                                  className="w-full px-2 py-1 text-right text-[11px] hover:bg-sky-100 dark:hover:bg-slate-800 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 cursor-pointer"
                                >
                                  <span className="font-bold truncate">{p.name}</span>
                                  <span className="font-mono text-[10px] text-slate-500 shrink-0 mr-1">
                                    #{p.number} | {fmtNum(p.cost)}
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}
                      </td>
                      <td className="p-0.5">
                        <select
                          disabled={isReadOnly}
                          value={it.unit}
                          onChange={(e) => updateItem(idx, { unit: e.target.value })}
                          className="w-full h-6 px-0.5 text-[11px] font-semibold bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none text-center"
                        >
                          <option value={it.unit || "حبة"}>{it.unit || "حبة"}</option>
                          {unitsList
                            .filter((u) => u.name !== it.unit)
                            .map((u) => (
                              <option key={u.id} value={u.name}>
                                {u.name}
                              </option>
                            ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* LEFT TABBED PANE: العدد-السعر | تفاصيل-تكاليف/مصاريف | تعديل تسعيرة الاصناف */}
        <div
          className={`${
            splitMode === "expand_left" ? "col-span-12 lg:col-span-9" : splitMode === "expand_right" ? "col-span-12 lg:col-span-5" : "col-span-12 lg:col-span-7"
          } flex flex-col`}
        >
          {/* 3 Sub-Tabs */}
          <div className="flex items-end gap-0.5 h-[27px]">
            {(
              [
                { id: "qty_price", label: "العدد-السعر" },
                { id: "cost_details", label: "تفاصيل-تكاليف/مصاريف" },
                { id: "price_adjust", label: "تعديل تسعيرة الاصناف" },
              ] as { id: GridSubTab; label: string }[]
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setGridSubTab(st.id)}
                className={`px-3 py-1 text-[11px] font-bold border border-b-0 rounded-t-sm cursor-pointer whitespace-nowrap ${
                  gridSubTab === st.id
                    ? "bg-[#9ac8ef] dark:bg-sky-900 border-slate-500 text-slate-950 dark:text-white -mb-px pb-[5px] z-10"
                    : "bg-[#c6ddf2] hover:bg-[#d8e8f7] dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-400 text-slate-700 dark:text-slate-300"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="border border-slate-500/80 dark:border-slate-700 bg-[#b8daf5] dark:bg-slate-900/90 overflow-x-auto max-h-[240px] overflow-y-auto">
            {/* SUB-TAB 1: العدد-السعر */}
            {gridSubTab === "qty_price" && (
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-gradient-to-b from-[#d9dbe0] to-[#c4c8d0] dark:from-slate-800 dark:to-slate-900 text-slate-900 dark:text-slate-100 border-b border-slate-500">
                  <tr>
                    <th className="p-1 border-l border-slate-400 text-center w-20">المخزن</th>
                    <th className="p-1 border-l border-slate-400 text-center w-16 text-rose-800 dark:text-rose-300 font-black">العدد</th>
                    <th className="p-1 border-l border-slate-400 text-center w-12">SN</th>
                    <th className="p-1 border-l border-slate-400 text-center w-14">مجاني</th>
                    <th className="p-1 border-l border-slate-400 text-center w-20">السعر</th>
                    <th className="p-1 border-l border-slate-400 text-center w-16">تخفيض%</th>
                    <th className="p-1 border-l border-slate-400 text-center w-20">تخفيض للصنف</th>
                    <th className="p-1 border-l border-slate-400 text-center w-28">الانتهاء</th>
                    <th className="p-1 border-l border-slate-400 text-center w-16">ضريبه</th>
                    <th className="p-1 border-l border-slate-400 text-center w-20">الاجمالي</th>
                    <th className="p-1 text-center w-24">اجمالي المبلغ+ضريبه</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => {
                    const isActive = idx === activeRowIndex;
                    const rowCalc = calc.rows[idx] || { subAfterDisc: 0, lineTax: 0, lineTotalInclTax: 0 };
                    return (
                      <tr
                        key={it._key}
                        onClick={() => setActiveRowIndex(idx)}
                        className={`h-8 border-b border-slate-400/70 dark:border-slate-700 ${
                          isActive ? "bg-white dark:bg-sky-950/50 ring-1 ring-inset ring-sky-600" : idx % 2 === 0 ? "bg-[#eef2e6] dark:bg-slate-900" : "bg-[#e3ead8] dark:bg-slate-800/70"
                        }`}
                      >
                        <td className="p-0.5 border-l border-slate-400/70">
                          <select
                            disabled={isReadOnly}
                            value={it.warehouse_id}
                            onChange={(e) => updateItem(idx, { warehouse_id: Number(e.target.value) })}
                            className="w-full h-6 text-[10px] bg-transparent text-center focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          >
                            {warehouses.length === 0 && <option value={1}>الرئيسي</option>}
                            {warehouses.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            disabled={isReadOnly}
                            value={it.quantity}
                            onChange={(e) => handleQtyChange(idx, Math.max(0, Number(e.target.value) || 0))}
                            className="w-full h-6 text-center font-mono font-black tabular-nums bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveRowIndex(idx);
                              setSnModalRow(idx);
                              setSnInput("");
                              setSnBulkInput("");
                            }}
                            className={`h-6 px-1.5 rounded-sm border text-[10px] font-black cursor-pointer whitespace-nowrap ${
                              it.serial_numbers.length > 0 || it.batch_number
                                ? "bg-amber-300 border-amber-600 text-slate-950"
                                : "bg-[#f0f3f7] hover:bg-white border-slate-400 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
                            }`}
                          >
                            SN{it.serial_numbers.length > 0 ? `(${it.serial_numbers.length})` : ""}
                          </button>
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            disabled={isReadOnly}
                            value={it.bonus_qty}
                            onChange={(e) => updateItem(idx, { bonus_qty: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full h-6 text-center font-mono tabular-nums bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isReadOnly}
                            value={it.unit_price}
                            onChange={(e) => handlePriceChange(idx, Math.max(0, Number(e.target.value) || 0))}
                            className="w-full h-6 text-center font-mono font-bold text-blue-900 dark:text-sky-300 tabular-nums bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            disabled={isReadOnly || !applyItemDiscount}
                            value={it.discount_percent}
                            onChange={(e) => handleLineDiscPct(idx, Number(e.target.value) || 0)}
                            className="w-full h-6 text-center font-mono tabular-nums bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isReadOnly || !applyItemDiscount}
                            value={it.discount_amount}
                            onChange={(e) => handleLineDiscAmt(idx, Number(e.target.value) || 0)}
                            className="w-full h-6 text-center font-mono tabular-nums bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="date"
                            disabled={isReadOnly}
                            value={it.expiry_date}
                            onChange={(e) => updateItem(idx, { expiry_date: e.target.value })}
                            className="w-full h-6 text-[10px] font-mono bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none px-0.5"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isReadOnly}
                            value={Number(it.tax_amount > 0 ? it.tax_amount : rowCalc.lineTax).toFixed(2)}
                            onChange={(e) => updateItem(idx, { tax_amount: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full h-6 text-center font-mono tabular-nums bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                          />
                        </td>
                        <td className="p-0.5 border-l border-slate-400/70 text-center font-mono font-bold tabular-nums bg-white/40 dark:bg-slate-800/40">
                          {fmtNum(rowCalc.subAfterDisc)}
                        </td>
                        <td className="p-0.5 text-center font-mono font-black text-slate-950 dark:text-white tabular-nums bg-sky-100/70 dark:bg-sky-900/40">
                          {fmtNum(rowCalc.lineTotalInclTax)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {/* SUB-TAB 2: تفاصيل-تكاليف/مصاريف */}
            {gridSubTab === "cost_details" && (
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-gradient-to-b from-[#d9dbe0] to-[#c4c8d0] dark:from-slate-800 dark:to-slate-900 border-b border-slate-500">
                  <tr>
                    <th className="p-1.5 border-l border-slate-400 text-right">الصنف</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">إجمالي الكمية</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">سعر الشراء الأساسي</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">نصيب غير مدفوعة</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">نصيب مدفوعة</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">إجمالي المصاريف</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">التكلفة الفعلية للوحدة</th>
                    <th className="p-1.5 text-center">الإجمالي المحمّل</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => {
                    const rc = calc.rows[idx];
                    if (!it.product_id && !it.product_name.trim()) return null;
                    return (
                      <tr key={it._key} onClick={() => setActiveRowIndex(idx)} className="h-8 border-b border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900">
                        <td className="p-1.5 border-l border-slate-300 font-bold">{it.product_name}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono tabular-nums">{it.quantity + it.bonus_qty}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono tabular-nums">{fmtNum(it.unit_price)}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono tabular-nums text-amber-800 dark:text-amber-300">{fmtNum(rc.allocUnpaid)}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono tabular-nums text-emerald-800 dark:text-emerald-300">{fmtNum(rc.allocPaid)}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono font-bold tabular-nums">{fmtNum(rc.allocTotal)}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono font-black text-sky-900 dark:text-sky-300 tabular-nums">{fmtNum(rc.landedUnitCost)}</td>
                        <td className="p-1.5 text-center font-mono font-black tabular-nums">{fmtNum(rc.landedLineTotal)}</td>
                      </tr>
                    );
                  })}
                  {items.every((it) => !it.product_id && !it.product_name.trim()) && (
                    <tr><td colSpan={8} className="p-6 text-center text-slate-500">أضف أصنافاً لعرض توزيع التكاليف والمصاريف على كل صنف.</td></tr>
                  )}
                </tbody>
              </table>
            )}

            {/* SUB-TAB 3: تعديل تسعيرة الاصناف */}
            {gridSubTab === "price_adjust" && (
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-gradient-to-b from-[#d9dbe0] to-[#c4c8d0] dark:from-slate-800 dark:to-slate-900 border-b border-slate-500">
                  <tr>
                    <th className="p-1.5 border-l border-slate-400 text-right">الصنف</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">التكلفة السابقة</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">التكلفة الجديدة (س.ت)</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">سعر البيع الحالي</th>
                    <th className="p-1.5 border-l border-slate-400 text-center w-28">سعر البيع الجديد</th>
                    <th className="p-1.5 border-l border-slate-400 text-center">هامش الربح %</th>
                    <th className="p-1.5 text-center w-24">تحديث السعر</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => {
                    const rc = calc.rows[idx];
                    if (!it.product_id && !it.product_name.trim()) return null;
                    const newSell = Number(it.new_selling_price || it.current_price || 0);
                    const costBasis = rc.landedUnitCost || it.unit_price || 0;
                    const margin = costBasis > 0 ? (((newSell - costBasis) / costBasis) * 100) : 0;
                    return (
                      <tr key={it._key} onClick={() => setActiveRowIndex(idx)} className="h-8 border-b border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900">
                        <td className="p-1.5 border-l border-slate-300 font-bold">{it.product_name}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono tabular-nums">{fmtNum(it.current_cost)}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono font-bold text-sky-900 dark:text-sky-300 tabular-nums">{fmtNum(costBasis)}</td>
                        <td className="p-1.5 border-l border-slate-300 text-center font-mono tabular-nums">{fmtNum(it.current_price)}</td>
                        <td className="p-1 border-l border-slate-300">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isReadOnly}
                            value={it.new_selling_price}
                            onChange={(e) => updateItem(idx, { new_selling_price: e.target.value, update_selling_price: true })}
                            className={`${inputBase} w-full text-center font-mono font-bold tabular-nums`}
                          />
                        </td>
                        <td className={`p-1.5 border-l border-slate-300 text-center font-mono font-bold tabular-nums ${margin < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                          {margin.toFixed(1)}%
                        </td>
                        <td className="p-1.5 text-center">
                          <input
                            type="checkbox"
                            disabled={isReadOnly}
                            checked={it.update_selling_price}
                            onChange={(e) => updateItem(idx, { update_selling_price: e.target.checked })}
                            className="w-4 h-4 accent-emerald-700 cursor-pointer"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {items.every((it) => !it.product_id && !it.product_name.trim()) && (
                    <tr><td colSpan={7} className="p-6 text-center text-slate-500">أضف أصنافاً لتعديل أسعار البيع وحساب هوامش الربح تلقائياً.</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* ─── BOTTOM HORIZONTAL SUMMARY & ITEM INTELLIGENCE PANEL ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 px-2 pb-2 bg-[#d7e2ee] dark:bg-slate-900">
        {/* RIGHT PANEL: تفاصيل | ك.م | حركة الصنف | ت.صنف */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="flex items-end gap-0.5">
            {(
              [
                { id: "details", label: "تفاصيل" },
                { id: "wh_qty", label: "ك.م" },
                { id: "movements", label: "حركة الصنف" },
                { id: "item_card", label: "ت.صنف" },
              ] as { id: InfoSubTab; label: string }[]
            ).map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setInfoSubTab(tb.id)}
                className={`px-3 py-1 text-[11px] font-bold border border-b-0 rounded-t-sm cursor-pointer whitespace-nowrap ${
                  infoSubTab === tb.id
                    ? "bg-[#eaebe4] dark:bg-slate-800 border-slate-500 text-slate-950 dark:text-white -mb-px pb-[5px] z-10"
                    : "bg-[#cfd5dc] hover:bg-[#dfe4ea] dark:bg-slate-900 border-slate-400 text-slate-700 dark:text-slate-300"
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          <div className="bg-[#eaebe4] dark:bg-slate-800/90 border border-slate-500/80 dark:border-slate-700 p-2 min-h-[128px]">
            {infoSubTab === "details" && (
              <div className="grid grid-cols-12 gap-2 items-start text-[11px]">
                {/* الرصيد للعمله */}
                <div className="col-span-6 md:col-span-3 flex flex-col justify-center gap-1 pt-2 border-l border-slate-300 dark:border-slate-700 pl-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300">الرصيد للعمله:</span>
                  <div className={`px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-400 dark:border-slate-600 text-center font-mono font-black text-sm tabular-nums ${liveSupplierBalance > 0 ? "text-rose-800 dark:text-rose-400" : "text-emerald-800 dark:text-emerald-400"}`}>
                    {fmtNum(liveSupplierBalance)}{liveSupplierBalance > 0 ? "-" : ""}
                  </div>
                  <span className="text-[10px] text-slate-500 text-center font-mono">{currency}</span>
                </div>

                {/* اخر سعر / اعلى سعر / اقل سعر */}
                <div className="col-span-6 md:col-span-3 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold">اخر سعر</span>
                    <input readOnly value={fmtNum(itemIntel?.last_price ?? 0, 1)} className={`${inputBase} h-6 w-20 text-center font-mono tabular-nums`} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold">اعلى سعر</span>
                    <input readOnly value={fmtNum(itemIntel?.max_price ?? 0, 1)} className={`${inputBase} h-6 w-20 text-center font-mono tabular-nums`} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold">اقل سعر</span>
                    <input readOnly value={fmtNum(itemIntel?.min_price ?? 0, 1)} className={`${inputBase} h-6 w-20 text-center font-mono tabular-nums`} />
                  </div>
                </div>

                {/* اخر سعر شراء / س.ت */}
                <div className="col-span-6 md:col-span-3 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold whitespace-nowrap">اخر سعر شراء</span>
                    <input readOnly value={fmtNum(itemIntel?.last_purchase_price ?? 0, 1)} className={`${inputBase} h-6 w-20 text-center font-mono tabular-nums`} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold">س.ت</span>
                    <input readOnly value={fmtNum(itemIntel?.current_cost ?? activeItem?.current_cost ?? 0, 1)} className={`${inputBase} h-6 w-20 text-center font-mono tabular-nums`} />
                  </div>
                </div>

                {/* العدد للمخزن / ع.كل المخازن / اجمالي القطع / م. */}
                <div className="col-span-6 md:col-span-3 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold whitespace-nowrap">العدد للمخزن</span>
                    <input readOnly value={itemIntel?.warehouse_stock ?? 0} className={`${inputBase} h-6 w-16 text-center font-mono tabular-nums`} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold whitespace-nowrap">ع.كل المخازن</span>
                    <input readOnly value={itemIntel?.total_stock ?? 0} className={`${inputBase} h-6 w-16 text-center font-mono tabular-nums`} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold whitespace-nowrap">اجمالي القطع</span>
                    <input readOnly value={calc.totalPieces} className={`${inputBase} h-6 w-16 text-center font-mono font-black text-sky-900 dark:text-sky-300 tabular-nums`} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold">م.</span>
                    <input
                      disabled={isReadOnly || !activeItem}
                      value={activeItem?.notes || ""}
                      onChange={(e) => activeItem && updateItem(activeRowIndex, { notes: e.target.value })}
                      placeholder="ملاحظة السطر"
                      className={`${inputBase} h-6 flex-1 min-w-0`}
                    />
                  </div>
                </div>
              </div>
            )}

            {infoSubTab === "wh_qty" && (
              <div className="max-h-28 overflow-y-auto">
                {!activeProductId ? (
                  <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                    <Warehouse className="w-4 h-4" /> اختر صنفاً في الجدول لعرض رصيده عبر جميع المخازن.
                  </div>
                ) : (
                  <table className="w-full text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
                    <thead className="bg-slate-200 dark:bg-slate-800">
                      <tr>
                        <th className="p-1 text-right">المخزن</th>
                        <th className="p-1 text-center">الرصيد المتاح</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(itemIntel?.warehouses_breakdown || []).map((w: any) => (
                        <tr key={w.warehouse_id} className="border-t border-slate-200 dark:border-slate-800">
                          <td className="p-1 font-semibold">{w.warehouse_name}</td>
                          <td className="p-1 text-center font-mono font-bold tabular-nums">{w.stock}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {infoSubTab === "movements" && (
              <div className="max-h-28 overflow-y-auto">
                {!activeProductId ? (
                  <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                    <History className="w-4 h-4" /> اختر صنفاً لعرض آخر حركات المخزون والمشتريات الخاصة به.
                  </div>
                ) : (
                  <table className="w-full text-[10px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
                    <thead className="bg-slate-200 dark:bg-slate-800 sticky top-0">
                      <tr>
                        <th className="p-1 text-right">التاريخ</th>
                        <th className="p-1 text-center">النوع</th>
                        <th className="p-1 text-center">الكمية</th>
                        <th className="p-1 text-center">الرصيد بعد</th>
                        <th className="p-1 text-right">السبب / المرجع</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(itemIntel?.movements || []).map((m: any) => (
                        <tr key={m.id} className="border-t border-slate-200 dark:border-slate-800">
                          <td className="p-1 font-mono">{String(m.created_at || "").slice(0, 16)}</td>
                          <td className={`p-1 text-center font-bold ${m.type === "in" ? "text-emerald-700" : "text-rose-700"}`}>
                            {m.type === "in" ? "وارد" : m.type === "out" ? "منصرف" : "تسوية"}
                          </td>
                          <td className="p-1 text-center font-mono tabular-nums">{m.quantity}</td>
                          <td className="p-1 text-center font-mono tabular-nums">{m.new_stock}</td>
                          <td className="p-1 truncate max-w-[180px]">{m.reason}</td>
                        </tr>
                      ))}
                      {(itemIntel?.movements || []).length === 0 && (
                        <tr><td colSpan={5} className="p-3 text-center text-slate-500">لا توجد حركات مسجلة لهذا الصنف.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {infoSubTab === "item_card" && (
              <div className="text-[11px]">
                {!itemIntel?.product ? (
                  <div className="p-4 text-center text-xs text-slate-500">اختر صنفاً لعرض بطاقته الفنية الكاملة.</div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-white dark:bg-slate-900 p-2 border border-slate-300 dark:border-slate-700">
                    <div><span className="text-slate-500 block">الكود:</span><strong className="font-mono">{itemIntel.product.number}</strong></div>
                    <div><span className="text-slate-500 block">الباركود:</span><strong className="font-mono">{itemIntel.product.barcode || "—"}</strong></div>
                    <div><span className="text-slate-500 block">المجموعة:</span><strong>{itemIntel.product.category_name || "—"}</strong></div>
                    <div><span className="text-slate-500 block">الوحدة:</span><strong>{itemIntel.product.unit || "حبة"}</strong></div>
                    <div><span className="text-slate-500 block">سعر البيع:</span><strong className="font-mono tabular-nums text-emerald-700">{fmtNum(itemIntel.product.price)}</strong></div>
                    <div><span className="text-slate-500 block">التكلفة الحالية:</span><strong className="font-mono tabular-nums">{fmtNum(itemIntel.product.cost)}</strong></div>
                    <div><span className="text-slate-500 block">حد الطلب:</span><strong className="font-mono tabular-nums">{itemIntel.product.min_stock ?? 0}</strong></div>
                    <div><span className="text-slate-500 block">أقرب انتهاء:</span><strong className="font-mono">{itemIntel.product.expiry_date || "—"}</strong></div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* LEFT PANEL: Totals Summary Matrix */}
        <div className="lg:col-span-5 bg-[#a7d2f2] dark:bg-slate-800 border border-slate-500/80 dark:border-slate-700 text-[11px] grid grid-cols-12">
          {/* Row 1: تخفيض للصنف | نسبة التخفيض | التخفيض */}
          <div className="col-span-4 border-b border-l border-slate-500/60 p-1.5 flex items-center justify-between gap-1">
            <label className="flex items-center gap-1 cursor-pointer font-bold">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={applyItemDiscount}
                onChange={(e) => setApplyItemDiscount(e.target.checked)}
                className="w-3.5 h-3.5 accent-sky-700"
              />
              تخفيض للصنف
            </label>
            <span className="font-mono font-bold tabular-nums">{fmtNum(calc.lineDiscountsTotal)}</span>
          </div>
          <div className="col-span-4 border-b border-l border-slate-500/60 p-1.5 flex items-center justify-between gap-1">
            <span className="font-bold whitespace-nowrap">نسبة التخفيض</span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              disabled={isReadOnly}
              value={headerDiscountPct}
              onChange={(e) => handleHeaderDiscPct(Number(e.target.value) || 0)}
              className={`${inputBase} h-6 w-14 text-center font-mono tabular-nums`}
            />
          </div>
          <div className="col-span-4 border-b border-slate-500/60 p-1.5 flex items-center justify-between gap-1">
            <span className="font-bold">التخفيض</span>
            <input
              type="number"
              min="0"
              step="0.01"
              disabled={isReadOnly}
              value={headerDiscount}
              onChange={(e) => handleHeaderDiscAmt(Number(e.target.value) || 0)}
              className={`${inputBase} h-6 w-16 text-center font-mono tabular-nums`}
            />
          </div>

          {/* Row 2: تخفيض للمجاني | ضريبه % */}
          <div className="col-span-6 border-b border-l border-slate-500/60 p-1.5 flex items-center justify-between gap-2">
            <span className="font-bold">تخفيض للمجاني</span>
            <span className="font-mono font-bold tabular-nums">{fmtNum(calc.bonusDiscount)}</span>
          </div>
          <div className="col-span-6 border-b border-slate-500/60 p-1.5 flex items-center justify-between gap-1">
            <span className="font-bold">ضريبه</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={isReadOnly}
                value={taxAmountManual !== null ? taxAmountManual : Number(calc.computedTax.toFixed(2))}
                onChange={(e) => setTaxAmountManual(Math.max(0, Number(e.target.value) || 0))}
                className={`${inputBase} h-6 w-16 text-center font-mono tabular-nums`}
              />
              <span className="font-bold">%</span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                disabled={isReadOnly}
                value={taxRate}
                onChange={(e) => handleGlobalTaxRate(Number(e.target.value) || 0)}
                className={`${inputBase} h-6 w-14 text-center font-mono font-bold tabular-nums bg-sky-50 dark:bg-slate-900`}
              />
            </div>
          </div>

          {/* Row 3: اجمالي المبلغ | تكاليف/مصاريف */}
          <div className="col-span-6 border-b border-l border-slate-500/60 p-1.5 flex items-center justify-between gap-2">
            <span className="font-bold">اجمالي المبلغ</span>
            <span className="font-mono font-bold tabular-nums">{fmtNum(calc.grossSubtotal)}</span>
          </div>
          <div className="col-span-6 border-b border-slate-500/60 p-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setHeaderTab("unpaid_costs")}
              className="font-bold text-blue-900 dark:text-sky-300 underline cursor-pointer"
            >
              تكاليف/مصاريف
            </button>
            <span className="font-mono font-bold tabular-nums">{fmtNum(calc.landedTotal)}</span>
          </div>

          {/* Row 4: الخصم بعد الضريبه | صافي المبلغ */}
          <div className="col-span-5 border-l border-slate-500/60 p-2 flex items-center justify-between gap-1.5">
            <span className="font-bold whitespace-nowrap">الخصم بعد الضريبه</span>
            <input
              type="number"
              min="0"
              step="0.01"
              disabled={isReadOnly}
              value={discountAfterTax}
              onChange={(e) => setDiscountAfterTax(Math.max(0, Number(e.target.value) || 0))}
              className={`${inputBase} h-7 w-16 text-center font-mono tabular-nums`}
            />
          </div>
          <div className="col-span-7 p-2 flex items-center justify-between gap-2 bg-[#95c6eb] dark:bg-sky-950/70">
            <span className="text-xs font-black text-slate-900 dark:text-white whitespace-nowrap">صافي المبلغ</span>
            <div className="flex items-baseline gap-1 font-mono font-black text-xl text-rose-700 dark:text-rose-400 tabular-nums">
              <span>{fmtNum(calc.netTotal)}</span>
              <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">{currency}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ─── BOTTOM KEYBOARD-SHORTCUT ACTION BAR ─── */}
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 px-3 py-2 bg-gradient-to-b from-[#d8e1eb] to-[#c4d0de] dark:from-slate-900 dark:to-slate-950 border-t border-slate-400/80 dark:border-slate-700">
        <button
          type="button"
          onClick={resetToNewInvoice}
          className="h-9 min-w-[128px] px-4 rounded-sm border border-slate-500 bg-gradient-to-b from-white to-[#e4e7ec] hover:from-sky-50 hover:to-sky-100 text-slate-900 text-sm font-black shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <FilePlus2 className="w-4 h-4 text-sky-700" />
          اضافه - F5
        </button>

        <button
          type="button"
          disabled={!editingId || mode === "edit"}
          onClick={() => editingId && setMode("edit")}
          className="h-9 min-w-[128px] px-4 rounded-sm border border-slate-500 bg-gradient-to-b from-white to-[#e4e7ec] hover:from-amber-50 hover:to-amber-100 disabled:opacity-45 disabled:cursor-not-allowed text-slate-900 text-sm font-black shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Pencil className="w-4 h-4 text-amber-700" />
          تعديل - F7
        </button>

        <button
          type="button"
          disabled={isReadOnly || saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
          className="h-9 min-w-[128px] px-4 rounded-sm border border-emerald-700 bg-gradient-to-b from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-black shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Save className="w-4 h-4" />
          {saveMutation.isPending ? "جارٍ الحفظ..." : "حفظ - F10"}
        </button>

        <button
          type="button"
          disabled={isReadOnly}
          onClick={handleRevert}
          className="h-9 min-w-[120px] px-4 rounded-sm border border-slate-500 bg-gradient-to-b from-white to-[#e4e7ec] hover:from-slate-50 hover:to-slate-200 disabled:opacity-45 disabled:cursor-not-allowed text-slate-900 text-sm font-black shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-4 h-4 text-slate-700" />
          تراجع
        </button>

        <button
          type="button"
          onClick={onExit}
          className="h-9 min-w-[128px] px-4 rounded-sm border border-slate-500 bg-gradient-to-b from-white to-[#e4e7ec] hover:from-rose-50 hover:to-rose-100 text-slate-900 text-sm font-black shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 text-rose-700" />
          خروج - F8
        </button>
      </div>

      {/* ─── MODAL: SERIAL NUMBERS (SN) & BATCH ─── */}
      <Dialog open={snModalRow !== null} onOpenChange={(o) => !o && setSnModalRow(null)}>
        <DialogContent dir="rtl" className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Barcode className="w-4 h-4 text-sky-700" />
              الأرقام التسلسلية (SN) ورقم التشغيلة — {snModalRow !== null ? items[snModalRow]?.product_name || "الصنف" : ""}
            </DialogTitle>
          </DialogHeader>
          {snModalRow !== null && items[snModalRow] && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold block mb-1">رقم التشغيلة / الدفعة (Batch)</label>
                  <Input
                    disabled={isReadOnly}
                    value={items[snModalRow].batch_number}
                    onChange={(e) => updateItem(snModalRow, { batch_number: e.target.value })}
                    placeholder="BATCH-2026-01"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">تاريخ الانتهاء</label>
                  <Input
                    type="date"
                    disabled={isReadOnly}
                    value={items[snModalRow].expiry_date}
                    onChange={(e) => updateItem(snModalRow, { expiry_date: e.target.value })}
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>

              {!isReadOnly && (
                <div className="space-y-2 border-t pt-2">
                  <div className="flex gap-1.5">
                    <Input
                      value={snInput}
                      onChange={(e) => setSnInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && snInput.trim()) {
                          e.preventDefault();
                          const val = snInput.trim();
                          const existing = items[snModalRow].serial_numbers;
                          if (!existing.includes(val)) {
                            updateItem(snModalRow, { serial_numbers: [...existing, val] });
                          }
                          setSnInput("");
                        }
                      }}
                      placeholder="امسح أو اكتب الرقم التسلسلي واضغط Enter..."
                      className="h-8 font-mono text-xs"
                    />
                    <Button
                      size="sm"
                      className="h-8"
                      onClick={() => {
                        const val = snInput.trim();
                        if (!val) return;
                        const existing = items[snModalRow].serial_numbers;
                        if (!existing.includes(val)) updateItem(snModalRow, { serial_numbers: [...existing, val] });
                        setSnInput("");
                      }}
                    >
                      إضافة
                    </Button>
                  </div>
                  <div className="flex gap-1.5 items-start">
                    <Textarea
                      value={snBulkInput}
                      onChange={(e) => setSnBulkInput(e.target.value)}
                      rows={2}
                      placeholder="أو الصق مجموعة أرقام تسلسلية (كل رقم في سطر أو مفصول بفاصلة)..."
                      className="font-mono text-xs"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const parts = snBulkInput.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
                        const merged = Array.from(new Set([...items[snModalRow].serial_numbers, ...parts]));
                        updateItem(snModalRow, { serial_numbers: merged });
                        setSnBulkInput("");
                      }}
                    >
                      إدراج
                    </Button>
                  </div>
                </div>
              )}

              <div className="border rounded-sm max-h-40 overflow-y-auto p-2 bg-slate-50 dark:bg-slate-900">
                <div className="flex justify-between text-[11px] font-bold mb-1.5">
                  <span>المسجّل: {items[snModalRow].serial_numbers.length}</span>
                  <span>الكمية بالفاتورة: {items[snModalRow].quantity + items[snModalRow].bonus_qty}</span>
                </div>
                {items[snModalRow].serial_numbers.length === 0 ? (
                  <div className="text-center text-slate-400 py-3">لا توجد أرقام تسلسلية مسجلة.</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {items[snModalRow].serial_numbers.map((sn, sIdx) => (
                      <span key={sIdx} className="inline-flex items-center gap-1 px-2 py-0.5 bg-white dark:bg-slate-800 border rounded-sm font-mono text-[11px]">
                        {sn}
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(snModalRow, {
                                serial_numbers: items[snModalRow].serial_numbers.filter((_, i) => i !== sIdx),
                              })
                            }
                            className="text-rose-600 cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button size="sm" onClick={() => setSnModalRow(null)}>إغلاق</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: QUICK ADD SUPPLIER (+) ─── */}
      <Dialog open={quickSupplierOpen} onOpenChange={setQuickSupplierOpen}>
        <DialogContent dir="rtl" className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <Plus className="w-4 h-4 text-sky-700" /> إضافة مورد / مصنع جديد سريع
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5 text-xs">
            <div>
              <label className="font-bold block mb-1">اسم المورد / الشركة *</label>
              <Input value={quickSupForm.name} onChange={(e) => setQuickSupForm({ ...quickSupForm, name: e.target.value })} placeholder="مثال: شركة الوسيط للتجارة العامة" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold block mb-1">الجوال</label>
                <Input value={quickSupForm.mobile_number} onChange={(e) => setQuickSupForm({ ...quickSupForm, mobile_number: e.target.value })} />
              </div>
              <div>
                <label className="font-bold block mb-1">الهاتف</label>
                <Input value={quickSupForm.phone} onChange={(e) => setQuickSupForm({ ...quickSupForm, phone: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold block mb-1">الرقم الضريبي</label>
                <Input value={quickSupForm.tax_number} onChange={(e) => setQuickSupForm({ ...quickSupForm, tax_number: e.target.value })} className="font-mono" />
              </div>
              <div>
                <label className="font-bold block mb-1">شروط السداد</label>
                <Input value={quickSupForm.payment_terms} onChange={(e) => setQuickSupForm({ ...quickSupForm, payment_terms: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="font-bold block mb-1">العنوان</label>
              <Input value={quickSupForm.address} onChange={(e) => setQuickSupForm({ ...quickSupForm, address: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setQuickSupplierOpen(false)}>إلغاء</Button>
            <Button size="sm" disabled={!quickSupForm.name.trim() || quickAddSupplier.isPending} onClick={() => quickAddSupplier.mutate()}>
              {quickAddSupplier.isPending ? "جارٍ الحفظ..." : "حفظ واختيار المورد"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: IMPORT FROM PO / GRN ─── */}
      <Dialog open={importModalOpen} onOpenChange={setImportModalOpen}>
        <DialogContent dir="rtl" className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <Download className="w-4 h-4 text-sky-700" /> استيراد من أمر شراء (PO) أو محضر استلام (GRN)
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            <div>
              <h4 className="font-bold mb-1.5 flex items-center gap-1.5"><ShoppingCart className="w-3.5 h-3.5" /> أوامر الشراء ({orders.length})</h4>
              <div className="border rounded-sm max-h-48 overflow-y-auto">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0">
                    <tr>
                      <th className="p-1.5 text-right">رقم الأمر</th>
                      <th className="p-1.5 text-right">المورد</th>
                      <th className="p-1.5 text-center">الأصناف</th>
                      <th className="p-1.5 text-center">الإجمالي</th>
                      <th className="p-1.5 w-20"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((po: any) => (
                      <tr key={po.id} className="border-t">
                        <td className="p-1.5 font-mono font-bold">{po.po_number}</td>
                        <td className="p-1.5">{po.supplier_name}</td>
                        <td className="p-1.5 text-center font-mono">{(po.items || []).length}</td>
                        <td className="p-1.5 text-center font-mono tabular-nums">{fmtNum(po.total)}</td>
                        <td className="p-1.5 text-center">
                          <Button size="sm" className="h-6 text-[10px] px-2" onClick={() => importFromPO(po)}>استيراد</Button>
                        </td>
                      </tr>
                    ))}
                    {orders.length === 0 && <tr><td colSpan={5} className="p-3 text-center text-slate-500">لا توجد أوامر شراء.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="font-bold mb-1.5 flex items-center gap-1.5"><Truck className="w-3.5 h-3.5" /> محاضر الاستلام والجودة ({grns.length})</h4>
              <div className="border rounded-sm max-h-48 overflow-y-auto">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0">
                    <tr>
                      <th className="p-1.5 text-right">رقم المحضر</th>
                      <th className="p-1.5 text-right">المورد</th>
                      <th className="p-1.5 text-center">الأصناف</th>
                      <th className="p-1.5 w-20"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {grns.map((g: any) => (
                      <tr key={g.id} className="border-t">
                        <td className="p-1.5 font-mono font-bold">{g.grn_number}</td>
                        <td className="p-1.5">{g.supplier_name}</td>
                        <td className="p-1.5 text-center font-mono">{(g.items || []).length}</td>
                        <td className="p-1.5 text-center">
                          <Button size="sm" className="h-6 text-[10px] px-2" onClick={() => importFromGRN(g)}>استيراد</Button>
                        </td>
                      </tr>
                    ))}
                    {grns.length === 0 && <tr><td colSpan={4} className="p-3 text-center text-slate-500">لا توجد محاضر استلام.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: SEARCH & BROWSE INVOICES ─── */}
      <Dialog open={browseModalOpen} onOpenChange={setBrowseModalOpen}>
        <DialogContent dir="rtl" className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <ListFilter className="w-4 h-4 text-sky-700" /> تصفح وبحث فواتير المشتريات ({invoices.length})
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-xs">
            <Input
              value={browseQuery}
              onChange={(e) => setBrowseQuery(e.target.value)}
              placeholder="ابحث برقم الفاتورة، الرقم اليدوي، أو اسم المورد..."
              className="h-8"
            />
            <div className="border rounded-sm max-h-96 overflow-y-auto">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0">
                  <tr>
                    <th className="p-2 text-right">رقم الفاتورة</th>
                    <th className="p-2 text-right">المرجع اليدوي</th>
                    <th className="p-2 text-right">المورد</th>
                    <th className="p-2 text-center">التاريخ</th>
                    <th className="p-2 text-center">الصافي</th>
                    <th className="p-2 text-center">الحالة</th>
                    <th className="p-2 w-20">فتح</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBrowseInvoices.map((inv: any) => (
                    <tr key={inv.id} className="border-t hover:bg-sky-50 dark:hover:bg-slate-800">
                      <td className="p-2 font-mono font-bold text-sky-800 dark:text-sky-300">{inv.invoice_number}</td>
                      <td className="p-2 font-mono text-slate-500">{inv.manual_ref || inv.supplier_invoice_ref || "—"}</td>
                      <td className="p-2 font-semibold">{inv.supplier_name}</td>
                      <td className="p-2 text-center font-mono">{inv.invoice_date}</td>
                      <td className="p-2 text-center font-mono font-bold tabular-nums">{fmtNum(inv.total)} {inv.currency || defaultCurrency}</td>
                      <td className="p-2 text-center">{inv.status === "draft" ? "مسودة" : inv.status === "approved" ? "معتمد" : "نهائي"}</td>
                      <td className="p-2 text-center">
                        <Button
                          size="sm"
                          className="h-6 text-[10px] px-2"
                          onClick={() => {
                            loadInvoiceIntoForm(inv, "view");
                            setBrowseModalOpen(false);
                          }}
                        >
                          فتح
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: DELETE CONFIRM ─── */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 text-rose-700">
              <AlertCircle className="w-4 h-4" /> تأكيد حذف فاتورة المشتريات
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            هل أنت متأكد من حذف الفاتورة <strong className="font-mono">{invoiceNumber}</strong>؟ سيتم عكس حركات المخزون ورصيد المورد والصندوق والقيود المحاسبية المرتبطة بها.
          </p>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteConfirmOpen(false)}>إلغاء</Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => editingId && deleteMutation.mutate(editingId)}
            >
              {deleteMutation.isPending ? "جارٍ الحذف..." : "تأكيد الحذف"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
