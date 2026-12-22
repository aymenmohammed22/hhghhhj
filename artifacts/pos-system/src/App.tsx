import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, ProtectedRoute, useAuth } from "@/components/auth-provider";
import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
import Pos from "@/pages/pos";
import Dashboard from "@/pages/dashboard";
import Products from "@/pages/products";
import Categories from "@/pages/categories";
import StaffMealsPage from "@/pages/staff-meals";
import Orders from "@/pages/orders";
import Customers from "@/pages/customers";
import Users from "@/pages/users";
import Reports from "@/pages/reports";
import Settings from "@/pages/settings";
import PrintLog from "@/pages/print-log";
import HR from "@/pages/hr";
import Returns from "@/pages/returns";
import Accounting from "@/pages/accounting";
import DocumentPrintSettingsPage from "@/pages/document-print-settings";
import ReceiptFormatsStatusPage from "@/pages/receipt-formats-status";
import OnyxErp from "@/pages/onyx-erp";
import Licenses from "@/pages/licenses";
import Suppliers from "@/pages/suppliers";
import Expenses from "@/pages/expenses";
import Inventory from "@/pages/inventory";
import Branches from "@/pages/branches";
import Tables from "@/pages/tables";
import Shifts from "@/pages/shifts";
import Currencies from "@/pages/currencies";
import Audit from "@/pages/audit";
import SystemGuidePage from "@/pages/system-guide";
import BrochuresPage from "./pages/brochures";
import WarehouseSalesInvoices from "./pages/sales-invoices";
import InventoryVariablesPage from "./pages/inventory-variables";
import UnitsPage from "./pages/units";
import ItemTypesPage from "./pages/item-types";
import InventoryTransactionTypesPage from "./pages/inventory-types";
import ItemGroupsPage from "./pages/item-groups";
import WarehouseOperationsPage from "./pages/warehouse-operations";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

import BackupRestorePage from "./pages/backup-restore";
import CashierStatement from "./pages/cashier-statement";
import DeliverySalesReport from "./pages/delivery-sales-report";
import TravelDashboardPage from "./pages/travel-dashboard";
import PassengersPage from "./pages/passengers";
import TravelBookingsPage from "./pages/travel-bookings";
import TravelVisasPage from "./pages/travel-visas";
import TravelHotelsPage from "./pages/travel-hotels";
import TravelDocumentsPage from "./pages/travel-documents";
import TravelAirlinesPage from "./pages/travel-airlines";
import TravelAirportsPage from "./pages/travel-airports";
import TravelHotelsDbPage from "./pages/travel-hotels-db";
import TravelRefundsPage from "./pages/travel-refunds";
import TravelModificationsPage from "./pages/travel-modifications";
import TravelPackagesPage from "./pages/travel-packages";
import TravelTransportPage from "./pages/travel-transport";
import TravelBusTicketsPage from "./pages/travel-bus-tickets";
import TravelInsurancePage from "./pages/travel-insurance";
import TravelSuppliersPage from "./pages/travel-suppliers";
import TravelInvoicesPage from "./pages/travel-invoices";
import TravelQuotationsPage from "./pages/travel-quotations";
import TravelProcurementPage from "./pages/travel-procurement";
import TravelCommissionsPage from "./pages/travel-commissions";
import TravelReportsPage from "./pages/travel-reports";
import TravelDailyOperationsPage from "./pages/travel-daily-operations";
import TravelTasksPage from "./pages/travel-tasks";
import TravelSettingsPage from "./pages/travel-settings";
import TravelWizardBookingPage from "./pages/travel-wizard-booking";
import TravelApprovalsPage from "./pages/travel-approvals";
import TravelBranchesHubPage from "./pages/travel-branches-hub";
import TravelManagerDashboardPage from "./pages/travel-manager-dashboard";
import TravelGdsTerminalPage from "./pages/travel-gds-terminal";
import TravelB2bPortalPage from "./pages/travel-b2b-portal";
import TravelB2cPortalPage from "./pages/travel-b2c-portal";
import TravelBspReconciliationPage from "./pages/travel-bsp-reconciliation";
import TravelNotificationsHubPage from "./pages/travel-notifications-hub";
import TravelAtbPrintingPage from "./pages/travel-atb-printing";
import TravelNdcHubPage from "./pages/travel-ndc-hub";
import TravelHotelAggregatorPage from "./pages/travel-hotel-aggregator";
import TravelCharterAllotmentsPage from "./pages/travel-charter-allotments";
import TravelZatcaCompliancePage from "./pages/travel-zatca-compliance";
import TravelVccPaymentsPage from "./pages/travel-vcc-payments";
import TravelSmartItineraryPage from "./pages/travel-smart-itinerary";
import MainServerSettingsPage from "./pages/main-server-settings";
import NetworkDevicesPage from "./pages/network-devices";
import CentralPrintersPage from "./pages/central-printers";
import PosNetworkTestsPage from "./pages/pos-network-tests";
import { LanSyncProvider } from "./hooks/use-lan-sync";

function HomeRedirect() {
  const { user, hasScreenAccess, isDeveloper } = useAuth();
  const role = (user?.role as string) || "";
  const isPosOnly = Boolean((user as any)?.perm_pos_only) || role === "cashier" || role === "كاشير" || (user as any)?.default_screen === "pos";

  if (isDeveloper) return <Dashboard />;
  if (isPosOnly && hasScreenAccess("/pos")) return <Pos />;
  if (hasScreenAccess("/dashboard")) return <Dashboard />;
  if ((role === "accountant" || role === "محاسب") && hasScreenAccess("/accounting")) return <Accounting />;
  if ((role === "storekeeper" || role === "inventory" || role === "أمين مخزن") && hasScreenAccess("/inventory")) return <Inventory />;
  if ((role === "purchasing" || role === "موظف مشتريات") && hasScreenAccess("/suppliers")) return <Suppliers />;
  if ((role === "hr" || role === "شؤون موظفين") && hasScreenAccess("/hr")) return <HR />;

  if (hasScreenAccess("/pos")) return <Pos />;
  if (hasScreenAccess("/sales-invoices")) return <WarehouseSalesInvoices />;
  if (hasScreenAccess("/orders")) return <Orders />;
  if (hasScreenAccess("/inventory")) return <Inventory />;
  if (hasScreenAccess("/products")) return <Products />;
  if (hasScreenAccess("/suppliers")) return <Suppliers />;
  if (hasScreenAccess("/accounting")) return <Accounting />;
  if (hasScreenAccess("/hr")) return <HR />;
  if (hasScreenAccess("/users")) return <Users />;
  if (hasScreenAccess("/reports")) return <Reports />;
  if (hasScreenAccess("/brochures")) return <BrochuresPage />;
  if (hasScreenAccess("/system-guide")) return <SystemGuidePage />;

  return <SystemGuidePage />;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/travel-dashboard">
        <ProtectedRoute><TravelDashboardPage /></ProtectedRoute>
      </Route>
      <Route path="/travel">
        <ProtectedRoute><TravelDashboardPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/dashboard">
        <ProtectedRoute><TravelDashboardPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-operations">
        <ProtectedRoute><TravelDailyOperationsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/operations">
        <ProtectedRoute><TravelDailyOperationsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-tasks">
        <ProtectedRoute><TravelTasksPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/tasks">
        <ProtectedRoute><TravelTasksPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-settings">
        <ProtectedRoute><TravelSettingsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/settings">
        <ProtectedRoute><TravelSettingsPage /></ProtectedRoute>
      </Route>
      <Route path="/passengers">
        <ProtectedRoute><PassengersPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/passengers">
        <ProtectedRoute><PassengersPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-documents">
        <ProtectedRoute><TravelDocumentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/documents">
        <ProtectedRoute><TravelDocumentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-airlines">
        <ProtectedRoute><TravelAirlinesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/airlines">
        <ProtectedRoute><TravelAirlinesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-airports">
        <ProtectedRoute><TravelAirportsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/airports">
        <ProtectedRoute><TravelAirportsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-hotels-db">
        <ProtectedRoute><TravelHotelsDbPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/hotels-db">
        <ProtectedRoute><TravelHotelsDbPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/hotels-catalog">
        <ProtectedRoute><TravelHotelsDbPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-bookings">
        <ProtectedRoute><TravelBookingsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/bookings">
        <ProtectedRoute><TravelBookingsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-wizard">
        <ProtectedRoute><TravelWizardBookingPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/wizard">
        <ProtectedRoute><TravelWizardBookingPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-approvals">
        <ProtectedRoute><TravelApprovalsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/approvals">
        <ProtectedRoute><TravelApprovalsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-branches-hub">
        <ProtectedRoute><TravelBranchesHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/branches">
        <ProtectedRoute><TravelBranchesHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/branches-hub">
        <ProtectedRoute><TravelBranchesHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-manager-dashboard">
        <ProtectedRoute><TravelManagerDashboardPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/manager">
        <ProtectedRoute><TravelManagerDashboardPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/manager-dashboard">
        <ProtectedRoute><TravelManagerDashboardPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-refunds">
        <ProtectedRoute><TravelRefundsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/refunds">
        <ProtectedRoute><TravelRefundsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-modifications">
        <ProtectedRoute><TravelModificationsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/modifications">
        <ProtectedRoute><TravelModificationsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-visas">
        <ProtectedRoute><TravelVisasPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/visas">
        <ProtectedRoute><TravelVisasPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-hotels">
        <ProtectedRoute><TravelHotelsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/hotels">
        <ProtectedRoute><TravelHotelsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-tours">
        <ProtectedRoute><TravelPackagesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/tours">
        <ProtectedRoute><TravelPackagesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-packages">
        <ProtectedRoute><TravelPackagesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/packages">
        <ProtectedRoute><TravelPackagesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-transport">
        <ProtectedRoute><TravelTransportPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/transport">
        <ProtectedRoute><TravelTransportPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-bus-tickets">
        <ProtectedRoute><TravelBusTicketsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/bus-tickets">
        <ProtectedRoute><TravelBusTicketsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-bus-bookings">
        <ProtectedRoute><TravelBusTicketsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/bus-bookings">
        <ProtectedRoute><TravelBusTicketsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/buses">
        <ProtectedRoute><TravelBusTicketsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-insurance">
        <ProtectedRoute><TravelInsurancePage /></ProtectedRoute>
      </Route>
      <Route path="/travel/insurance">
        <ProtectedRoute><TravelInsurancePage /></ProtectedRoute>
      </Route>
      <Route path="/travel-suppliers">
        <ProtectedRoute><TravelSuppliersPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/suppliers">
        <ProtectedRoute><TravelSuppliersPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-invoices">
        <ProtectedRoute><TravelInvoicesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/invoices">
        <ProtectedRoute><TravelInvoicesPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-quotations">
        <ProtectedRoute><TravelQuotationsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/quotations">
        <ProtectedRoute><TravelQuotationsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-procurement">
        <ProtectedRoute><TravelProcurementPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/procurement">
        <ProtectedRoute><TravelProcurementPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-commissions">
        <ProtectedRoute><TravelCommissionsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/commissions">
        <ProtectedRoute><TravelCommissionsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-reports">
        <ProtectedRoute><TravelReportsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/reports">
        <ProtectedRoute><TravelReportsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-gds-terminal">
        <ProtectedRoute><TravelGdsTerminalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/gds">
        <ProtectedRoute><TravelGdsTerminalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/gds-terminal">
        <ProtectedRoute><TravelGdsTerminalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-b2b-portal">
        <ProtectedRoute><TravelB2bPortalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/b2b">
        <ProtectedRoute><TravelB2bPortalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/b2b-portal">
        <ProtectedRoute><TravelB2bPortalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-b2c-portal">
        <ProtectedRoute><TravelB2cPortalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/b2c">
        <ProtectedRoute><TravelB2cPortalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/b2c-portal">
        <ProtectedRoute><TravelB2cPortalPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-bsp-reconciliation">
        <ProtectedRoute><TravelBspReconciliationPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/bsp">
        <ProtectedRoute><TravelBspReconciliationPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/bsp-reconciliation">
        <ProtectedRoute><TravelBspReconciliationPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-notifications-hub">
        <ProtectedRoute><TravelNotificationsHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/notifications">
        <ProtectedRoute><TravelNotificationsHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/notifications-hub">
        <ProtectedRoute><TravelNotificationsHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-atb-printing">
        <ProtectedRoute><TravelAtbPrintingPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/atb-printing">
        <ProtectedRoute><TravelAtbPrintingPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/atb">
        <ProtectedRoute><TravelAtbPrintingPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-ndc-hub">
        <ProtectedRoute><TravelNdcHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/ndc">
        <ProtectedRoute><TravelNdcHubPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-hotel-aggregator">
        <ProtectedRoute><TravelHotelAggregatorPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/hotel-aggregator">
        <ProtectedRoute><TravelHotelAggregatorPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/markup-rules">
        <ProtectedRoute><TravelHotelAggregatorPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-charter-allotments">
        <ProtectedRoute><TravelCharterAllotmentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/charter">
        <ProtectedRoute><TravelCharterAllotmentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/allotments">
        <ProtectedRoute><TravelCharterAllotmentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-zatca-compliance">
        <ProtectedRoute><TravelZatcaCompliancePage /></ProtectedRoute>
      </Route>
      <Route path="/travel/zatca">
        <ProtectedRoute><TravelZatcaCompliancePage /></ProtectedRoute>
      </Route>
      <Route path="/travel-vcc-payments">
        <ProtectedRoute><TravelVccPaymentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/vcc">
        <ProtectedRoute><TravelVccPaymentsPage /></ProtectedRoute>
      </Route>
      <Route path="/travel-smart-itinerary">
        <ProtectedRoute><TravelSmartItineraryPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/smart-itinerary">
        <ProtectedRoute><TravelSmartItineraryPage /></ProtectedRoute>
      </Route>
      <Route path="/travel/ai-itinerary">
        <ProtectedRoute><TravelSmartItineraryPage /></ProtectedRoute>
      </Route>
      <Route path="/backup-restore">
        <ProtectedRoute requireAdmin><BackupRestorePage /></ProtectedRoute>
      </Route>
      <Route path="/backup">
        <ProtectedRoute requireAdmin><BackupRestorePage /></ProtectedRoute>
      </Route>
      <Route path="/system-backup">
        <ProtectedRoute requireAdmin><BackupRestorePage /></ProtectedRoute>
      </Route>
      <Route path="/reports/cashier-statement">
        <ProtectedRoute><CashierStatement /></ProtectedRoute>
      </Route>
      <Route path="/reports/delivery-sales">
        <ProtectedRoute><DeliverySalesReport /></ProtectedRoute>
      </Route>
      <Route path="/pos">
        <ProtectedRoute><Pos /></ProtectedRoute>
      </Route>
      <Route path="/dashboard">
        <ProtectedRoute><Dashboard /></ProtectedRoute>
      </Route>
      <Route path="/products">
        <ProtectedRoute><Products /></ProtectedRoute>
      </Route>
      <Route path="/categories">
        <ProtectedRoute><Categories /></ProtectedRoute>
      </Route>
      <Route path="/staff-meals">
        <ProtectedRoute><StaffMealsPage /></ProtectedRoute>
      </Route>
      <Route path="/orders">
        <ProtectedRoute><Orders /></ProtectedRoute>
      </Route>
      <Route path="/sales-invoices">
        <ProtectedRoute><WarehouseSalesInvoices /></ProtectedRoute>
      </Route>
      <Route path="/sales-invoice">
        <ProtectedRoute><WarehouseSalesInvoices /></ProtectedRoute>
      </Route>
      <Route path="/warehouse-sales">
        <ProtectedRoute><WarehouseSalesInvoices /></ProtectedRoute>
      </Route>
      <Route path="/customers">
        <ProtectedRoute><Customers /></ProtectedRoute>
      </Route>
      <Route path="/users">
        <ProtectedRoute requireAdmin><Users /></ProtectedRoute>
      </Route>
      <Route path="/reports">
        <ProtectedRoute><Reports /></ProtectedRoute>
      </Route>
      <Route path="/settings">
        <ProtectedRoute><Settings /></ProtectedRoute>
      </Route>
      <Route path="/print-log">
        <ProtectedRoute><PrintLog /></ProtectedRoute>
      </Route>
      <Route path="/hr">
        <ProtectedRoute><HR /></ProtectedRoute>
      </Route>
      <Route path="/accounting">
        <ProtectedRoute><Accounting /></ProtectedRoute>
      </Route>
      <Route path="/document-print-settings">
        <ProtectedRoute><DocumentPrintSettingsPage /></ProtectedRoute>
      </Route>
      <Route path="/receipt-formats">
        <ProtectedRoute><ReceiptFormatsStatusPage /></ProtectedRoute>
      </Route>
      <Route path="/returns">
        <ProtectedRoute><Returns /></ProtectedRoute>
      </Route>
      <Route path="/onyx-erp">
        <ProtectedRoute requireAdmin><OnyxErp /></ProtectedRoute>
      </Route>
      <Route path="/licenses">
        <ProtectedRoute requireDeveloper><Licenses /></ProtectedRoute>
      </Route>
      <Route path="/suppliers">
        <ProtectedRoute><Suppliers /></ProtectedRoute>
      </Route>
      <Route path="/purchases">
        <ProtectedRoute><Suppliers /></ProtectedRoute>
      </Route>
      <Route path="/expenses">
        <ProtectedRoute><Expenses /></ProtectedRoute>
      </Route>
      <Route path="/inventory">
        <ProtectedRoute><Inventory /></ProtectedRoute>
      </Route>
      <Route path="/units">
        <ProtectedRoute><UnitsPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-units">
        <ProtectedRoute><UnitsPage /></ProtectedRoute>
      </Route>
      <Route path="/item-types">
        <ProtectedRoute><ItemTypesPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-item-types">
        <ProtectedRoute><ItemTypesPage /></ProtectedRoute>
      </Route>
      <Route path="/item-groups">
        <ProtectedRoute><ItemGroupsPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-groups">
        <ProtectedRoute><ItemGroupsPage /></ProtectedRoute>
      </Route>
      <Route path="/item-classifications">
        <ProtectedRoute><ItemGroupsPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-types">
        <ProtectedRoute><InventoryTransactionTypesPage /></ProtectedRoute>
      </Route>
      <Route path="/transaction-types">
        <ProtectedRoute><InventoryTransactionTypesPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-transaction-types">
        <ProtectedRoute><InventoryTransactionTypesPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-variables">
        <ProtectedRoute><InventoryVariablesPage /></ProtectedRoute>
      </Route>
      <Route path="/warehouse-variables">
        <ProtectedRoute><InventoryVariablesPage /></ProtectedRoute>
      </Route>
      <Route path="/warehouse-operations">
        <ProtectedRoute><WarehouseOperationsPage /></ProtectedRoute>
      </Route>
      <Route path="/warehouse-transfers">
        <ProtectedRoute><WarehouseOperationsPage /></ProtectedRoute>
      </Route>
      <Route path="/warehouse-adjustments">
        <ProtectedRoute><WarehouseOperationsPage /></ProtectedRoute>
      </Route>
      <Route path="/warehouse-archiving">
        <ProtectedRoute><WarehouseOperationsPage /></ProtectedRoute>
      </Route>
      <Route path="/inventory-settings">
        <ProtectedRoute><InventoryVariablesPage /></ProtectedRoute>
      </Route>
      <Route path="/branches">
        <ProtectedRoute><Branches /></ProtectedRoute>
      </Route>
      <Route path="/tables">
        <ProtectedRoute><Tables /></ProtectedRoute>
      </Route>
      <Route path="/shifts">
        <ProtectedRoute><Shifts /></ProtectedRoute>
      </Route>
      <Route path="/currencies">
        <ProtectedRoute><Currencies /></ProtectedRoute>
      </Route>
      <Route path="/audit">
        <ProtectedRoute requireAdmin><Audit /></ProtectedRoute>
      </Route>
      <Route path="/system-guide">
        <ProtectedRoute><SystemGuidePage /></ProtectedRoute>
      </Route>
      <Route path="/brochures">
        <ProtectedRoute><BrochuresPage /></ProtectedRoute>
      </Route>
      <Route path="/main-server-settings">
        <ProtectedRoute requireAdmin><MainServerSettingsPage /></ProtectedRoute>
      </Route>
      <Route path="/network-devices">
        <ProtectedRoute requireAdmin><NetworkDevicesPage /></ProtectedRoute>
      </Route>
      <Route path="/lan-devices">
        <ProtectedRoute requireAdmin><NetworkDevicesPage /></ProtectedRoute>
      </Route>
      <Route path="/central-printers">
        <ProtectedRoute><CentralPrintersPage /></ProtectedRoute>
      </Route>
      <Route path="/pos-network-tests">
        <ProtectedRoute><PosNetworkTestsPage /></ProtectedRoute>
      </Route>
      <Route path="/">
        <ProtectedRoute><HomeRedirect /></ProtectedRoute>
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

import { LicenseExpiryBanner } from "@/components/LicenseExpiryBanner";

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={((import.meta as any).env?.BASE_URL || "").replace(/\/$/, "")}>
          <AuthProvider>
            <LanSyncProvider>
              <LicenseExpiryBanner />
              <Router />
            </LanSyncProvider>
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
