import { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import type { ComponentType } from 'react';
import { authStore } from '@/store/authStore';
import FullPageSpinner from '@/components/ui/FullPageSpinner';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import RequireRole from '@/components/auth/RequireRole';
import RequireSuperAdmin from '@/components/auth/RequireSuperAdmin';
import RequireModule from '@/components/auth/RequireModule';
import AppShell from '@/components/layout/AppShell';
import SettingsLayout from '@/components/layout/SettingsLayout';
import { useApplyBranding } from '@/hooks/useBranding';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { isTrackingHost } from '@/lib/trackingHost';

/**
 * WithIdKey — wraps a page component and uses the `:id` URL param as the
 * React `key`. This forces a full unmount + remount whenever the ID changes,
 * completely eliminating stale React-Query cache data race conditions that
 * caused the ErrorBoundary "Something went wrong" crash when navigating
 * between different detail pages (drivers, customers, third-parties, etc.).
 */
function WithIdKey({ Page }: { Page: ComponentType }) {
  const { id } = useParams<{ id: string }>();
  return <Page key={id} />;
}

/* ─── Auth pages (eager — small, always needed) ──────────────────────────── */
import LoginPage         from '@/pages/auth/LoginPage';
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage';
import SupportLoginPage from '@/pages/auth/SupportLoginPage';
import InviteWelcomePage from '@/pages/auth/InviteWelcomePage';
import { companyShort } from '@/lib/company';
import { useCompany } from '@/hooks/useBranding';
import CompanyLogo from '@/components/ui/CompanyLogo';

/* ─── Protected pages (lazy with automatic chunk retry) ──────────────────── */
const DashboardPage           = lazyWithRetry(() => import('@/pages/dashboard/DashboardPage'));
const NeedsPage               = lazyWithRetry(() => import('@/pages/dashboard/NeedsPage'));
const FeedbackPage            = lazyWithRetry(() => import('@/pages/feedback/FeedbackPage'));
const NotificationsPage       = lazyWithRetry(() => import('@/pages/notifications/NotificationsPage'));

// Trips
const TripListPage            = lazyWithRetry(() => import('@/pages/trips/TripListPage'));
const LiveMapPage             = lazyWithRetry(() => import('@/pages/live-map/LiveMapPage'));
const MonthlyTripsPage        = lazyWithRetry(() => import('@/pages/trips/MonthlyTripsPage'));
const CheckTimestampPage      = lazyWithRetry(() => import('@/pages/trips/CheckTimestampPage'));
const NotRecordedTripsPage    = lazyWithRetry(() => import('@/pages/trips/NotRecordedTripsPage'));
const TripDetailsPage         = lazyWithRetry(() => import('@/pages/trips/TripDetailsPage'));
const CreateTripPage          = lazyWithRetry(() => import('@/pages/trips/CreateTripPage'));
const EditTripPage            = lazyWithRetry(() => import('@/pages/trips/EditTripPage'));
const TripTrackingPage        = lazyWithRetry(() => import('@/pages/trips/TripTrackingPage'));
const TripCompletionPage      = lazyWithRetry(() => import('@/pages/trips/TripCompletionPage'));
const TripEvidencePublicGalleryPage = lazyWithRetry(() => import('@/pages/public/TripEvidencePublicGalleryPage'));
const SharedUpdatePage = lazyWithRetry(() => import('@/pages/public/SharedUpdatePage'));
const TrackingPage = lazyWithRetry(() => import('@/pages/public/TrackingPage'));
const FleetTrackingPage = lazyWithRetry(() => import('@/pages/public/FleetTrackingPage'));
const PartnerPage = lazyWithRetry(() => import('@/pages/public/PartnerPage'));
// Job orders (opt-in module)
const OrderListPage           = lazyWithRetry(() => import('@/pages/orders/OrderListPage'));
const CreateOrderPage         = lazyWithRetry(() => import('@/pages/orders/CreateOrderPage'));
const OrderDetailsPage        = lazyWithRetry(() => import('@/pages/orders/OrderDetailsPage'));
const ServiceCataloguePage    = lazyWithRetry(() => import('@/pages/orders/ServiceCataloguePage'));
const ThirdPartyListPage      = lazyWithRetry(() => import('@/pages/third-party/ThirdPartyListPage'));
const ThirdPartyDetailsPage   = lazyWithRetry(() => import('@/pages/third-party/ThirdPartyDetailsPage'));

// Drivers
const DriverListPage          = lazyWithRetry(() => import('@/pages/drivers/DriverListPage'));
const DriverDetailsPage       = lazyWithRetry(() => import('@/pages/drivers/DriverDetailsPage'));
const AddDriverPage           = lazyWithRetry(() => import('@/pages/drivers/AddDriverPage'));
const EditDriverPage          = lazyWithRetry(() => import('@/pages/drivers/EditDriverPage'));
const DriverDocumentsPage     = lazyWithRetry(() => import('@/pages/drivers/DriverDocumentsPage'));
const DriverAvailabilityPage  = lazyWithRetry(() => import('@/pages/drivers/DriverAvailabilityPage'));
const SupportAccessPage       = lazyWithRetry(() => import('@/pages/settings/SupportAccessPage'));

// Vehicles
const VehicleListPage         = lazyWithRetry(() => import('@/pages/vehicles/VehicleListPage'));
const VehicleDetailsPage      = lazyWithRetry(() => import('@/pages/vehicles/VehicleDetailsPage'));
const AddVehiclePage          = lazyWithRetry(() => import('@/pages/vehicles/AddVehiclePage'));
const EditVehiclePage         = lazyWithRetry(() => import('@/pages/vehicles/EditVehiclePage'));
const VehicleDocumentsPage    = lazyWithRetry(() => import('@/pages/vehicles/VehicleDocumentsPage'));
const VehicleFinancialsPage   = lazyWithRetry(() => import('@/pages/vehicles/VehicleFinancialsPage'));
const VehicleSingleFinancialsPage = lazyWithRetry(() => import('@/pages/vehicles/VehicleSingleFinancialsPage'));
const VehicleCostSetupPage    = lazyWithRetry(() => import('@/pages/vehicles/VehicleCostSetupPage'));
const MaintenanceListPage     = lazyWithRetry(() => import('@/pages/maintenance/MaintenanceListPage'));
const MaintenanceDetailsPage  = lazyWithRetry(() => import('@/pages/maintenance/MaintenanceDetailsPage'));
const MaintenanceEditorPage   = lazyWithRetry(() => import('@/pages/maintenance/MaintenanceEditorPage'));

// Customers
const CustomerListPage        = lazyWithRetry(() => import('@/pages/customers/CustomerListPage'));
const CustomerDetailsPage     = lazyWithRetry(() => import('@/pages/customers/CustomerDetailsPage'));
const AddCustomerPage         = lazyWithRetry(() => import('@/pages/customers/AddCustomerPage'));
const TransitTimesPage        = lazyWithRetry(() => import('@/pages/transit/TransitTimesPage'));
const EditCustomerPage        = lazyWithRetry(() => import('@/pages/customers/EditCustomerPage'));

const LocationListPage        = lazyWithRetry(() => import('@/pages/locations/LocationListPage'));
const AddLocationPage         = lazyWithRetry(() => import('@/pages/locations/AddLocationPage'));
const LocationDetailsPage      = lazyWithRetry(() => import('@/pages/locations/LocationDetailsPage'));
const TaxonomyManagementPage  = lazyWithRetry(() => import('@/pages/taxonomy/TaxonomyManagementPage'));
// Quotations & Commercial Agreements
const QuotationListPage        = lazyWithRetry(() => import('@/pages/quotations/QuotationListPage'));
const AddQuotationPage         = lazyWithRetry(() => import('@/pages/quotations/AddQuotationPage'));
const EditQuotationPage        = lazyWithRetry(() => import('@/pages/quotations/EditQuotationPage'));
const QuotationDocsPage        = lazyWithRetry(() => import('@/pages/quotations/QuotationDocsPage'));
const QuotationAiImportPage    = lazyWithRetry(() => import('@/pages/quotations/QuotationAiImportPage'));



// Expenses
const ExpenseListPage         = lazyWithRetry(() => import('@/pages/expenses/ExpenseListPage'));
const ExpenseDetailsPage      = lazyWithRetry(() => import('@/pages/expenses/ExpenseDetailsPage'));
const ExpenseEditorPage       = lazyWithRetry(() => import('@/pages/expenses/ExpenseEditorPage'));

// Accounting & Finance Foundation
const FinanceOverviewPage     = lazyWithRetry(() => import('@/pages/finance/FinanceOverviewPage'));
const ChartOfAccountsPage     = lazyWithRetry(() => import('@/pages/finance/ChartOfAccountsPage'));
const AccountingPeriodsPage   = lazyWithRetry(() => import('@/pages/finance/AccountingPeriodsPage'));
const JournalEntriesPage      = lazyWithRetry(() => import('@/pages/finance/JournalEntriesPage'));
const JournalEntryDetailPage  = lazyWithRetry(() => import('@/pages/finance/JournalEntryDetailPage'));
const JournalEntryEditorPage  = lazyWithRetry(() => import('@/pages/finance/JournalEntryEditorPage'));
const InvoicesPage            = lazyWithRetry(() => import('@/pages/finance/InvoicesPage'));
const InvoiceDetailPage       = lazyWithRetry(() => import('@/pages/finance/InvoiceDetailPage'));
const InvoiceCreatePage       = lazyWithRetry(() => import('@/pages/finance/InvoiceCreatePage'));
const CreditNotesPage         = lazyWithRetry(() => import('@/pages/finance/CreditNotesPage'));
const CreditNoteDetailPage    = lazyWithRetry(() => import('@/pages/finance/CreditNoteDetailPage'));
const BillsPage               = lazyWithRetry(() => import('@/pages/finance/BillsPage'));
const BillCreatePage          = lazyWithRetry(() => import('@/pages/finance/BillCreatePage'));
const BillDetailPage          = lazyWithRetry(() => import('@/pages/finance/BillDetailPage'));
const SupplierCreditsPage     = lazyWithRetry(() => import('@/pages/finance/SupplierCreditsPage'));
const BankAccountsPage        = lazyWithRetry(() => import('@/pages/finance/BankAccountsPage'));
const ContraEntriesPage       = lazyWithRetry(() => import('@/pages/finance/ContraEntriesPage'));
const TripProfitabilityPage   = lazyWithRetry(() => import('@/pages/finance/TripProfitabilityPage'));
const PayrollPage = lazyWithRetry(() => import('@/pages/payroll/PayrollPage'));
const PayrollRunPage = lazyWithRetry(() => import('@/pages/payroll/PayrollRunPage'));
const EmployeesPage = lazyWithRetry(() => import('@/pages/payroll/EmployeesPage'));
const SalarySetupPage = lazyWithRetry(() => import('@/pages/payroll/SalarySetupPage'));
const PayslipsPage = lazyWithRetry(() => import('@/pages/payroll/PayslipsPage'));
const LeavePage = lazyWithRetry(() => import('@/pages/payroll/LeavePage'));
const LoansPage = lazyWithRetry(() => import('@/pages/payroll/LoansPage'));
const EndOfServicePage = lazyWithRetry(() => import('@/pages/payroll/EndOfServicePage'));
const PayrollReportsPage = lazyWithRetry(() => import('@/pages/payroll/PayrollReportsPage'));
const PayrollSettingsPage = lazyWithRetry(() => import('@/pages/payroll/PayrollSettingsPage'));
const DriverPayPage           = lazyWithRetry(() => import('@/pages/finance/DriverPayPage'));
const VatReturnPage           = lazyWithRetry(() => import('@/pages/finance/VatReturnPage'));
const BankAccountDetailPage   = lazyWithRetry(() => import('@/pages/finance/BankAccountDetailPage'));
const BankAccountEditorPage   = lazyWithRetry(() => import('@/pages/finance/BankAccountEditorPage'));
const AdvancesPage            = lazyWithRetry(() => import('@/pages/finance/AdvancesPage'));
const AdvanceDetailPage      = lazyWithRetry(() => import('@/pages/finance/AdvanceDetailPage'));
const AdvanceEditorPage      = lazyWithRetry(() => import('@/pages/finance/AdvanceEditorPage'));
const ReconciliationPage      = lazyWithRetry(() => import('@/pages/finance/ReconciliationPage'));
const TrialBalancePage        = lazyWithRetry(() => import('@/pages/finance/TrialBalancePage'));
const ProfitAndLossPage       = lazyWithRetry(() => import('@/pages/finance/ProfitAndLossPage'));
const BalanceSheetPage        = lazyWithRetry(() => import('@/pages/finance/BalanceSheetPage'));
const ARAgeingPage            = lazyWithRetry(() => import('@/pages/finance/ARAgeingPage'));
const APAgeingPage            = lazyWithRetry(() => import('@/pages/finance/APAgeingPage'));
const CashFlowPage            = lazyWithRetry(() => import('@/pages/finance/CashFlowPage'));
const GeneralLedgerPage       = lazyWithRetry(() => import('@/pages/finance/GeneralLedgerPage'));
const FinanceKitPage          = lazyWithRetry(() => import('@/pages/finance/FinanceKitPage'));

// Documents
const DocumentsCenterPage     = lazyWithRetry(() => import('@/pages/documents/DocumentsCenterPage'));
const OwnerFolderPage         = lazyWithRetry(() => import('@/pages/documents/OwnerFolderPage'));
const DocumentDetailPage      = lazyWithRetry(() => import('@/pages/documents/DocumentDetailPage'));
const AprodacDocumentsPage    = lazyWithRetry(() => import('@/pages/documents/AprodacDocumentsPage'));

// Reports
const ReportsDashboardPage        = lazyWithRetry(() => import('@/pages/reports/ReportsDashboardPage'));
const FleetPerformancePage        = lazyWithRetry(() => import('@/pages/reports/FleetPerformancePage'));
const RevenueReportsPage          = lazyWithRetry(() => import('@/pages/reports/RevenueReportsPage'));
const CustomReportPage            = lazyWithRetry(() => import('@/pages/reports/CustomReportPage'));
const DelayReportPage             = lazyWithRetry(() => import('@/pages/reports/DelayReportPage'));
const ReportsHubPage              = lazyWithRetry(() => import('@/pages/reports/ReportsHubPage'));
const DailyDelayReportPage        = lazyWithRetry(() => import('@/pages/reports/DailyDelayReportPage'));
const OverallTripSheetPage        = lazyWithRetry(() => import('@/pages/reports/OverallTripSheetPage'));
const CustomerSheetsPage          = lazyWithRetry(() => import('@/pages/reports/CustomerSheetsPage'));

// Smart Report Builder
const ReportBuilderLandingPage   = lazyWithRetry(() => import('@/pages/report-builder/ReportBuilderLandingPage'));
const QuickReportPage            = lazyWithRetry(() => import('@/pages/report-builder/QuickReportPage'));
const AdvancedBuilderPage        = lazyWithRetry(() => import('@/pages/report-builder/AdvancedBuilderPage'));

// Learning & Academy
const LearningPage               = lazyWithRetry(() => import('@/pages/learning/LearningPage'));

// Settings & Governance
const OperatorProfilePage     = lazyWithRetry(() => import('@/pages/settings/OperatorProfilePage'));
const SettingsPage            = lazyWithRetry(() => import('@/pages/settings/SettingsPage'));
const UserManagementPage      = lazyWithRetry(() => import('@/pages/settings/UserManagementPage'));
const DocumentTypeAdminPage   = lazyWithRetry(() => import('@/pages/settings/DocumentTypeAdminPage'));
const AssistantSettingsPage   = lazyWithRetry(() => import('@/pages/settings/AssistantSettingsPage'));
const TaxonomySettingsPage    = lazyWithRetry(() => import('@/pages/settings/TaxonomySettingsPage'));
const BrandingSettingsPage    = lazyWithRetry(() => import('@/pages/settings/BrandingSettingsPage'));
const SystemHealthPage        = lazyWithRetry(() => import('@/pages/settings/SystemHealthPage'));
const DataCleanupPage         = lazyWithRetry(() => import('@/pages/settings/DataCleanupPage'));
const AuditLogPage            = lazyWithRetry(() => import('@/pages/settings/AuditLogPage'));
const ModuleGovernancePage    = lazyWithRetry(() => import('@/pages/settings/ModuleGovernancePage'));
const ZatcaSettingsPage       = lazyWithRetry(() => import('@/pages/settings/ZatcaSettingsPage'));
const ErrorConsolePage        = lazyWithRetry(() => import('@/pages/settings/ErrorConsolePage'));
const AiUsagePage             = lazyWithRetry(() => import('@/pages/settings/AiUsagePage'));
const ErrorEventDetailPage    = lazyWithRetry(() => import('@/pages/settings/ErrorEventDetailPage'));
const RecycleBinPage          = lazyWithRetry(() => import('@/pages/recycle-bin/RecycleBinPage'));

/* ─── Protected Route wrapper ────────────────────────────────────────────── */
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  if (!authStore.isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function QuotationIdRedirect() {
  const { id } = useParams();
  return <Navigate to={`/quotations/${id}/edit`} replace />;
}

/** Anything that isn't a customer link, on the customer-links address. */
function LinkNotFound() {
  const company = companyShort(useCompany());
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-white px-6 text-center" style={{ colorScheme: 'light' }}>
      <div className="max-w-sm">
        <CompanyLogo mercon="/mercon-mark.webp" className="mx-auto h-10 w-auto" />
        <h1 className="mt-6 text-xl font-bold text-[#2d2b2c]">This page isn't available</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#6e6a6b]">Open the full tracking link you were sent on WhatsApp. If it stopped working, ask {company} for a new one.</p>
      </div>
    </main>
  );
}

/** The customer-links address serves only the pages handed to customers. */
function TrackingHostRouter() {
  const page = (el: React.ReactNode) => <Suspense fallback={<FullPageSpinner />}>{el}</Suspense>;
  return (
    <BrowserRouter useTransitions={false}>
      <ErrorBoundary>
        <Routes>
          <Route path="/t/:token" element={page(<TrackingPage />)} />
          <Route path="/c/:token" element={page(<FleetTrackingPage />)} />
          <Route path="/s/:token" element={page(<SharedUpdatePage />)} />
          <Route path="/p/:token" element={page(<PartnerPage />)} />
          <Route path="*" element={<LinkNotFound />} />
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}

/* ─── App Router ─────────────────────────────────────────────────────────── */
export default function AppRouter() {
  useApplyBranding();
  if (isTrackingHost()) return <TrackingHostRouter />;

  // useTransitions={false} — React Router wraps its internal location state
  // update in React.startTransition by default. Under React 19 that update
  // could get stuck: the transition lanes were left pending and expired with
  // finishedWork already built but never committed, so window.location moved on
  // while the router's own location stayed behind and <Outlet> kept rendering
  // the previous page until a full reload. Plain (non-transition) state updates
  // commit normally, so the router opts out of transitions.
  return (
    <BrowserRouter useTransitions={false}>
      <ErrorBoundary>
        <Routes>
          {/* ── Auth (public) — full-page spinner while chunk loads ─── */}
          <Route
            path="/login"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <LoginPage />
              </Suspense>
            }
          />
          {/* Linaul support session link (one-time token after #). */}
          <Route path="/support-login" element={<SupportLoginPage />} />
          {/* Staff invite: set your own password (one-time token after #). */}
          <Route path="/welcome" element={<InviteWelcomePage />} />
          <Route
            path="/forgot-password"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <ForgotPasswordPage />
              </Suspense>
            }
          />
          <Route
            path="/trips/evidence-gallery"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <TripEvidencePublicGalleryPage />
              </Suspense>
            }
          />
          {/* Public page behind a forwarded driver update (WhatsApp link). */}
          <Route
            path="/s/:token"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <SharedUpdatePage />
              </Suspense>
            }
          />
          {/* A third-party driver's one-trip page: Arrived / Left with a photo (sent by the office on WhatsApp). */}
          <Route
            path="/p/:token"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <PartnerPage />
              </Suspense>
            }
          />
          {/* Public customer tracking page behind a trip's tracking link (WhatsApp). */}
          <Route
            path="/t/:token"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <TrackingPage />
              </Suspense>
            }
          />
          {/* Public customer-wide tracking page: all of one customer's trucks on the road. */}
          <Route
            path="/c/:token"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <FleetTrackingPage />
              </Suspense>
            }
          />

          {/* Live map — full screen, outside the app shell: no app sidebar or
              header, the operations panel floats inside the map. */}
          <Route
            path="/live-map"
            element={
              <ProtectedRoute>
                <RequireModule moduleKey="trips">
                  <Suspense fallback={<FullPageSpinner />}>
                    <LiveMapPage />
                  </Suspense>
                </RequireModule>
              </ProtectedRoute>
            }
          />

          {/* ── Protected layout route ────────────────────────────────
              AppShell renders the sidebar + header ONCE and keeps them
              mounted. <Outlet> renders the active child page. Each page
              still calls DashboardLayout to push its title/active to
              context; DashboardLayout detects the shell and renders only
              its children rather than a duplicate sidebar/header.       */}
          <Route
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route path="/"            element={<RequireModule moduleKey="dashboard"><DashboardPage /></RequireModule>} />
            <Route path="/home/:kind"  element={<RequireModule moduleKey="dashboard"><NeedsPage /></RequireModule>} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/feedback"      element={<FeedbackPage />} />

            {/* Trips */}
            <Route path="/trips"                    element={<RequireModule moduleKey="trips"><TripListPage /></RequireModule>} />
            <Route path="/trips/kanban"             element={<Navigate to="/trips?view=kanban" replace />} />
            <Route path="/trips/new"                element={<RequireModule moduleKey="trips"><CreateTripPage /></RequireModule>} />
            {/* Literal path before /trips/:id, which would otherwise match it. */}
            <Route path="/trips/monthly"            element={<RequireModule moduleKey="trips"><MonthlyTripsPage /></RequireModule>} />
            <Route path="/trips/check-timestamp"    element={<RequireModule moduleKey="trips"><CheckTimestampPage /></RequireModule>} />
            <Route path="/trips/not-recorded"       element={<RequireModule moduleKey="trips"><NotRecordedTripsPage /></RequireModule>} />
            {/* Job orders */}
            <Route path="/orders"                   element={<RequireModule moduleKey="job-orders"><OrderListPage /></RequireModule>} />
            <Route path="/orders/new"               element={<RequireModule moduleKey="job-orders"><CreateOrderPage /></RequireModule>} />
            <Route path="/orders/services"          element={<RequireModule moduleKey="job-orders"><ServiceCataloguePage /></RequireModule>} />
            <Route path="/orders/:id"               element={<RequireModule moduleKey="job-orders"><WithIdKey Page={OrderDetailsPage} /></RequireModule>} />
            <Route path="/orders/:id/edit"          element={<RequireModule moduleKey="job-orders"><WithIdKey Page={CreateOrderPage} /></RequireModule>} />
            <Route path="/trips/monthly/new"        element={<Navigate to="/trips/new?mode=monthly" replace />} />
            <Route path="/trips/:id"                element={<RequireModule moduleKey="trips"><WithIdKey Page={TripDetailsPage} /></RequireModule>} />
            <Route path="/trips/:id/edit"           element={<RequireModule moduleKey="trips"><WithIdKey Page={EditTripPage} /></RequireModule>} />
            <Route path="/trips/:id/track"          element={<RequireModule moduleKey="trips"><WithIdKey Page={TripTrackingPage} /></RequireModule>} />
            <Route path="/trips/:id/completion"     element={<RequireModule moduleKey="trips"><WithIdKey Page={TripCompletionPage} /></RequireModule>} />

            {/* Third Party */}
            <Route path="/third-party"              element={<RequireModule moduleKey="third-party"><ThirdPartyListPage /></RequireModule>} />
            <Route path="/third-party/:id"          element={<RequireModule moduleKey="third-party"><WithIdKey Page={ThirdPartyDetailsPage} /></RequireModule>} />
            <Route path="/drivers"                  element={<RequireModule moduleKey="drivers"><DriverListPage /></RequireModule>} />
            <Route path="/drivers/new"              element={<RequireModule moduleKey="drivers"><AddDriverPage /></RequireModule>} />
            <Route path="/drivers/:id"              element={<RequireModule moduleKey="drivers"><WithIdKey Page={DriverDetailsPage} /></RequireModule>} />
            <Route path="/drivers/:id/edit"         element={<RequireModule moduleKey="drivers"><EditDriverPage /></RequireModule>} />
            <Route path="/drivers/:id/documents"    element={<RequireModule moduleKey="drivers"><DriverDocumentsPage /></RequireModule>} />
            <Route path="/driver-availability"      element={<RequireModule moduleKey="driver-leave"><DriverAvailabilityPage /></RequireModule>} />

            {/* Vehicles */}
            <Route path="/vehicles"                 element={<RequireModule moduleKey="vehicles"><VehicleListPage /></RequireModule>} />
            <Route path="/vehicles/financials"      element={<RequireModule moduleKey="vehicles"><VehicleFinancialsPage /></RequireModule>} />
            <Route path="/vehicles/financials/setup" element={<RequireModule moduleKey="vehicles"><VehicleCostSetupPage /></RequireModule>} />
            <Route path="/vehicles/new"             element={<RequireModule moduleKey="vehicles"><AddVehiclePage /></RequireModule>} />
            <Route path="/vehicles/:id"             element={<RequireModule moduleKey="vehicles"><VehicleDetailsPage /></RequireModule>} />
            <Route path="/vehicles/:id/edit"        element={<RequireModule moduleKey="vehicles"><EditVehiclePage /></RequireModule>} />
            <Route path="/vehicles/:id/documents"   element={<RequireModule moduleKey="vehicles"><VehicleDocumentsPage /></RequireModule>} />
            <Route path="/vehicles/:id/financials"  element={<RequireModule moduleKey="vehicles"><VehicleSingleFinancialsPage /></RequireModule>} />
            <Route path="/maintenance"              element={<RequireModule moduleKey="maintenance"><MaintenanceListPage /></RequireModule>} />
            <Route path="/maintenance/new"          element={<RequireModule moduleKey="maintenance"><MaintenanceEditorPage /></RequireModule>} />
            <Route path="/maintenance/:id"          element={<RequireModule moduleKey="maintenance"><MaintenanceDetailsPage /></RequireModule>} />
            <Route path="/maintenance/:id/edit"     element={<RequireModule moduleKey="maintenance"><MaintenanceEditorPage /></RequireModule>} />

            {/* Customers */}
            <Route path="/customers"                          element={<RequireModule moduleKey="customers"><CustomerListPage /></RequireModule>} />
            <Route path="/transit-times"                      element={<RequireModule moduleKey="customers"><TransitTimesPage /></RequireModule>} />
            <Route path="/customers/new"                      element={<RequireModule moduleKey="customers"><AddCustomerPage /></RequireModule>} />
            <Route path="/customers/:id"                      element={<RequireModule moduleKey="customers"><WithIdKey Page={CustomerDetailsPage} /></RequireModule>} />
            <Route path="/customers/:id/edit"                 element={<RequireModule moduleKey="customers"><EditCustomerPage /></RequireModule>} />
            <Route path="/customers/:customerId/locations/create" element={<RequireModule moduleKey="customers"><AddLocationPage /></RequireModule>} />
            <Route path="/customers/:customerId/locations/new"    element={<RequireModule moduleKey="customers"><AddLocationPage /></RequireModule>} />

            {/* Commercial Agreements Redirect */}
            <Route path="/commercial-agreements" element={<Navigate to="/quotations" replace />} />

            {/* Quotations (Canonical) & Rate Cards (Legacy Alias) */}
            <Route path="/quotations"               element={<RequireModule moduleKey="quotations"><QuotationListPage /></RequireModule>} />
            <Route path="/quotations/new"           element={<RequireModule moduleKey="quotations"><AddQuotationPage /></RequireModule>} />
            <Route path="/quotations/import"        element={<RequireModule moduleKey="quotations"><QuotationAiImportPage /></RequireModule>} />
            <Route path="/quotations/:id"           element={<QuotationIdRedirect />} />
            <Route path="/quotations/:id/edit"      element={<RequireModule moduleKey="quotations"><EditQuotationPage /></RequireModule>} />
            <Route path="/quotations/:id/documents" element={<RequireModule moduleKey="quotations"><QuotationDocsPage /></RequireModule>} />

            <Route path="/rate-cards"               element={<RequireModule moduleKey="quotations"><QuotationListPage /></RequireModule>} />
            <Route path="/rate-cards/new"           element={<RequireModule moduleKey="quotations"><AddQuotationPage /></RequireModule>} />
            <Route path="/rate-cards/import"        element={<RequireModule moduleKey="quotations"><QuotationAiImportPage /></RequireModule>} />
            <Route path="/rate-cards/:id"           element={<QuotationIdRedirect />} />
            <Route path="/rate-cards/:id/edit"      element={<RequireModule moduleKey="quotations"><EditQuotationPage /></RequireModule>} />
            <Route path="/rate-cards/:id/documents" element={<RequireModule moduleKey="quotations"><QuotationDocsPage /></RequireModule>} />

            {/* Expenses */}
            <Route path="/expenses"                 element={<RequireModule moduleKey="expenses"><ExpenseListPage /></RequireModule>} />
            {/* Literal path before /expenses/:id, which would otherwise match it. */}
            <Route path="/expenses/new"             element={<RequireModule moduleKey="expenses"><ExpenseEditorPage /></RequireModule>} />
            <Route path="/expenses/:id/edit"        element={<RequireModule moduleKey="expenses"><WithIdKey Page={ExpenseEditorPage} /></RequireModule>} />
            <Route path="/expenses/:id"             element={<RequireModule moduleKey="expenses"><ExpenseDetailsPage /></RequireModule>} />

            {/* Finance & General Ledger */}
            <Route path="/finance"                   element={<RequireModule moduleKey="finance"><FinanceOverviewPage /></RequireModule>} />
            <Route path="/finance/chart-of-accounts" element={<RequireModule moduleKey="finance"><ChartOfAccountsPage /></RequireModule>} />
            <Route path="/finance/periods"           element={<RequireModule moduleKey="finance"><AccountingPeriodsPage /></RequireModule>} />
            <Route path="/finance/journal-entries"   element={<RequireModule moduleKey="finance"><JournalEntriesPage /></RequireModule>} />
            <Route path="/finance/journal-entries/new" element={<RequireModule moduleKey="finance"><JournalEntryEditorPage /></RequireModule>} />
            <Route path="/finance/journal-entries/:id" element={<RequireModule moduleKey="finance"><WithIdKey Page={JournalEntryDetailPage} /></RequireModule>} />
            <Route path="/finance/journal-entries/:id/edit" element={<RequireModule moduleKey="finance"><WithIdKey Page={JournalEntryEditorPage} /></RequireModule>} />
            <Route path="/finance/invoices/new"      element={<RequireModule moduleKey="finance"><InvoiceCreatePage /></RequireModule>} />
            <Route path="/finance/invoices"          element={<RequireModule moduleKey="finance"><InvoicesPage /></RequireModule>} />
            <Route path="/finance/invoices/:id"      element={<RequireModule moduleKey="finance"><WithIdKey Page={InvoiceDetailPage} /></RequireModule>} />
            <Route path="/finance/invoices/:id/edit" element={<RequireModule moduleKey="finance"><WithIdKey Page={InvoiceCreatePage} /></RequireModule>} />
            <Route path="/finance/credit-notes"      element={<RequireModule moduleKey="finance"><CreditNotesPage /></RequireModule>} />
            <Route path="/finance/credit-notes/:id"  element={<RequireModule moduleKey="finance"><WithIdKey Page={CreditNoteDetailPage} /></RequireModule>} />
            <Route path="/finance/bills/new"        element={<RequireModule moduleKey="finance"><BillCreatePage /></RequireModule>} />
            <Route path="/finance/bills"             element={<RequireModule moduleKey="finance"><BillsPage /></RequireModule>} />
            <Route path="/finance/bills/:id"         element={<RequireModule moduleKey="finance"><WithIdKey Page={BillDetailPage} /></RequireModule>} />
            <Route path="/finance/supplier-credits"  element={<RequireModule moduleKey="finance"><SupplierCreditsPage /></RequireModule>} />
            <Route path="/finance/bank-accounts/new"      element={<RequireModule moduleKey="finance"><BankAccountEditorPage /></RequireModule>} />
            <Route path="/finance/bank-accounts/:id/edit" element={<RequireModule moduleKey="finance"><WithIdKey Page={BankAccountEditorPage} /></RequireModule>} />
            <Route path="/finance/bank-accounts/:id"      element={<RequireModule moduleKey="finance"><WithIdKey Page={BankAccountDetailPage} /></RequireModule>} />
            <Route path="/finance/bank-accounts"          element={<RequireModule moduleKey="finance"><BankAccountsPage /></RequireModule>} />
            <Route path="/finance/contra"                 element={<RequireModule moduleKey="finance"><ContraEntriesPage /></RequireModule>} />
            <Route path="/finance/trip-profitability"     element={<RequireModule moduleKey="finance"><TripProfitabilityPage /></RequireModule>} />
            <Route path="/finance/driver-pay"             element={<RequireModule moduleKey="finance"><DriverPayPage /></RequireModule>} />
            <Route path="/payroll/runs" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><PayrollPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/runs/:id" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><PayrollRunPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/employees" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><EmployeesPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/salaries" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><SalarySetupPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/payslips" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><PayslipsPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/leave" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><LeavePage /></RequireModule></RequireRole>} />
            <Route path="/payroll/loans" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><LoansPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/service" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><EndOfServicePage /></RequireModule></RequireRole>} />
            <Route path="/payroll/reports" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><PayrollReportsPage /></RequireModule></RequireRole>} />
            <Route path="/payroll/settings" element={<RequireRole roles={['Admin']}><RequireModule moduleKey="payroll"><PayrollSettingsPage /></RequireModule></RequireRole>} />
            <Route path="/finance/vat-return"             element={<RequireModule moduleKey="finance"><VatReturnPage /></RequireModule>} />
            <Route path="/finance/advances"          element={<RequireModule moduleKey="finance"><AdvancesPage /></RequireModule>} />
            <Route path="/finance/advances/new"      element={<RequireModule moduleKey="finance"><AdvanceEditorPage /></RequireModule>} />
            <Route path="/finance/advances/:id"      element={<RequireModule moduleKey="finance"><WithIdKey Page={AdvanceDetailPage} /></RequireModule>} />
            <Route path="/finance/reconciliation"    element={<RequireModule moduleKey="finance"><ReconciliationPage /></RequireModule>} />
            <Route path="/finance/trial-balance"     element={<RequireModule moduleKey="finance"><TrialBalancePage /></RequireModule>} />
            <Route path="/finance/profit-and-loss"    element={<RequireModule moduleKey="finance"><ProfitAndLossPage /></RequireModule>} />
            <Route path="/finance/balance-sheet"     element={<RequireModule moduleKey="finance"><BalanceSheetPage /></RequireModule>} />
            <Route path="/finance/ar-ageing"          element={<RequireModule moduleKey="finance"><ARAgeingPage /></RequireModule>} />
            <Route path="/finance/ap-ageing"          element={<RequireModule moduleKey="finance"><APAgeingPage /></RequireModule>} />
            <Route path="/finance/cash-flow"          element={<RequireModule moduleKey="finance"><CashFlowPage /></RequireModule>} />
            <Route path="/finance/general-ledger"     element={<RequireModule moduleKey="finance"><GeneralLedgerPage /></RequireModule>} />
            {import.meta.env.DEV && (
              <Route path="/finance/_kit"              element={<RequireModule moduleKey="finance"><FinanceKitPage /></RequireModule>} />
            )}
            <Route path="/finance"                   element={<Navigate to="/finance/chart-of-accounts" replace />} />

            {/* Documents */}
            <Route path="/documents"                element={<RequireModule moduleKey="documents"><DocumentsCenterPage /></RequireModule>} />
            <Route path="/documents/expiry"         element={<Navigate to="/documents" replace />} />
            <Route path="/documents/doc/:docId"     element={<RequireModule moduleKey="documents"><DocumentDetailPage /></RequireModule>} />
            <Route path="/docs/:docId"              element={<RequireModule moduleKey="documents"><DocumentDetailPage /></RequireModule>} />
            <Route path="/documents/details/:docId" element={<RequireModule moduleKey="documents"><DocumentDetailPage /></RequireModule>} />
            <Route path="/documents/:ownerType/:ownerId" element={<RequireModule moduleKey="documents"><OwnerFolderPage /></RequireModule>} />

            {/* Custom Report Builder */}
            <Route path="/custom-report"            element={<RequireModule moduleKey="reports"><CustomReportPage /></RequireModule>} />
            <Route path="/reports/custom"          element={<RequireModule moduleKey="reports"><CustomReportPage /></RequireModule>} />

            {/* Reports: every report in one place; old /reports/* links land on the hub */}
            <Route path="/reports"                  element={<RequireModule moduleKey="reports"><ReportsHubPage /></RequireModule>} />
            <Route path="/reports/daily-delays"     element={<RequireModule moduleKey="reports"><DailyDelayReportPage /></RequireModule>} />
            <Route path="/reports/stop-delays"      element={<RequireModule moduleKey="reports"><DelayReportPage /></RequireModule>} />
            <Route path="/reports/overall-trip-sheet" element={<RequireModule moduleKey="reports"><OverallTripSheetPage /></RequireModule>} />
            <Route path="/reports/customer-sheets"  element={<RequireModule moduleKey="reports"><CustomerSheetsPage /></RequireModule>} />
            <Route path="/reports/*"                element={<Navigate to="/reports" replace />} />

            {/* Company Excel reports now live on the customer (Excel exports tab) and the invoice (Trip sheet button) */}
            <Route path="/company-reports"          element={<Navigate to="/customers" replace />} />

            {/* Smart Report Builder */}
            <Route path="/report-builder"          element={<RequireModule moduleKey="report-builder"><ReportBuilderLandingPage /></RequireModule>} />
            <Route path="/report-builder/quick"    element={<RequireModule moduleKey="report-builder"><QuickReportPage /></RequireModule>} />
            <Route path="/report-builder/advanced" element={<RequireModule moduleKey="report-builder"><AdvancedBuilderPage /></RequireModule>} />

            {/* Learning & Academy */}
            <Route path="/learning"                element={<RequireModule moduleKey="learning"><LearningPage /></RequireModule>} />

            {/* Users — its own sidebar entry, outside the Settings inner nav (URL kept for existing links) */}
            <Route path="/settings/users"           element={<RequireRole roles={['Admin']}><UserManagementPage /></RequireRole>} />
            <Route path="/settings/support-access"  element={<RequireRole roles={['Admin']}><SupportAccessPage /></RequireRole>} />

            {/* Settings area — shared inner navigation (SettingsLayout); URLs and guards unchanged */}
            <Route element={<SettingsLayout />}>
              {/* Settings & Governance */}
              <Route path="/settings"                 element={<SettingsPage />} />
              <Route path="/settings/profile"         element={<Navigate to="/settings" replace />} />
              <Route path="/settings/document-types"  element={<RequireRole roles={['Admin']}><DocumentTypeAdminPage /></RequireRole>} />
              <Route path="/settings/assistant"  element={<RequireRole roles={['Admin']}><AssistantSettingsPage /></RequireRole>} />
              <Route path="/settings/taxonomy"        element={<RequireSuperAdmin><TaxonomySettingsPage /></RequireSuperAdmin>} />
              <Route path="/settings/branding"        element={<RequireSuperAdmin><BrandingSettingsPage /></RequireSuperAdmin>} />
              <Route path="/settings/system-health"   element={<RequireSuperAdmin><SystemHealthPage /></RequireSuperAdmin>} />
              <Route path="/settings/data-cleanup"    element={<RequireSuperAdmin><DataCleanupPage /></RequireSuperAdmin>} />
              <Route path="/settings/audit-log"       element={<RequireSuperAdmin><AuditLogPage /></RequireSuperAdmin>} />
              <Route path="/settings/module-governance" element={<RequireSuperAdmin><ModuleGovernancePage /></RequireSuperAdmin>} />
              <Route path="/settings/zatca"           element={<RequireRole roles={['Admin']}><RequireModule moduleKey="zatca"><ZatcaSettingsPage /></RequireModule></RequireRole>} />
              <Route path="/settings/error-console"     element={<RequireRole roles={['Admin']}><ErrorConsolePage /></RequireRole>} />
              <Route path="/settings/ai-usage"          element={<RequireRole roles={['Admin']}><AiUsagePage /></RequireRole>} />
              <Route path="/settings/error-console/:id" element={<RequireRole roles={['Admin']}><ErrorEventDetailPage /></RequireRole>} />
              <Route path="/settings/recycle-bin"     element={<RequireModule moduleKey="recycle-bin"><RecycleBinPage /></RequireModule>} />
              {/* Locations */}
              <Route path="/locations"                element={<RequireModule moduleKey="locations"><LocationListPage /></RequireModule>} />
              <Route path="/locations/create"         element={<RequireModule moduleKey="locations"><AddLocationPage /></RequireModule>} />
              <Route path="/locations/new"            element={<RequireModule moduleKey="locations"><AddLocationPage /></RequireModule>} />
              <Route path="/locations/:id"            element={<RequireModule moduleKey="locations"><LocationDetailsPage /></RequireModule>} />

              {/* Master Data Taxonomy & Universal Colors */}
              <Route path="/taxonomy"                 element={<RequireModule moduleKey="taxonomy"><TaxonomyManagementPage /></RequireModule>} />
              <Route path="/master-data/taxonomy"     element={<RequireModule moduleKey="taxonomy"><TaxonomyManagementPage /></RequireModule>} />
              <Route path="/master-data"              element={<Navigate to="/taxonomy" replace />} />

              {/* Shared with Aprodac */}
              <Route path="/aprodac-documents"        element={<RequireModule moduleKey="aprodac-documents"><AprodacDocumentsPage /></RequireModule>} />
              <Route path="/aprodac"                  element={<Navigate to="/aprodac-documents" replace />} />
            </Route>
            <Route path="/recycle-bin font-medium"  element={<Navigate to="/settings/recycle-bin" replace />} />
            <Route path="/recycle-bin"              element={<Navigate to="/settings/recycle-bin" replace />} />
            <Route path="/trash"                    element={<Navigate to="/settings/recycle-bin" replace />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
