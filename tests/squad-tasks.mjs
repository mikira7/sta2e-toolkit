// node tests/squad-tasks.mjs
//
// Tasks a squad takes together (squad-tasks.js): the active GM's updateToken
// hook copies shared task state (Targeting Solution, Calibrate Weapons, the
// defence mode, Attack Pattern…) from whichever member changed to the rest of
// its squad, and nowhere else. Tokens, the scene and Hooks are stubbed; the
// scene stub fires updateToken for its own writes, so an echo would show.
import assert from 'node:assert/strict';

const MODULE = 'sta2e-toolkit';
let rulesOn = true;
const hooks = {};
globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); } };
globalThis.game = {
  settings: { get: (_m, k) => (k === 'squadRules' ? rulesOn : undefined) },
  i18n: { localize: k => k },
  user: { id: 'gm', isGM: true },
};
class ForcedDeletion {}
globalThis.foundry = { utils: { randomID: () => 'x' }, data: { operators: { ForcedDeletion } } };
globalThis.canvas = { tokens: { get: () => null } };

const { registerSquadTasks, squadCombatantFor } = await import('../scripts/squad-tasks.js');
registerSquadTasks();

let writes = 0;
function scene() {
  const s = { id: 'sc', tokens: { contents: [], get: id => s.tokens.contents.find(t => t.id === id) ?? null } };
  s.updateEmbeddedDocuments = async (_type, updates, options = {}) => {
    writes++;
    for (const u of updates) {
      const t = s.tokens.get(u._id);
      const changes = { flags: { [MODULE]: {} } };
      for (const [k, v] of Object.entries(u)) {
        if (k === '_id') continue;
        const key = k.split('.').pop().replace(/^-=/, '');
        if (k.includes('-=') || v instanceof ForcedDeletion) { delete t.flags[MODULE][key]; changes.flags[MODULE][`-=${key}`] = null; }
        else { t.flags[MODULE][key] = v; changes.flags[MODULE][key] = v; }
      }
      await fire(t, changes, options);
    }
  };
  return s;
}
async function fire(doc, changes, options = {}) {
  for (const fn of hooks.updateToken ?? []) await fn(doc, changes, options);
  await new Promise(r => setTimeout(r, 0));
}
function ship(sc, id, { squad = 'S', actorId = 'bop', flags = {} } = {}) {
  const d = {
    id, name: id, actorId, parent: sc, isOwner: true, combatant: null,
    actor: { type: 'starship', hasPlayerOwner: false, system: { systems: {} }, statuses: new Set() },
    flags: { [MODULE]: { ...(squad ? { squad } : {}), ...flags } },
    getFlag(_m, k) { return this.flags[MODULE][k]; },
  };
  sc.tokens.contents.push(d);
  return d;
}
/** Change a flag on `doc` as Foundry would, then run the hook. */
async function set(doc, key, value) {
  if (value === undefined) { delete doc.flags[MODULE][key]; await fire(doc, { flags: { [MODULE]: { [`-=${key}`]: null } } }); }
  else { doc.flags[MODULE][key] = value; await fire(doc, { flags: { [MODULE]: { [key]: value } } }); }
}

// ── A benefit set on one member reaches the rest, and only its squad ───────
{
  const sc = scene();
  const a = ship(sc, 'A'), b = ship(sc, 'B'), c = ship(sc, 'C');
  const other = ship(sc, 'X', { squad: 'T' });
  const loner = ship(sc, 'L', { squad: null });
  const wrongType = ship(sc, 'W', { actorId: 'warbird' });
  writes = 0;
  await set(a, 'calibrateWeapons', true);
  assert.equal(b.getFlag(MODULE, 'calibrateWeapons'), true);
  assert.equal(c.getFlag(MODULE, 'calibrateWeapons'), true);
  for (const t of [other, loner, wrongType]) assert.equal(t.getFlag(MODULE, 'calibrateWeapons'), undefined, `${t.id} untouched`);
  assert.equal(writes, 1, 'one batched write, and the mirrored writes do not echo');

  // Spent by whichever member led the attack: gone from all of them.
  writes = 0;
  await set(c, 'calibrateWeapons', undefined);
  for (const t of [a, b, c]) assert.equal(t.getFlag(MODULE, 'calibrateWeapons'), undefined, `${t.id} cleared`);
  assert.equal(writes, 1);

  // A Targeting Solution's picked system travels with it.
  await set(b, 'targetingSolution', { active: true, benefit: 'system', system: 'weapons' });
  assert.deepEqual(a.getFlag(MODULE, 'targetingSolution'), { active: true, benefit: 'system', system: 'weapons' });

  // Attack Pattern rides the conditions array; a member's own conditions stay.
  b.flags[MODULE].conditions = ['disabled'];
  await set(a, 'conditions', ['attack-pattern']);
  assert.deepEqual(b.getFlag(MODULE, 'conditions'), ['disabled', 'attack-pattern']);
  assert.deepEqual(c.getFlag(MODULE, 'conditions'), ['attack-pattern']);
  await set(a, 'conditions', ['stun']);
  assert.deepEqual(b.getFlag(MODULE, 'conditions'), ['disabled'], 'a Stun on one member is not shared');
  assert.deepEqual(c.getFlag(MODULE, 'conditions'), []);

  // Per-ship state never travels.
  writes = 0;
  await set(a, 'modulatedShields', true);
  await set(a, 'shipStatus', 'destroyed');
  assert.equal(writes, 0);
  assert.equal(b.getFlag(MODULE, 'modulatedShields'), undefined);
}

// ── A downed member keeps step too, so it is right if it comes back ────────
{
  const sc = scene();
  const a = ship(sc, 'A'), b = ship(sc, 'B', { flags: { shipStatus: 'disabled' } });
  await set(a, 'weaponsArmed', true);
  assert.equal(b.getFlag(MODULE, 'weaponsArmed'), true);
}

// ── Only the active GM writes, only with the rule on, never for a mirror ───
{
  const sc = scene();
  const a = ship(sc, 'A'), b = ship(sc, 'B');
  game.user = { id: 'p1', isGM: false };
  await set(a, 'calibrateSensors', true);
  assert.equal(b.getFlag(MODULE, 'calibrateSensors'), undefined, 'a player client writes nothing');
  game.user = { id: 'gm', isGM: true };

  rulesOn = false;
  await set(a, 'calibrateWeapons', true);
  assert.equal(b.getFlag(MODULE, 'calibrateWeapons'), undefined, 'squad rule off');
  rulesOn = true;

  a.flags[MODULE].calibrateWeapons = true;
  await fire(a, { flags: { [MODULE]: { calibrateWeapons: true } } }, { sta2eSquadMirror: true });
  assert.equal(b.getFlag(MODULE, 'calibrateWeapons'), undefined, 'a mirrored write is not mirrored again');

  // Forming the squad (the squad flag itself changing) copies nothing.
  writes = 0;
  await set(a, 'squad', 'S');
  assert.equal(writes, 0);
}

// ── The squad's one combatant ──────────────────────────────────────────────
{
  const sc = scene();
  const a = ship(sc, 'A'), b = ship(sc, 'B');
  const keeper = { id: 'cb1', token: b, getFlag: (_m, k) => (k === 'squadId' ? 'S' : undefined) };
  const stranger = { id: 'cb2', token: ship(sc, 'Z', { squad: null }), getFlag: () => undefined };
  const combat = { combatants: [stranger, keeper] };
  assert.equal(squadCombatantFor(a, combat)?.id, 'cb1');
  assert.equal(squadCombatantFor(ship(sc, 'N', { squad: null }), combat), null);
}

console.log('squad-tasks: all assertions passed');
