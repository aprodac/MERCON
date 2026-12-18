import { useCallback, useEffect, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';
import { arSA } from 'date-fns/locale';

/**
 * English / Arabic for the customer tracking pages (/t/ and /c/) — many of the
 * customers' warehouse staff read Arabic. Only these public pages are
 * translated; place names stay as ops typed them.
 */
export type TrackingLang = 'en' | 'ar';

const STORE_KEY = 'mercon.tracking.lang';

const EN = {
  finding: 'Finding your truck…',
  loadFailed: "We couldn't load this tracking link. Check your connection and try again.",
  onTheWay: 'On the way',
  stopped: 'Brief stop',
  scheduled: 'Scheduled',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  live: 'Live',
  updatedAtShort: (at: string) => `Updated ${at}`,
  arrivesAt: 'Arrives at',
  arrivesForLoading: 'Truck arrives for loading at',
  in: 'in',
  thenMore: (n: number) => `then ${n} more ${n === 1 ? 'stop' : 'stops'}`,
  deliveredAll: 'Delivered — all stops completed',
  startsAt: 'Starts',
  soon: 'The truck will be on its way soon.',
  tripStartsAt: 'Trip starts at',
  headingTo: 'Heading to',
  deliveredAtLabel: 'Delivered at',
  done: 'done',
  toGo: 'to go',
  loading: 'Loading',
  delivery: 'Delivery',
  stop: 'Stop',
  arrived: 'Arrived',
  left: 'left',
  nextStop: 'next stop',
  nextStopLabel: 'Next stop',
  lastUpdate: (at: string, place: string | null) => (place ? `Last update ${at} · near ${place}` : `Last update ${at}`),
  loadedAt: (at: string) => `Loaded ${at}`,
  deliveredAtTime: (at: string) => `Delivered ${at}`,
  doneAt: (at: string) => `Done ${at}`,
  eta: 'ETA',
  due: 'Due',
  onTime: 'On time',
  lateBy: (d: string) => `Late by ${d}`,
  arrivedLate: (d: string) => `arrived ${d} late`,
  expectedLate: (d: string) => `Expected ${d} late`,
  /** The customer-facing way to say a truck runs behind: the new time, not "late" (owner, 1 Dec). */
  updatedArrival: (at: string) => `Updated arrival ${at}`,
  updatedTimes: 'Updated arrival times',
  delayed: 'Delayed',
  photos: 'Photos',
  proofOfDelivery: 'Proof of delivery',
  delayUpdates: 'Updates from the driver',
  playVideo: 'Play video',
  deliveredAtStop: (stop: string, time: string) => `${stop} · ${time}`,
  truck: 'Truck',
  driver: 'Driver',
  trip: 'Trip',
  updated: (ago: string) => `Updated ${ago} · refreshes on its own`,
  refresh: 'Refresh',
  sharedBy: (b: string) => `Shared by ${b}`,
  ask: (b: string) => `Ask ${b}`,
  askText: (ref: string) => `Hi, about ${ref}: `,
  askGroup: 'Ask in your WhatsApp group',
  copiedForGroup: 'Message copied — paste it in the group.',
  showAll: 'Show the whole trip',
  close: 'Close',
  trucksOnRoad: (n: number) => `${n} on the road`,
  loadingSoon: (n: number) => `${n} loading soon`,
  deliveredToday: (n: number) => `${n} delivered`,
  noTrucks: 'No trucks on the road right now. Trucks show here when they are about to load.',
  liveTrucks: 'Live trucks',
  openTrip: 'Open',
  to: 'to',
  stopsDone: (a: number, b: number) => `${a} of ${b} stops done`,
  scheduledFor: 'Scheduled',
  startedAt: 'Started',
  toPlace: (p: string) => `To ${p}`,
  nearAt: (place: string, at: string) => `Near ${place} · ${at}`,
  locationAt: (at: string) => `Location at ${at}`,
  openInMaps: 'Open in Google Maps',
  stopsTitle: 'Stops',
  stopsDoneShort: (a: number, b: number) => `${a} of ${b} done`,
  dutyTitle: (h: number, city: string | null) => (city ? `${h} h duty · ${city}` : `${h} h duty`),
  stopCounts: (loads: number, offloads: number) =>
    [`${loads + offloads} ${loads + offloads === 1 ? 'stop' : 'stops'}`, `${loads} ${loads === 1 ? 'load' : 'loads'}`, `${offloads} ${offloads === 1 ? 'offload' : 'offloads'}`].join(' · '),
  loadN: (n: number) => `Load ${n}`,
  offloadN: (n: number) => `Offload ${n}`,
  atStop: (d: string) => `${d} at stop`,
  dutyLabel: 'Duty',
  mapFullScreen: 'Full-screen map',
  mapSmaller: 'Smaller map',
  followTruck: 'Follow the truck',
  nearPlace: (place: string) => `Near ${place}`,
  nextStopChip: (name: string) => `Next: ${name}`,
  visits: (n: number) => `${n} visits`,
  startPoint: 'Start',
  dutyUsed: (used: string, h: number) => `${used} of ${h} h`,
  search: 'Search plate, trip or place',
  allRoutes: 'All routes',
  noMatch: 'No trucks match your search.',
  deliveredRecently: 'Delivered — last 30 days',
  noDelivered: 'No deliveries in the last 30 days.',
  arrivingSoon: (n: number) => n === 1 ? '1 truck arriving in the next hour' : `${n} trucks arriving in the next hour`,
  runningLate: (n: number) => n === 1 ? '1 truck has an updated arrival time' : `${n} trucks have updated arrival times`,
  seeLate: 'See them',
  tabAll: 'All',
  tabOnRoad: 'On the road',
  tabScheduled: 'Scheduled',
  tabDelivered: 'Delivered',
  tabLate: 'Updated times',
  noneInTab: 'Nothing here right now.',
  monthSoFar: (month: string) => `${month} so far`,
  monthTrips: (n: number) => `${n} ${n === 1 ? 'trip' : 'trips'} delivered`,
  onTimePct: (pct: number) => `${pct}% on time`,
  delayedTrips: (n: number) => `${n} delayed`,
  mostly: (reason: string) => `mostly ${reason.toLowerCase()}`,
  podPhotos: (n: number) => (n === 1 ? '1 photo' : `${n} photos`),
  nextTrip: 'Next',
  moreTrips: (n: number) => `+${n} more ${n === 1 ? 'trip' : 'trips'} queued`,
  today: 'Today',
  yesterday: 'Yesterday',
  showEarlier: 'Show earlier deliveries',
  trips: (n: number) => `${n} ${n === 1 ? 'trip' : 'trips'}`,
  deliveredAt: (at: string) => `Delivered ${at}`,
  allTrucks: 'All trucks',
  language: 'عربي',
  hoursShort: 'h',
  minutesShort: 'min',
  km: 'km',
  ago: {
    s: (n: number) => `${n}s ago`, m: (n: number) => `${n}m ago`, h: (n: number) => `${n}h ago`, d: (n: number) => `${n}d ago`, never: 'never',
  },
  // As the customer reads them: a condition on the way, never a fault (owner, 1 Dec).
  delayReasons: {
    Traffic: 'Traffic on the route', VehicleBreakdown: 'Quick check on the truck', CustomerNotReady: 'Waiting at the site', SlowLoadingUnloading: 'Loading taking a little longer',
    Weather: 'Weather on the route', Documentation: 'Paperwork at the site', RouteBlocked: 'Road diversion', Other: 'Short stop on the way',
  } as Record<string, string>,
};

type Dict = typeof EN;

const AR: Dict = {
  finding: 'جارٍ البحث عن شاحنتك…',
  loadFailed: 'تعذّر تحميل رابط التتبع. تحقّق من الاتصال وحاول مرة أخرى.',
  onTheWay: 'في الطريق',
  stopped: 'توقف قصير',
  scheduled: 'مجدولة',
  delivered: 'تم التسليم',
  cancelled: 'ملغاة',
  live: 'مباشر',
  updatedAtShort: (at: string) => `آخر تحديث ${at}`,
  arrivesAt: 'تصل إلى',
  arrivesForLoading: 'تصل الشاحنة للتحميل في',
  in: 'خلال',
  thenMore: (n: number) => (n === 1 ? 'ثم محطة واحدة أخرى' : `ثم ${n} محطات أخرى`),
  deliveredAll: 'تم التسليم — اكتملت جميع المحطات',
  startsAt: 'تبدأ',
  soon: 'ستنطلق الشاحنة قريبًا.',
  tripStartsAt: 'تبدأ الرحلة الساعة',
  headingTo: 'متجهة إلى',
  deliveredAtLabel: 'تم التسليم الساعة',
  done: 'تم قطعها',
  toGo: 'متبقية',
  loading: 'تحميل',
  delivery: 'تسليم',
  stop: 'محطة',
  arrived: 'وصلت',
  left: 'غادرت',
  nextStop: 'المحطة التالية',
  nextStopLabel: 'المحطة التالية',
  lastUpdate: (at: string, place: string | null) => (place ? `آخر تحديث ${at} · قرب ${place}` : `آخر تحديث ${at}`),
  loadedAt: (at: string) => `تم التحميل ${at}`,
  deliveredAtTime: (at: string) => `تم التسليم ${at}`,
  doneAt: (at: string) => `اكتملت ${at}`,
  eta: 'الوصول المتوقع',
  due: 'الموعد',
  onTime: 'في الموعد',
  lateBy: (d: string) => `متأخرة ${d}`,
  arrivedLate: (d: string) => `وصلت متأخرة ${d}`,
  expectedLate: (d: string) => `يُتوقع التأخر ${d}`,
  updatedArrival: (at: string) => `موعد الوصول المحدّث ${at}`,
  updatedTimes: 'مواعيد وصول محدّثة',
  delayed: 'متأخرة',
  photos: 'الصور',
  proofOfDelivery: 'إثبات التسليم',
  delayUpdates: 'تحديثات من السائق',
  playVideo: 'تشغيل الفيديو',
  deliveredAtStop: (stop: string, time: string) => `${stop} · ${time}`,
  truck: 'الشاحنة',
  driver: 'السائق',
  trip: 'الرحلة',
  updated: (ago: string) => `آخر تحديث ${ago} · يتحدّث تلقائيًا`,
  refresh: 'تحديث',
  sharedBy: (b: string) => `مشاركة من ${b}`,
  ask: (b: string) => `تواصل مع ${b}`,
  askText: (ref: string) => `مرحبًا، بخصوص ${ref}: `,
  askGroup: 'اسأل في مجموعة واتساب',
  copiedForGroup: 'تم نسخ الرسالة — الصقها في المجموعة.',
  showAll: 'عرض الرحلة كاملة',
  close: 'إغلاق',
  trucksOnRoad: (n: number) => `${n} في الطريق`,
  loadingSoon: (n: number) => `${n} تحميل قريبًا`,
  deliveredToday: (n: number) => `${n} تم تسليمها`,
  noTrucks: 'لا توجد شاحنات في الطريق الآن. تظهر الشاحنات هنا عندما تقترب من التحميل.',
  liveTrucks: 'الشاحنات المباشرة',
  openTrip: 'فتح',
  to: 'إلى',
  stopsDone: (a: number, b: number) => `${a} من ${b} محطات مكتملة`,
  scheduledFor: 'مجدولة',
  startedAt: 'بدأت',
  toPlace: (p: string) => `إلى ${p}`,
  nearAt: (place: string, at: string) => `قرب ${place} · ${at}`,
  locationAt: (at: string) => `الموقع الساعة ${at}`,
  openInMaps: 'فتح في خرائط Google',
  stopsTitle: 'المحطات',
  stopsDoneShort: (a: number, b: number) => `${a} من ${b} مكتملة`,
  dutyTitle: (h: number, city: string | null) => (city ? `دوام ${h} ساعة · ${city}` : `دوام ${h} ساعة`),
  stopCounts: (loads: number, offloads: number) => [`${loads + offloads} محطات`, `${loads} تحميل`, `${offloads} تفريغ`].join(' · '),
  loadN: (n: number) => `تحميل ${n}`,
  offloadN: (n: number) => `تفريغ ${n}`,
  atStop: (d: string) => `${d} في الموقع`,
  dutyLabel: 'الدوام',
  mapFullScreen: 'الخريطة بملء الشاشة',
  mapSmaller: 'تصغير الخريطة',
  followTruck: 'تتبّع الشاحنة',
  nearPlace: (place: string) => `بالقرب من ${place}`,
  nextStopChip: (name: string) => `التالية: ${name}`,
  visits: (n: number) => `${n} زيارات`,
  startPoint: 'البداية',
  dutyUsed: (used: string, h: number) => `${used} من ${h} ساعة`,
  search: 'ابحث برقم اللوحة أو الرحلة أو المكان',
  allRoutes: 'كل المسارات',
  noMatch: 'لا توجد شاحنات مطابقة للبحث.',
  deliveredRecently: 'تم التسليم — آخر 30 يومًا',
  noDelivered: 'لا توجد عمليات تسليم في آخر 30 يومًا.',
  arrivingSoon: (n: number) => (n === 1 ? 'شاحنة واحدة تصل خلال الساعة القادمة' : `${n} شاحنات تصل خلال الساعة القادمة`),
  runningLate: (n: number) => (n === 1 ? 'شاحنة واحدة بموعد وصول محدّث' : `${n} شاحنات بمواعيد وصول محدّثة`),
  seeLate: 'عرضها',
  tabAll: 'الكل',
  tabOnRoad: 'في الطريق',
  tabScheduled: 'مجدولة',
  tabDelivered: 'تم التسليم',
  tabLate: 'مواعيد محدّثة',
  noneInTab: 'لا يوجد شيء هنا حاليًا.',
  monthSoFar: (month: string) => `${month} حتى الآن`,
  monthTrips: (n: number) => `${n} رحلات مُسلّمة`,
  onTimePct: (pct: number) => `${pct}% في الموعد`,
  delayedTrips: (n: number) => `${n} متأخرة`,
  mostly: (reason: string) => `غالبًا: ${reason}`,
  podPhotos: (n: number) => `${n} صور`,
  nextTrip: 'التالية',
  moreTrips: (n: number) => `+${n} رحلات أخرى في الانتظار`,
  today: 'اليوم',
  yesterday: 'أمس',
  showEarlier: 'عرض عمليات التسليم الأقدم',
  trips: (n: number) => `${n} رحلات`,
  deliveredAt: (at: string) => `تم التسليم ${at}`,
  allTrucks: 'كل الشاحنات',
  language: 'English',
  hoursShort: 'س',
  minutesShort: 'د',
  km: 'كم',
  ago: {
    s: (n: number) => `قبل ${n} ث`, m: (n: number) => `قبل ${n} د`, h: (n: number) => `قبل ${n} س`, d: (n: number) => `قبل ${n} يوم`, never: 'أبدًا',
  },
  delayReasons: {
    Traffic: 'ازدحام على الطريق', VehicleBreakdown: 'فحص سريع للشاحنة', CustomerNotReady: 'انتظار في الموقع', SlowLoadingUnloading: 'التحميل يستغرق وقتًا أطول قليلًا',
    Weather: 'أحوال جوية على الطريق', Documentation: 'أوراق في الموقع', RouteBlocked: 'تحويلة على الطريق', Other: 'توقف قصير في الطريق',
  },
};

/**
 * Delay reasons the trip page names: the road, the weather, the site. A reason about the
 * truck itself ("Quick check on the truck") or an unnamed one reads as a fault, so the
 * page leaves it out and just shows the time (owner, 18 Dec).
 */
const OUTSIDE_REASONS = new Set(['Traffic', 'Weather', 'RouteBlocked', 'CustomerNotReady', 'Documentation']);

function initialLang(): TrackingLang {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch { /* storage blocked */ }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

/** Language, text and formatters for a tracking page. Remembers the choice on this device. */
export function useTrackingText(timezone: string) {
  const [lang, setLang] = useState<TrackingLang>(initialLang);
  const t = lang === 'ar' ? AR : EN;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    return () => {
      document.documentElement.lang = 'en';
      document.documentElement.dir = 'ltr';
    };
  }, [lang]);

  const toggle = useCallback(() => {
    setLang((l) => {
      const next = l === 'ar' ? 'en' : 'ar';
      try { localStorage.setItem(STORE_KEY, next); } catch { /* ignore */ }
      return next;
    });
  }, []);

  /** "21:15" today, "Thu 2 Oct, 21:15" on another day — in the company's timezone. */
  const clock = useCallback((iso: string) => {
    const locale = lang === 'ar' ? { locale: arSA } : undefined;
    const sameDay = formatInTimeZone(new Date(iso), timezone, 'yyyy-MM-dd') === formatInTimeZone(new Date(), timezone, 'yyyy-MM-dd');
    return formatInTimeZone(new Date(iso), timezone, sameDay ? 'HH:mm' : 'EEE d MMM, HH:mm', locale);
  }, [lang, timezone]);

  /** "21:15", always without the day — for lists grouped under a day heading. */
  const time = useCallback((iso: string) => formatInTimeZone(new Date(iso), timezone, 'HH:mm'), [timezone]);

  /** "Mon 30 Nov" — a day heading, in the company's timezone. */
  const day = useCallback((iso: string) => {
    const locale = lang === 'ar' ? { locale: arSA } : undefined;
    return formatInTimeZone(new Date(iso), timezone, 'EEE d MMM', locale);
  }, [lang, timezone]);

  /** "2026-11-30" in the company's timezone — groups stops by day. */
  const dayKey = useCallback((iso: string) => formatInTimeZone(new Date(iso), timezone, 'yyyy-MM-dd'), [timezone]);

  const duration = useCallback((seconds: number) => {
    const mins = Math.max(1, Math.round(seconds / 60));
    if (mins < 60) return `${mins} ${t.minutesShort}`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h} ${t.hoursShort} ${m} ${t.minutesShort}` : `${h} ${t.hoursShort}`;
  }, [t]);

  const km = useCallback((meters: number) => {
    const k = meters / 1000;
    return `${k < 10 ? k.toFixed(1) : Math.round(k)} ${t.km}`;
  }, [t]);

  const ago = useCallback((iso: string | null | undefined) => {
    if (!iso) return t.ago.never;
    const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return t.ago.s(s);
    if (s < 3600) return t.ago.m(Math.floor(s / 60));
    if (s < 86400) return t.ago.h(Math.floor(s / 3600));
    return t.ago.d(Math.floor(s / 86400));
  }, [t]);

  const delayReason = useCallback((reason: string) => t.delayReasons[reason] ?? t.delayReasons.Other, [t]);
  /** The reason as the trip page shows it — only causes outside the truck, else null (see OUTSIDE_REASONS). */
  const outsideReason = useCallback((reason: string | null | undefined) => (reason && OUTSIDE_REASONS.has(reason) ? t.delayReasons[reason] : null), [t]);

  return { lang, t, toggle, clock, time, day, dayKey, duration, km, ago, delayReason, outsideReason, rtl: lang === 'ar' };
}

export type TrackingText = ReturnType<typeof useTrackingText>;
