import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, CheckCircle2, Clock, Loader2, MapPin, MapPinOff, Navigation, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { partnerService, type PartnerStop, type PartnerTrip } from '@/services/partnerService';
import { Centered } from './trackingParts';
import { companyShort, type Company } from '@/lib/company';
import { useCompany } from '@/hooks/useBranding';
import CompanyLogo from '@/components/ui/CompanyLogo';

/**
 * The third-party driver's page (/p/:token) — sent by the MERCON office on
 * WhatsApp for one trip (Lazin, 13 Nov #9380, #9504). No app, no login.
 *
 * One job: at each stop, tap Arrived and then Loaded / Offloaded & leaving, each
 * with a photo. The office and the customer see it like a company driver's
 * update. While the page is open it also sends the phone's position once a
 * minute (a web page can't track in the background — the page says so).
 * English / اردو / العربية, big buttons, built for a cheap Android phone.
 */

type Lang = 'en' | 'ur' | 'ar';
const LANGS: { id: Lang; label: string }[] = [{ id: 'en', label: 'English' }, { id: 'ur', label: 'اردو' }, { id: 'ar', label: 'العربية' }];

const TEXT = {
  en: {
    trip: 'Trip', loading: 'Loading', offloading: 'Offloading', stop: 'Stop', next: 'Next', done: 'Done',
    arrived: 'Arrived', leftLoad: 'Loaded & leaving', leftDrop: 'Offloaded & leaving', leftStop: 'Leaving',
    arrivedAt: 'Arrived', leftAt: 'Left', planned: 'Planned', photo: 'photo', photos: 'photos',
    takePhoto: 'Take a photo', noPhoto: 'Send without photo', cancel: 'Cancel', sending: 'Sending…',
    sent: 'Sent to the MERCON office', failed: 'Not sent — check the internet and try again',
    map: 'Map', allDone: 'All stops done. Thank you!', allDoneSub: 'The MERCON office will close the trip.',
    howTo: 'At every stop: tap Arrived, then tap Leaving when you go. Add a photo each time.',
    gpsOn: 'Sharing your location while this page is open', gpsOff: 'Location is off — allow it so the office can see the truck',
    gpsAsk: 'Share location',
    gone: { not_found: 'This link is not valid.', expired: 'This link has expired. Ask the MERCON office for a new one.', closed: 'This trip is finished. Thank you!' },
  },
  ur: {
    trip: 'ٹرپ', loading: 'لوڈنگ', offloading: 'آف لوڈنگ', stop: 'اسٹاپ', next: 'اگلا', done: 'مکمل',
    arrived: 'پہنچ گیا', leftLoad: 'لوڈ ہو گیا — روانہ', leftDrop: 'آف لوڈ ہو گیا — روانہ', leftStop: 'روانہ',
    arrivedAt: 'پہنچا', leftAt: 'روانہ', planned: 'متوقع', photo: 'تصویر', photos: 'تصاویر',
    takePhoto: 'تصویر لیں', noPhoto: 'تصویر کے بغیر بھیجیں', cancel: 'منسوخ', sending: 'بھیجا جا رہا ہے…',
    sent: 'MERCON دفتر کو بھیج دیا گیا', failed: 'نہیں بھیجا گیا — انٹرنیٹ چیک کر کے دوبارہ کوشش کریں',
    map: 'نقشہ', allDone: 'تمام اسٹاپ مکمل۔ شکریہ!', allDoneSub: 'MERCON دفتر ٹرپ بند کر دے گا۔',
    howTo: 'ہر اسٹاپ پر: پہنچ کر "پہنچ گیا" دبائیں، جاتے وقت "روانہ" دبائیں۔ ہر بار تصویر لگائیں۔',
    gpsOn: 'یہ صفحہ کھلا رہنے تک آپ کی لوکیشن شیئر ہو رہی ہے', gpsOff: 'لوکیشن بند ہے — اجازت دیں تاکہ دفتر ٹرک دیکھ سکے',
    gpsAsk: 'لوکیشن شیئر کریں',
    gone: { not_found: 'یہ لنک درست نہیں۔', expired: 'یہ لنک ختم ہو گیا۔ MERCON دفتر سے نیا لنک لیں۔', closed: 'یہ ٹرپ مکمل ہو گیا۔ شکریہ!' },
  },
  ar: {
    trip: 'رحلة', loading: 'تحميل', offloading: 'تنزيل', stop: 'محطة', next: 'التالي', done: 'تم',
    arrived: 'وصلت', leftLoad: 'تم التحميل — مغادرة', leftDrop: 'تم التنزيل — مغادرة', leftStop: 'مغادرة',
    arrivedAt: 'الوصول', leftAt: 'المغادرة', planned: 'المخطط', photo: 'صورة', photos: 'صور',
    takePhoto: 'التقط صورة', noPhoto: 'إرسال بدون صورة', cancel: 'إلغاء', sending: 'جارٍ الإرسال…',
    sent: 'تم الإرسال إلى مكتب ميركون', failed: 'لم يتم الإرسال — تحقق من الإنترنت وحاول مرة أخرى',
    map: 'الخريطة', allDone: 'تمت جميع المحطات. شكرًا لك!', allDoneSub: 'سيقوم مكتب ميركون بإغلاق الرحلة.',
    howTo: 'في كل محطة: اضغط "وصلت" ثم "مغادرة" عند الذهاب. أضف صورة في كل مرة.',
    gpsOn: 'تتم مشاركة موقعك طالما هذه الصفحة مفتوحة', gpsOff: 'الموقع مغلق — اسمح به ليرى المكتب الشاحنة',
    gpsAsk: 'مشاركة الموقع',
    gone: { not_found: 'هذا الرابط غير صالح.', expired: 'انتهت صلاحية هذا الرابط. اطلب رابطًا جديدًا من مكتب ميركون.', closed: 'انتهت هذه الرحلة. شكرًا لك!' },
  },
} as const;

type Text = (typeof TEXT)[Lang];

/** The same texts with this company's name where Mercon's is. */
function textFor(lang: Lang, company: Company): Text {
  if (company.mercon) return TEXT[lang];
  return JSON.parse(JSON.stringify(TEXT[lang]).replace(/MERCON|ميركون/g, () => JSON.stringify(companyShort(company)).slice(1, -1)));
}

const LANG_KEY = 'mercon.partner.lang';
function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'ur' || saved === 'ar') return saved;
  } catch { /* private mode */ }
  const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'en';
  return nav.startsWith('ar') ? 'ar' : nav.startsWith('ur') ? 'ur' : 'en';
}

const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : null;

const GPS_EVERY_MS = 60_000;

type Pending = { stop: PartnerStop; step: 'arrived' | 'left' };

export default function PartnerPage() {
  const { token = '' } = useParams();
  const qc = useQueryClient();
  const [lang, setLang] = useState<Lang>(initialLang);
  const company = useCompany();
  const t = useMemo(() => textFor(lang, company), [lang, company]);
  const counted = useRef(false);
  const { data, error, isLoading } = useQuery({
    queryKey: ['partner-trip', token],
    queryFn: () => {
      const open = !counted.current;
      counted.current = true;
      return partnerService.get(token, open);
    },
    retry: (n, err: any) => n < 2 && !err?.response?.status,
    refetchInterval: 120_000,
  });

  const chooseLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode */ }
  };

  const gps = usePositionSharing(token, !!data && ['Loading', 'InTransit', 'Delayed', 'Scheduled', 'Draft'].includes(data.status));
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<{ stopId: string; progress: number } | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const send = useCallback(async (p: Pending, file: File | null) => {
    setPending(null);
    setBusy({ stopId: p.stop.id, progress: 0 });
    try {
      const pos = gps.last;
      const out = await partnerService.step(
        token,
        { stop_id: p.stop.id, step: p.step, file, ...(pos ? { lat: pos.lat, lng: pos.lng } : {}) },
        (f) => setBusy({ stopId: p.stop.id, progress: f }),
      );
      if (out.trip) qc.setQueryData(['partner-trip', token], out.trip);
      setToast({ ok: true, text: t.sent });
    } catch {
      setToast({ ok: false, text: t.failed });
    } finally {
      setBusy(null);
    }
  }, [token, gps.last, qc, t]);

  const dir = lang === 'en' ? 'ltr' : 'rtl';
  useEffect(() => {
    document.title = data?.ref_id ? `${companyShort(company)} · ${data.ref_id}` : companyShort(company);
  }, [data?.ref_id, company]);

  if (isLoading) {
    return <Centered><Loader2 className="size-6 animate-spin text-slate-400" /></Centered>;
  }
  if (error || !data) {
    const code = String((error as any)?.response?.data?.error?.code ?? 'NOT_FOUND').toLowerCase() as keyof Text['gone'];
    return (
      <Centered>
        <Truck className="size-10 text-slate-300" />
        <p dir={dir} className="max-w-xs text-center text-base font-semibold text-slate-700">{t.gone[code] ?? t.gone.not_found}</p>
        <LangRow lang={lang} onPick={chooseLang} />
      </Centered>
    );
  }

  const allDone = data.stops.length > 0 && data.stops.every((s) => s.left_at);

  return (
    <div dir={dir} className="min-h-[100dvh] bg-slate-50 pb-10">
      <header className="bg-[#2E2C2D] px-4 pb-5 pt-4 text-white">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          {company.mercon
            ? <img src="/mercon-logo.webp" alt="MERCON" className="h-5 w-auto brightness-0 invert" />
            : <CompanyLogo mercon="" light className="h-8 w-auto max-w-[140px]" />}
          <LangRow lang={lang} onPick={chooseLang} dark />
        </div>
        <div className="mx-auto mt-4 max-w-lg">
          <p className="text-xs uppercase tracking-wide text-white/60">{t.trip}</p>
          <p className="text-2xl font-extrabold" dir="ltr">{data.ref_id ?? '—'}</p>
          <p className="mt-1 text-sm text-white/80">
            {[data.customer, data.plate, data.driver_name].filter(Boolean).join(' · ')}
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4">
        <GpsBar t={t} gps={gps} />
        {allDone ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <CheckCircle2 className="mx-auto size-8 text-emerald-600" />
            <p className="mt-2 text-base font-bold text-emerald-800">{t.allDone}</p>
            <p className="text-sm text-emerald-700">{t.allDoneSub}</p>
          </div>
        ) : (
          <p className="rounded-xl bg-white px-3 py-2.5 text-sm text-slate-600 ring-1 ring-black/5">{t.howTo}</p>
        )}

        <ol className="space-y-3">
          {data.stops.map((s, i) => (
            <StopCard
              key={s.id}
              n={i + 1}
              stop={s}
              t={t}
              isNext={s.id === data.next_stop_id}
              busy={busy?.stopId === s.id ? busy.progress : null}
              disabled={!!busy}
              onStep={(step) => setPending({ stop: s, step })}
            />
          ))}
        </ol>
      </main>

      {pending ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-3" onClick={() => setPending(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm text-slate-500">{pending.stop.name}</p>
            <p className="text-lg font-bold text-slate-900">{stepLabel(t, pending.stop, pending.step)}</p>
            <button
              type="button"
              className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#FA634E] text-base font-bold text-white active:opacity-90"
              onClick={() => fileRef.current?.click()}
            >
              <Camera className="size-5" /> {t.takePhoto}
            </button>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" className="h-11 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700" onClick={() => send(pending, null)}>{t.noPhoto}</button>
              <button type="button" className="h-11 rounded-xl text-sm font-semibold text-slate-500" onClick={() => setPending(null)}>{t.cancel}</button>
            </div>
          </div>
        </div>
      ) : null}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = '';
          if (file && pending) void send(pending, file);
        }}
      />

      {toast ? (
        <div className={cn('fixed inset-x-3 bottom-4 z-50 mx-auto max-w-lg rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg', toast.ok ? 'bg-emerald-600' : 'bg-red-600')}>
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}

function stepLabel(t: Text, s: PartnerStop, step: 'arrived' | 'left') {
  if (step === 'arrived') return t.arrived;
  return s.type === 'Pickup' ? t.leftLoad : s.type === 'Dropoff' ? t.leftDrop : t.leftStop;
}

function LangRow({ lang, onPick, dark }: { lang: Lang; onPick: (l: Lang) => void; dark?: boolean }) {
  return (
    <div className={cn('flex gap-1 rounded-xl p-1', dark ? 'bg-white/10' : 'bg-white ring-1 ring-black/5')}>
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          onClick={() => onPick(l.id)}
          className={cn(
            'rounded-lg px-2.5 py-1 text-xs font-semibold',
            l.id === lang ? (dark ? 'bg-white text-slate-900' : 'bg-slate-900 text-white') : dark ? 'text-white/80' : 'text-slate-600',
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

function GpsBar({ t, gps }: { t: Text; gps: PositionSharing }) {
  if (gps.state === 'on') {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">
        <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" /></span>
        {t.gpsOn}
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
      <span className="flex items-center gap-2"><MapPinOff className="size-4 shrink-0" /> {t.gpsOff}</span>
      {gps.state !== 'unsupported' ? (
        <button type="button" onClick={gps.ask} className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white">{t.gpsAsk}</button>
      ) : null}
    </div>
  );
}

function StopCard({ n, stop, t, isNext, busy, disabled, onStep }: {
  n: number; stop: PartnerStop; t: Text; isNext: boolean; busy: number | null; disabled: boolean; onStep: (s: 'arrived' | 'left') => void;
}) {
  const done = !!stop.left_at;
  const kind = stop.type === 'Pickup' ? t.loading : stop.type === 'Dropoff' ? t.offloading : t.stop;
  const nav = stop.lat != null && stop.lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}` : null;
  return (
    <li className={cn('rounded-2xl bg-white p-4 ring-1', isNext ? 'ring-2 ring-[#FA634E]' : 'ring-black/5', done && 'opacity-80')}>
      <div className="flex items-start gap-3">
        <div className={cn('flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold', done ? 'bg-emerald-500 text-white' : isNext ? 'bg-[#FA634E] text-white' : 'bg-slate-100 text-slate-600')}>
          {done ? <Check className="size-5" strokeWidth={3} /> : n}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{kind}</span>
            {isNext ? <span className="rounded-full bg-[#FFF1EE] px-2 py-0.5 text-[11px] font-bold text-[#D9442F]">{t.next}</span> : null}
            {done ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">{t.done}</span> : null}
          </div>
          <p className="truncate text-base font-bold text-slate-900">{stop.name}</p>
          {stop.address ? <p className="truncate text-sm text-slate-500">{stop.address}</p> : null}
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
            {stop.planned_at && !stop.arrived_at ? <span className="flex items-center gap-1"><Clock className="size-3" />{t.planned} <bdi dir="ltr">{fmtTime(stop.planned_at)}</bdi></span> : null}
            {stop.arrived_at ? <span>{t.arrivedAt} <bdi dir="ltr">{fmtTime(stop.arrived_at)}</bdi></span> : null}
            {stop.left_at ? <span>{t.leftAt} <bdi dir="ltr">{fmtTime(stop.left_at)}</bdi></span> : null}
            {stop.photos ? <span className="flex items-center gap-1"><Camera className="size-3" />{stop.photos} {stop.photos === 1 ? t.photo : t.photos}</span> : null}
          </div>
        </div>
        {nav ? (
          <a href={nav} target="_blank" rel="noreferrer" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700" aria-label={t.map}>
            <Navigation className="size-4" />
          </a>
        ) : null}
      </div>

      {busy != null ? (
        <div className="mt-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><Loader2 className="size-4 animate-spin" /> {t.sending}</div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-[#FA634E] transition-all" style={{ width: `${Math.round(busy * 100)}%` }} /></div>
        </div>
      ) : !done ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onStep('arrived')}
            className={cn(
              'flex h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-bold disabled:opacity-50',
              stop.arrived_at ? 'bg-slate-100 text-slate-500' : isNext ? 'bg-[#FA634E] text-white' : 'bg-slate-800 text-white',
            )}
          >
            <MapPin className="size-4" /> {t.arrived}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onStep('left')}
            className={cn('flex h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-bold disabled:opacity-50', stop.arrived_at && isNext ? 'bg-[#FA634E] text-white' : 'bg-slate-800 text-white')}
          >
            <Truck className="size-4" /> {stepLabel(t, stop, 'left')}
          </button>
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={() => onStep('left')} className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-50 text-sm font-semibold text-slate-600 ring-1 ring-black/5">
          <Camera className="size-4" /> {t.takePhoto}
        </button>
      )}
    </li>
  );
}

interface PositionSharing {
  state: 'on' | 'off' | 'unsupported';
  last: { lat: number; lng: number } | null;
  ask: () => void;
}

/** Sends the phone's position once a minute while the page is open and visible. */
function usePositionSharing(token: string, active: boolean): PositionSharing {
  const [state, setState] = useState<PositionSharing['state']>(() => (typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'off' : 'unsupported'));
  const [last, setLast] = useState<PositionSharing['last']>(null);
  const sentAt = useRef(0);
  const watch = useRef<number | null>(null);

  const start = useCallback(() => {
    if (!('geolocation' in navigator) || watch.current != null) return;
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        setState('on');
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        setLast(pos);
        if (!active || document.visibilityState !== 'visible' || Date.now() - sentAt.current < GPS_EVERY_MS) return;
        sentAt.current = Date.now();
        void partnerService.location(token, {
          ...pos,
          ...(p.coords.accuracy != null ? { accuracy_m: Math.round(p.coords.accuracy) } : {}),
          ...(p.coords.speed != null && p.coords.speed >= 0 ? { speed_kph: Math.round(p.coords.speed * 3.6) } : {}),
          ...(p.coords.heading != null && p.coords.heading >= 0 ? { heading: Math.round(p.coords.heading) } : {}),
        }).catch(() => undefined);
      },
      () => {
        setState('off');
        if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
        watch.current = null;
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 30_000 },
    );
  }, [token, active]);

  useEffect(() => {
    start();
    return () => {
      if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
      watch.current = null;
    };
  }, [start]);

  return { state, last, ask: start };
}
