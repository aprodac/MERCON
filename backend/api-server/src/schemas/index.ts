import { z } from 'zod';
import { isValidDriverLicence, isValidDriverPhone, LEARNING_APPS, LEARNING_LANGUAGES, normalizeSaudiPlate } from '@mercon/shared-types';

/** Heaviest payload a truck in this fleet can carry (40 ft trailer ≈ 30 t) — anything above is a typo. */
const MAX_PAYLOAD_KG = 60000;
const MAX_PAYLOAD_MSG = 'Payload is in kilograms and can be at most 60,000 (e.g. 20000 for a 20-ton truck).';

/* ─── Shared building blocks ─────────────────────────────────────────────── */

/** A required, trimmed, non-empty string. Safely coerces numbers to strings in Excel imports. */
const nonEmpty = (label = 'Value') =>
  z.preprocess(
    (val) => (val === null || val === undefined ? val : String(val)),
    z.string().trim().min(1, `${label} is required`)
  );

/** Normalises asset types from variations like "BOX-TRUCK" or "Flatbed Trailer" to the allowed database enums. */
const normaliseAssetType = (val: unknown) => {
  if (typeof val !== 'string') return val;
  const s = val.trim().toLowerCase();
  if (!s || s === 'nil' || s === 'nill' || s === 'none' || s === 'n/a') return undefined;
  if (s.includes('box')) return 'Box';
  if (s.includes('reefer')) return 'Reefer';
  if (s.includes('flatbed')) return 'Flatbed';
  if (s.includes('tanker')) return 'Tanker';
  return val;
};

/** Preprocessor for numeric cells that handles Excel number representations, formatted commas (e.g., "10,000"), and empty placeholders like "NIL". */
const coercedNumber = (schema: z.ZodTypeAny) =>
  z.preprocess((val) => {
    if (val === null || val === undefined || val === '') return undefined;
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
      const clean = val.replace(/,/g, '').trim();
      const lower = clean.toLowerCase();
      if (lower === 'nil' || lower === 'nill' || clean === '—' || clean === '-' || lower === 'none') {
        return undefined;
      }
      const num = Number(clean);
      return isNaN(num) ? val : num;
    }
    return val;
  }, schema);

/** Preprocessor for optional string fields that normalises placeholder values like "NIL" or "NILL" to undefined so they are ignored. */
const safeImportString = (schema: z.ZodTypeAny) =>
  z.preprocess((val) => {
    if (val === null || val === undefined) return undefined;
    const s = String(val).trim();
    const lower = s.toLowerCase();
    if (!s || lower === 'nil' || lower === 'nill' || lower === 'none' || lower === 'n/a' || s === '—' || s === '-') {
      return undefined;
    }
    return s;
  }, schema);

/**
 * Tonnage tier / trip-shape / billing-frequency fields. All three are
 * nullable free-text columns on RateCard and Trip. VEHICLE_TYPES/
 * RATE_CATEGORIES/BILLING_TYPES in @mercon/shared-types are the *offered*
 * dropdown options, not a hard restriction — every create/edit form also has
 * a "Custom" free-text toggle, so this must accept whatever that sends
 * rather than reject it. Empty string clears the field.
 */
export const vehicleTypeField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(60).nullable().optional()
);
export const rateCategoryField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(60).nullable().optional()
);
export const lineTypeField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(60).nullable().optional()
);
export const billingTypeField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(60).nullable().optional()
);
export const pricingBasisField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(60).nullable().optional()
);
export const vehicleClassField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(60).nullable().optional()
);
export const sourceVehicleLabelField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(120).nullable().optional()
);



const saudiPlateSchema = z.preprocess((val) => {
  if (typeof val !== 'string') return val;
  return val.trim().toUpperCase();
}, z.string().refine((val) => {
  return val.length >= 2 && /^[A-Z0-9\s_-]{2,20}$/i.test(val);
}, {
  message: 'Invalid Saudi vehicle plate (e.g., DRA-6484 or 1234 ABC)',
}));

/**
 * A real Saudi plate (3 allowed letters + 1–4 digits, Latin or Arabic, any order)
 * stored as "DRA-6484". Used where people type plates by hand: add / edit truck
 * and the 3PL plate on a trip. Imports keep the looser saudiPlateSchema.
 */
const strictSaudiPlateSchema = z.string().trim().transform((val, ctx) => {
  const checked = normalizeSaudiPlate(val);
  if (!checked.ok) {
    ctx.addIssue({ code: 'custom', message: checked.reason });
    return z.NEVER;
  }
  return checked.plate;
});

/** The 3PL plate: optional, "Assign Later" allowed, otherwise a real plate. */
const thirdPartyPlateSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val, ctx) => {
    const v = (val ?? '').trim();
    if (!v) return val === null ? null : undefined;
    if (/^assign later$/i.test(v)) return v;
    const checked = normalizeSaudiPlate(v);
    if (!checked.ok) {
      ctx.addIssue({ code: 'custom', message: `3PL plate: ${checked.reason}` });
      return z.NEVER;
    }
    return checked.plate;
  });

const saudiTrailerPlateSchema = z.preprocess((val) => {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val !== 'string') return val;
  return val.trim().toUpperCase();
}, z.string().refine((val) => {
  return val.length >= 2 && /^[A-Z0-9\s_-]{2,20}$/i.test(val);
}, {
  message: 'Invalid Saudi trailer plate (e.g., DRA-6484 or 1234 ABC)',
}).optional().nullable());

// Saudi or Indian mobile (isValidDriverPhone in @mercon/shared-types)
const saudiPhoneSchema = z.preprocess(
  (val) => (val === null || val === undefined ? val : String(val)),
  z.string().refine((val) => isValidDriverPhone(val), {
    message: 'Invalid phone number. Saudi: 9 digits starting with 5 (+966 500000000). India: 10 digits starting with 6–9 (+91 98765 43210).',
  })
);

// Saudi ID/Iqama/licence or Indian driving licence (isValidDriverLicence in @mercon/shared-types)
const saudiLicenseSchema = z.preprocess(
  (val) => (val === null || val === undefined ? val : String(val)),
  z.string().refine((val) => isValidDriverLicence(val), {
    message: 'Invalid licence number. Saudi: 10 digits starting with 1 or 2. India: driving licence number such as TN01 20110012345.',
  })
);

/** Route param `:id` must be a UUID. */
export const idParam = z.object({ id: z.string().uuid('Invalid id') });

/** A company-local calendar day, "YYYY-MM-DD". */
export const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date');

/** List query — pagination + search + sort. Coerces and guards against NaN. */
export const listQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  per_page: z.coerce.number().int().positive().max(5000).default(20),
  search: z.string().trim().optional(),
  sort_by: z.string().trim().optional(),
  sort_dir: z.enum(['asc', 'desc']).default('desc'),
  sort_order: z.enum(['asc', 'desc']).optional(),
  status: z.string().trim().optional(),
  license_status: z.enum(['All', 'Valid', 'Expired']).optional(),
  license_filter: z.enum(['All', 'Valid', 'Expired']).optional(),
  // One customer, or several comma-separated (GET /trips: "select 2 companies", TestFlight 8 Nov).
  customer_id: z.string().trim().refine(
    (v) => v.split(',').every((x) => z.string().uuid().safeParse(x.trim()).success),
    'Invalid UUID',
  ).optional(),
}).passthrough();

/* ─── Auth ───────────────────────────────────────────────────────────────── */
export const loginBody = z.object({
  username: nonEmpty('Username'),
  password: nonEmpty('Password'),
});

/* ─── Trips ──────────────────────────────────────────────────────────────── */
/** A monthly set day: a real YYYY-MM-DD date. */
export const setDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date')
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), { message: 'Not a real date' });

export const setTripSetDayBody = z.object({ set_day: setDaySchema.nullable() });

export const createTripBody = z.object({
  customer_id: z.string().uuid('A valid customer is required'),
  driver_id: z.string().uuid('Invalid driver').optional(),
  co_driver_id: z.string().uuid('Invalid co-driver').nullable().optional(),
  vehicle_id: z.string().uuid('Invalid vehicle').optional(),
  planned_start: z.coerce.date().optional(),
  planned_end: z.coerce.date().optional(),
  billing_amount: z.coerce.number().optional(),
  driver_charge: z.coerce.number().optional(),
  trip_charges: z.coerce.number().optional(),
  co_driver_payout: z.coerce.number().optional(),
  status: z.enum(['Scheduled', 'Loading', 'InTransit', 'Delayed', 'Completed', 'Invoiced', 'Cancelled', 'Draft']).optional(),
  dispatch_now: z.boolean().optional(),
  // The rate card the dispatcher was shown. Recorded on the trip so invoicing
  // bills what was quoted instead of re-deriving it later.
  rate_card_id: z.string().uuid('Invalid rate card').optional(),
  pricing_rule_id: z.string().uuid('Invalid pricing rule').optional(),
  quotation_id: z.string().uuid('Invalid quotation').optional(),
  // The tonnage tier / booking type the dispatcher selected — drives which
  // rate card gets auto-matched when rate_card_id isn't sent, and is copied
  // onto the trip regardless so it survives that rate card being edited later.
  // Free text, not the shared VEHICLE_TYPES/RATE_CATEGORIES enum: the Create
  // Trip form's dropdown offers its own short list plus a "Custom" free-text
  // toggle, neither of which is guaranteed to match those RateCard-oriented enums.
  vehicle_type: z.string().trim().max(60).nullable().optional(),
  rate_category: z.string().trim().max(60).nullable().optional(),
  // Whether this trip is a one-off "Extra" job or part of a standing
  // "Monthly" commitment — see BILLING_TYPES in @mercon/shared-types.
  operation_type: z.string().trim().max(60).nullable().optional(),
  billing_type: z.string().trim().max(60).nullable().optional(),
  // Monthly set day chosen by the office (YYYY-MM-DD); null/absent = automatic (06:00 rule).
  set_day: setDaySchema.nullable().optional(),
  awb_number: z.string().trim().nullable().optional(),
  // Third-Party Logistics & Rental fields
  is_third_party: z.boolean().optional(),
  third_party_provider_id: z.string().uuid('Invalid provider').nullable().optional(),
  third_party_driver_name: z.string().trim().optional(),
  third_party_driver_phone: z.string().trim().optional(),
  third_party_vehicle_plate: thirdPartyPlateSchema,
  third_party_vehicle_type: z.string().trim().optional(),
  third_party_cost: z.coerce.number().optional(),
  charges: z.array(z.object({
    charge_type: z.string().trim().min(1),
    rate: z.coerce.number(),
    quantity: z.coerce.number().optional().default(1),
    amount: z.coerce.number(),
    surchargeRuleId: z.string().uuid().optional(),
    /** The driver's part, added to his pay for the trip (rest stays with the company). */
    driver_share: z.coerce.number().min(0).optional(),
  })).optional(),
  stops: z.array(z.object({
    stop_type: z.enum(['Pickup', 'Dropoff', 'Rest', 'Refuel', 'Stop']),
    leg_index: z.number().int().optional(),
    // Client + controller use lat/lng (controller reads stop.lat/stop.lng), not location_*.
    lat: z.coerce.number(),
    lng: z.coerce.number(),
    planned_arrival: z.string().optional(),
    // Human-readable name for this place — the route label in delay reports.
    location_name: z.string().trim().max(120).optional(),
    // Full postal address, handed to the driver's app so they can actually find
    // the place. Longer cap than the name: this is a whole address, not a label.
    location_address: z.string().trim().max(500).optional(),
    // The lane endpoint this stop sits in ("Riyadh"), as opposed to the exact
    // yard within it that location_name/lat/lng describe. This is what the rate
    // card is priced against.
    location_id: z.string().uuid('Invalid location').optional(),
    stop_sequence: z.number().int().optional(),
  })).min(2, 'At least a pickup and a dropoff are required'),
}).refine((data) => {
  if (data.planned_start && data.status !== 'Completed' && data.status !== 'Invoiced' && data.status !== 'InTransit') {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const graceTime = today.getTime() - 5 * 60 * 1000;
    return new Date(data.planned_start).getTime() >= graceTime;
  }
  return true;
}, {
  message: 'Trip planned start date must be today or in the future',
  path: ['planned_start'],
}).refine((data) => {
  if (data.planned_start && data.planned_end) {
    return new Date(data.planned_end).getTime() > new Date(data.planned_start).getTime();
  }
  return true;
}, {
  message: 'Drop-off date and time must be strictly later than start date and time',
  path: ['planned_end'],
}).refine((data) => {
  if (data.stops && Array.isArray(data.stops)) {
    const startTime = data.planned_start ? new Date(data.planned_start).getTime() : null;
    const endTime = data.planned_end ? new Date(data.planned_end).getTime() : null;
    let prevTime: number | null = startTime;

    for (let i = 0; i < data.stops.length; i++) {
      const stop = data.stops[i];
      if (stop.planned_arrival) {
        const arrDate = new Date(stop.planned_arrival);
        if (isNaN(arrDate.getTime())) return false;
        const arrTime = arrDate.getTime();
        if (startTime !== null && arrTime < startTime) return false;
        if (endTime !== null && arrTime > endTime) return false;
        if (prevTime !== null && arrTime < prevTime) return false;
        prevTime = arrTime;
      }
    }
  }
  return true;
}, {
  message: 'Stop planned arrivals must follow chronological sequence between trip start and drop-off',
  path: ['stops'],
});

/** Correcting a stop after the trip exists — every field optional, since the
 *  usual case is fixing one wrong address and nothing else. */
export const updateTripStopBody = z.object({
  location_name: z.string().trim().max(120).optional(),
  location_address: z.string().trim().max(500).optional(),
  location_id: z.string().uuid('Invalid location').nullable().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

/** Pinning a stop or customer location exactly — the "Set pin" box. */
export const pinBody = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  address: z.string().trim().max(500).nullable().optional(),
}).refine((b) => b.lat !== 0 || b.lng !== 0, { message: 'Pick a point on the map', path: ['lat'] });

/* ─── Fleet bulk import ───────────────────────────────────────────────────── */

/** Drivers workbook — one driver per row. Columns are mapped to these names by
 *  the client before posting; see docs/MERCON_Fleet_Import_Guide.md.
 *
 *  `phone_primary` is the upsert key: it is the only unique column on Driver
 *  (license_number is not unique in the schema), so re-importing a corrected
 *  workbook updates people rather than duplicating them. */
/** Locations workbook — one lane-endpoint city per row, upserted on slug. */
export const bulkImportLocationsBody = z.object({
  rows: z.array(z.object({
    name: nonEmpty('Location name'),
    code: safeImportString(z.string().trim().max(100).optional()),
    city: safeImportString(z.string().trim().max(100).optional()),
    address: safeImportString(z.string().trim().max(300).optional()),
    postal_code: safeImportString(z.string().trim().max(50).optional()),
    lat: coercedNumber(z.number().min(-90).max(90).optional()),
    lng: coercedNumber(z.number().min(-180).max(180).optional()),
    coordinate_precision: safeImportString(z.string().trim().max(50).optional()),
    codes: safeImportString(z.string().trim().max(500).optional()),
    customer_name: safeImportString(z.string().trim().max(200).optional()),
  })).min(1, 'The file has no rows to import').max(1000, 'Import at most 1000 rows at a time'),
});

/** Surcharge fee schedule workbook — one fee per row, upserted on
 *  customer + rate card + charge type + vehicle type. */
export const bulkImportSurchargeRulesBody = z.object({
  rows: z.array(z.object({
    customer_name: nonEmpty('Customer name'),
    charge_type: nonEmpty('Charge type'),
    unit: safeImportString(z.string().trim().max(60).optional()),
    vehicle_type: safeImportString(z.string().trim().max(60).optional()),
    applies_to: safeImportString(z.string().trim().max(200).optional()),
    rate: coercedNumber(z.number().positive('Rate must be greater than 0')),
    currency: safeImportString(z.string().trim().max(10).optional()),
  })).min(1, 'The file has no rows to import').max(1000, 'Import at most 1000 rows at a time'),
});


export const bulkImportDriversBody = z.object({
  rows: z.array(z.object({
    ref_id: safeImportString(z.string().trim().max(64).optional()),
    first_name: nonEmpty('First name'),
    last_name: nonEmpty('Last name'),
    phone_primary: saudiPhoneSchema,
    license_number: saudiLicenseSchema,
    license_expiry: z.preprocess((val) => (val === null || val === undefined ? val : String(val)), z.string().trim().min(1, 'License expiry is required')),
    assigned_vehicle_plate: safeImportString(z.string().trim().max(32).optional()),
  })).min(1, 'The file has no rows to import').max(1000, 'Import at most 1000 rows at a time'),
});

/** Vehicles workbook — one vehicle per row, upserted on `plate_number`. */
export const bulkImportVehiclesBody = z.object({
  rows: z.array(z.object({
    ref_id: safeImportString(z.string().trim().max(64).optional()),
    plate_number: saudiPlateSchema,
    asset_type: z.preprocess(normaliseAssetType, z.enum(['Flatbed', 'Reefer', 'Box', 'Tanker'], {
      message: 'Asset type must be Flatbed, Reefer, Box or Tanker',
    })),
    capacity_kg: coercedNumber(z.number().int().positive('Capacity must be a positive whole number').max(MAX_PAYLOAD_KG, MAX_PAYLOAD_MSG)),
    current_odometer: coercedNumber(z.number().min(0).optional()),
    icces_device_id: safeImportString(z.string().trim().max(64).optional()),
    trailer_number: saudiTrailerPlateSchema,
    trailer_type: z.preprocess(normaliseAssetType, z.enum(['Flatbed', 'Reefer', 'Box', 'Tanker']).optional()),
    trailer_capacity_kg: coercedNumber(z.number().int().positive().optional()),
    assigned_driver: safeImportString(z.string().trim().max(120).optional()),
  })).min(1, 'The file has no rows to import').max(1000, 'Import at most 1000 rows at a time'),
});

/** Bulk CSV import — one trip per row, matched to existing customers/drivers/
 *  vehicles by name/plate rather than id (the CSV can't know internal ids).
 *  No stops: imported trips land in Draft/Dispatched with route stops added
 *  later through the normal trip edit UI. */
export const bulkImportTripsBody = z.object({
  rows: z.array(z.object({
    customer_id: z.string().trim().nullable().optional(),
    customer_name: z.string().trim().nullable().optional(),
    driver_id: z.string().trim().nullable().optional(),
    driver_name: z.string().trim().nullable().optional(),
    vehicle_id: z.string().trim().nullable().optional(),
    vehicle_plate: z.string().trim().nullable().optional(),
    planned_start: z.string().trim().nullable().optional(),
    planned_end: z.string().trim().nullable().optional(),
    // Monthly set day chosen by the office (YYYY-MM-DD); absent = automatic.
    set_day: setDaySchema.nullable().optional(),
    rate_category: z.string().trim().nullable().optional(),
    vehicle_type: z.string().trim().nullable().optional(),
    operation_type: z.string().trim().nullable().optional(),
    billing_type: z.string().trim().nullable().optional(),
    billing_amount: z.coerce.number().nullable().optional(),
    // What MERCON paid its own driver for this specific trip -- unlike
    // quotations' driver_payout (a default allocated for the lane),
    // this is the real, per-trip figure straight from historical records.
    trip_charges: z.coerce.number().nullable().optional(),
    origin: z.string().trim().nullable().optional(),
    destination: z.string().trim().nullable().optional(),
    // 'Completed' is for backfilling historical trips that already happened
    // (e.g. a month's worth of trip logs) so they don't sit on the live ops
    // board looking like an active dispatch.
    status: z.enum(['Scheduled', 'Loading', 'InTransit', 'Delayed', 'Completed', 'Invoiced', 'Cancelled', 'Draft']).optional(),
    is_third_party: z.boolean().optional(),
    third_party_provider_id: z.preprocess((val) => (val === '' ? null : val), z.string().uuid().nullable().optional()),
    third_party_driver_name: z.string().trim().nullable().optional(),
    third_party_driver_phone: z.string().trim().nullable().optional(),
    third_party_vehicle_plate: thirdPartyPlateSchema,
    third_party_vehicle_type: z.string().trim().nullable().optional(),
    third_party_cost: z.coerce.number().nullable().optional(),
    rate_card_id: z.string().trim().nullable().optional(),
    quotation_id: z.string().trim().nullable().optional(),
    driver_charge: z.coerce.number().nullable().optional(),
    driver_payout: z.coerce.number().nullable().optional(),
    co_driver_id: z.string().trim().nullable().optional(),
    co_driver_payout: z.coerce.number().nullable().optional(),
    additional_charge: z.coerce.number().nullable().optional(),
    // Extra charges billed on top of billing_amount — same shape as POST /trips.
    charges: z.array(z.object({
      charge_type: z.string().trim().min(1),
      rate: z.coerce.number(),
      quantity: z.coerce.number().optional().default(1),
      amount: z.coerce.number(),
      driver_share: z.coerce.number().min(0).optional(),
    })).optional(),
    update_quotation_driver_payout: z.boolean().optional(),
    awb_number: z.string().trim().nullable().optional(),
    stops: z.array(z.object({
      stop_sequence: z.number().int().optional(),
      leg_index: z.number().int().optional(),
      stop_type: z.enum(['Pickup', 'Dropoff', 'Rest', 'Refuel']).optional(),
      location_name: z.string().trim().nullable().optional(),
      location_address: z.string().trim().nullable().optional(),
      location_id: z.preprocess((val) => (val === '' ? null : val), z.string().uuid().nullable().optional()),
      lat: z.coerce.number().nullable().optional(),
      lng: z.coerce.number().nullable().optional(),
      planned_arrival: z.string().nullable().optional(),
    })).optional(),
  }).refine((data) => Boolean(data.customer_id || data.customer_name), {
    message: 'Either customer_id or customer_name is required',
  }).refine((data) => {
    if (data.planned_start && data.planned_end) {
      const s = new Date(data.planned_start).getTime();
      const e = new Date(data.planned_end).getTime();
      if (!isNaN(s) && !isNaN(e)) {
        return e >= s;
      }
    }
    return true;
  }, {
    message: 'Drop-off date and time must be later than or equal to start date and time',
    path: ['planned_end'],
  })).min(1, 'At least one row is required').max(500, 'Import is limited to 500 rows at a time'),
});

/** Operator logging why a stop was reached late. Reason is required — the
 *  whole point is replacing "no explanation" with one, and `Other` plus a note
 *  already covers anything the list misses. */
export const logStopDelayBody = z.object({
  delay_reason: z.enum([
    'Traffic', 'VehicleBreakdown', 'CustomerNotReady', 'SlowLoadingUnloading',
    'Weather', 'Documentation', 'RouteBlocked', 'Other',
  ]),
  delay_note: z.string().trim().max(500).optional(),
});

export const confirmEvidenceTimeBody = z.object({
  document_id: z.string().uuid(),
  // Neither is required — an operator confirming the recorded time is
  // already correct submits with both omitted. Not strict ISO validation
  // since a <input type="datetime-local"> sends "YYYY-MM-DDTHH:mm" with no
  // offset; the controller parses with `new Date(...)`.
  actual_arrival: z.string().min(1).optional(),
  actual_departure: z.string().min(1).optional(),
});

/** Admin only: several trips' screenshots marked checked at once (TestFlight 6 Dec). */
export const dismissScreenshotsBulkBody = z.object({
  trip_ids: z.array(z.string().uuid()).min(1).max(500),
});

/** The whole trip's real stop times, copied by an operator off the customer
 *  app's screenshots in one go. A stop left out, or a time omitted, keeps
 *  what is recorded. */
export const confirmTripTimesBody = z.object({
  stops: z.array(z.object({
    stop_id: z.string().uuid(),
    /** null removes a wrong time (TestFlight 16 Dec: "How to remove this time"). */
    actual_arrival: z.string().datetime({ offset: true }).nullable().optional(),
    actual_departure: z.string().datetime({ offset: true }).nullable().optional(),
  })).max(100),
  /** Stops whose times still have a problem: their screenshots stay "to check". */
  keep_pending_stop_ids: z.array(z.string().uuid()).max(100).optional(),
});

/** Settings → Assistant (shape: AssistantConfig in @mercon/shared-types). */
export const assistantConfigBody = z.object({
  reports: z.object({
    extraCharges: z.object({
      enabled: z.boolean(),
      lookbackDays: z.union([z.literal(7), z.literal(14), z.literal(30)]),
      peekOnNewTrip: z.boolean(),
      restlessAfterDays: z.number().int().min(1).max(30),
    }),
  }),
  look: z.object({ cap: z.boolean(), flag: z.boolean(), headset: z.boolean() }),
});

/** "Any extra charges?" answer for a completed trip — sub-charges billed to the customer; [] = none. */
export const reviewTripChargesBody = z.object({
  charges: z.array(z.object({
    surchargeRuleId: z.string().uuid().nullish(),
    charge_type: z.string().trim().min(1, 'Charge type is required').max(120),
    unit: z.string().trim().max(40).nullish(),
    rate: z.number().positive().max(1_000_000),
    quantity: z.number().positive().max(10_000),
    /** The driver's part of this charge (rest stays with the company); 0 or left out = none. */
    driver_share: z.number().min(0).max(1_000_000).optional(),
  })).max(20),
});

/** Optional charge / payout raise offered after adding a stop to an existing trip. */
export const extraStopChargeBody = z.object({
  charge: z.object({
    surchargeRuleId: z.string().uuid().nullish(),
    charge_type: z.string().trim().min(1, 'Charge type is required').max(120),
    unit: z.string().trim().max(40).nullish(),
    rate: z.number().positive().max(1_000_000),
    quantity: z.number().positive().max(10_000),
  }).optional(),
  driver_payout_increase: z.number().positive().max(1_000_000).optional(),
}).refine((b) => b.charge || b.driver_payout_increase, { message: 'Send a charge or a driver payout increase' });

const licenseExpirySchema = z.coerce.date().refine((d) => !Number.isNaN(d.getTime()), { message: 'License expiry must be a date' });

/* ─── Drivers ────────────────────────────────────────────────────────────── */
export const createDriverBody = z.object({
  first_name: nonEmpty('First name'),
  last_name: nonEmpty('Last name'),
  phone_primary: saudiPhoneSchema,
  license_number: saudiLicenseSchema,
  // An expired licence is saved (TestFlight 19 Dec: "should be able to save, just
  // give a notification that it's expired"); the apps warn and list it as expired.
  license_expiry: licenseExpirySchema,
  assigned_vehicle_id: z.string().uuid().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  bata_per_day: z.union([z.number(), z.string(), z.null()]).optional().transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) { ctx.addIssue({ code: 'custom', message: 'Bata per day must be a positive amount' }); return z.NEVER; }
    return Math.round(n * 100) / 100;
  }),
});

// Partial update: every field optional, unknown keys stripped, and
// license_expiry coerced to a real Date (Prisma rejects bare date strings).
export const updateDriverBody = z.object({
  first_name: nonEmpty('First name').optional(),
  last_name: nonEmpty('Last name').optional(),
  phone_primary: saudiPhoneSchema.optional(),
  license_number: saudiLicenseSchema.optional(),
  license_expiry: licenseExpirySchema.optional(),
  status: z.enum(['Available', 'OnTrip', 'OffDuty', 'Inactive']).optional(),
  assigned_vehicle_id: z.string().uuid().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  bata_per_day: z.union([z.number(), z.string(), z.null()]).optional().transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) { ctx.addIssue({ code: 'custom', message: 'Bata per day must be a positive amount' }); return z.NEVER; }
    return Math.round(n * 100) / 100;
  }),
});

/* ─── Customers ──────────────────────────────────────────────────────────── */
export const createCustomerBody = z.object({
  name: nonEmpty('Customer name'),
  contact_phone: nonEmpty('Contact phone'),
  logo_url: z.string().nullable().optional(),
  primary_contact_person: z.string().trim().optional(),
  primary_contact_phone: z.string().trim().optional(),
  secondary_contact_person: z.string().trim().optional(),
  secondary_contact_phone: z.string().trim().optional(),
  payment_terms: z.string().trim().optional(),
  whatsapp_number: z.string().trim().optional(),
  whatsapp_group_link: z.string().trim().optional(),
  whatsapp_group_name: z.string().trim().optional(),
  vat_number: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().toUpperCase().regex(/^(\d{15}|\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])$/, 'VAT number is 15 digits (Saudi), or a 15-character GSTIN (India)').nullable().optional()),
  billing_address: z.string().trim().max(1000).nullable().optional(),
  attention: z.string().trim().max(200).nullable().optional(),
  cr_number: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().regex(/^\d{10}$/, 'CR number is 10 digits').nullable().optional()),
  building_number: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().regex(/^\d{4}$/, 'Building number is 4 digits').nullable().optional()),
  street_name: z.string().trim().max(127).nullable().optional(),
  district: z.string().trim().max(127).nullable().optional(),
  city: z.string().trim().max(127).nullable().optional(),
  postal_code: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().regex(/^\d{5}$/, 'Postal code is 5 digits').nullable().optional()),
  driver_workflow: z.enum(['NATIVE', 'EXTERNAL_APP']).optional(),
  tracking_enabled: z.boolean().optional(),
  tracking_auto_link: z.boolean().optional(),
  tracking_show_deadline: z.boolean().optional(),
  tracking_show_delay_reason: z.boolean().optional(),
  tracking_show_photos: z.boolean().optional(),
  /** Arrival times on the tracking pages; null = same as all companies. */
  tracking_show_eta: z.boolean().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateCustomerBody = z.object({
  name: nonEmpty('Customer name').optional(),
  contact_phone: nonEmpty('Contact phone').optional(),
  logo_url: z.string().nullable().optional(),
  primary_contact_person: z.string().trim().optional(),
  primary_contact_phone: z.string().trim().optional(),
  secondary_contact_person: z.string().trim().optional(),
  secondary_contact_phone: z.string().trim().optional(),
  payment_terms: z.string().trim().optional(),
  whatsapp_number: z.string().trim().optional(),
  whatsapp_group_link: z.string().trim().optional(),
  whatsapp_group_name: z.string().trim().optional(),
  vat_number: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().toUpperCase().regex(/^(\d{15}|\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])$/, 'VAT number is 15 digits (Saudi), or a 15-character GSTIN (India)').nullable().optional()),
  billing_address: z.string().trim().max(1000).nullable().optional(),
  attention: z.string().trim().max(200).nullable().optional(),
  cr_number: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().regex(/^\d{10}$/, 'CR number is 10 digits').nullable().optional()),
  building_number: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().regex(/^\d{4}$/, 'Building number is 4 digits').nullable().optional()),
  street_name: z.string().trim().max(127).nullable().optional(),
  district: z.string().trim().max(127).nullable().optional(),
  city: z.string().trim().max(127).nullable().optional(),
  postal_code: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().regex(/^\d{5}$/, 'Postal code is 5 digits').nullable().optional()),
  driver_workflow: z.enum(['NATIVE', 'EXTERNAL_APP']).optional(),
  tracking_enabled: z.boolean().optional(),
  tracking_auto_link: z.boolean().optional(),
  tracking_show_deadline: z.boolean().optional(),
  tracking_show_delay_reason: z.boolean().optional(),
  tracking_show_photos: z.boolean().optional(),
  /** Arrival times on the tracking pages; null = same as all companies. */
  tracking_show_eta: z.boolean().nullable().optional(),
  isActive: z.boolean().optional(),
});

/* ─── Vehicles ───────────────────────────────────────────────────────────── */
const vehicleModelName = z.string().trim().max(40, 'The model can be at most 40 letters').nullable().optional().transform((v) => (v === '' ? null : v));
const vehicleModelYear = z.coerce.number().int('Enter the year as 4 digits').min(1970, 'Enter the year as 4 digits, like 2019')
  .refine((y) => y <= new Date().getFullYear() + 1, 'The year can’t be later than next year').nullable().optional();
export const createVehicleBody = z.object({
  plate_number: strictSaudiPlateSchema,
  asset_type: z.enum(['Flatbed', 'Reefer', 'Box', 'Tanker']),
  model_name: vehicleModelName,
  model_year: vehicleModelYear,
  capacity_kg: z.coerce.number().int().positive('Capacity must be a whole number of kg').max(MAX_PAYLOAD_KG, MAX_PAYLOAD_MSG),
  trailer_number: saudiTrailerPlateSchema,
  trailer_type: z.enum(['Flatbed', 'Reefer', 'Box', 'Tanker']).optional().nullable(),
  trailer_capacity_kg: z.coerce.number().int().positive().optional().nullable(),
  icces_device_id: z.string().trim().optional().nullable(),
  has_tailgate: z.boolean().optional(),
  image_url: z.string().nullable().optional(),
});

export const updateVehicleBody = z.object({
  plate_number: strictSaudiPlateSchema.optional(),
  asset_type: z.enum(['Flatbed', 'Reefer', 'Box', 'Tanker']).optional(),
  model_name: vehicleModelName,
  model_year: vehicleModelYear,
  capacity_kg: z.coerce.number().int().positive().max(MAX_PAYLOAD_KG, MAX_PAYLOAD_MSG).optional(),
  current_odometer: z.coerce.number().min(0).optional(),
  trailer_number: saudiTrailerPlateSchema,
  trailer_type: z.enum(['Flatbed', 'Reefer', 'Box', 'Tanker']).optional().nullable(),
  trailer_capacity_kg: z.coerce.number().int().positive().optional().nullable(),
  icces_device_id: z.string().trim().optional().nullable(),
  has_tailgate: z.boolean().optional(),
  status: z.enum(['Available', 'OnTrip', 'Maintenance', 'Inactive']).optional(),
  image_url: z.string().nullable().optional(),
  // Ownership (Vehicle P&L depreciation) — null clears a value.
  purchase_price: z.coerce.number().min(0).nullable().optional(),
  purchase_date: dayString.nullable().optional(),
  useful_life_years: z.coerce.number().int().min(1).max(40).nullable().optional(),
  residual_value: z.coerce.number().min(0).nullable().optional(),
});

/* ─── Vehicle P&L cost inputs ────────────────────────────────────────────── */
export const vehicleFixedCostBody = z.object({
  category: nonEmpty('Category'),
  label: z.string().trim().max(120).nullable().optional(),
  amount: z.coerce.number().positive('Amount must be greater than 0'),
  frequency: z.enum(['Monthly', 'Yearly']).default('Monthly'),
  start_date: dayString,
  end_date: dayString.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
}).refine((b) => !b.end_date || b.end_date >= b.start_date, { message: 'End date is before the start date', path: ['end_date'] });

export const updateVehicleFixedCostBody = z.object({
  category: nonEmpty('Category').optional(),
  label: z.string().trim().max(120).nullable().optional(),
  amount: z.coerce.number().positive('Amount must be greater than 0').optional(),
  frequency: z.enum(['Monthly', 'Yearly']).optional(),
  start_date: dayString.optional(),
  end_date: dayString.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export const driverSalaryBody = z.object({
  base_salary: z.coerce.number().min(0),
  allowances: z.coerce.number().min(0).default(0),
  employer_costs: z.coerce.number().min(0).default(0),
  effective_from: dayString,
  effective_to: dayString.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
}).refine((b) => !b.effective_to || b.effective_to >= b.effective_from, { message: 'End date is before the start date', path: ['effective_to'] });

export const updateDriverSalaryBody = z.object({
  base_salary: z.coerce.number().min(0).optional(),
  allowances: z.coerce.number().min(0).optional(),
  employer_costs: z.coerce.number().min(0).optional(),
  effective_from: dayString.optional(),
  effective_to: dayString.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export const nestedIdParams = z.object({ id: z.string().uuid('Invalid id'), itemId: z.string().uuid('Invalid id') });

/* ─── Users (Admin-only web dashboard accounts) ─────────────────────────────
 * Only Admin/Operator are creatable here — Driver accounts are managed
 * through the Drivers module, never through User Management. See
 * CLAUDE.md "Roles" and "Who uses which app".
 */
// Superadmin is a flag (isSuperAdmin), never a role you can pick.
const webUserRole = z.enum(['Admin', 'Operator']);

export const createUserBody = z.object({
  name: nonEmpty('Name'),
  username: z.string().trim().optional(),
  phone: z.string().trim().min(1, 'Phone number is required'),
  email: z.preprocess((val) => (val === '' ? null : val), z.string().trim().email('Invalid email address').nullable().optional()),
  role: webUserRole,
  password: nonEmpty('Password'),
  status: z.enum(['Active', 'Inactive']).optional(),
});

export const updateUserBody = z.object({
  name: nonEmpty('Name').optional(),
  username: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.preprocess((val) => (val === '' ? null : val), z.string().trim().email('Invalid email address').nullable().optional()),
  role: webUserRole.optional(),
  status: z.enum(['Active', 'Inactive']).optional(),
  password: nonEmpty('Password').optional(),
  // Platform flag, not part of role — controller enforces that only an
  // existing superadmin can change this field (see userController.updateUser).
  isSuperAdmin: z.boolean().optional(),
});

export const setDriverPasswordBody = z.object({
  password: z.string().trim().min(4, 'Password must be at least 4 characters'),
});

/** Take a running trip back to an earlier step (services/tripStepBack.ts); -1 = before it started. */
export const tripStepBackBody = z.object({
  to_index: z.number().int().min(-1),
  photos: z.enum(['move', 'remove', 'keep']).default('move'),
});

/** Pair a driver with a truck (both set), take a driver off their truck (vehicle_id null), or empty a truck (driver_id null). */
export const truckAssignmentBody = z
  .object({
    driver_id: z.string().uuid().nullable(),
    vehicle_id: z.string().uuid().nullable(),
    /** Wait for this trip to end (both ids set). */
    after_trip_id: z.string().uuid().nullable().optional(),
  })
  .refine((b) => b.driver_id || b.vehicle_id, { message: 'Choose a driver or a truck' });


/* ─── Smart Report Builder ────────────────────────────────────────────────── */
export const reportQuerySpecBody = z.object({
  rootModule: z.string().trim().min(1, 'rootModule is required'),
  rows: z.array(z.string().trim()).default([]),
  columns: z.array(z.string().trim()).optional(),
  values: z.array(
    z.object({
      field: z.string().trim().min(1, 'value field is required'),
      agg: z.enum(['sum', 'avg', 'min', 'max', 'count']),
    })
  ).default([]),
  filters: z.array(
    z.object({
      field: z.string().trim().min(1, 'filter field is required'),
      op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'between']),
      value: z.unknown(),
    })
  ).optional(),
  dateRange: z.object({
    start: z.string().optional(),
    end: z.string().optional(),
    field: z.string().optional(),
  }).optional(),
  limit: z.number().positive().optional(),
});

export const createSavedReportBody = z.object({
  name: z.string().trim().min(1, 'Report name is required'),
  category: z.string().trim().default('Custom'),
  spec: z.record(z.string(), z.unknown()),
  visualization: z.string().trim().default('table'),
  isTemplate: z.boolean().optional().default(false),
});

export const createScheduledReportBody = z.object({
  savedReportId: z.string().uuid('Valid savedReportId required'),
  frequency: z.enum(['daily', 'weekly', 'monthly']),
  dayOfMonth: z.number().int().optional(),
  time: z.string().trim().default('08:00'),
  recipients: z.array(z.string().trim()).default([]),
  delivery: z.array(z.string().trim()).default(['email']),
  isActive: z.boolean().optional().default(true),
});

export const updateScheduledReportBody = createScheduledReportBody.partial();

export const updateErrorEventBody = z.object({
  status: z.enum(['New', 'Acknowledged', 'Resolved']),
  notes: z.string().trim().max(2000).optional(),
});

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

const feedbackError = z.object({
  at: z.string().datetime(),
  route: z.string().max(300),
  message: z.string().max(500),
  request: z.string().max(300).optional(),
  status: z.number().int().optional(),
  ref: z.string().max(100).optional(),
});

/** Multipart fields of POST /feedback; the screenshots come as files. */
export const createFeedbackBody = z.object({
  message: z.string().trim().min(1).max(4000),
  page_path: optionalText(500),
  page_title: optionalText(200),
  browser: optionalText(300),
  screen_size: optionalText(40),
  // JSON text. Extra help only, so anything unreadable is dropped and the feedback still goes through.
  errors: z.preprocess((v) => { try { return JSON.parse(String(v)); } catch { return undefined; } }, z.array(feedbackError).max(10).optional()).catch(undefined),
});

export const feedbackStatus = z.enum(['Open', 'Acknowledged', 'Fixed']);

export const feedbackListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
  status: feedbackStatus.optional(),
});

/** A reply, a status step, or both. Open/Acknowledged/Fixed are Linaul's; Confirmed/Reopened the sender's. */
export const feedbackMessageBody = z.object({
  message: z.string().trim().max(4000).default(''),
  event: z.enum(['Open', 'Acknowledged', 'Fixed', 'Confirmed', 'Reopened']).optional(),
});

const learningFields = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000),
  app: z.enum(LEARNING_APPS),
  pages: z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(40),
  steps: z.array(z.object({ at: z.number().int().min(0).max(86400), title: z.string().trim().min(1).max(200), part: z.string().trim().min(1).max(100).optional() })).max(60),
  language: z.enum(LEARNING_LANGUAGES),
  translation_of: z.string().uuid().nullable(),
});

/** A multipart field holding JSON. */
const jsonField = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return v; } }, schema);

/** Multipart fields of POST /learning; the video comes as a file. */
export const createLearningVideoBody = z.object({
  title: learningFields.shape.title,
  description: learningFields.shape.description.default(''),
  app: learningFields.shape.app.default('web'),
  pages: jsonField(learningFields.shape.pages.default([])),
  steps: jsonField(learningFields.shape.steps.default([])),
  language: learningFields.shape.language.default('en'),
  translation_of: learningFields.shape.translation_of.optional(),
});

export const updateLearningVideoBody = learningFields.partial();
export const watchLearningVideoBody = z.object({ watched: z.boolean() });

export const clientErrorBody = z.object({
  message: z.string().trim().min(1).max(2000),
  stack: z.string().trim().max(8000).optional(),
  route: z.string().trim().min(1).max(500),
});

const locationInputSchema = z.union([
  z.string().trim(),
  z.object({
    name: z.string().trim().optional(),
    location_name: z.string().trim().optional(),
    address: z.string().trim().optional(),
    location_address: z.string().trim().optional(),
    location_id: z.string().trim().nullable().optional(),
    locationId: z.string().trim().nullable().optional(),
    lat: z.coerce.number().optional().nullable(),
    lng: z.coerce.number().optional().nullable(),
    coordinate_precision: z.string().optional().nullable(),
    update_canonical_location: z.boolean().optional().nullable(),
  }),
]);

export const updateTripStopsRouteBody = z.object({
  origin: locationInputSchema.optional(),
  destination: locationInputSchema.optional(),
  intermediates: z.array(locationInputSchema).optional(),
  isRound: z.boolean().optional(),
  returnOrigin: locationInputSchema.optional(),
  returnDestination: locationInputSchema.optional(),
  returnIntermediates: z.array(locationInputSchema).optional(),
  stops: z.array(z.object({
    stop_sequence: z.number().int().optional(),
    leg_index: z.number().int().optional(),
    stop_type: z.string().optional(),
    name: z.string().trim().optional(),
    location_name: z.string().trim().optional(),
    address: z.string().trim().optional(),
    location_address: z.string().trim().optional(),
    location_id: z.string().trim().nullable().optional(),
    locationId: z.string().trim().nullable().optional(),
    lat: z.coerce.number().optional().nullable(),
    lng: z.coerce.number().optional().nullable(),
    coordinate_precision: z.string().optional().nullable(),
    update_canonical_location: z.boolean().optional().nullable(),
    planned_arrival: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
  })).optional(),
  planned_start: z.string().optional().nullable(),
  planned_end: z.string().optional().nullable(),
  /** The trip's kind, when the edit changes it: a local duty edited into Riyadh → Makkah becomes SINGLE_TRIP / ROUND_TRIP. */
  rate_category: z.enum(['SINGLE_TRIP', 'ROUND_TRIP', '10_HRS', '12_HRS']).optional(),
});


/** Office: turn a trip log entry into a stop, or add it to one (controllers/tripLogController). */
export const logEntryToStopBody = z.object({
  action: z.enum(['new', 'attach']),
  stop_id: z.string().uuid().optional(),
  stop_type: z.enum(['Pickup', 'Dropoff']).optional(),
  name: z.string().max(120).optional(),
  // Times read off the screenshots, saved when the operator taps Confirm.
  arrive_at: z.string().datetime({ offset: true }).optional(),
  depart_at: z.string().datetime({ offset: true }).optional(),
  /** A Load whose screenshot also shows the offload: an Offload stop right after it, at this time. */
  offload_at: z.string().datetime({ offset: true }).optional(),
  /** The read was not sure: the times are saved but still shown as "to confirm". */
  needs_check: z.boolean().optional(),
  /**
   * A new stop goes right after this one. It was dropped here before (zod strips unknown keys),
   * so the stop was placed by time and landed last (Lazin #9579, #9778: "load and offload order wrong").
   */
  after_stop_id: z.string().uuid().optional(),
}).refine((b) => b.action !== 'attach' || !!b.stop_id, { message: 'stop_id is needed to add to a stop', path: ['stop_id'] });

/** PUT /settings/advance-accounts: a field left out is kept, null clears it. */
export const advanceAccountsBody = z.object({
  defaultCustomerAdvanceAccountId: z.string().uuid().nullable().optional(),
  defaultProviderAdvanceAccountId: z.string().uuid().nullable().optional(),
  defaultEmployeeAdvanceAccountId: z.string().uuid().nullable().optional(),
});
