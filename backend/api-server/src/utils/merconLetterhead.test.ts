import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { withLetterhead } from './merconLetterhead';

const none = { nameEn: 'MERCON Operations Ltd.', nameAr: null, vatNumber: null, crNumber: null, logoUrl: null, headerUrl: null, footerUrl: null, stampUrl: null, address: null, phone: null, email: null, website: null };

test('MERCON gets its own letterhead, stamp and VAT number, and the files exist', () => {
  const c = withLetterhead(none);
  assert.ok(c.vatNumber && c.crNumber && c.nameAr);
  for (const u of [c.headerUrl, c.footerUrl, c.stampUrl]) assert.ok(fs.existsSync(path.resolve(__dirname, '../../assets/letterhead', u!.replace('bundled:', ''))), String(u));
});
test('what is saved in Settings wins', () => assert.equal(withLetterhead({ ...none, headerUrl: '/uploads/a.png' }).headerUrl, '/uploads/a.png'));
test('another company, or another VAT number, never gets it', () => {
  assert.equal(withLetterhead({ ...none, nameEn: 'Linaul Demo' }).stampUrl, null);
  assert.equal(withLetterhead({ ...none, vatNumber: '300000000000003' }).headerUrl, null);
});
