import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { companyShortName, isMerconClient, MERCON_CR_NUMBER, MERCON_VAT_NUMBER } from '@mercon/shared-types';
import { monthsOf, STARTER_ACCOUNTS } from '../services/starterBooks';
import { companyText, filePrefix, officeName, savedCompanyName, settingsDefaults } from './companyIdentity';
import { letterheadColor, withLetterhead } from './merconLetterhead';

const before = process.env.CLIENT_NAME;
afterEach(() => { if (before === undefined) delete process.env.CLIENT_NAME; else process.env.CLIENT_NAME = before; });
const blank = { nameEn: 'X', nameAr: null, vatNumber: null, crNumber: null, logoUrl: null, headerUrl: null, footerUrl: null, stampUrl: null, address: null, phone: null, email: null, website: null };

test('only mercon, its dev copy and an unnamed machine are Mercon', () => {
  for (const c of ['mercon', 'dev', 'MERCON', '', undefined]) assert.equal(isMerconClient(c), true, String(c));
  for (const c of ['linaul', 'mmt', 'mercon-2']) assert.equal(isMerconClient(c), false, c);
});

test('Mercon keeps its details, texts and orange', () => {
  process.env.CLIENT_NAME = 'mercon';
  assert.equal(settingsDefaults().vatNumber, MERCON_VAT_NUMBER);
  assert.equal(settingsDefaults().crNumber, MERCON_CR_NUMBER);
  assert.equal(companyText('MERCON LOGISTICS', 'Anything'), 'MERCON LOGISTICS');
  assert.equal(officeName(), 'the MERCON office');
  assert.equal(filePrefix('x'), 'MERCON');
  assert.equal(letterheadColor('#0E7490'), null);
  assert.equal(withLetterhead({ ...blank, nameEn: 'MERCON Operations Ltd.' }).vatNumber, MERCON_VAT_NUMBER);
});

test('another company never gets them, even under a Mercon-like name', () => {
  process.env.CLIENT_NAME = 'rayyan';
  assert.doesNotMatch(JSON.stringify(settingsDefaults()), /mercon|3127|10091/i);
  assert.equal(companyText('MERCON', 'Al Rayyan Co.'), 'Al Rayyan Co.');
  assert.equal(companyText('MERCON', 'Your Company'), 'Our company');
  assert.equal(savedCompanyName('MERCON Operations Ltd.'), null);
  assert.equal(officeName(), 'the office');
  assert.equal(letterheadColor('#0E7490'), '#0E7490');
  const c = withLetterhead({ ...blank, nameEn: 'MERCON Operations Ltd.' });
  assert.deepEqual([c.vatNumber, c.crNumber, c.headerUrl, c.stampUrl], [null, null, null, null]);
});

test('short names drop the legal ending only', () => {
  assert.equal(companyShortName('Al Rayyan Logistics Co. Ltd.'), 'Al Rayyan Logistics');
  assert.equal(companyShortName('Maal Amal Mudun Company'), 'Maal Amal Mudun');
  assert.equal(companyShortName('Co.'), 'Co.');
});

test('starter books: no account twice, and the months meet with no gap', () => {
  assert.equal(new Set(STARTER_ACCOUNTS.map(([c]) => c)).size, STARTER_ACCOUNTS.length);
  const m = monthsOf(2027, 'Asia/Riyadh');
  assert.equal(m.length, 12);
  assert.equal(m[0].start_date.toISOString(), '2026-12-31T21:00:00.000Z');
  assert.equal(m[11].end_date.toISOString(), '2027-12-31T20:59:59.999Z');
  for (let i = 1; i < 12; i++) assert.equal(m[i].start_date.getTime() - m[i - 1].end_date.getTime(), 1);
  assert.equal(monthsOf(2028, 'Asia/Riyadh')[1].end_date.toISOString(), '2028-02-29T20:59:59.999Z');
});
