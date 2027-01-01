/** Brand form and live preview, used by New company and a company's Branding tab. */
import { useRef, useState } from 'react';
import { ImagePlus, Trash2, Truck, Users, LayoutDashboard } from 'lucide-react';
import { Button, CompanyLogo, Field, cn, inputCls } from './ui';

export interface BrandDraft { appName: string; legalName: string; color: string; logo: string | null; vat: string; cr: string }

/** Empty, or the right number of digits. */
export const numbersOk = (b: BrandDraft) => /^(\d{15})?$/.test(b.vat.trim()) && /^(\d{10})?$/.test(b.cr.trim());

const SWATCHES = ['#FD4D03', '#FA634E', '#E11D48', '#7C3AED', '#2A62C9', '#0E7490', '#1E8E4E', '#B26A00', '#24211F'];
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Reads an image and shrinks it to at most 320 px on its longest side (PNG keeps transparency). */
async function shrink(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = bad; r.readAsDataURL(file); });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const scale = Math.min(1, 320 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}

export function BrandForm({ value, onChange, disabled }: { value: BrandDraft; onChange: (v: BrandDraft) => void; disabled?: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    setLogoError(null);
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)) { setLogoError('Use a PNG, JPG, WebP or SVG image.'); return; }
    try {
      const data = await shrink(f);
      if (data.length > 400_000) { setLogoError('That logo is still too big after shrinking: use a simpler image (under 300 KB).'); return; }
      onChange({ ...value, logo: data });
    } catch { setLogoError('Could not read that image.'); }
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name shown in the apps" hint="Top of the dashboard, sign-in page, emails.">
          <input id="brand-app-name" className={inputCls} value={value.appName} maxLength={80} disabled={disabled} onChange={(e) => onChange({ ...value, appName: e.target.value })} placeholder="e.g. MMT Operations" />
        </Field>
        <Field label="Legal company name" hint="On invoices and documents.">
          <input id="brand-legal-name" className={inputCls} value={value.legalName} maxLength={160} disabled={disabled} onChange={(e) => onChange({ ...value, legalName: e.target.value })} placeholder="e.g. Maal Amal Mudun Co." />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="VAT number" hint="15 digits. Printed on invoices: they can’t be issued with VAT without it." error={/^(\d{15})?$/.test(value.vat.trim()) ? null : 'The VAT number has 15 digits'}>
          <input id="brand-vat" className={cn(inputCls, 'font-mono')} value={value.vat} inputMode="numeric" maxLength={15} disabled={disabled} onChange={(e) => onChange({ ...value, vat: e.target.value })} placeholder="3XXXXXXXXXXXXX3" />
        </Field>
        <Field label="CR number" hint="Commercial registration, 10 digits." error={/^(\d{10})?$/.test(value.cr.trim()) ? null : 'The CR number has 10 digits'}>
          <input id="brand-cr" className={cn(inputCls, 'font-mono')} value={value.cr} inputMode="numeric" maxLength={10} disabled={disabled} onChange={(e) => onChange({ ...value, cr: e.target.value })} />
        </Field>
      </div>
      <Field label="Brand colour" error={value.color && !HEX.test(value.color) ? 'Colour like #FD4D03' : null}>
        <div className="flex flex-wrap items-center gap-2">
          <input type="color" aria-label="Pick a colour" value={HEX.test(value.color) ? value.color : '#FD4D03'} disabled={disabled} onChange={(e) => onChange({ ...value, color: e.target.value.toUpperCase() })} className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-surface p-1" />
          <input id="brand-color" className={cn(inputCls.replace('w-full', ''), 'w-28 font-mono uppercase')} value={value.color} maxLength={7} disabled={disabled} onChange={(e) => onChange({ ...value, color: e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}` })} />
          <div className="flex flex-wrap gap-1.5">
            {SWATCHES.map((s) => (
              <button key={s} type="button" disabled={disabled} aria-label={`Use ${s}`} onClick={() => onChange({ ...value, color: s })}
                className={cn('h-7 w-7 rounded-full border-2', value.color.toUpperCase() === s ? 'border-ink' : 'border-white shadow-[0_0_0_1px_var(--color-line)]')} style={{ background: s }} />
            ))}
          </div>
        </div>
      </Field>
      <Field label="Logo" hint="PNG with a clear background works best. Shrunk to 320 px." error={logoError}>
        <div className="flex flex-wrap items-center gap-3">
          <CompanyLogo name={value.appName || 'Company'} src={value.logo} color={value.color} size={56} />
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          <Button type="button" kind="outline" size="sm" disabled={disabled} onClick={() => file.current?.click()}><ImagePlus className="h-4 w-4" /> {value.logo ? 'Replace logo' : 'Upload logo'}</Button>
          {value.logo && <Button type="button" kind="ghost" size="sm" disabled={disabled} onClick={() => onChange({ ...value, logo: null })}><Trash2 className="h-4 w-4" /> Remove</Button>}
        </div>
      </Field>
    </div>
  );
}

/** How the company's dashboard and sign-in page will look with this brand. */
export function BrandPreview({ value }: { value: BrandDraft }) {
  const color = HEX.test(value.color) ? value.color : '#FD4D03';
  const name = value.appName.trim() || 'Company name';
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Preview</p>
      <div className="overflow-hidden rounded-xl border border-line bg-[#F8FAFC]">
        <div className="flex">
          <div className="flex w-14 flex-col items-center gap-3 bg-[#2B2A2C] py-3">
            <CompanyLogo name={name} src={value.logo} color={color} size={30} />
            {[LayoutDashboard, Truck, Users].map((I, i) => (
              <span key={i} className="grid h-8 w-8 place-items-center rounded-lg" style={i === 1 ? { background: color } : undefined}><I className="h-4 w-4 text-white/80" /></span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between border-b border-line bg-white px-3 py-2">
              <span className="truncate text-[13px] font-extrabold">{name}</span>
              <span className="rounded-md px-2 py-1 text-[11px] font-bold text-white" style={{ background: color }}>New trip</span>
            </div>
            <div className="flex flex-col gap-2 p-3">
              <div className="h-2.5 w-1/2 rounded bg-black/10" />
              <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-10 rounded-lg border border-line bg-white" />)}</div>
              <div className="h-2.5 w-3/4 rounded bg-black/10" />
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-white p-4">
        <CompanyLogo name={name} src={value.logo} color={color} size={44} />
        <p className="text-sm font-extrabold">{name}</p>
        <div className="h-7 w-full max-w-[200px] rounded-md border border-line" />
        <div className="h-7 w-full max-w-[200px] rounded-md border border-line" />
        <div className="w-full max-w-[200px] rounded-md py-1.5 text-center text-[12px] font-bold text-white" style={{ background: color }}>Sign in</div>
        {value.legalName.trim() && <p className="text-[11px] text-muted">{value.legalName}</p>}
      </div>
    </div>
  );
}
