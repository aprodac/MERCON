/**
 * How the apps lay themselves out for a kind of company (business pack, Settings.businessPack).
 * Modules still decide what is allowed; the pack decides what comes first:
 *   create     what "+ New" makes (and, for Equipment rental, which service a new order starts with)
 *   workTab    the operator app's bottom-nav tab between Home and +
 *   menuFirst  pages (by id = module key) that lead the menus, in this order — on the phone they move
 *              up into the side menu's top group; on the web they lead their sidebar section
 *   home       the operator Home sections, in order (a section not listed is not shown)
 *   words      what things are called: an orders-first company's Home is about all its work, so its trip
 *              sections say "Trucks on the road" / "Trips starting soon" next to "Working today"
 * Anything whose module is off stays hidden whatever the pack says.
 *
 *   Pack            + creates               tab     menu leads with                 Home
 *   Contract        trip                    Trips   (usual order)                   needs · monthly · live · soon · fleet · yesterday
 *   Multi-service   job order               Orders  Orders, Trips                   needs · orders · work · live · soon · fleet · yesterday · monthly
 *   Long-haul       trip                    Trips   Trips, Quotations, Documents    needs · live · soon · yesterday · fleet
 *   Equipment       job order (Equipment)   Orders  Orders, Maintenance, Trucks     needs · orders · work · fleet · live · soon · yesterday
 *   Start small     trip                    Trips   (usual order)                   needs · live · soon · fleet · yesterday
 *
 * One definition for the web dashboard, the operator app and the Linaul Control Center.
 */
import { isBusinessPackKey, type BusinessPackKey, type ModuleKey } from './modules';

/** What the + button, the menu's New button and the home quick action create. */
export type CreateAction = 'trip' | 'order';
/** The operator app's bottom-nav tab between Home and +. */
export type WorkTab = 'trips' | 'orders';
/** Operator Home sections. */
export const HOME_SECTIONS = ['needs', 'orders', 'work', 'monthly', 'live', 'soon', 'fleet', 'yesterday'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];
/** The service a new job order starts with (null = the three tiles). */
export type FirstService = 'Transport' | 'Equipment' | 'Manpower' | null;

export interface PackExperience {
  /** The company's pack, or null when not set (laid out as Contract, as before packs were saved). */
  pack: BusinessPackKey | null;
  create: CreateAction;
  /** "New trip" / "New job order". */
  createLabel: string;
  /** For create = 'order': the service the form opens with. */
  firstService: FirstService;
  workTab: WorkTab;
  /** Pages (ids equal their module keys) that lead the menus, in this order. The same array for the
   *  same layout, so it can sit in a hook's dependencies. */
  menuFirst: readonly ModuleKey[];
  /** Operator Home sections in order (same array for the same layout). */
  home: readonly HomeSection[];
  /** What things are called for this kind of company (same object for the same layout). */
  words: PackWords;
}

/**
 * Words that change with the kind of company. A trips-first company (Contract, Long-haul, Start
 * small) keeps the words it always had; an orders-first one (Multi-service, Equipment) sells
 * machines and crews as well as trips, so its trip-only sections say they are about trucks.
 */
export interface PackWords {
  /** Home: the trips on the road. */
  liveTitle: string;
  /** Home: its link to every trip on the road. */
  liveAll: string;
  /** Home: trips about to start. */
  soonTitle: string;
  /** Home: machines and crews on site and starting (orders-first only). */
  workTitle: string;
  /** Top bar search: what it looks for and where it goes. */
  searchLabel: string;
  searchRoute: '/trips' | '/orders';
}

const TRIP_WORDS: PackWords = {
  liveTitle: 'Live trips', liveAll: 'All on the road', soonTitle: 'Starting soon', workTitle: 'Working today',
  searchLabel: 'Search trips', searchRoute: '/trips',
};
const ORDER_WORDS: PackWords = {
  liveTitle: 'Trucks on the road', liveAll: 'All trips', soonTitle: 'Trips starting soon', workTitle: 'Working today',
  searchLabel: 'Search orders', searchRoute: '/orders',
};

interface ExperienceDef { create: CreateAction; firstService: FirstService; workTab: WorkTab; menuFirst: readonly ModuleKey[]; home: readonly HomeSection[] }

const EXPERIENCES: Record<BusinessPackKey, ExperienceDef> = {
  contract: {
    create: 'trip', firstService: null, workTab: 'trips', menuFirst: [],
    home: ['needs', 'monthly', 'live', 'soon', 'fleet', 'yesterday'],
  },
  'multi-service': {
    create: 'order', firstService: null, workTab: 'orders', menuFirst: ['job-orders', 'trips'],
    home: ['needs', 'orders', 'work', 'live', 'soon', 'fleet', 'yesterday', 'monthly'],
  },
  'long-haul': {
    create: 'trip', firstService: null, workTab: 'trips', menuFirst: ['trips', 'quotations', 'documents'],
    home: ['needs', 'live', 'soon', 'yesterday', 'fleet'],
  },
  equipment: {
    create: 'order', firstService: 'Equipment', workTab: 'orders', menuFirst: ['job-orders', 'maintenance', 'vehicles'],
    home: ['needs', 'orders', 'work', 'fleet', 'live', 'soon', 'yesterday'],
  },
  core: {
    create: 'trip', firstService: null, workTab: 'trips', menuFirst: [],
    home: ['needs', 'live', 'soon', 'fleet', 'yesterday'],
  },
};

/**
 * An orders-first pack while Job orders is off (or not known to be on): trips-first, without the
 * Orders page or Home section — built once, so the arrays stay the same between renders.
 */
const WITHOUT_ORDERS: Record<BusinessPackKey, ExperienceDef> = Object.fromEntries(
  Object.entries(EXPERIENCES).map(([k, d]) => [k, d.create === 'order'
    ? { create: 'trip' as const, firstService: null, workTab: 'trips' as const, menuFirst: d.menuFirst.filter((m) => m !== 'job-orders'), home: d.home.filter((h) => h !== 'orders' && h !== 'work') }
    : d]),
) as Record<BusinessPackKey, ExperienceDef>;

const CREATE_LABEL: Record<CreateAction, string> = { trip: 'New trip', order: 'New job order' };

/**
 * The layout for a company. `enabledModules` (null = not known yet): an orders-first pack falls back
 * to trips while Job orders is off or not known to be on, so + never opens a screen that is refused.
 * No pack = Contract.
 */
export function packExperience(pack: string | null | undefined, enabledModules: readonly string[] | null | undefined): PackExperience {
  const key = isBusinessPackKey(pack) ? pack : null;
  const k: BusinessPackKey = key ?? 'contract';
  const def = EXPERIENCES[k].create === 'order' && !enabledModules?.includes('job-orders') ? WITHOUT_ORDERS[k] : EXPERIENCES[k];
  return {
    pack: key, create: def.create, createLabel: CREATE_LABEL[def.create], firstService: def.firstService, workTab: def.workTab, menuFirst: def.menuFirst, home: def.home,
    words: def.create === 'order' ? ORDER_WORDS : TRIP_WORDS,
  };
}
