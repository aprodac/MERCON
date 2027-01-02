import type { LucideIcon } from 'lucide-react';
import {
  Home, Truck, CalendarRange, Calculator, Building2, Car, Users, Wrench, Handshake,
  ReceiptText, Clock, CreditCard, Wallet, Landmark, Scale, HandCoins, BookOpen, BookOpenText,
  FolderTree, CalendarCheck, BarChart3, FileBarChart, Coins, TrendingUp,
  SlidersHorizontal, Files, GraduationCap, Bell, Settings, Palette, UserCog, ShieldCheck, Smile,
  Map as MapIcon, MapPin, Layers, Tags, FileType, Trash2, ScrollText, AlertTriangle, Activity, FolderArchive, FileCheck2,
  ArrowLeftRight, Percent, Banknote, Eraser, Sparkles, FileMinus2, ClipboardList, ListChecks, ClipboardCheck, ClipboardX,
  CalendarOff, Gauge, LifeBuoy, Timer, MessageSquarePlus, Settings2, IdCard, FileText, Palmtree, DoorOpen,
} from 'lucide-react';
import { OPT_IN_MODULE_KEYS, type ModuleKey } from '@mercon/shared-types';

/**
 * Single source of truth for the app's navigation. The sidebar, the ⌘K palette, the "+ New" menu,
 * the pinned top-bar area and the Settings inner nav all read from here — so a page is declared once
 * and can't drift into duplicates. Access fields mirror the route guards in router.tsx.
 */

export interface NavAccessFields {
  /** Module governance key — disabled modules show locked (or disappear when hidden). */
  moduleKey?: ModuleKey;
  /** Permission from usePermissions().can(). */
  permissionKey?: string;
  /** Mirrors <RequireRole roles={['Admin']}>: Admin, or a super admin. */
  adminOnly?: boolean;
  /** Mirrors <RequireSuperAdmin> (the isSuperAdmin flag): super-admin-only entries. */
  superAdminOnly?: boolean;
}

export type NavSectionId = 'home' | 'operations' | 'fleet' | 'finance' | 'payroll' | 'workspace';
export type FinanceGroupId = 'sales' | 'purchases' | 'banking' | 'accounting' | 'reports';
export type SettingsGroupId = 'general' | 'access' | 'master-data' | 'safety' | 'aprodac';

export interface NavPage extends NavAccessFields {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  section: NavSectionId;
  group?: FinanceGroupId;
  /** Extra search terms for the ⌘K palette. */
  keywords?: string[];
  /** Custom active matcher; default is exact path or path + '/…'. */
  match?: (pathname: string) => boolean;
  /** Reachable from ⌘K / pins but not listed in the sidebar. */
  hiddenInSidebar?: boolean;
}

export interface NavAction extends NavAccessFields {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  section: 'operations' | 'fleet' | 'finance' | 'settings';
  shortcut?: string;
}

export interface SettingsNavPage extends NavAccessFields {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  settingsGroup: SettingsGroupId;
  keywords?: string[];
  match?: (pathname: string) => boolean;
}

/**
 * Each section has one muted hue so pages are recognisable by colour everywhere (sidebar dots and icons,
 * collapsed rail, Ctrl K palette, pinned chips). `onDark` classes are for the charcoal sidebar; `onLight` for
 * light surfaces (with dark-mode pairs). The active page always overrides with the brand coral.
 */
export interface SectionTone {
  dot: string;
  iconOnDark: string;
  iconOnDarkHover: string;
  iconOnLight: string;
}

export const SECTION_TONES: Record<NavSectionId, SectionTone | null> = {
  home: null,
  operations: {
    dot: 'bg-[#FAC775]',
    iconOnDark: 'text-[#FAC775]/80',
    iconOnDarkHover: 'group-hover/row:text-[#FAC775]',
    iconOnLight: 'text-[#BA7517] dark:text-[#FAC775]',
  },
  fleet: {
    dot: 'bg-[#85B7EB]',
    iconOnDark: 'text-[#85B7EB]/80',
    iconOnDarkHover: 'group-hover/row:text-[#85B7EB]',
    iconOnLight: 'text-[#185FA5] dark:text-[#85B7EB]',
  },
  finance: {
    dot: 'bg-[#5DCAA5]',
    iconOnDark: 'text-[#5DCAA5]/80',
    iconOnDarkHover: 'group-hover/row:text-[#5DCAA5]',
    iconOnLight: 'text-[#0F6E56] dark:text-[#5DCAA5]',
  },
  payroll: {
    dot: 'bg-[#F4A6B7]',
    iconOnDark: 'text-[#F4A6B7]/80',
    iconOnDarkHover: 'group-hover/row:text-[#F4A6B7]',
    iconOnLight: 'text-[#A83253] dark:text-[#F4A6B7]',
  },
  workspace: {
    dot: 'bg-[#AFA9EC]',
    iconOnDark: 'text-[#AFA9EC]/80',
    iconOnDarkHover: 'group-hover/row:text-[#AFA9EC]',
    iconOnLight: 'text-[#534AB7] dark:text-[#AFA9EC]',
  },
};

/** Icon colour class for a destination or action on a light surface (settings pages stay neutral). */
export function iconToneOnLight(entry: object): string {
  const section = (entry as { section?: string }).section;
  const tone = section && section in SECTION_TONES ? SECTION_TONES[section as NavSectionId] : null;
  return tone?.iconOnLight ?? 'text-muted-foreground';
}

export const NAV_SECTIONS: { id: NavSectionId; label: string | null }[] = [
  { id: 'home', label: null },
  { id: 'operations', label: 'Operations' },
  { id: 'fleet', label: 'Fleet' },
  { id: 'finance', label: 'Finance' },
  { id: 'payroll', label: 'HR & Payroll' },
  { id: 'workspace', label: 'Workspace' },
];

export const FINANCE_GROUPS: { id: FinanceGroupId; label: string; icon: LucideIcon }[] = [
  { id: 'sales', label: 'Sales', icon: ReceiptText },
  { id: 'purchases', label: 'Purchases', icon: CreditCard },
  { id: 'banking', label: 'Banking', icon: Landmark },
  { id: 'accounting', label: 'Accounting', icon: BookOpen },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
];

export const SETTINGS_GROUPS: { id: SettingsGroupId; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'access', label: 'Users & access' },
  { id: 'master-data', label: 'Master data' },
  { id: 'safety', label: 'Data & safety' },
  { id: 'aprodac', label: 'Shared with Aprodac' },
];

const VEHICLE_COST_SETUP = '/vehicles/financials/setup';
const isVehicleFinancials = (p: string) => p === '/vehicles/financials' || p.startsWith('/vehicles/financials/') || /^\/vehicles\/[^/]+\/financials$/.test(p);

export const NAV_PAGES: NavPage[] = [
  { id: 'home', label: 'Home', path: '/', icon: Home, section: 'home', moduleKey: 'dashboard', keywords: ['dashboard', 'overview'], match: (p) => p === '/' },

  // Operations
  {
    id: 'live-map', label: 'Live map', path: '/live-map', icon: MapIcon, section: 'operations', moduleKey: 'trips',
    keywords: ['map', 'tracking', 'gps', 'fleet map', 'active trips', 'scheduled', 'dispatch board'],
  },
  {
    id: 'trips', label: 'Trips', path: '/trips', icon: Truck, section: 'operations', moduleKey: 'trips', keywords: ['dispatch', 'shipments'],
    match: (p) => p === '/trips' || (p.startsWith('/trips/') && !p.startsWith('/trips/monthly') && !p.startsWith('/trips/check-timestamp') && !p.startsWith('/trips/not-recorded')),
  },
  {
    id: 'check-timestamp', label: 'Check timestamp', path: '/trips/check-timestamp', icon: ClipboardCheck, section: 'operations', moduleKey: 'trips',
    keywords: ['screenshots', 'stop times', 'verify times', 'timestamps', 'driver photos', 'times to check'],
  },
  {
    id: 'not-recorded', label: 'Not recorded', path: '/trips/not-recorded', icon: ClipboardX, section: 'operations', moduleKey: 'trips',
    keywords: ['missed trips', 'old trips', 'not started', 'driver did not use the app', 'complete past trips'],
  },
  {
    id: 'job-orders', label: 'Orders', path: '/orders', icon: ClipboardList, section: 'operations', moduleKey: 'job-orders', keywords: ['job orders', 'customer orders', 'services'],
    match: (p) => p === '/orders' || (p.startsWith('/orders/') && !p.startsWith('/orders/services')),
  },
  { id: 'service-catalogue', label: 'Service catalogue', path: '/orders/services', icon: ListChecks, section: 'operations', moduleKey: 'job-orders', keywords: ['services', 'service types', 'custom fields', 'crane', 'packaging', 'manpower'] },
  { id: 'monthly-trips', label: 'Monthly trips', path: '/trips/monthly', icon: CalendarRange, section: 'operations', moduleKey: 'trips', keywords: ['agreement', 'contract'] },
  {
    id: 'quotations', label: 'Quotations', path: '/quotations', icon: Calculator, section: 'operations', moduleKey: 'quotations', permissionKey: 'quotations.view',
    keywords: ['rate cards', 'commercial', 'pricing', 'agreement import'],
    match: (p) => p === '/quotations' || p.startsWith('/quotations/') || p === '/rate-cards' || p.startsWith('/rate-cards/'),
  },
  { id: 'customers', label: 'Customers', path: '/customers', icon: Building2, section: 'operations', moduleKey: 'customers', keywords: ['clients'] },
  { id: 'transit-times', label: 'Transit times', path: '/transit-times', icon: Timer, section: 'operations', moduleKey: 'customers', keywords: ['tt', 'given tt', 'transit time', 'route time', 'how long'] },

  // Fleet
  {
    id: 'vehicles', label: 'Trucks', path: '/vehicles', icon: Car, section: 'fleet', moduleKey: 'vehicles', keywords: ['vehicles', 'trailers', 'fleet'],
    match: (p) => (p === '/vehicles' || p.startsWith('/vehicles/')) && !isVehicleFinancials(p),
  },
  { id: 'drivers', label: 'Drivers', path: '/drivers', icon: Users, section: 'fleet', moduleKey: 'drivers' },
  { id: 'driver-availability', label: 'Driver availability', path: '/driver-availability', icon: CalendarOff, section: 'fleet', moduleKey: 'driver-leave', keywords: ['leave', 'vacation', 'holiday', 'sick', 'off days', 'calendar', 'schedule', 'who is free'] },
  { id: 'maintenance', label: 'Maintenance', path: '/maintenance', icon: Wrench, section: 'fleet', moduleKey: 'maintenance', keywords: ['service', 'workshop'] },
  { id: 'third-party', label: 'Third-party fleet', path: '/third-party', icon: Handshake, section: 'fleet', moduleKey: 'third-party', keywords: ['3pl', 'providers', 'subcontract'] },

  // Finance: the owner's page, above the groups. Exact path only: every finance page starts with /finance/
  { id: 'finance-overview', label: 'Overview', path: '/finance', icon: Gauge, section: 'finance', moduleKey: 'finance', keywords: ['finance dashboard', 'financial dashboard', 'owner', 'profit', 'cash', 'money'], match: (p) => p === '/finance' },
  // Finance — Sales
  { id: 'invoices', label: 'Invoices', path: '/finance/invoices', icon: ReceiptText, section: 'finance', group: 'sales', moduleKey: 'finance', keywords: ['billing', 'ar'] },
  { id: 'credit-notes', label: 'Credit notes & refunds', path: '/finance/credit-notes', icon: FileMinus2, section: 'finance', group: 'sales', moduleKey: 'finance', keywords: ['sales return', 'refund', 'credit note', 'customer credit'] },
  { id: 'receivables', label: 'Receivables', path: '/finance/ar-ageing', icon: Clock, section: 'finance', group: 'sales', moduleKey: 'finance', keywords: ['ar ageing', 'aging', 'outstanding'] },
  // Finance — Purchases
  { id: 'bills', label: 'Bills', path: '/finance/bills', icon: CreditCard, section: 'finance', group: 'purchases', moduleKey: 'finance', keywords: ['vendor bills', 'ap'] },
  { id: 'expenses', label: 'Expenses', path: '/expenses', icon: Wallet, section: 'finance', group: 'purchases', moduleKey: 'expenses', permissionKey: 'reports.view', keywords: ['operating expenses', 'fuel', 'costs'] },
  { id: 'driver-pay', label: 'Driver pay', path: '/finance/driver-pay', icon: Banknote, section: 'finance', group: 'purchases', moduleKey: 'finance', keywords: ['driver settlement', 'trip pay', 'payout', 'pay drivers', 'driver payouts by month', 'monthly payouts'] },
  { id: 'supplier-credits', label: 'Supplier credits', path: '/finance/supplier-credits', icon: FileMinus2, section: 'finance', group: 'purchases', moduleKey: 'finance', keywords: ['debit note', 'purchase return', 'supplier refund', 'vendor credit'] },
  { id: 'payables', label: 'Payables', path: '/finance/ap-ageing', icon: Clock, section: 'finance', group: 'purchases', moduleKey: 'finance', keywords: ['ap ageing', 'aging', 'pay bills'] },
  // Finance — Banking
  { id: 'bank-accounts', label: 'Bank accounts', path: '/finance/bank-accounts', icon: Landmark, section: 'finance', group: 'banking', moduleKey: 'finance', keywords: ['cash', 'transfer'] },
  { id: 'contra-entries', label: 'Contra entries', path: '/finance/contra', icon: ArrowLeftRight, section: 'finance', group: 'banking', moduleKey: 'finance', keywords: ['transfer', 'cash deposit', 'withdrawal', 'bank to bank'] },
  { id: 'reconciliation', label: 'Reconciliation', path: '/finance/reconciliation', icon: Scale, section: 'finance', group: 'banking', moduleKey: 'finance', keywords: ['bank statement'] },
  { id: 'advances', label: 'Advances', path: '/finance/advances', icon: HandCoins, section: 'finance', group: 'banking', moduleKey: 'finance', keywords: ['prepayments', 'driver advance', 'customer advance'] },
  // Finance — Accounting
  { id: 'journal-entries', label: 'Journal entries', path: '/finance/journal-entries', icon: BookOpen, section: 'finance', group: 'accounting', moduleKey: 'finance', keywords: ['je', 'daybook'] },
  { id: 'general-ledger', label: 'General ledger', path: '/finance/general-ledger', icon: BookOpenText, section: 'finance', group: 'accounting', moduleKey: 'finance', keywords: ['gl', 'ledger'] },
  { id: 'chart-of-accounts', label: 'Chart of accounts', path: '/finance/chart-of-accounts', icon: FolderTree, section: 'finance', group: 'accounting', moduleKey: 'finance', keywords: ['coa', 'accounts'] },
  { id: 'period-close', label: 'Period close', path: '/finance/periods', icon: CalendarCheck, section: 'finance', group: 'accounting', moduleKey: 'finance', keywords: ['accounting periods', 'fiscal year', 'lock'] },
  // Finance — Reports
  { id: 'profit-and-loss', label: 'Profit & loss', path: '/finance/profit-and-loss', icon: BarChart3, section: 'finance', group: 'reports', moduleKey: 'finance', keywords: ['p&l', 'income statement'] },
  { id: 'balance-sheet', label: 'Balance sheet', path: '/finance/balance-sheet', icon: FileBarChart, section: 'finance', group: 'reports', moduleKey: 'finance' },
  { id: 'trial-balance', label: 'Trial balance', path: '/finance/trial-balance', icon: Scale, section: 'finance', group: 'reports', moduleKey: 'finance', keywords: ['tb'] },
  { id: 'trip-profitability', label: 'Trip profitability', path: '/finance/trip-profitability', icon: Percent, section: 'finance', group: 'reports', moduleKey: 'finance', keywords: ['margin', 'customer profitability', 'lane', 'route profit', 'losing trips'] },
  { id: 'vat-return', label: 'VAT return', path: '/finance/vat-return', icon: Landmark, section: 'finance', group: 'reports', moduleKey: 'finance', keywords: ['vat', 'zatca return', 'tax return', 'output vat', 'input vat'] },
  { id: 'cash-flow', label: 'Cash flow', path: '/finance/cash-flow', icon: Coins, section: 'finance', group: 'reports', moduleKey: 'finance' },
  {
    id: 'vehicle-pnl', label: 'Vehicle P&L', path: '/vehicles/financials', icon: TrendingUp, section: 'finance', group: 'reports', moduleKey: 'vehicles', permissionKey: 'fleet.financials',
    keywords: ['vehicle profitability', 'truck p&l'], match: (p) => isVehicleFinancials(p) && p !== VEHICLE_COST_SETUP,
  },
  {
    id: 'vehicle-cost-setup', label: 'Cost setup', path: VEHICLE_COST_SETUP, icon: Settings2, section: 'finance', group: 'reports', moduleKey: 'vehicles', permissionKey: 'fleet.financials',
    keywords: ['vehicle cost setup', 'ownership costs', 'truck costs', 'driver salaries', 'salary'],
  },

  // HR & Payroll: what people earn, Admins only
  { id: 'payroll', label: 'Payroll', path: '/payroll/runs', icon: Banknote, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['salary', 'salaries', 'pay staff', 'wages', 'monthly pay', 'gosi'] },
  { id: 'employees', label: 'Employees', path: '/payroll/employees', icon: IdCard, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['staff', 'hr', 'iqama', 'iban', 'people', 'joining date'] },
  { id: 'salary-setup', label: 'Salary setup', path: '/payroll/salaries', icon: Coins, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['raise', 'allowance', 'housing', 'basic salary', 'preset'] },
  { id: 'leave', label: 'Attendance & leave', path: '/payroll/leave', icon: Palmtree, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['leave', 'present', 'holiday', 'vacation', 'sick', 'absent', 'attendance', 'days off', 'annual leave'] },
  { id: 'staff-loans', label: 'Loans, fines & charges', path: '/payroll/loans', icon: HandCoins, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['staff loan', 'employee advance', 'instalment', 'salary advance', 'traffic fine', 'deduct from salary', 'charge'] },
  { id: 'payslips', label: 'Payslips', path: '/payroll/payslips', icon: FileText, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['salary slip', 'pay slip'] },
  { id: 'end-of-service', label: 'End of service', path: '/payroll/service', icon: DoorOpen, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['final settlement', 'gratuity', 'eosb', 'resign', 'leaving', 'provision'] },
  { id: 'payroll-reports', label: 'Payroll reports', path: '/payroll/reports', icon: BarChart3, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['payroll register', 'gosi report', 'bank list', 'wps', 'salary file', 'cost by department'] },
  { id: 'payroll-settings', label: 'Payroll settings', path: '/payroll/settings', icon: SlidersHorizontal, section: 'payroll', moduleKey: 'payroll', adminOnly: true, keywords: ['gosi rate', 'overtime', 'pay day', 'payroll accounts'] },
  // Workspace
  {
    id: 'reports', label: 'Reports', path: '/reports', icon: FileBarChart, section: 'workspace', moduleKey: 'reports', permissionKey: 'reports.view',
    keywords: ['delay report', 'daily delay', 'late trucks', 'on time', 'transit time', 'daily sheet', 'monthly sheet', 'excel export', 'trip sheet'],
    match: (p) => p === '/reports' || (p.startsWith('/reports/') && p !== '/reports/custom'),
  },
  { id: 'report-builder', label: 'Report builder', path: '/report-builder', icon: SlidersHorizontal, section: 'workspace', moduleKey: 'report-builder', permissionKey: 'reports.view', keywords: ['quick report', 'advanced builder', 'custom report'] },
  {
    id: 'documents', label: 'Documents', path: '/documents', icon: Files, section: 'workspace', moduleKey: 'documents', keywords: ['files', 'expiry'],
    match: (p) => p === '/documents' || p.startsWith('/documents/') || p.startsWith('/docs/'),
  },
  { id: 'users', label: 'Users', path: '/settings/users', icon: UserCog, section: 'workspace', adminOnly: true, keywords: ['user management', 'roles', 'accounts', 'team', 'admins', 'operators', 'driver app password'] },
  { id: 'learning', label: 'Learning', path: '/learning', icon: GraduationCap, section: 'workspace', moduleKey: 'learning', keywords: ['academy', 'tutorials'] },
  { id: 'feedback', label: 'Feedback', path: '/feedback', icon: MessageSquarePlus, section: 'workspace', keywords: ['bug', 'problem', 'issue', 'idea', 'suggestion', 'report a problem', 'fixed'] },
  { id: 'notifications', label: 'Notifications', path: '/notifications', icon: Bell, section: 'workspace', keywords: ['alerts', 'inbox'], hiddenInSidebar: true },
];

export const NAV_ACTIONS: NavAction[] = [
  { id: 'new-trip', label: 'New trip', path: '/trips/new', icon: Truck, section: 'operations', moduleKey: 'trips', shortcut: 'Alt+T' },
  { id: 'new-job-order', label: 'New order', path: '/orders/new', icon: ClipboardList, section: 'operations', moduleKey: 'job-orders' },
  { id: 'new-quotation', label: 'New quotation', path: '/quotations/new', icon: Calculator, section: 'operations', moduleKey: 'quotations', permissionKey: 'quotations.view' },
  { id: 'new-customer', label: 'New customer', path: '/customers/new', icon: Building2, section: 'operations', moduleKey: 'customers' },
  { id: 'new-vehicle', label: 'New vehicle', path: '/vehicles/new', icon: Car, section: 'fleet', moduleKey: 'vehicles' },
  { id: 'new-driver', label: 'New driver', path: '/drivers/new', icon: Users, section: 'fleet', moduleKey: 'drivers' },
  { id: 'new-maintenance', label: 'Schedule maintenance', path: '/maintenance/new', icon: Wrench, section: 'fleet', moduleKey: 'maintenance' },
  { id: 'new-invoice', label: 'New invoice', path: '/finance/invoices/new', icon: ReceiptText, section: 'finance', moduleKey: 'finance' },
  { id: 'new-bill', label: 'New bill', path: '/finance/bills/new', icon: CreditCard, section: 'finance', moduleKey: 'finance' },
  { id: 'new-journal-entry', label: 'New journal entry', path: '/finance/journal-entries/new', icon: BookOpen, section: 'finance', moduleKey: 'finance' },
  { id: 'new-advance', label: 'New advance', path: '/finance/advances/new', icon: HandCoins, section: 'finance', moduleKey: 'finance' },
  { id: 'new-contra', label: 'New contra entry', path: '/finance/contra?new=1', icon: ArrowLeftRight, section: 'finance', moduleKey: 'finance' },
  { id: 'new-bank-account', label: 'New bank account', path: '/finance/bank-accounts/new', icon: Landmark, section: 'finance', moduleKey: 'finance' },
  { id: 'new-location', label: 'New location', path: '/locations/create', icon: MapPin, section: 'settings', moduleKey: 'locations', permissionKey: 'settings.view' },
];

export const NAV_ACTION_SECTIONS: { id: NavAction['section']; label: string }[] = [
  { id: 'operations', label: 'Operations' },
  { id: 'fleet', label: 'Fleet' },
  { id: 'finance', label: 'Finance' },
  { id: 'settings', label: 'Master data' },
];

export const SETTINGS_PAGES: SettingsNavPage[] = [
  { id: 'system-settings', label: 'Account & company', path: '/settings', icon: Settings, settingsGroup: 'general', keywords: ['system settings', 'company', 'profile', 'password', 'timezone', 'vat'], match: (p) => p === '/settings' || p === '/settings/profile' },
  { id: 'branding', label: 'Branding', path: '/settings/branding', icon: Palette, settingsGroup: 'general', superAdminOnly: true, keywords: ['logo', 'colors', 'theme'] },
  { id: 'assistant', label: 'Assistant', path: '/settings/assistant', icon: Smile, settingsGroup: 'general', adminOnly: true, keywords: ['assistant', 'mascot', 'extra charges', 'reminders', 'cap', 'flag', 'headset'] },
  { id: 'zatca', label: 'ZATCA e-invoicing', path: '/settings/zatca', icon: FileCheck2, settingsGroup: 'general', adminOnly: true, moduleKey: 'zatca', keywords: ['fatoora', 'e-invoice', 'vat', 'tax', 'csid', 'certificate'] },
  { id: 'support-access', label: 'Support access', path: '/settings/support-access', icon: LifeBuoy, settingsGroup: 'access', adminOnly: true, keywords: ['linaul support', 'aprodac', 'platform', 'sessions', 'who signed in'] },
  { id: 'module-governance', label: 'Modules', path: '/settings/module-governance', icon: ShieldCheck, settingsGroup: 'access', superAdminOnly: true, keywords: ['module governance', 'enable', 'disable', 'features'] },
  {
    id: 'locations', label: 'Locations', path: '/locations', icon: MapPin, settingsGroup: 'master-data', moduleKey: 'locations', permissionKey: 'settings.view', keywords: ['places', 'sites'],
  },
  {
    id: 'taxonomy', label: 'Taxonomy', path: '/taxonomy', icon: Layers, settingsGroup: 'master-data', moduleKey: 'taxonomy', permissionKey: 'settings.view', keywords: ['universal colors', 'master data'],
    match: (p) => p === '/taxonomy' || p.startsWith('/master-data'),
  },
  { id: 'taxonomy-settings', label: 'Taxonomy defaults', path: '/settings/taxonomy', icon: Tags, settingsGroup: 'master-data', superAdminOnly: true },
  { id: 'document-types', label: 'Document types', path: '/settings/document-types', icon: FileType, settingsGroup: 'master-data', adminOnly: true },
  { id: 'recycle-bin', label: 'Recycle bin', path: '/settings/recycle-bin', icon: Trash2, settingsGroup: 'safety', moduleKey: 'recycle-bin', keywords: ['trash', 'deleted', 'restore'] },
  { id: 'audit-log', label: 'Audit log', path: '/settings/audit-log', icon: ScrollText, settingsGroup: 'safety', superAdminOnly: true, keywords: ['audit trail', 'history'] },
  { id: 'ai-usage', label: 'AI usage', path: '/settings/ai-usage', icon: Sparkles, settingsGroup: 'safety', adminOnly: true, keywords: ['ai', 'gemini', 'cost', 'tokens', 'sar', 'inr', 'billing', 'ocr', 'screenshot'] },
  { id: 'error-console', label: 'Error console', path: '/settings/error-console', icon: AlertTriangle, settingsGroup: 'safety', adminOnly: true, keywords: ['errors', 'logs'] },
  { id: 'system-health', label: 'System health', path: '/settings/system-health', icon: Activity, settingsGroup: 'safety', superAdminOnly: true, keywords: ['status', 'diagnostics'] },
  { id: 'data-cleanup', label: 'Clean up data', path: '/settings/data-cleanup', icon: Eraser, settingsGroup: 'safety', superAdminOnly: true, keywords: ['reset', 'test data', 'demo data', 'wipe', 'purge'] },
  { id: 'aprodac-vault', label: 'Aprodac vault', path: '/aprodac-documents', icon: FolderArchive, settingsGroup: 'aprodac', moduleKey: 'aprodac-documents', keywords: ['aprodac', 'shared documents', 'vendor'], match: (p) => p === '/aprodac-documents' || p === '/aprodac' },
];

// ── Access ──────────────────────────────────────────────────────────────

export interface NavAccessContext {
  can: (permissionKey: string) => boolean;
  userRole: string | null | undefined;
  isSuperAdmin: boolean;
  /** Settings.enabledModules — undefined/non-array means "no restriction". */
  enabledModules?: string[] | null;
  /** Settings.hiddenModules. */
  hiddenModules?: string[] | null;
}

export type NavAccessState = 'visible' | 'locked' | 'hidden';

/**
 * Same rules as the previous sidebar + route guards: a missing permission or role hides the entry;
 * a disabled module shows it locked (SuperAdmin bypasses), unless the module is also hidden.
 */
export function resolveNavAccess(entry: NavAccessFields, ctx: NavAccessContext): NavAccessState {
  if (entry.superAdminOnly && !ctx.isSuperAdmin) return 'hidden';
  if (entry.adminOnly && !(ctx.isSuperAdmin || ctx.userRole === 'Admin')) return 'hidden';
  if (entry.permissionKey && !ctx.can(entry.permissionKey)) return 'hidden';
  // Opt-in modules (job orders) stay out of the menu until switched on — for super admins too,
  // so a deployment that doesn't use them (Mercon) looks exactly as before.
  if (entry.moduleKey && OPT_IN_MODULE_KEYS.includes(entry.moduleKey) && !(ctx.enabledModules ?? []).includes(entry.moduleKey)) {
    return 'hidden';
  }
  if (entry.moduleKey && !ctx.isSuperAdmin && Array.isArray(ctx.enabledModules) && !ctx.enabledModules.includes(entry.moduleKey)) {
    return ctx.hiddenModules?.includes(entry.moduleKey) ? 'hidden' : 'locked';
  }
  return 'visible';
}

// ── Active matching ─────────────────────────────────────────────────────

function defaultMatch(path: string, pathname: string) {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(path + '/');
}

export function matchesPath(entry: { path: string; match?: (p: string) => boolean }, pathname: string) {
  return entry.match ? entry.match(pathname) : defaultMatch(entry.path, pathname);
}

/** The single most specific entry for the current path (longest path wins among matches). */
export function findActiveEntry<T extends { path: string; match?: (p: string) => boolean }>(entries: T[], pathname: string): T | undefined {
  const normalized = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  let best: T | undefined;
  for (const entry of entries) {
    if (!matchesPath(entry, normalized)) continue;
    if (!best || entry.path.length > best.path.length) best = entry;
  }
  return best;
}

export function isSettingsArea(pathname: string) {
  return SETTINGS_PAGES.some((p) => matchesPath(p, pathname)) || pathname.startsWith('/settings/') || pathname.startsWith('/locations/');
}

/** Top-level destinations where the header hides its Back button. */
export function isTopLevelPath(pathname: string) {
  const normalized = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  return NAV_PAGES.some((p) => p.path === normalized) || SETTINGS_PAGES.some((p) => p.path === normalized) || normalized === '/reports';
}

export const DEFAULT_PINNED_PAGE_IDS = ['trips', 'monthly-trips', 'drivers', 'vehicles'];
export const MAX_PINS = 6;

/** Pages and settings pages that can be pinned / searched, by id. */
export function getPinnableById(id: string): (NavPage | SettingsNavPage) | undefined {
  return NAV_PAGES.find((p) => p.id === id) ?? SETTINGS_PAGES.find((p) => p.id === id);
}
