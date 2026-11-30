/**
 * Service catalogue custom fields — what a service type asks on an order line, and checking the
 * answers. Kept free of the database so it can be tested on its own.
 */
import { z } from 'zod';

export const FIELD_TYPES = ['text', 'number', 'select', 'yesno', 'date'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const fieldDefSchema = z.object({
  /** Stable id of the field; made from the label when missing. */
  key: z.string().trim().max(60).optional(),
  label: z.string().trim().min(1, 'Every field needs a name').max(80),
  type: z.enum(FIELD_TYPES),
  /** Choices of a dropdown. */
  options: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  /** Shown after a number: kg, m³, pallets… */
  unit: z.string().trim().max(20).optional().nullable(),
  required: z.boolean().default(false),
  /** A short help line shown under the question on the order form. */
  hint: z.string().trim().max(120).optional().nullable(),
  /** false = internal: kept on the order, left off the customer's invoice. */
  on_invoice: z.boolean().default(true),
});
export type FieldDef = z.infer<typeof fieldDefSchema> & { key: string };

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';

/**
 * Cleans a type's field list: every field gets a unique key (kept when given, else from the label),
 * a dropdown needs choices, and choices / units only stay where they mean something.
 * Throws with a readable message on a dropdown without choices.
 */
export function normalizeFields(defs: z.input<typeof fieldDefSchema>[]): FieldDef[] {
  const used = new Set<string>();
  return defs.map((d) => {
    let key = d.key ? slug(d.key) : slug(d.label);
    const base = key;
    for (let i = 2; used.has(key); i++) key = `${base}_${i}`;
    used.add(key);
    const options = d.type === 'select' ? [...new Set((d.options ?? []).map((o) => o.trim()).filter(Boolean))] : undefined;
    if (d.type === 'select' && !options?.length) throw new Error(`"${d.label}" is a dropdown: give it at least one choice.`);
    return {
      key,
      label: d.label.trim(),
      type: d.type,
      ...(options ? { options } : {}),
      ...(d.type === 'number' && d.unit ? { unit: d.unit.trim() } : {}),
      required: !!d.required,
      ...(d.hint?.trim() ? { hint: d.hint.trim() } : {}),
      on_invoice: d.on_invoice !== false,
    };
  });
}

/** One answered field as stored on the order line. */
export interface SpecValue {
  key: string;
  label: string;
  type: FieldType;
  unit?: string;
  value: string | number | boolean | null;
  /** false = internal answer, not printed on the invoice. Missing (older orders) = printed. */
  on_invoice?: boolean;
}

const empty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Checks answers against a type's fields and returns what to store (a snapshot with the labels as
 * asked) plus any problems ("Weight must be a number"). Answers to fields the type doesn't have are
 * dropped.
 */
export function checkSpecs(fields: FieldDef[], values: Record<string, unknown> | null | undefined): { specs: SpecValue[]; problems: string[] } {
  const v = values ?? {};
  const specs: SpecValue[] = [];
  const problems: string[] = [];
  for (const f of fields) {
    const raw = v[f.key];
    if (empty(raw)) {
      if (f.required && f.type !== 'yesno') problems.push(`${f.label} is required`);
      specs.push({ key: f.key, label: f.label, type: f.type, ...(f.unit ? { unit: f.unit } : {}), value: f.type === 'yesno' ? false : null, ...(f.on_invoice === false ? { on_invoice: false } : {}) });
      continue;
    }
    let value: SpecValue['value'] = null;
    switch (f.type) {
      case 'number': {
        const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
        if (!Number.isFinite(n)) problems.push(`${f.label} must be a number`);
        else value = n;
        break;
      }
      case 'select': {
        const s = String(raw).trim();
        if (!f.options?.includes(s)) problems.push(`${f.label}: pick one of ${f.options?.join(', ')}`);
        else value = s;
        break;
      }
      case 'yesno':
        value = raw === true || raw === 'true' || raw === 'yes' || raw === 1;
        break;
      case 'date': {
        const s = String(raw).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) problems.push(`${f.label} must be a date`);
        else value = s;
        break;
      }
      default: {
        const s = String(raw).trim();
        if (s.length > 500) problems.push(`${f.label} is too long`);
        else value = s;
      }
    }
    specs.push({ key: f.key, label: f.label, type: f.type, ...(f.unit ? { unit: f.unit } : {}), value, ...(f.on_invoice === false ? { on_invoice: false } : {}) });
  }
  return { specs, problems };
}

/**
 * "Weight: 1,200 kg · Fragile: Yes" — answered fields only. `forInvoice` leaves out the questions
 * marked internal.
 */
export function specsText(specs: SpecValue[] | null | undefined, opts: { forInvoice?: boolean } = {}): string {
  return (specs ?? [])
    .filter((s) => !(opts.forInvoice && s.on_invoice === false))
    .filter((s) => s.value !== null && s.value !== '' && !(s.type === 'yesno' && s.value === false))
    .map((s) => `${s.label}: ${s.type === 'yesno' ? 'Yes' : s.type === 'number' ? `${Number(s.value).toLocaleString('en-US')}${s.unit ? ` ${s.unit}` : ''}` : s.value}`)
    .join(' · ');
}

/**
 * A starting catalogue (MMT's proposal) the company can add with one click and then change.
 * Only made on request, and only when the catalogue is empty — never seeded.
 */
export const STARTER_CATALOGUE: {
  name: string; kind: 'Transport' | 'Equipment' | 'Manpower'; description: string;
  types: { name: string; rate_unit?: 'Hour' | 'Day' | 'Job'; fields: z.input<typeof fieldDefSchema>[] }[];
}[] = [
  {
    name: 'Transport', kind: 'Transport', description: 'Moving goods from one place to another',
    types: [
      { name: 'Closed body', fields: [{ label: 'Weight', type: 'number', unit: 'kg', required: false }, { label: 'Pallets', type: 'number', required: false }] },
      { name: 'Frozen / reefer', fields: [{ label: 'Temperature', type: 'number', unit: '°C', required: true }, { label: 'Weight', type: 'number', unit: 'kg', required: false }] },
      { name: 'Flatbed', fields: [{ label: 'Cargo', type: 'text', required: false }, { label: 'Over-width', type: 'yesno', required: false }] },
    ],
  },
  {
    name: 'Crane', kind: 'Equipment', description: 'Mobile cranes with operator',
    types: [
      { name: 'Crane 25 TON', rate_unit: 'Hour', fields: [{ label: 'Lift weight', type: 'number', unit: 'ton', required: false }, { label: 'Boom length', type: 'number', unit: 'm', required: false }] },
      { name: 'Crane 50 TON', rate_unit: 'Hour', fields: [{ label: 'Lift weight', type: 'number', unit: 'ton', required: false }, { label: 'Boom length', type: 'number', unit: 'm', required: false }] },
    ],
  },
  {
    name: 'Forklift', kind: 'Equipment', description: 'Forklifts with operator',
    types: [
      { name: 'Forklift 3 TON', rate_unit: 'Hour', fields: [] },
      { name: 'Forklift 5 TON', rate_unit: 'Hour', fields: [] },
    ],
  },
  {
    name: 'Manpower', kind: 'Manpower', description: 'Labour and workforce',
    types: [
      { name: 'Labourer', rate_unit: 'Day', fields: [{ label: 'Shift', type: 'select', options: ['Day', 'Night'], required: true }] },
      { name: 'Supervisor', rate_unit: 'Day', fields: [{ label: 'Language', type: 'select', options: ['Arabic', 'English', 'Urdu', 'Hindi'], required: false }] },
    ],
  },
  {
    name: 'Packaging', kind: 'Manpower', description: 'Packing, crating, palletizing and wrapping',
    types: [
      { name: 'Standard packing', rate_unit: 'Job', fields: [
        { label: 'Package type', type: 'select', options: ['Box', 'Bag', 'Pallet'], required: true },
        { label: 'Material', type: 'select', options: ['Carton', 'Wood', 'Plastic'], required: true },
        { label: 'Package size', type: 'select', options: ['S', 'M', 'L', 'XL', 'Custom'], required: true },
        { label: 'Quantity', type: 'number', required: true },
        { label: 'Weight', type: 'number', unit: 'kg', required: false },
        { label: 'Fragile', type: 'yesno', required: false },
      ] },
      { name: 'Wooden crating', rate_unit: 'Job', fields: [{ label: 'Crates', type: 'number', required: true }, { label: 'Fragile', type: 'yesno', required: false }] },
      { name: 'Palletizing', rate_unit: 'Job', fields: [{ label: 'Pallets', type: 'number', required: true }] },
      { name: 'Shrink wrapping', rate_unit: 'Job', fields: [{ label: 'Pallets', type: 'number', required: true }] },
    ],
  },
  {
    name: 'Loading / unloading', kind: 'Manpower', description: 'Loading and unloading crews',
    types: [
      { name: 'Loading crew', rate_unit: 'Hour', fields: [{ label: 'Containers', type: 'number', required: false }] },
    ],
  },
];
