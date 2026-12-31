import type { ModuleGate } from '@mercon/mobile-shared/lib/modules';

/**
 * Menu routes that belong to a module or a feature (shared-types MODULES); hidden while it is off for
 * the deployment (Settings → Modules on the web). Routes not listed always show.
 */
export const ROUTE_GATES: Record<string, ModuleGate> = {
  '/': { module: 'dashboard' },
  '/trips': { module: 'trips' },
  '/orders': { module: 'job-orders' },
  '/drivers': { module: 'drivers' },
  '/leave': { module: 'driver-leave' },
  '/fleet-map': { module: 'trips' },
  '/fuel': { module: 'expenses', feature: 'expenses:fuel-log' },
  '/transit': { module: 'quotations' },
  '/vehicles': { module: 'vehicles' },
  '/third-party': { module: 'third-party' },
  '/maintenance': { module: 'maintenance' },
  '/quotations': { module: 'quotations' },
  '/finance': { module: 'finance' },
  '/invoices': { module: 'finance' },
  '/invoice-layout': { module: 'finance' },
  '/zatca': { module: 'zatca' },
  '/profit': { module: 'finance' },
  '/finance-reports': { module: 'finance' },
  '/bills': { module: 'finance' },
  '/driver-pay': { module: 'finance' },
  '/advances': { module: 'finance' },
  '/bank': { module: 'finance' },
  '/expenses': { module: 'expenses' },
  '/reports': { module: 'reports' },
  '/documents': { module: 'documents' },
  '/customers': { module: 'customers' },
  '/links': { module: 'trips', feature: 'trips:tracking-links' },
  '/recycle-bin': { module: 'recycle-bin' },
};

/** Pages only Admins can open. */
export const ADMIN_ROUTES = ['/invoice-layout', '/zatca', '/push-log'];
