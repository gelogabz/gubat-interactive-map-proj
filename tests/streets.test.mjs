import assert from 'node:assert/strict';
import test from 'node:test';
import { frontageSpans } from '../js/streets/junctions.js';

// Manook's own cross streets, as js/streets/manook.js declares them.
const CROSSINGS = [
  [-729.1, 12], [-416.7, 8], [-250, 8], [-179.3, 5.5], [-90, 5.5],
  [-18.8, 9], [84, 8], [125.5, 8], [253, 5.5], [414.2, 12]
];

test('a run clear of every junction is returned whole', () => {
  assert.deepEqual(frontageSpans(0, 60, CROSSINGS), [[0, 60]]);
});

test('a run across a junction is split, leaving the kerb clear either side', () => {
  // Calderon (z 125.5, 8 m wide) with 3.5 m of clear kerb: the corridor is 118..133.
  assert.deepEqual(frontageSpans(96, 152, CROSSINGS), [[96, 118], [133, 152]]);
});

test('the split repeats for each junction a run spans', () => {
  assert.deepEqual(frontageSpans(-200, -60, CROSSINGS), [[-200, -185.55], [-173.05, -96.25], [-83.75, -60]]);
});

test('a sliver past a junction is dropped, never built', () => {
  assert.deepEqual(frontageSpans(-720.4, -700, CROSSINGS), [[-719.6, -700]]);
  assert.deepEqual(frontageSpans(-725, -722, CROSSINGS), []);
});

test('a run that only touches a corridor edge is kept whole', () => {
  assert.deepEqual(frontageSpans(133, 150, CROSSINGS), [[133, 150]]);
});
