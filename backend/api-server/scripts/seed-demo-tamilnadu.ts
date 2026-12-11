/**
 * Tamil Nadu sales demo — a small Namakkal fleet with real-looking trip kanakku:
 * vaadagai (freight), driver advance, diesel, toll, bata and the driver's balance.
 * For demo.linaul.com and local demos only.
 *
 * **This is not the production seed.** `prisma/seed.ts` creates accounts only; this
 * file creates fictional customers, drivers, trucks and trips. Same guard rules as
 * seed-demo-local.ts:
 *   - refuses a non-local database unless DEMO_ALLOW_REMOTE=yes-i-understand;
 *   - deletes nothing unless DEMO_RESET=yes (local only);
 *   - every row it writes carries created_by = DEMO_MARKER, so `demo:purge` can
 *     remove exactly what it added.
 *
 *   npm run seed:demo:tn -w @mercon/api-server
 *
 * It also switches the company settings to India: INR, Asia/Kolkata, +91, a company
 * bata rate of ₹400/day and diesel at ₹94.50/litre.
 *
 * Dates are fixed around 11 Dec 2026 (the first demo). Shift DEMO_TODAY to move them.
 */
import { PrismaClient, TripStatus, StopType, AssetType, AccountType, Prisma } from '@prisma/client';
import { DEMO_MARKER } from './demo-marker';

const DB = process.env.DATABASE_URL ?? '';
const isLocal = /@(localhost|127\.0\.0\.1|host\.docker\.internal)[:/]/.test(DB);
const REMOTE_OK = process.env.DEMO_ALLOW_REMOTE === 'yes-i-understand';
if (!DB) { console.error('Refusing to run: DATABASE_URL is unset.'); process.exit(1); }
if (!isLocal && !REMOTE_OK) {
  console.error('Refusing to run against a non-local database. Only for an empty demo database:\n  DEMO_ALLOW_REMOTE=yes-i-understand npm run seed:demo:tn');
  process.exit(1);
}
const WIPE_FIRST = process.env.DEMO_RESET === 'yes';
if (WIPE_FIRST && !isLocal) { console.error('DEMO_RESET=yes only works on a local database.'); process.exit(1); }

const prisma = new PrismaClient();
const by = DEMO_MARKER;

// IST wall-clock → Date. Offsets are days from DEMO_TODAY (default 2026-12-11).
const TODAY = process.env.DEMO_TODAY ?? '2026-12-11';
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

async function wipe() {
  console.log('DEMO_RESET=yes — clearing operational and finance tables first…');
  await prisma.expense.deleteMany({});
  await prisma.advanceApplication.deleteMany({});
  await prisma.advance.deleteMany({});
  await prisma.tripLocation.deleteMany({}).catch(() => undefined);
  await prisma.tripCharge.deleteMany({}).catch(() => undefined);
  await prisma.tripStop.deleteMany({});
  await prisma.trip.deleteMany({});
  await prisma.customer.deleteMany({});
  await prisma.driver.deleteMany({});
  await prisma.vehicle.deleteMany({});
  await prisma.account.deleteMany({ where: { created_by: by } });
}

async function account(code: string, name: string, type: AccountType) {
  const found = await prisma.account.findFirst({ where: { account_code: code } });
  if (found) return found;
  return prisma.account.create({ data: { account_code: code, name, account_type: type, created_by: by } });
}

let expSeq = 0;
let advSeq = 0;

interface Spend { category: string; amount: number; day: number; time: string; from: 'advance' | 'own' | 'office'; note?: string; litres?: number; station?: string }
interface TripSpec {
  ref: string; customer: string; driver: string; truck: string; status: TripStatus;
  from: Place; to: Place; start: [number, string]; end: [number, string];
  actualStart?: [number, string]; actualEnd?: [number, string];
  pickup?: { arrive: [number, string]; leave: [number, string] };
  drop?: { planned: [number, string]; arrive?: [number, string]; leave?: [number, string] };
  freight: number; advance?: { amount: number; day: number; time: string; returned?: boolean; memo?: string };
  spends: Spend[];
}

async function main() {
  console.log(`Tamil Nadu demo → ${DB.replace(/:[^:@/]*@/, ':***@')}`);
  if (WIPE_FIRST) await wipe();
  else console.log(`additive — every row tagged created_by=${by}; remove with: npm run demo:purge`);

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
        { category: 'Bata', amount: 1800, day: -11, time: '10:00', from: 'advance', note: '4 days × 450' },
        { category: 'Other', amount: 1200, day: -13, time: '02:00', from: 'own', note: 'RTO checkpost, AP border' },
      ],
    },
  ];

  for (const t of trips) {
    const trip = await prisma.trip.create({
      data: {
        ref_id: t.ref, customerId: customers[t.customer], driverId: drivers[t.driver], vehicleId: trucks[t.truck], status: t.status,
        planned_start: at(...t.start), planned_end: at(...t.end),
        actual_start: t.actualStart ? at(...t.actualStart) : null, actual_end: t.actualEnd ? at(...t.actualEnd) : null,
        billing_amount: new Prisma.Decimal(t.freight), driver_payout: new Prisma.Decimal(0),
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
          status: s.from === 'own' ? 'Pending' : 'Paid',
          paid_by_driver: s.from !== 'office', advanceId: fromAdv ? advanceId : null,
          paymentAccountId: s.from === 'office' ? cash.id : null,
          tripId: trip.id, driverId: drivers[t.driver], vehicleId: trucks[t.truck],
          fuel_litres: s.litres != null ? new Prisma.Decimal(s.litres) : null,
          fuel_price_per_litre: s.litres != null ? new Prisma.Decimal(94.5) : null,
          station: s.station ?? null, bill_paid_date: s.from === 'own' ? null : at(s.day, s.time),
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
    const trail = TRAILS[t.ref];
    if (trail) {
      await prisma.tripLocation.createMany({
        data: trail.map(([day, time, lat, lng, kph]) => ({ tripId: trip.id, lat, lng, speed_kph: kph, recordedAt: at(day, time), source: 'driver' })),
      });
    }
    console.log(`  ✓ ${t.ref}  ${t.from.name} → ${t.to.name}  (${t.status})`);
  }

  console.log('✅ Tamil Nadu demo data ready.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
