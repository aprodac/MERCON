/** Run: npx tsx src/components/pinchZoomMath.test.ts */
declare const require: (m: string) => any; // node's assert (this file runs under tsx)
const assert = require('node:assert/strict');
import { clampOffset, clampScale, zoomAround } from './pinchZoomMath';

assert.equal(clampScale(0.4), 1);
assert.equal(clampScale(9), 5);
// Zoomed 2× around a point 50 right of the middle: that point stays where it is.
const x = zoomAround(0, 50, 50, 2);
assert.equal(50 * 2 + x, 50);
// The photo never leaves its frame, and at 1× it can't move.
assert.equal(clampOffset(500, 300, 2), 150);
assert.equal(clampOffset(-500, 300, 2), -150);
assert.equal(Math.abs(clampOffset(40, 300, 1)), 0);
console.log('pinchZoomMath ok');
