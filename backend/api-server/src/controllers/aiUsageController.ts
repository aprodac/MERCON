/**
 * Settings → AI usage (web dashboard, Admin): what the Gemini calls cost.
 *
 *   GET /ai-usage/summary — totals, a series by day / week / month, and the cost
 *                           split by feature, source, model, user, trip and customer
 *   GET /ai-usage/calls   — the calls themselves, newest first, paginated
 *
 * Both take the same filters: from / to (YYYY-MM-DD in the deployment's timezone,
 * both days included), feature, source, model, user, trip (id or TRP-…), customer.
 * Costs are in USD as saved on each row; the page converts to SAR / INR.
 */
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { isUuid } from '../utils/uuid';
import { deploymentTimezone } from '../services/sameDayTrips';
import { localDateToUtc } from './financeReportsController';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: unknown) => (typeof v === 'string' && v.trim() && v !== 'all' ? v.trim() : null);

/** The filters, as a where clause. null when a trip / customer filter matches nothing. */
async function whereOf(q: Request['query'], tz: string): Promise<Prisma.AiUsageWhereInput | null> {
  const where: Prisma.AiUsageWhereInput = {};
  const from = one(q.from);
  const to = one(q.to);
  if ((from && DAY_RE.test(from)) || (to && DAY_RE.test(to))) {
    where.createdAt = {
      ...(from && DAY_RE.test(from) ? { gte: localDateToUtc(from, tz, false) } : {}),
      ...(to && DAY_RE.test(to) ? { lte: localDateToUtc(to, tz, true) } : {}),
    };
  }
  const feature = one(q.feature);
  const source = one(q.source);
  const model = one(q.model);
  const user = one(q.user);
  if (feature) where.feature = feature;
  if (source) where.source = source === 'none' ? null : source;
  if (model) where.model = model;
  if (user) where.userId = user === 'none' ? null : isUuid(user) ? user : '00000000-0000-0000-0000-000000000000';

  const tripIds: string[][] = [];
  const trip = one(q.trip);
  if (trip) {
    const found = isUuid(trip)
      ? [trip]
      : (await prisma.trip.findMany({ where: { ref_id: { contains: trip, mode: 'insensitive' } }, select: { id: true }, take: 200 })).map((t) => t.id);
    tripIds.push(found);
  }
  const customer = one(q.customer);
  if (customer && isUuid(customer)) {
    tripIds.push((await prisma.trip.findMany({ where: { customerId: customer }, select: { id: true } })).map((t) => t.id));
  }
  if (tripIds.length) {
    const ids = tripIds.reduce((a, b) => a.filter((x) => b.includes(x)));
    if (!ids.length) return null;
    where.tripId = { in: ids };
  }
  return where;
}

/** "2026-11-04" for a day; the Monday for a week; "2026-11" for a month — in the deployment's timezone. */
function bucketOf(d: Date, group: string, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  if (group === 'month') return parts.slice(0, 7);
  if (group === 'week') {
    const local = new Date(`${parts}T00:00:00Z`);
    const back = (local.getUTCDay() + 6) % 7; // Monday = 0
    return new Date(local.getTime() - back * 86_400_000).toISOString().slice(0, 10);
  }
  return parts;
}

/** Every bucket from the first to the last day, so days without calls show as 0. */
function bucketsBetween(from: string, to: string, group: string): string[] {
  const out: string[] = [];
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  for (let t = start.getTime(); t <= end.getTime() && out.length < 800; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    const key = group === 'month' ? day.slice(0, 7) : group === 'week' ? bucketOf(new Date(`${day}T12:00:00Z`), 'week', 'UTC') : day;
    if (out[out.length - 1] !== key && !out.includes(key)) out.push(key);
  }
  return out;
}

interface Acc { calls: number; input_tokens: number; output_tokens: number; cost_usd: number }
const acc = (): Acc => ({ calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 });
const add = (a: Acc, r: { input_tokens: number; output_tokens: number; cost_usd: Prisma.Decimal }) => {
  a.calls += 1;
  a.input_tokens += r.input_tokens;
  a.output_tokens += r.output_tokens;
  a.cost_usd += Number(r.cost_usd);
};
const ranked = <T extends object>(m: Map<string, Acc>, extra: (key: string) => T) =>
  [...m.entries()].map(([key, a]) => ({ key, ...a, ...extra(key) })).sort((x, y) => y.cost_usd - x.cost_usd);

export const getAiUsageSummary = async (req: Request, res: Response) => {
  try {
    const tz = await deploymentTimezone();
    const group = ['week', 'month'].includes(String(req.query.group)) ? String(req.query.group) : 'day';
    const where = await whereOf(req.query, tz);
    const rows = where
      ? await prisma.aiUsage.findMany({
          where,
          select: { createdAt: true, feature: true, source: true, model: true, input_tokens: true, output_tokens: true, cost_usd: true, tripId: true, userId: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    const totals = acc();
    const series = new Map<string, Acc>();
    const byFeature = new Map<string, Acc>();
    const bySource = new Map<string, Acc>();
    const byModel = new Map<string, Acc>();
    const byUser = new Map<string, Acc>();
    const byTrip = new Map<string, Acc>();
    const bump = (m: Map<string, Acc>, k: string, r: (typeof rows)[number]) => { if (!m.has(k)) m.set(k, acc()); add(m.get(k)!, r); };
    for (const r of rows) {
      add(totals, r);
      bump(series, bucketOf(r.createdAt, group, tz), r);
      bump(byFeature, r.feature, r);
      bump(bySource, r.source ?? 'none', r);
      bump(byModel, r.model, r);
      bump(byUser, r.userId ?? 'none', r);
      if (r.tripId) bump(byTrip, r.tripId, r);
    }

    // Names for users, trips and customers.
    const userIds = [...byUser.keys()].filter(isUuid);
    const tripIds = [...byTrip.keys()];
    const [users, trips] = await Promise.all([
      userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true, name: true } }) : [],
      tripIds.length ? prisma.trip.findMany({ where: { id: { in: tripIds } }, select: { id: true, ref_id: true, customer: { select: { id: true, name: true } } } }) : [],
    ]);
    const userName = (id: string) => {
      if (id === 'none') return 'Automatic (on upload)';
      const u = (users as any[]).find((x) => x.id === id);
      return u ? u.name || u.username : 'Unknown user';
    };
    const tripOf = (id: string) => (trips as any[]).find((t) => t.id === id);
    const byCustomer = new Map<string, Acc & { name: string }>();
    for (const [id, a] of byTrip) {
      const c = tripOf(id)?.customer;
      const k = c?.id ?? 'none';
      const cur = byCustomer.get(k) ?? { ...acc(), name: c?.name ?? 'No trip customer' };
      cur.calls += a.calls; cur.input_tokens += a.input_tokens; cur.output_tokens += a.output_tokens; cur.cost_usd += a.cost_usd;
      byCustomer.set(k, cur);
    }

    // Dropdown choices: every value ever seen, not just in this range.
    const [features, sources, models, everyUser] = await Promise.all([
      prisma.aiUsage.findMany({ distinct: ['feature'], select: { feature: true } }),
      prisma.aiUsage.findMany({ distinct: ['source'], select: { source: true } }),
      prisma.aiUsage.findMany({ distinct: ['model'], select: { model: true } }),
      prisma.aiUsage.findMany({ distinct: ['userId'], select: { userId: true } }),
    ]);
    const everyTrip = await prisma.aiUsage.findMany({ where: { tripId: { not: null } }, distinct: ['tripId'], select: { tripId: true } });
    const optionCustomers = everyTrip.length
      ? await prisma.customer.findMany({ where: { trips: { some: { id: { in: everyTrip.map((t) => t.tripId!) } } } }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
      : [];
    const optionUserIds = everyUser.map((u) => u.userId).filter((x): x is string => !!x && isUuid(x));
    const optionUsers = optionUserIds.length
      ? await prisma.user.findMany({ where: { id: { in: optionUserIds } }, select: { id: true, username: true, name: true } })
      : [];

    const from = one(req.query.from);
    const to = one(req.query.to);
    const keys = from && to && DAY_RE.test(from) && DAY_RE.test(to) ? bucketsBetween(from, to, group) : [...series.keys()];
    const distinctTrips = byTrip.size;

    res.json({
      success: true,
      data: {
        timezone: tz,
        group,
        totals: { ...totals, trips: distinctTrips },
        series: keys.map((k) => ({ key: k, ...(series.get(k) ?? acc()) })),
        by_feature: ranked(byFeature, () => ({})),
        by_source: ranked(bySource, () => ({})),
        by_model: ranked(byModel, () => ({})),
        by_user: ranked(byUser, (k) => ({ name: userName(k) })),
        by_trip: ranked(byTrip, (k) => ({ ref: tripOf(k)?.ref_id ?? null, customer: tripOf(k)?.customer?.name ?? null })).slice(0, 20),
        by_customer: [...byCustomer.entries()].map(([key, a]) => ({ key, ...a })).sort((x, y) => y.cost_usd - x.cost_usd).slice(0, 20),
        options: {
          features: features.map((f) => f.feature),
          sources: sources.map((s) => s.source ?? 'none'),
          models: models.map((m) => m.model),
          customers: optionCustomers,
          users: [
            ...(everyUser.some((u) => !u.userId) ? [{ id: 'none', name: 'Automatic (on upload)' }] : []),
            ...(optionUsers as any[]).map((u) => ({ id: u.id, name: u.name || u.username })),
          ],
        },
      },
    });
  } catch (error) {
    logger.error({ err: error }, 'getAiUsageSummary error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not load AI usage' } });
  }
};

export const getAiUsageCalls = async (req: Request, res: Response) => {
  try {
    const tz = await deploymentTimezone();
    const perPage = Math.min(5000, Math.max(1, Number(req.query.per_page) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const where = await whereOf(req.query, tz);
    if (!where) return res.json({ success: true, data: [], meta: { total: 0, page, per_page: perPage } });
    const [total, rows] = await Promise.all([
      prisma.aiUsage.count({ where }),
      prisma.aiUsage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * perPage, take: perPage }),
    ]);
    const tripIds = [...new Set(rows.map((r) => r.tripId).filter((x): x is string => !!x))];
    const userIds = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
    const [trips, users] = await Promise.all([
      tripIds.length ? prisma.trip.findMany({ where: { id: { in: tripIds } }, select: { id: true, ref_id: true, customer: { select: { name: true } } } }) : [],
      userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true, name: true } }) : [],
    ]);
    res.json({
      success: true,
      data: rows.map((r) => {
        const t = (trips as any[]).find((x) => x.id === r.tripId);
        const u = (users as any[]).find((x) => x.id === r.userId);
        return {
          id: r.id,
          at: r.createdAt,
          feature: r.feature,
          source: r.source,
          model: r.model,
          input_tokens: r.input_tokens,
          output_tokens: r.output_tokens,
          cost_usd: Number(r.cost_usd),
          trip: t ? { id: t.id, ref: t.ref_id, customer: t.customer?.name ?? null } : null,
          document_id: r.documentId,
          user: u ? u.name || u.username : r.userId ? 'Unknown user' : null,
        };
      }),
      meta: { total, page, per_page: perPage },
    });
  } catch (error) {
    logger.error({ err: error }, 'getAiUsageCalls error:');
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Could not load AI calls' } });
  }
};
