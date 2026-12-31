/** Run: npx tsx src/features/help/guides.test.ts */
declare const require: (m: string) => any; // node's test runner (this file runs under tsx)
declare const __dirname: string;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
import { AREAS, FIRST_STEPS, PAGE_GUIDES } from './guides';

const src = path.join(__dirname, '../..');
const read = (dir: string): string => fs.readdirSync(dir, { withFileTypes: true })
  .map((e: any) => (e.isDirectory() ? read(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.startsWith('guides') ? fs.readFileSync(path.join(dir, e.name), 'utf8') : '')).join('\n');
const code = read(src);

test('every page in the menu has a guide', () => {
  const menu: string = fs.readFileSync(path.join(src, 'components/OperatorSidebarDrawer.tsx'), 'utf8');
  const routes = [...menu.matchAll(/label: '[^']+', route: '([^']+)'/g)].map((m) => m[1]).filter((r) => r !== '/help');
  assert.ok(routes.length > 20);
  assert.deepEqual(routes.filter((r) => !PAGE_GUIDES[r]), []);
});

test('every guide belongs to a page that exists, in a known area', () => {
  for (const [route, g] of Object.entries(PAGE_GUIDES)) {
    assert.ok(fs.existsSync(path.join(src, 'app', `${route === '/' ? 'index' : route.slice(1)}.tsx`)), route);
    assert.ok(AREAS.includes(g.area), route);
  }
});

test('the first pages can be walked through', () => assert.deepEqual(FIRST_STEPS.filter((r) => !PAGE_GUIDES[r]?.parts?.length), []));

test('every part of a walkthrough is named by some screen', () => {
  for (const [route, g] of Object.entries(PAGE_GUIDES)) for (const { part } of g.parts ?? []) {
    const label = part.startsWith('action:') ? part.slice(7) : null;
    const known = label ? code.includes(`label: '${label}'`) || code.includes(`'${label}'`) : code.includes(`useTourPart('${part}')`) || code.includes(`name="${part}"`) || code.includes(`part="${part}"`);
    assert.ok(known, `${route}: ${part}`);
  }
});
