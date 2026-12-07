// node tests/spawn-presets.mjs
//
// The spawn window's queue presets (spawn-queue.js): a row preset as a squad
// gives its copies one squad id, a ship row preset as cloaked arrives hidden,
// and neither applies where it cannot (rule off, linked actor, one copy, no
// cloaking device, a player's actor).
import assert from 'node:assert/strict';

let rulesOn = true;
globalThis.game = { settings: { get: (_m, k) => (k === 'squadRules' ? rulesOn : undefined) } };
let nextId = 0;
globalThis.foundry = {
  utils: {
    randomID: () => `sq${++nextId}`,
    setProperty(obj, path, v) {
      const keys = path.split('.');
      let o = obj;
      for (const k of keys.slice(0, -1)) o = (o[k] ??= {});
      o[keys.at(-1)] = v;
    },
  },
  data: { operators: {} },
};

const { expandQueue, entrySquadId, applySpawnPresets, canPresetSquad, canPresetCloak } =
  await import('../scripts/spawn-queue.js');

const minor  = { type: 'character', system: { npcType: 'minor' }, items: [] };
const major  = { type: 'character', system: { npcType: 'major' }, items: [] };
const bop    = { type: 'starship', system: { systems: {} }, items: [{ name: 'Cloaking Device', type: 'talent' }] };
const shuttle = { type: 'smallcraft', system: { systems: {} }, items: [] };
const pcShip = { ...bop, hasPlayerOwner: true };

const entry = (actor, extra = {}) => ({ actor, name: 'X', isLinked: false, quantity: 3, squad: true, cloak: true, ...extra });

// ── squad ────────────────────────────────────────────────────────────────────
{
  const items = expandQueue([entry(minor), entry(bop, { quantity: 2 })]);
  assert.equal(items.length, 5);
  const a = items.slice(0, 3).map(i => i.squadId);
  const b = items.slice(3).map(i => i.squadId);
  assert.ok(a[0] && a.every(id => id === a[0]), 'one squad per entry');
  assert.ok(b[0] && b.every(id => id === b[0]), 'ships form a squadron');
  assert.notEqual(a[0], b[0], 'entries never share a squad');
  assert.deepEqual(items.map(i => i.displayName), ['X 1', 'X 2', 'X 3', 'X 1', 'X 2']);
}
assert.equal(entrySquadId(entry(minor, { quantity: 1 })), null, 'one copy is no squad');
assert.equal(entrySquadId(entry(minor, { squad: false })), null, 'toggle off');
assert.equal(entrySquadId(entry(major)), null, 'only minor NPCs squad on the ground');
assert.equal(entrySquadId(entry(pcShip)), null, 'nothing a player owns');
assert.equal(canPresetSquad(entry(minor, { isLinked: true })), false, 'linked actors have one token');
rulesOn = false;
assert.equal(entrySquadId(entry(minor)), null, 'rule off');
assert.equal(canPresetSquad(entry(minor)), false);
rulesOn = true;
{
  const first = entrySquadId(entry(minor));
  const second = entrySquadId(entry(minor));
  assert.notEqual(first, second, 'spawning the queue again makes a new squad');
}

// ── cloak ────────────────────────────────────────────────────────────────────
assert.equal(canPresetCloak(entry(bop)), true);
assert.equal(canPresetCloak(entry(shuttle)), false);
{
  const [withCloak] = expandQueue([entry(bop, { quantity: 1 })]);
  const [noDevice]  = expandQueue([entry(shuttle, { quantity: 1 })]);
  const [toggledOff] = expandQueue([entry(bop, { quantity: 1, cloak: false })]);
  assert.equal(withCloak.cloak, true);
  assert.equal(noDevice.cloak, false, 'a ship with no cloaking device cannot arrive cloaked');
  assert.equal(toggledOff.cloak, false);
}

// ── token data ───────────────────────────────────────────────────────────────
{
  const data = applySpawnPresets({ name: 'a', hidden: false }, { squadId: 'abc', cloak: true });
  assert.equal(data.flags['sta2e-toolkit'].squad, 'abc');
  assert.equal(data.hidden, true);
  const plain = applySpawnPresets({ name: 'b' }, { squadId: null, cloak: false });
  assert.deepEqual(plain, { name: 'b' }, 'nothing written without a preset');
}

console.log('spawn-presets: all passed');
