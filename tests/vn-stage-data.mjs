// node tests/vn-stage-data.mjs
//
// Visual Novel Stage: settings and live-state normalisation, auto layout, and
// the derived cast (tokens + manual entries + GM overrides).
// vn-stage-data.js is a leaf with no imports, so it loads as-is.
import assert from 'node:assert/strict';
import {
  normalizeMode, normalizeStageState, autoLayout, resolveCast, SLOTS,
} from '../scripts/vn-stage-data.js';

const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (err) { results.push(['FAIL', name, err.message]); }
}

await check('mode: defaults follow tokens, level background, cover, map hidden', () => {
  assert.deepEqual(normalizeMode(null), {
    enabled: false, followTokens: true, background: 'level', customBackground: '', fit: 'cover', showMap: false,
  });
  assert.equal(normalizeMode({ followTokens: false }).followTokens, false);
  assert.equal(normalizeMode({ background: 'weird' }).background, 'level');
});

await check('state: clamps x, drops manual entries with no actor or a repeated key', () => {
  const s = normalizeStageState({
    overrides: { a: { x: 4, hidden: true }, b: { x: '' } },
    manual: [{ key: 'k', actorId: 'A' }, { key: 'k', actorId: 'B' }, { key: 'z' }],
  });
  assert.equal(s.overrides.a.x, 1);
  assert.equal(s.overrides.a.hidden, true);
  assert.equal(s.overrides.b.x, null);
  assert.equal(s.manual.length, 1);
  assert.equal(s.background, '');
});

await check('autoLayout spreads evenly', () => {
  assert.deepEqual(autoLayout(0), []);
  assert.deepEqual(autoLayout(1), [0.5]);
  assert.deepEqual(autoLayout(2), [0.3, 0.7]);
  assert.deepEqual(autoLayout(3), [0.2, 0.5, 0.8]);
  const five = autoLayout(5);
  assert.equal(five.length, 5);
  assert.ok(five[0] >= 0.1 && five[4] <= 0.9);
  assert.equal(SLOTS.center, 0.5);
});

const tokens = [
  { id: 't2', actorId: 'B', x: 900 },
  { id: 't1', actorId: 'A', x: 100 },
  { id: 't3', actorId: 'C', x: 500 },
];

await check('cast: tokens ordered by map position and auto placed', () => {
  const cast = resolveCast({ tokens, state: normalizeStageState({}) });
  assert.deepEqual(cast.map(e => e.actorId), ['A', 'C', 'B']);
  assert.deepEqual(cast.map(e => e.x), [0.2, 0.5, 0.8]);
  assert.equal(cast[0].key, 't:t1');
});

await check('cast: hidden overrides dropped, explicit x and pose kept', () => {
  const state = normalizeStageState({ overrides: { t3: { hidden: true }, t2: { x: 0.1, pose: 'Angry', flip: true } } });
  const cast = resolveCast({ tokens, state });
  assert.deepEqual(cast.map(e => e.actorId), ['B', 'A'], 'B moved to the left edge');
  assert.equal(cast[0].pose, 'Angry');
  assert.equal(cast[0].flip, true);
  assert.equal(cast[1].x, 0.5, 'the one free figure centres');
});

await check('cast: manual entries join tokens, but never double a token\'s actor', () => {
  const state = normalizeStageState({ manual: [{ key: 'm1', actorId: 'Z', x: 0.9 }, { key: 'm2', actorId: 'A' }] });
  const cast = resolveCast({ tokens: tokens.slice(1, 2), state });
  assert.deepEqual(cast.map(e => e.key), ['t:t1', 'm:m1']);
  assert.equal(cast[1].tokenId, null);
});

await check('cast: with follow-tokens off only manual entries stand', () => {
  const state = normalizeStageState({ manual: [{ key: 'm1', actorId: 'A' }] });
  const cast = resolveCast({ tokens, state, followTokens: false });
  assert.deepEqual(cast.map(e => e.key), ['m:m1']);
  assert.equal(cast[0].x, 0.5);
});

let failed = 0;
for (const [status, name, msg] of results) {
  if (status === 'FAIL') failed++;
  console.log(`${status}  ${name}${msg ? `\n      ${msg}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
