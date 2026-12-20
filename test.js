// Run: node test.js
const assert = require('assert');
const C = require('./core.js');

assert.deepStrictEqual(C.getIntervals([0, 100, 250]), [100, 150]);
assert.deepStrictEqual(C.getIntervals([5]), []);
assert.deepStrictEqual(C.averageProfiles([[100, 200], [200, 400]]), [150, 300]);
assert.strictEqual(C.averageProfiles([[1], [1, 2]]), null);

// README Q2: saved 200ms, typed 300ms -> 0.5
assert.strictEqual(C.gapScore(200, 300), 0.5);
assert.strictEqual(C.gapScore(200, 200), 1);
assert.strictEqual(C.gapScore(200, 900), 0);
assert.strictEqual(C.gapScore(10, 20), 1 - 10 / 50); // MIN_BASE_MS floor

assert.strictEqual(C.similarity([200, 200], [200, 200]), 100);
assert.strictEqual(C.similarity([200, 200], [200, 300]), 75);
assert.strictEqual(C.similarity([200], [200, 200]), 0);

// normalized mode forgives a uniformly slower typist
assert.strictEqual(C.similarity([100, 200], [200, 400], { normalized: true }), 100);
assert.ok(C.similarity([100, 200], [200, 400], { normalized: false }) < 50);

// slider: 75% similarity passes at tolerance 30 (needs 70), fails at 20 (needs 80)
assert.strictEqual(C.decide('a', 'a', 75, 30).granted, true);
assert.strictEqual(C.decide('a', 'a', 75, 20).granted, false);
assert.strictEqual(C.decide('b', 'a', 100, 50).granted, false);

console.log('cadence-lock core: all tests passed');
