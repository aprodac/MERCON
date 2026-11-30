/**
 * How the apps lay themselves out for a kind of company (business pack, Settings.businessPack).
 * Modules still decide what is allowed; the pack decides what comes first: what "+ New" creates,
 * the operator app's bottom-nav work tab and which pages lead the menus. Anything whose module is
 * off stays hidden whatever the pack says.
 *
 * One definition for the web dashboard, the operator app and the Linaul Control Center.
 */
import { isBusinessPackKey, type BusinessPackKey, type ModuleKey } from './modules';

/** What the + button, the menu's New button and the home quick action create. */
export type CreateAction = 'trip' | 'order';
/** The operator app's bottom-nav tab between Home and +. */
export type WorkTab = 'trips' | 'orders';

export interface PackExperience {
  /** The company's pack, or null when not set (laid out as Contract, as before packs were saved). */
  pack: BusinessPackKey | null;
  create: CreateAction;
  /** "New trip" / "New job order". */
  createLabel: string;
  workTab: WorkTab;
  /** Modules whose pages lead the menus, in this order (the rest keep their usual order). The same array
   *  for the same layout, so it can sit in a hook's dependencies. */
  menuFirst: ModuleKey[];
}

interface ExperienceDef { create: CreateAction; workTab: WorkTab; menuFirst: ModuleKey[] }

const TRIPS_FIRST: ExperienceDef = { create: 'trip', workTab: 'trips', menuFirst: ['trips'] };
const ORDERS_FIRST: ExperienceDef = { create: 'order', workTab: 'orders', menuFirst: ['job-orders', 'trips'] };

const EXPERIENCES: Record<BusinessPackKey, ExperienceDef> = {
  contract: TRIPS_FIRST,
  'long-haul': TRIPS_FIRST,
  core: TRIPS_FIRST,
  'multi-service': ORDERS_FIRST,
  equipment: ORDERS_FIRST,
};

const CREATE_LABEL: Record<CreateAction, string> = { trip: 'New trip', order: 'New job order' };

/**
 * The layout for a company. `enabledModules` (null = not known yet): an orders-first pack falls back
 * to trips while Job orders is off or not known to be on, so + never opens a screen that is refused.
 */
export function packExperience(pack: string | null | undefined, enabledModules: readonly string[] | null | undefined): PackExperience {
  const key = isBusinessPackKey(pack) ? pack : null;
  let def = key ? EXPERIENCES[key] : TRIPS_FIRST;
  if (def.create === 'order' && !enabledModules?.includes('job-orders')) {
    def = TRIPS_FIRST;
  }
  return { pack: key, create: def.create, createLabel: CREATE_LABEL[def.create], workTab: def.workTab, menuFirst: def.menuFirst };
}
