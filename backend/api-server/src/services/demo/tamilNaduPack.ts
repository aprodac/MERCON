/**
 * The "Tamil Nadu" demo pack — a fictional Namakkal fleet with real-looking trip kanakku:
 * vaadagai (freight), driver advance, diesel, toll, bata and the driver's balance.
 *
 * Loaded on a demo server from the Linaul Control Center (Demo data tab → POST /platform/demo-data)
 * or by `npm run seed:demo:tn` locally. Every row carries created_by = DEMO_MARKER.
 * It also switches the company settings to India: INR, Asia/Kolkata, +91, a company bata rate of
 * ₹400/day and diesel at ₹94.50/litre.
 *
 * Dates are relative to `today` (default: today in India), so a fresh load always looks current.
 */
import { TripStatus, StopType, AssetType, AccountType, Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { DEMO_MARKER } from './marker';
import { postTamilNaduBooks } from './tamilNaduBooks';

export interface DemoLoadResult { customers: number; trucks: number; drivers: number; trips: number; today: string; invoices?: number }

const by = DEMO_MARKER;
const todayInIndia = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
let TODAY = todayInIndia();
// IST wall-clock → Date, `dayOffset` days from TODAY.
const at = (dayOffset: number, hhmm: string) => {
  const base = new Date(`${TODAY}T${hhmm}:00+05:30`);
  return new Date(base.getTime() + dayOffset * 86_400_000);
};

const PLACES = {
  namakkal: { name: 'Namakkal truck yard', address: 'Salem Main Rd, Namakkal, Tamil Nadu 637001', lat: 11.2189, lng: 78.1674 },
  tiruppur: { name: 'Kongu Knit Exports, Tiruppur', address: 'Avinashi Rd, Tiruppur, Tamil Nadu 641603', lat: 11.1085, lng: 77.3411 },
  chennaiPort: { name: 'Chennai Port, Gate 1', address: 'Rajaji Salai, Chennai, Tamil Nadu 600001', lat: 13.0967, lng: 80.2925 },
  salem: { name: 'Salem Agro Foods, Salem', address: 'Omalur Main Rd, Salem, Tamil Nadu 636009', lat: 11.6643, lng: 78.146 },
  tuticorin: { name: 'V.O. Chidambaranar Port, Thoothukudi', address: 'Harbour Estate, Thoothukudi, Tamil Nadu 628004', lat: 8.7642, lng: 78.1348 },
  bengaluru: { name: 'Peenya warehouse, Bengaluru', address: 'Peenya Industrial Area, Bengaluru, Karnataka 560058', lat: 13.0285, lng: 77.5197 },
  kochi: { name: 'Kochi (Ernakulam) depot', address: 'Kalamassery, Ernakulam, Kerala 683104', lat: 10.0511, lng: 76.3214 },
  erode: { name: 'Erode Turmeric Market', address: 'Perundurai Rd, Erode, Tamil Nadu 638011', lat: 11.341, lng: 77.7172 },
  coimbatore: { name: 'Kovai Cement Agencies, Coimbatore', address: 'Trichy Rd, Coimbatore, Tamil Nadu 641005', lat: 10.9925, lng: 76.9614 },
  hosur: { name: 'SIPCOT Hosur', address: 'SIPCOT Phase I, Hosur, Tamil Nadu 635126', lat: 12.7409, lng: 77.8253 },
  hyderabad: { name: 'Medchal warehouse, Hyderabad', address: 'Medchal, Hyderabad, Telangana 501401', lat: 17.6297, lng: 78.4814 },
  sriperumbudur: { name: 'Sriperumbudur SIPCOT', address: 'SIPCOT Sriperumbudur, Tamil Nadu 602105', lat: 12.9675, lng: 79.9419 },
  namakkalEgg: { name: 'Namakkal Poultry Exports, Namakkal', address: 'Mohanur Rd, Namakkal, Tamil Nadu 637002', lat: 11.2005, lng: 78.1897 },
  karur: { name: 'Karur Home Textiles, Karur', address: 'Thanthonimalai, Karur, Tamil Nadu 639005', lat: 10.9504, lng: 78.0805 },
  madurai: { name: 'Madurai Granite Works, Kappalur', address: 'SIDCO Kappalur, Madurai, Tamil Nadu 625008', lat: 9.8711, lng: 78.0389 },
  trichy: { name: 'Thuvakudi industrial estate, Trichy', address: 'Thuvakudi, Tiruchirappalli, Tamil Nadu 620015', lat: 10.7553, lng: 78.8163 },
  hosurAuto: { name: 'Hosur Auto Components, Hosur', address: 'SIPCOT Phase II, Hosur, Tamil Nadu 635109', lat: 12.7614, lng: 77.8017 },
  pollachi: { name: 'Pollachi coconut market', address: 'Palakkad Rd, Pollachi, Tamil Nadu 642001', lat: 10.6589, lng: 77.0086 },
  vizag: { name: 'Visakhapatnam Port', address: 'Port Area, Visakhapatnam, Andhra Pradesh 530035', lat: 17.6927, lng: 83.2879 },
  mangaluru: { name: 'Baikampady industrial area, Mangaluru', address: 'Baikampady, Mangaluru, Karnataka 575011', lat: 12.9496, lng: 74.8256 },
} as const;
type Place = (typeof PLACES)[keyof typeof PLACES];

// [day, time, lat, lng, km/h] — Namakkal → Kochi via Coimbatore and Palakkad; Hosur → Namakkal via Krishnagiri and Salem
const TRAILS: Record<string, [number, string, number, number, number][]> = {
  'TRP-T1007': [
    [-1, '22:20', 11.2189, 78.1674, 0], [-1, '23:30', 11.3410, 77.7172, 52], [0, '01:15', 11.0168, 76.9558, 48],
    [0, '03:00', 10.7867, 76.6548, 45], [0, '05:30', 10.5276, 76.2144, 40], [0, '07:10', 10.3, 76.33, 0],
  ],
  'TRP-T1009': [
    [0, '05:20', 12.7409, 77.8253, 0], [0, '06:10', 12.5266, 78.2141, 55], [0, '07:40', 12.1277, 78.1580, 58], [0, '08:50', 11.6643, 78.146, 35],
  ],
};

async function account(code: string, name: string, type: AccountType) {
  const found = await prisma.account.findFirst({ where: { account_code: code } });
  if (found) return found;
  return prisma.account.create({ data: { account_code: code, name, account_type: type, created_by: by } });
}

const TRAILS_ALL: Record<string, [number, string, number, number, number][]> = {};
let expSeq = 0;
let advSeq = 0;

interface Spend { category: string; amount: number; day: number; time: string; from: 'advance' | 'own' | 'office'; note?: string; litres?: number; station?: string; settled?: boolean }
interface TripSpec {
  ref: string; customer: string; driver: string; truck: string; status: TripStatus;
  from: Place; to: Place; start: [number, string]; end: [number, string];
  actualStart?: [number, string]; actualEnd?: [number, string];
  pickup?: { arrive: [number, string]; leave: [number, string] };
  drop?: { planned: [number, string]; arrive?: [number, string]; leave?: [number, string] };
  km?: number; freight: number; advance?: { amount: number; day: number; time: string; returned?: boolean; memo?: string };
  spends: Spend[];
}

const FLEET_TRUCKS = [
  { plate: 'TN 28 CD 2240', type: AssetType.Box, kg: 16000 },
  { plate: 'TN 28 DE 6015', type: AssetType.Flatbed, kg: 21000 },
  { plate: 'TN 34 AK 8820', type: AssetType.Box, kg: 19000 },
  { plate: 'TN 34 BM 1177', type: AssetType.Flatbed, kg: 25000 },
  { plate: 'TN 47 AN 5302', type: AssetType.Box, kg: 16000 },
  { plate: 'TN 52 CF 9041', type: AssetType.Flatbed, kg: 21000 },
];
const FLEET_DRIVERS = [
  { key: 'velu', first: 'Velu', last: 'Subramani', phone: '+919000030005', lic: 'TN28 20140067890', bata: 500, truck: 'TN 28 CD 2240' },
  { key: 'raja', first: 'Raja', last: 'Pandiyan', phone: '+919000030006', lic: 'TN28 20160034512', bata: 450, truck: 'TN 28 DE 6015' },
  { key: 'mani', first: 'Manikandan', last: 'Periyasamy', phone: '+919000030007', lic: 'TN34 20130078123', bata: null, truck: 'TN 34 AK 8820' },
  { key: 'ganesh', first: 'Ganesan', last: 'Muthu', phone: '+919000030008', lic: 'TN34 20180011223', bata: 550, truck: 'TN 34 BM 1177' },
  { key: 'arul', first: 'Arul', last: 'Doss', phone: '+919000030009', lic: 'TN47 20110056789', bata: 450, truck: 'TN 47 AN 5302' },
  { key: 'siva', first: 'Sivakumar', last: 'Rangasamy', phone: '+919000030010', lic: 'TN52 20190043210', bata: 500, truck: 'TN 52 CF 9041' },
];
// Who drives when: the first four drivers' recent trips are hand-written, so their history stops before that.
const FLEET: FleetDriver[] = [
  { key: 'murugan', truck: 'TN 28 AX 4521', bata: 500, from: -92, to: -17 },
  { key: 'karthik', truck: 'TN 30 AZ 3390', bata: 450, from: -90, to: -14 },
  { key: 'senthil', truck: 'TN 28 BK 7812', bata: null, from: -91, to: -15 },
  { key: 'palani', truck: 'TN 39 CB 1056', bata: 450, from: -93, to: -22 },
  { key: 'velu', truck: 'TN 28 CD 2240', bata: 500, from: -90, to: 0, tail: 'transit' },
  { key: 'raja', truck: 'TN 28 DE 6015', bata: 450, from: -88, to: 0, tail: 'scheduled' },
  { key: 'mani', truck: 'TN 34 AK 8820', bata: null, from: -91, to: 0, tail: 'transit' },
  { key: 'ganesh', truck: 'TN 34 BM 1177', bata: 550, from: -89, to: 0, tail: 'scheduled' },
  { key: 'arul', truck: 'TN 47 AN 5302', bata: 450, from: -60, to: -1 },
  { key: 'siva', truck: 'TN 52 CF 9041', bata: 500, from: -75, to: 0, tail: 'transit' },
];

// ── Generated history: about three months of finished trips, so lists, reports and the
// driver's monthly bata look like a working fleet. Deterministic (seeded), so every reset
// gives the same figures. The hand-written trips above stay the ones to show in detail.
interface FleetDriver { key: string; truck: string; bata: number | null; from: number; to: number; tail?: 'transit' | 'scheduled' }
interface Route { customer: string; from: Place; to: Place; km: number }

const ROUTES: Route[] = [
  { customer: 'kongu', from: PLACES.tiruppur, to: PLACES.chennaiPort, km: 460 },
  { customer: 'kongu', from: PLACES.tiruppur, to: PLACES.tuticorin, km: 330 },
  { customer: 'kongu', from: PLACES.tiruppur, to: PLACES.bengaluru, km: 300 },
  { customer: 'salemAgro', from: PLACES.salem, to: PLACES.bengaluru, km: 200 },
  { customer: 'salemAgro', from: PLACES.salem, to: PLACES.chennaiPort, km: 340 },
  { customer: 'salemAgro', from: PLACES.salem, to: PLACES.kochi, km: 330 },
  { customer: 'kovai', from: PLACES.coimbatore, to: PLACES.sriperumbudur, km: 500 },
  { customer: 'kovai', from: PLACES.coimbatore, to: PLACES.madurai, km: 215 },
  { customer: 'kovai', from: PLACES.coimbatore, to: PLACES.trichy, km: 220 },
  { customer: 'namakkalEgg', from: PLACES.namakkalEgg, to: PLACES.kochi, km: 300 },
  { customer: 'namakkalEgg', from: PLACES.namakkalEgg, to: PLACES.hyderabad, km: 780 },
  { customer: 'namakkalEgg', from: PLACES.namakkalEgg, to: PLACES.chennaiPort, km: 360 },
  { customer: 'karurTex', from: PLACES.karur, to: PLACES.chennaiPort, km: 400 },
  { customer: 'karurTex', from: PLACES.karur, to: PLACES.tuticorin, km: 300 },
  { customer: 'karurTex', from: PLACES.karur, to: PLACES.mangaluru, km: 520 },
  { customer: 'maduraiGranite', from: PLACES.madurai, to: PLACES.tuticorin, km: 150 },
  { customer: 'maduraiGranite', from: PLACES.madurai, to: PLACES.chennaiPort, km: 460 },
  { customer: 'maduraiGranite', from: PLACES.madurai, to: PLACES.vizag, km: 1250 },
  { customer: 'hosurAuto', from: PLACES.hosurAuto, to: PLACES.sriperumbudur, km: 210 },
  { customer: 'hosurAuto', from: PLACES.hosurAuto, to: PLACES.coimbatore, km: 290 },
  { customer: 'erodeTurmeric', from: PLACES.erode, to: PLACES.hyderabad, km: 760 },
  { customer: 'erodeTurmeric', from: PLACES.erode, to: PLACES.bengaluru, km: 250 },
  { customer: 'erodeTurmeric', from: PLACES.pollachi, to: PLACES.kochi, km: 150 },
];
const STATIONS = ['IOCL, Salem bypass', 'HPCL, Perundurai', 'BPCL, Krishnagiri', 'IOCL, Dindigul', 'HPCL, Vellore bypass', 'Reliance, Ulundurpet', 'IOCL, Madurai ring road', 'BPCL, Walayar', 'HPCL, Kurnool', 'IOCL, Tindivanam'];
const OWN_SPENDS: [string, string, number, number][] = [
  ['Other', 'Unloading mamool', 300, 800], ['Other', 'Checkpost / police', 200, 500], ['Vehicle Maintenance', 'Tyre puncture', 400, 900],
  ['Other', 'Loading hamali', 400, 1000], ['Vehicle Maintenance', 'Air filter / small repair', 300, 1200], ['Toll & Parking', 'Parking at the godown', 100, 300],
];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Minutes from TODAY 00:00 IST → the [day, 'HH:MM'] pair `at` takes.
const dt = (min: number): [number, string] => {
  const m = Math.round(min);
  const day = Math.floor(m / 1440);
  const r = m - day * 1440;
  return [day, `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`];
};
const bataDays = (startMin: number, endMin: number) => Math.max(1, Math.ceil((endMin - startMin) / 1440 - 1e-9));
const round = (x: number, step: number) => Math.round(x / step) * step;

function generateTrips(fleet: FleetDriver[], companyBata: number, nextRef: () => string): { trips: TripSpec[]; trails: Record<string, [number, string, number, number, number][]> } {
  const r = rng(20261211);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  const out: TripSpec[] = [];
  // Minutes since TODAY 00:00 IST right now (a past or future TODAY is treated as its midday)
  const realNow = (Date.now() - at(0, '00:00').getTime()) / 60_000;
  const nowMin = realNow >= 0 && realNow < 1440 ? realNow : 720;
  const trails: Record<string, [number, string, number, number, number][]> = {};

  for (const d of fleet) {
    const rate = d.bata ?? companyBata;
    let t = d.from * 1440 + between(300, 1200);
    // A driver who is on the road (or booked) now finishes their last trip at least half a day ago
    const limit = d.tail ? Math.min(d.to * 1440, nowMin - 720) : d.to * 1440;
    while (true) {
      let route = pick(ROUTES);
      const driveMin = (route.km / between(38, 46)) * 60;
      const loadMin = between(40, 150);
      const waitMin = r() < 0.2 ? between(360, 900) : between(60, 240);
      const start = t + loadMin;
      const dropArrive = start + driveMin;
      const dropLeave = dropArrive + waitMin;
      const tail = d.tail && dropLeave > limit;
      if (!tail && dropLeave > limit) break;

      const freight = round(route.km * between(50, 62), 500);
      if (tail && d.tail === 'transit' && route.km < 450) route = pick(ROUTES.filter((x) => x.km >= 450));
      const ref = nextRef();
      if (tail && d.tail === 'scheduled') {
        const s0 = Math.max(t, 1440 + between(300, 1100));
        out.push({ ref, customer: route.customer, driver: d.key, truck: d.truck, status: TripStatus.Scheduled, from: route.from, to: route.to,
          start: dt(s0), end: dt(s0 + loadMin + driveMin), drop: { planned: dt(s0 + loadMin + driveMin) }, km: route.km, freight, spends: [] });
        break;
      }
      if (!tail && r() < 0.04) {
        // A cancelled booking: no money moved
        out.push({ ref, customer: route.customer, driver: d.key, truck: d.truck, status: TripStatus.Cancelled, from: route.from, to: route.to,
          start: dt(start), end: dt(dropArrive), drop: { planned: dt(dropArrive) }, km: route.km, freight, spends: [] });
        t = start + between(600, 1800);
        continue;
      }

      // Diesel at ~3.8 km/l, one fill per ~400 km; toll by distance; bata for the trip's days
      const litres = route.km / between(3.6, 4.0);
      const fills = Math.max(1, Math.round(route.km / 400));
      const spends: Spend[] = [];
      for (let i = 0; i < fills; i++) {
        const l = Math.round(litres / fills);
        const m = start + ((i + 0.3) / fills) * driveMin;
        spends.push({ category: 'Fuel', amount: Math.round(l * 94.5 * 100) / 100, ...dtSpend(m), from: 'advance', litres: l, station: pick(STATIONS) });
      }
      spends.push({ category: 'Toll & Parking', amount: round(route.km * between(4.2, 6.0), 10), ...dtSpend(start + driveMin * 0.6), from: 'advance', note: 'FASTag' });

      if (tail) {
        // On the road now: started a few hours ago, no bata yet
        const s0 = nowMin - between(180, 420);
        const driveMin = (route.km / 42) * 60;
        const dropArrive = s0 + driveMin;
        const moved = spends.filter((x) => x.category === 'Fuel').slice(0, 1).map((x) => ({ ...x, ...dtSpend(s0 + 45) }));
        const advance = round(sum(spends.map((x) => x.amount)) * between(1.05, 1.2), 1000);
        out.push({ ref, customer: route.customer, driver: d.key, truck: d.truck, status: TripStatus.InTransit, from: route.from, to: route.to,
          start: dt(s0 - 30), end: dt(dropArrive), actualStart: dt(s0),
          pickup: { arrive: dt(s0 - loadMin), leave: dt(s0) }, drop: { planned: dt(dropArrive) }, km: route.km, freight: round(route.km * between(50, 62), 500),
          advance: { amount: advance, day: dt(s0 - loadMin - 30)[0], time: dt(s0 - loadMin - 30)[1] }, spends: moved });
        const done = Math.min(0.9, (nowMin - 10 - s0) / driveMin);
        const pts: [number, string, number, number, number][] = [];
        for (let i = 0; i <= 4; i++) {
          const f = (done * i) / 4;
          const [day, hhmm] = dt(s0 + f * driveMin);
          pts.push([day, hhmm, route.from.lat + (route.to.lat - route.from.lat) * f, route.from.lng + (route.to.lng - route.from.lng) * f, i === 0 ? 0 : Math.round(between(38, 58))]);
        }
        trails[ref] = pts;
        break;
      }

      const days = bataDays(start, dropLeave);
      spends.push({ category: 'Bata', amount: days * rate, ...dtSpend(dropLeave + 60), from: 'advance', note: `${days} day${days > 1 ? 's' : ''} × ${rate}${d.bata == null ? ' (company rate)' : ''}` });
      const recent = dropLeave > -12 * 1440;
      if (r() < 0.3) {
        const [cat, note, lo, hi] = pick(OWN_SPENDS);
        spends.push({ category: cat, amount: round(between(lo, hi), 50), ...dtSpend(start + driveMin * 0.5), from: 'own', note, settled: !recent });
      }
      const fromAdvance = sum(spends.filter((x) => x.from === 'advance').map((x) => x.amount));
      const advance = round(fromAdvance * between(1.0, 1.15) + 500, 1000);
      out.push({ ref, customer: route.customer, driver: d.key, truck: d.truck, status: TripStatus.Completed, from: route.from, to: route.to,
        start: dt(start - 30), end: dt(dropArrive), actualStart: dt(start), actualEnd: dt(dropLeave),
        pickup: { arrive: dt(start - loadMin), leave: dt(start) }, drop: { planned: dt(dropArrive + between(-45, 150)), arrive: dt(dropArrive), leave: dt(dropLeave) },
        km: route.km, freight,
        advance: { amount: advance, day: dt(start - loadMin - 30)[0], time: dt(start - loadMin - 30)[1], returned: !recent || r() < 0.4 },
        spends });
      t = dropLeave + between(600, 2400);
    }
  }
  return { trips: out, trails };
}
const dtSpend = (min: number) => { const [day, time] = dt(min); return { day, time }; };
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

export async function loadTamilNaduDemo(opts: { today?: string; log?: (line: string) => void } = {}): Promise<DemoLoadResult> {
  TODAY = opts.today ?? todayInIndia();
  const log = opts.log ?? (() => undefined);
  expSeq = 0;
  advSeq = 0;
  for (const k of Object.keys(TRAILS_ALL)) delete TRAILS_ALL[k];

  // ── Accounts: just what the kanakku needs (the cash an advance is paid from) ──
  const cash = await account('1010', 'Cash in hand', AccountType.Asset);
  await account('1020', 'Indian Bank – current account', AccountType.Asset);
  const empAdv = await account('1310', 'Employee advances (driver trip cash)', AccountType.Asset);
  await account('5110', 'Driver bata', AccountType.Expense);
  await account('5120', 'Diesel', AccountType.Expense);
  await account('5130', 'Toll & parking', AccountType.Expense);

  // ── Company settings: India ──
  await prisma.settings.update({
    where: { id: 'singleton' },
    data: {
      companyLegalName: 'Sri Velan Roadways (Demo)',
      companyAddress: 'Salem Main Rd, Namakkal, Tamil Nadu 637001',
      companyPhone: '+91 90000 10000',
      baseCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      defaultCountryCode: 'IN',
      defaultCountryDialCode: '+91',
      defaultBataPerDay: new Prisma.Decimal(400),
      fuelPricePerLitre: new Prisma.Decimal(94.5),
      fuelPriceUpdatedAt: new Date(),
      defaultEmployeeAdvanceAccountId: empAdv.id,
    },
  });

  // ── Customers (fictional) ──
  const customers: Record<string, string> = {};
  for (const c of [
    { key: 'kongu', name: 'Kongu Knit Exports (Demo)', phone: '+91 90000 20001', person: 'Mr. Saravanan', city: 'Tiruppur', terms: '30 days' },
    { key: 'salemAgro', name: 'Salem Agro Foods (Demo)', phone: '+91 90000 20002', person: 'Mrs. Lakshmi', city: 'Salem', terms: '15 days' },
    { key: 'kovai', name: 'Kovai Cement Agencies (Demo)', phone: '+91 90000 20003', person: 'Mr. Rajendran', city: 'Coimbatore', terms: 'On delivery' },
    { key: 'namakkalEgg', name: 'Namakkal Poultry Exports (Demo)', phone: '+91 90000 20004', person: 'Mr. Natarajan', city: 'Namakkal', terms: '7 days' },
    { key: 'karurTex', name: 'Karur Home Textiles (Demo)', phone: '+91 90000 20005', person: 'Mr. Prakash', city: 'Karur', terms: '30 days' },
    { key: 'maduraiGranite', name: 'Madurai Granite Works (Demo)', phone: '+91 90000 20006', person: 'Mr. Pandian', city: 'Madurai', terms: '45 days' },
    { key: 'hosurAuto', name: 'Hosur Auto Components (Demo)', phone: '+91 90000 20007', person: 'Ms. Divya', city: 'Hosur', terms: '30 days' },
    { key: 'erodeTurmeric', name: 'Erode Turmeric Traders (Demo)', phone: '+91 90000 20008', person: 'Mr. Shanmugam', city: 'Erode', terms: '15 days' },
  ]) {
    const row = await prisma.customer.create({
      data: { name: c.name, contact_phone: c.phone, primary_contact_person: c.person, primary_contact_phone: c.phone, city: c.city, payment_terms: c.terms, created_by: by },
    });
    customers[c.key] = row.id;
  }

  // ── Trucks (Indian plates) ──
  const trucks: Record<string, string> = {};
  for (const t of [
    { plate: 'TN 28 AX 4521', type: AssetType.Box, kg: 16000 },
    { plate: 'TN 28 BK 7812', type: AssetType.Flatbed, kg: 21000 },
    { plate: 'TN 30 AZ 3390', type: AssetType.Box, kg: 16000 },
    { plate: 'TN 39 CB 1056', type: AssetType.Flatbed, kg: 25000 },
    ...FLEET_TRUCKS,
  ]) {
    const row = await prisma.vehicle.create({ data: { plate_number: t.plate, asset_type: t.type, capacity_kg: t.kg, created_by: by } });
    trucks[t.plate] = row.id;
  }

  // ── Drivers (fictional names and numbers) ──
  const drivers: Record<string, string> = {};
  let drv = 0;
  for (const d of [
    { key: 'murugan', first: 'Murugan', last: 'Selvaraj', phone: '+919000030001', lic: 'TN28 20150012345', bata: 500, truck: 'TN 28 AX 4521' },
    { key: 'karthik', first: 'Karthik', last: 'Ramasamy', phone: '+919000030002', lic: 'TN30 20170045678', bata: 450, truck: 'TN 30 AZ 3390' },
    { key: 'senthil', first: 'Senthil', last: 'Kumar', phone: '+919000030003', lic: 'TN28 20120098765', bata: null, truck: 'TN 28 BK 7812' },
    { key: 'palani', first: 'Palani', last: 'Arumugam', phone: '+919000030004', lic: 'TN39 20100023456', bata: 450, truck: 'TN 39 CB 1056' },
    ...FLEET_DRIVERS,
  ]) {
    drv += 1;
    const row = await prisma.driver.create({
      data: {
        ref_id: `DRV-T${String(drv).padStart(3, '0')}`,
        first_name: d.first, last_name: d.last, phone_primary: d.phone, license_number: d.lic,
        license_expiry: new Date('2031-06-30T00:00:00+05:30'),
        bata_per_day: d.bata == null ? null : new Prisma.Decimal(d.bata),
        assignedVehicleId: trucks[d.truck], created_by: by,
      },
    });
    drivers[d.key] = row.id;
  }

  // ── Trips ──
  const trips: TripSpec[] = [
    {
      // The showcase: a full kanakku with own-money items and a long wait at the port
      ref: 'TRP-T1001', customer: 'kongu', driver: 'murugan', truck: 'TN 28 AX 4521', status: TripStatus.Completed,
      from: PLACES.tiruppur, to: PLACES.chennaiPort, start: [-3, '05:00'], end: [-2, '06:00'],
      actualStart: [-3, '05:10'], actualEnd: [-2, '13:05'],
      pickup: { arrive: [-3, '05:10'], leave: [-3, '07:20'] },
      drop: { planned: [-2, '06:00'], arrive: [-2, '06:20'], leave: [-2, '13:05'] },
      freight: 38000,
      advance: { amount: 20000, day: -3, time: '04:45', memo: 'Cash at the yard before loading' },
      spends: [
        { category: 'Fuel', amount: 7560, day: -3, time: '08:10', from: 'advance', litres: 80, station: 'IOCL, Perundurai' },
        { category: 'Fuel', amount: 4441.5, day: -3, time: '19:30', from: 'advance', litres: 47, station: 'HPCL, Vellore bypass' },
        { category: 'Toll & Parking', amount: 2850, day: -2, time: '05:30', from: 'advance', note: 'FASTag top-up – 6 plazas' },
        { category: 'Bata', amount: 1000, day: -2, time: '14:00', from: 'advance', note: '2 days × 500' },
        { category: 'Other', amount: 600, day: -2, time: '12:30', from: 'own', note: 'Unloading mamool at the port' },
        { category: 'Other', amount: 300, day: -3, time: '22:15', from: 'own', note: 'Checkpost / police' },
      ],
    },
    {
      // Done and squared: the driver returned what was left
      ref: 'TRP-T0996', customer: 'salemAgro', driver: 'murugan', truck: 'TN 28 AX 4521', status: TripStatus.Completed,
      from: PLACES.salem, to: PLACES.bengaluru, start: [-9, '21:00'], end: [-8, '10:00'],
      actualStart: [-9, '21:15'], actualEnd: [-8, '11:40'],
      pickup: { arrive: [-9, '20:40'], leave: [-9, '21:15'] },
      drop: { planned: [-8, '10:00'], arrive: [-8, '09:50'], leave: [-8, '11:40'] },
      freight: 26000,
      advance: { amount: 15000, day: -9, time: '20:00', returned: true },
      spends: [
        { category: 'Fuel', amount: 9450, day: -9, time: '22:00', from: 'advance', litres: 100, station: 'BPCL, Krishnagiri' },
        { category: 'Toll & Parking', amount: 1900, day: -8, time: '06:00', from: 'advance' },
        { category: 'Bata', amount: 500, day: -8, time: '12:00', from: 'advance', note: '1 day × 500' },
      ],
    },
    {
      // On the road now: bata not recorded yet, so the card suggests it
      ref: 'TRP-T1007', customer: 'salemAgro', driver: 'murugan', truck: 'TN 28 AX 4521', status: TripStatus.InTransit,
      from: PLACES.namakkal, to: PLACES.kochi, start: [-1, '22:00'], end: [1, '10:00'],
      actualStart: [-1, '22:20'],
      pickup: { arrive: [-1, '21:30'], leave: [-1, '22:20'] },
      drop: { planned: [1, '10:00'] },
      freight: 31000,
      advance: { amount: 18000, day: -1, time: '21:00' },
      spends: [
        { category: 'Fuel', amount: 10489.5, day: -1, time: '23:10', from: 'advance', litres: 111, station: 'IOCL, Salem bypass' },
        { category: 'Toll & Parking', amount: 1240, day: 0, time: '04:30', from: 'advance' },
      ],
    },
    {
      ref: 'TRP-T1002', customer: 'salemAgro', driver: 'karthik', truck: 'TN 30 AZ 3390', status: TripStatus.Completed,
      from: PLACES.salem, to: PLACES.tuticorin, start: [-6, '06:00'], end: [-4, '12:00'],
      actualStart: [-6, '06:30'], actualEnd: [-4, '15:10'],
      pickup: { arrive: [-6, '05:50'], leave: [-6, '06:30'] },
      drop: { planned: [-4, '12:00'], arrive: [-4, '11:40'], leave: [-4, '15:10'] },
      freight: 32000,
      advance: { amount: 18000, day: -6, time: '05:30' },
      spends: [
        { category: 'Fuel', amount: 11245.5, day: -6, time: '09:00', from: 'advance', litres: 119, station: 'IOCL, Dindigul' },
        { category: 'Toll & Parking', amount: 2100, day: -5, time: '07:00', from: 'advance' },
        { category: 'Bata', amount: 1350, day: -4, time: '16:00', from: 'advance', note: '3 days × 450' },
        { category: 'Vehicle Maintenance', amount: 800, day: -5, time: '13:20', from: 'own', note: 'Tyre puncture, Madurai ring road' },
      ],
    },
    {
      ref: 'TRP-T1008', customer: 'kovai', driver: 'karthik', truck: 'TN 30 AZ 3390', status: TripStatus.Scheduled,
      from: PLACES.coimbatore, to: PLACES.sriperumbudur, start: [1, '20:00'], end: [2, '14:00'],
      drop: { planned: [2, '14:00'] },
      freight: 34000, spends: [],
    },
    {
      ref: 'TRP-T0998', customer: 'kongu', driver: 'senthil', truck: 'TN 28 BK 7812', status: TripStatus.Completed,
      from: PLACES.erode, to: PLACES.coimbatore, start: [-7, '07:00'], end: [-7, '13:00'],
      actualStart: [-7, '07:15'], actualEnd: [-7, '14:20'],
      pickup: { arrive: [-7, '06:50'], leave: [-7, '07:15'] },
      drop: { planned: [-7, '13:00'], arrive: [-7, '11:30'], leave: [-7, '14:20'] },
      freight: 9500,
      advance: { amount: 5000, day: -7, time: '06:30', returned: true },
      spends: [
        { category: 'Fuel', amount: 3213, day: -7, time: '08:00', from: 'advance', litres: 34, station: 'HPCL, Perundurai' },
        { category: 'Toll & Parking', amount: 450, day: -7, time: '09:00', from: 'advance' },
        { category: 'Bata', amount: 400, day: -7, time: '15:00', from: 'advance', note: '1 day × 400 (company rate)' },
      ],
    },
    {
      ref: 'TRP-T1009', customer: 'kovai', driver: 'senthil', truck: 'TN 28 BK 7812', status: TripStatus.InTransit,
      from: PLACES.hosur, to: PLACES.namakkal, start: [0, '05:00'], end: [0, '14:00'],
      actualStart: [0, '05:20'],
      pickup: { arrive: [0, '04:40'], leave: [0, '05:20'] },
      drop: { planned: [0, '14:00'] },
      freight: 14500,
      advance: { amount: 10000, day: 0, time: '04:30' },
      spends: [{ category: 'Fuel', amount: 5953.5, day: 0, time: '06:10', from: 'advance', litres: 63, station: 'BPCL, Krishnagiri' }],
    },
    {
      ref: 'TRP-T0990', customer: 'kongu', driver: 'palani', truck: 'TN 39 CB 1056', status: TripStatus.Completed,
      from: PLACES.tiruppur, to: PLACES.hyderabad, start: [-14, '18:00'], end: [-12, '12:00'],
      actualStart: [-14, '18:30'], actualEnd: [-11, '09:30'],
      pickup: { arrive: [-14, '17:40'], leave: [-14, '18:30'] },
      drop: { planned: [-12, '12:00'], arrive: [-12, '16:45'], leave: [-11, '09:30'] },
      freight: 62000,
      advance: { amount: 30000, day: -14, time: '17:00' },
      spends: [
        { category: 'Fuel', amount: 12285, day: -14, time: '20:00', from: 'advance', litres: 130, station: 'IOCL, Salem' },
        { category: 'Fuel', amount: 8505, day: -13, time: '11:00', from: 'advance', litres: 90, station: 'HPCL, Kurnool' },
        { category: 'Toll & Parking', amount: 4600, day: -12, time: '08:00', from: 'advance' },
        { category: 'Bata', amount: 1350, day: -11, time: '10:00', from: 'advance', note: '3 days × 450' },
        { category: 'Other', amount: 1200, day: -13, time: '02:00', from: 'own', note: 'RTO checkpost, AP border' },
      ],
    },
  ];

  // TRP-T1009 is shown "on the road right now": move it so it left the yard about 3½ hours before the load (its last GPS point is then just now).
  {
    const realNow = (Date.now() - at(0, '00:00').getTime()) / 60_000;
    const nowMin = realNow >= 0 && realNow < 1440 ? realNow : 720;
    const t1009 = trips.find((t) => t.ref === 'TRP-T1009')!;
    const toMin = ([d, hm]: [number, string]) => d * 1440 + Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
    const by = Math.round(nowMin - 215 - toMin(t1009.actualStart!));
    const mv = (x: [number, string]): [number, string] => dt(toMin(x) + by);
    t1009.start = mv(t1009.start); t1009.end = mv(t1009.end); t1009.actualStart = mv(t1009.actualStart!);
    t1009.pickup = { arrive: mv(t1009.pickup!.arrive), leave: mv(t1009.pickup!.leave) };
    t1009.drop = { planned: mv(t1009.drop!.planned) };
    t1009.advance = { ...t1009.advance!, ...(([day, time]) => ({ day, time }))(mv([t1009.advance!.day, t1009.advance!.time])) };
    t1009.spends = t1009.spends.map((x) => ({ ...x, ...(([day, time]) => ({ day, time }))(mv([x.day, x.time])) }));
    TRAILS_ALL['TRP-T1009'] = TRAILS['TRP-T1009'].map(([d, hm, lat, lng, k]) => { const [d2, hm2] = mv([d, hm]); return [d2, hm2, lat, lng, k]; });
  }
  let refNo = 0;
  const generated = generateTrips(FLEET, 400, () => `TRP-T${String(++refNo).padStart(4, '0')}`);
  // Oldest first, so ref numbers and expense numbers run with the calendar
  generated.trips.sort((a, b) => at(...a.start).getTime() - at(...b.start).getTime());
  generated.trips.forEach((t, i) => { const fresh = `TRP-T${String(i + 1).padStart(4, '0')}`; if (generated.trails[t.ref]) { generated.trails[fresh] = generated.trails[t.ref]; delete generated.trails[t.ref]; } t.ref = fresh; });
  // Hand-written trips keep their numbers (T0990–T1009); generated ones run from T0001
  if (generated.trips.length >= 990) throw new Error('Too many generated trips for the T0001–T0989 range');
  Object.assign(TRAILS_ALL, { 'TRP-T1007': TRAILS['TRP-T1007'] }, generated.trails);
  trips.push(...generated.trips);

  for (const t of trips) {
    const trip = await prisma.trip.create({
      data: {
        ref_id: t.ref, customerId: customers[t.customer], driverId: drivers[t.driver], vehicleId: trucks[t.truck], status: t.status,
        planned_start: at(...t.start), planned_end: at(...t.end),
        actual_start: t.actualStart ? at(...t.actualStart) : null, actual_end: t.actualEnd ? at(...t.actualEnd) : null,
        planned_distance: t.km ?? null, billing_amount: new Prisma.Decimal(t.freight), driver_payout: new Prisma.Decimal(0),
        created_by: by,
      },
    });
    await prisma.tripStop.create({
      data: {
        tripId: trip.id, stop_sequence: 1, stop_type: StopType.Pickup,
        location_name: t.from.name, location_address: t.from.address, location_lat: t.from.lat, location_lng: t.from.lng, location_coordinate_precision: 'EXACT',
        planned_arrival: at(...t.start), actual_arrival: t.pickup ? at(...t.pickup.arrive) : null, actual_departure: t.pickup ? at(...t.pickup.leave) : null,
        created_by: by,
      },
    });
    await prisma.tripStop.create({
      data: {
        tripId: trip.id, stop_sequence: 2, stop_type: StopType.Dropoff,
        location_name: t.to.name, location_address: t.to.address, location_lat: t.to.lat, location_lng: t.to.lng, location_coordinate_precision: 'EXACT',
        planned_arrival: t.drop ? at(...t.drop.planned) : at(...t.end),
        actual_arrival: t.drop?.arrive ? at(...t.drop.arrive) : null, actual_departure: t.drop?.leave ? at(...t.drop.leave) : null,
        created_by: by,
      },
    });

    let advanceId: string | null = null;
    let spentFromAdvance = 0;
    if (t.advance) {
      advSeq += 1;
      const adv = await prisma.advance.create({
        data: {
          ref_id: `ADV-T${String(advSeq).padStart(3, '0')}`, party_type: 'Employee', party_id: drivers[t.driver], direction: 'Paid',
          amount: new Prisma.Decimal(t.advance.amount), remaining_amount: new Prisma.Decimal(t.advance.amount),
          advance_date: at(t.advance.day, t.advance.time), currency: 'INR', memo: t.advance.memo ?? `Trip ${t.ref} – cash to driver`,
          accountId: cash.id, tripId: trip.id, created_by: by,
        },
      });
      advanceId = adv.id;
    }
    for (const s of t.spends) {
      expSeq += 1;
      const fromAdv = s.from === 'advance' && advanceId;
      if (fromAdv) spentFromAdvance += s.amount;
      await prisma.expense.create({
        data: {
          ref_id: `EXP-T${String(expSeq).padStart(3, '0')}`, category: s.category, amount: new Prisma.Decimal(s.amount), currency: 'INR',
          expense_date: at(s.day, s.time), description: s.note ?? null,
          status: s.from === 'own' && !s.settled ? 'Pending' : 'Paid',
          paid_by_driver: s.from !== 'office', advanceId: fromAdv ? advanceId : null,
          paymentAccountId: s.from === 'office' ? cash.id : null,
          tripId: trip.id, driverId: drivers[t.driver], vehicleId: trucks[t.truck],
          fuel_litres: s.litres != null ? new Prisma.Decimal(s.litres) : null,
          fuel_price_per_litre: s.litres != null ? new Prisma.Decimal(94.5) : null,
          station: s.station ?? null, bill_paid_date: s.from === 'own' && !s.settled ? null : at(s.day, s.time),
          created_by: by,
        },
      });
    }
    if (t.advance && advanceId) {
      // What the driver spent from it counts as applied; a returned advance has nothing left with the driver.
      const left = t.advance.returned ? 0 : Math.round((t.advance.amount - spentFromAdvance) * 100) / 100;
      const applied = Math.round(spentFromAdvance * 100) / 100;
      await prisma.advance.update({
        where: { id: advanceId },
        data: {
          applied_amount: new Prisma.Decimal(applied),
          remaining_amount: new Prisma.Decimal(left),
          status: left <= 0 ? 'FullyApplied' : applied > 0 ? 'PartiallyApplied' : 'Open',
        },
      });
    }
    // A GPS trail for trips on the road, so the map shows where the truck is
    const trail = TRAILS_ALL[t.ref];
    if (trail) {
      await prisma.tripLocation.createMany({
        data: trail.map(([day, time, lat, lng, kph]) => ({ tripId: trip.id, lat, lng, speed_kph: kph, recordedAt: at(day, time), source: 'driver' })),
      });
    }
    if (!t.ref.startsWith('TRP-T0') || Number(t.ref.slice(5)) >= 990) log(`${t.ref}  ${t.from.name} → ${t.to.name}  (${t.status})`);
  }

  log(`… and ${generated.trips.length} more trips of history`);
  // Invoices, payments and the ledger, so Profit & Loss and the other reports have numbers
  const books = await postTamilNaduBooks(new Date(), log);
  return { customers: Object.keys(customers).length, trucks: Object.keys(trucks).length, drivers: Object.keys(drivers).length, trips: trips.length, today: TODAY, invoices: books.invoices };
}
