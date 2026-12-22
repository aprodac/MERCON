import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
process.env.UPLOADS_DIR = dir;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { documentsWithoutFile, withOlderCopies } = require('../services/documentVersions');

const doc = (id: string, day: number, over: object = {}) => ({ id, entity_type: 'Vehicle', entity_id: 'truck', documentTypeId: 'opcard', createdAt: new Date(Date.UTC(2026, 11, day)), ...over });

test('deleting the current paper takes its older copies along', () => {
  const live = [doc('new', 20), doc('old', 10), doc('older', 1), doc('saso', 5, { documentTypeId: 'saso' }), doc('other', 9, { entity_id: 'truck2' })];
  assert.deepEqual(withOlderCopies(['new'], live).sort(), ['new', 'old', 'older']);
});
test('deleting an old copy keeps the current paper', () => {
  assert.deepEqual(withOlderCopies(['old'], [doc('new', 20), doc('old', 10)]), ['old']);
});
test('company papers and papers with no type are separate papers', () => {
  const live = [doc('a', 20, { entity_type: 'Company' }), doc('b', 10, { entity_type: 'Company' }), doc('c', 20, { documentTypeId: null }), doc('d', 10, { documentTypeId: null })];
  assert.deepEqual(withOlderCopies(['a', 'c'], live).sort(), ['a', 'c']);
});
test('a paper whose file is gone from the server is found; any file left is enough', async () => {
  fs.writeFileSync(path.join(dir, 'here.pdf'), 'x');
  const gone = await documentsWithoutFile([
    { id: 'lost', file_url: '/uploads/lost-1234567.pdf' },
    { id: 'kept', file_url: '/uploads/here.pdf' },
    { id: 'one-left', file_url: '/uploads/lost-1234567.pdf', files: [{ file_url: '/uploads/here.pdf' }] },
    { id: 'inline', file_url: 'data:image/png;base64,AAAA' },
    { id: 'none', file_url: null, files: [] },
  ]);
  assert.deepEqual([...gone], ['lost']);
});
