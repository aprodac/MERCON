/** Needs a database (DATABASE_URL). Feedback as a conversation: replies, "is it fixed?", error details for Linaul only. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../db';
import { addFeedbackMessage, countFeedback, createFeedback, getFeedback, listFeedback } from '../controllers/feedbackController';
import { createFeedbackBody } from '../schemas';

const tag = `fb${Date.now()}`;
type Who = { id: string; username: string; isSuperAdmin: boolean };

describe('Feedback conversation (db)', () => {
  let sender: Who, colleague: Who, linaul: Who, id = '';
  const call = async (fn: any, user: Who, body: object = {}, query: object = {}) => {
    const out: any = { code: 200 };
    const res: any = { headersSent: false, json: (p: any) => { res.headersSent = true; Object.assign(out, p); return res; }, status: (c: number) => { out.code = c; return res; } };
    await fn({ params: { id }, body, query, files: [], user } as any, res);
    return out;
  };
  const say = (user: Who, body: object) => call(addFeedbackMessage, user, { message: '', ...body });
  const titles = async (user: Who) => (await prisma.notification.findMany({ where: { userId: user.id, entity_id: id }, orderBy: { createdAt: 'asc' } })).map((n) => n.title);

  before(async () => {
    const user = async (n: string, isSuperAdmin: boolean): Promise<Who> => {
      const u = await prisma.user.create({ data: { username: `${tag}-${n}`, email: `${tag}-${n}@example.test`, password_hash: 'x', name: n, role: 'Operator', isSuperAdmin } as any });
      return { id: u.id, username: u.username!, isSuperAdmin };
    };
    [sender, colleague, linaul] = [await user('sender', false), await user('colleague', false), await user('linaul', true)];
    const errors = [{ at: new Date().toISOString(), route: '/trips', message: 'Failed', status: 500 }];
    id = (await call(createFeedback, sender, { message: 'It broke', errors })).data.id;
  });
  after(async () => {
    const users = [sender, colleague, linaul].map((u) => u.id);
    await prisma.notification.deleteMany({ where: { entity_id: id } });
    await prisma.feedback.deleteMany({ where: { created_by_id: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('error details reach superadmins only', async () => {
    assert.equal((await call(getFeedback, linaul)).data.errors[0].status, 500);
    assert.equal((await call(getFeedback, sender)).data.errors, null);
    const row = (await call(listFeedback, colleague, {}, { page: 1, per_page: 100 })).data.items.find((f: any) => f.id === id);
    assert.equal(row.errors, null);
  });

  it('unreadable error details never stop the feedback', () => {
    for (const errors of ['not json', '[{"x":1}]', undefined]) assert.equal(createFeedbackBody.parse({ message: 'Hi', errors }).errors, undefined);
  });

  it('replies go both ways and tell the others', async () => {
    assert.equal((await say(linaul, { message: 'Which trip?' })).code, 201);
    assert.equal((await say(sender, { message: 'TRP-1' })).code, 201);
    assert.equal((await say(sender, {})).code, 400, 'nothing written');
    const { messages } = (await call(getFeedback, sender)).data;
    assert.deepEqual(messages.map((m: any) => [m.message, m.from_team]), [['Which trip?', true], ['TRP-1', false]]);
    assert.ok((await titles(sender)).some((t) => t.includes('replied on your feedback')));
    assert.deepEqual(await titles(colleague), [], 'not part of it');
  });

  it('counts what needs each person, and reading clears it', async () => {
    const row = async (u: Who) => (await call(listFeedback, u, {}, { page: 1, per_page: 100 })).data.items.find((f: any) => f.id === id);
    const count = async (u: Who) => (await call(countFeedback, u)).data.count;
    await say(linaul, { message: 'Still there?' });
    assert.equal((await row(sender)).needs_me, true);
    const before = await count(sender);
    await call(getFeedback, sender);
    assert.equal(await count(sender), before - 1);
    assert.equal((await row(sender)).needs_me, false);
    await call(getFeedback, linaul);
    assert.equal((await row(linaul)).needs_me, true, 'read, but still open');
    assert.equal(await count(colleague), 0, 'not part of it');
  });

  it('only the superadmin moves the status, only the sender answers "is it fixed?"', async () => {
    assert.equal((await say(sender, { event: 'Fixed' })).code, 403);
    assert.equal((await say(sender, { event: 'Confirmed' })).code, 409, 'not fixed yet');
    assert.equal((await say(linaul, { event: 'Fixed' })).code, 201);
    assert.equal((await say(linaul, { event: 'Fixed' })).code, 409, 'already fixed');
    assert.ok((await titles(sender)).some((t) => t.endsWith('is fixed. Does it work now?')));
    assert.equal((await say(colleague, { event: 'Confirmed' })).code, 403);
    assert.equal((await say(linaul, { event: 'Reopened' })).code, 403);
  });

  it('"still a problem" opens it again; "yes, works" closes it for good', async () => {
    let r = await say(sender, { event: 'Reopened', message: 'Same error' });
    assert.deepEqual([r.data.status, r.data.fixed_at], ['Open', null]);
    assert.ok((await titles(linaul)).some((t) => t.includes('still a problem')));
    await say(linaul, { event: 'Fixed' });
    r = await say(sender, { event: 'Confirmed' });
    assert.equal(r.data.status, 'Fixed');
    assert.ok(r.data.confirmed_at);
    assert.equal((await say(sender, { event: 'Reopened' })).code, 409);
  });

  it('two different steps at once: one wins', async () => {
    await say(linaul, { event: 'Open' });
    const codes = (await Promise.all([say(linaul, { event: 'Fixed' }), say(linaul, { event: 'Acknowledged' })])).map((r) => r.code).sort();
    assert.ok(codes[0] === 201 && [201, 409].includes(codes[1]));
    const f = await prisma.feedback.findUniqueOrThrow({ where: { id }, include: { messages: { where: { event: { not: null } }, orderBy: { createdAt: 'desc' }, take: 1 } } });
    assert.equal(f.status, f.messages[0].event);
  });
});
