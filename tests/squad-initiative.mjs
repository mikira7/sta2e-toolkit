// node tests/squad-initiative.mjs
//
// One combat tracker entry per squad (squad-initiative.js): duplicates are
// refused on creation (including two members added in one batch) and deleted by
// the sync, the keeper is named for the squad and its living size, it moves to a
// living member when its own token is down, and leaving a squad gives the tokens
// that left their combatant back. Combats, combatants, scenes and hooks are stubbed.
import assert from 'node:assert/strict';

const gm = { id: 'gm', isGM: true, active: true };
const hooks = {};
globalThis.Hooks = { on: (name, fn) => { hooks[name] = fn; } };
globalThis.game = {
  user: gm,
  users: { contents: [gm], get: id => (id === 'gm' ? gm : null) },
  settings: { get: (_m, k) => (k === 'squadRules' ? true : '') },
  actors: { get: id => ({ jh: { name: "Jem'Hadar Soldier" }, bop: { name: 'Bird-of-Prey' } }[id] ?? null) },
  scenes: null,
  combats: [],
};
globalThis.foundry = { utils: { randomID: () => 'x' }, data: { operators: {} } };

const { syncSquadCombatants, prepareSquadLeave, registerSquadInitiative, squadCombatantName } =
  await import('../scripts/squad-initiative.js');
registerSquadInitiative();

// ── stubs ──────────────────────────────────────────────────────────────────
const actor = (ship = false) => ({
  type: ship ? 'starship' : 'character', hasPlayerOwner: false,
  system: ship ? { systems: {} } : { npcType: 'minor' }, items: [], statuses: new Set(),
});

function makeScene() {
  const s = { id: 'scene1', tokens: { contents: [], get: id => s.tokens.contents.find(t => t.id === id) ?? null } };
  return s;
}

function token(sc, id, { actorId = 'jh', squad = 'S', ship = false } = {}) {
  const d = {
    id, name: id, actorId, actor: actor(ship), parent: sc, _flags: squad ? { squad } : {},
    getFlag(_m, k) { return k === 'conditions' ? (this._flags.conditions ?? []) : this._flags[k]; },
    combatant: null,
  };
  sc.tokens.contents.push(d);
  return d;
}

let cid = 0;
function makeCombat(sc) {
  const c = { id: 'combat1', scene: sc, combatants: [], get turns() { return this.combatants; } };
  c.combatants.contents = c.combatants;
  c.add = (tok, extra = {}) => {
    const cb = {
      id: `cb${++cid}`, parent: c, tokenId: tok.id, sceneId: sc.id, actorId: tok.actorId,
      name: tok.name, hidden: false, defeated: false, _flags: {}, ...extra,
      get token() { return sc.tokens.get(this.tokenId); },
      getFlag(_m, k) { return this._flags[k]; },
      async update(u) {
        for (const [k, v] of Object.entries(u)) {
          if (k.startsWith('flags.')) {
            const key = k.split('.').pop().replace(/^-=/, '');
            if (k.includes('-=') || v?.constructor?.name === 'ForcedDeletion') delete this._flags[key];
            else this._flags[key] = v;
          } else this[k] = v;
        }
      },
    };
    c.combatants.push(cb);
    return cb;
  };
  c.deleteEmbeddedDocuments = async (_t, ids) => {
    for (const id of ids) c.combatants.splice(c.combatants.findIndex(cb => cb.id === id), 1);
  };
  c.createEmbeddedDocuments = async (_t, list) => {
    for (const data of list) {
      const tok = sc.tokens.get(data.tokenId);
      // Real creation runs preCreateCombatant first; honour a refusal.
      const probe = { parent: c, tokenId: data.tokenId, sceneId: data.sceneId, token: tok };
      if (hooks.preCreateCombatant(probe, data) === false) continue;
      c.add(tok, { hidden: !!data.hidden });
    }
  };
  game.combats.push(c);
  return c;
}

const reset = () => { game.combats.length = 0; };
const tick = () => new Promise(r => setTimeout(r, 1));

// ── naming ─────────────────────────────────────────────────────────────────
{
  const sc = makeScene();
  assert.equal(squadCombatantName(token(sc, 'A'), 4), "Jem'Hadar Soldier Squad (4)");
  assert.equal(squadCombatantName(token(sc, 'B', { actorId: 'bop', ship: true }), 3), 'Bird-of-Prey Squadron (3)');
}

// ── refusing a second member on creation ──────────────────────────────────
{
  reset();
  const sc = makeScene(); game.scenes = { get: () => sc };
  const [a, b, c] = ['A', 'B', 'C'].map(n => token(sc, n));
  const loner = token(sc, 'Loner', { squad: null });
  const combat = makeCombat(sc);
  await combat.createEmbeddedDocuments('Combatant',
    [a, b, c, loner].map(t => ({ tokenId: t.id, sceneId: sc.id })));
  assert.deepEqual(combat.combatants.map(cb => cb.tokenId), ['A', 'Loner'], 'one per squad, even within one batch');
  await tick();
  await combat.createEmbeddedDocuments('Combatant', [{ tokenId: 'C', sceneId: sc.id }]);
  assert.equal(combat.combatants.length, 2, 'a later add of a member is refused too');
}

// ── the sync: duplicates, naming, a dead keeper ───────────────────────────
{
  reset();
  const sc = makeScene(); game.scenes = { get: () => sc };
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(n => token(sc, n));
  const combat = makeCombat(sc);
  [a, b, c, d].forEach(t => combat.add(t)); // as if added before the squad formed
  await syncSquadCombatants(sc);
  assert.equal(combat.combatants.length, 1, 'duplicates deleted');
  const keeper = combat.combatants[0];
  assert.equal(keeper.tokenId, 'A', 'the earliest in turn order is kept');
  assert.equal(keeper.name, "Jem'Hadar Soldier Squad (4)");
  assert.equal(keeper._flags.squadId, 'S');

  // The keeper's own token goes down: the entry moves to a living member.
  a._flags.conditions = ['dead'];
  await syncSquadCombatants(sc);
  assert.equal(keeper.tokenId, 'B', 'moved to a living member');
  assert.equal(keeper.defeated, false);
  assert.equal(keeper.name, "Jem'Hadar Soldier Squad (3)");

  // The token it points at is deleted: still found through the flag.
  sc.tokens.contents.splice(sc.tokens.contents.indexOf(b), 1);
  await syncSquadCombatants(sc);
  assert.equal(keeper.tokenId, 'C');
  assert.equal(keeper.name, "Jem'Hadar Soldier Squad (2)");

  // One left standing: named after its token.
  d._flags.conditions = ['dying'];
  await syncSquadCombatants(sc);
  assert.equal(keeper.name, 'C');

  // A non-active GM does nothing.
  game.user = { id: 'gm2', isGM: true };
  combat.add(d);
  await syncSquadCombatants(sc);
  assert.equal(combat.combatants.length, 2, 'only the active GM syncs');
  game.user = gm;
}

// ── leaving gives the leaver its own entry back ───────────────────────────
{
  reset();
  const sc = makeScene(); game.scenes = { get: () => sc };
  const [a, b, c] = ['A', 'B', 'C'].map(n => token(sc, n));
  const combat = makeCombat(sc);
  combat.add(a, { hidden: true });
  await syncSquadCombatants(sc);
  assert.equal(combat.combatants[0].name, "Jem'Hadar Soldier Squad (3)");

  const after = prepareSquadLeave([c]);
  delete c._flags.squad;
  await after();
  assert.deepEqual(combat.combatants.map(cb => cb.tokenId), ['A', 'C'], 'the leaver is back in the tracker');
  assert.equal(combat.combatants[1].hidden, true, 'as hidden as the squad was');
  assert.equal(combat.combatants[0].name, "Jem'Hadar Soldier Squad (2)");

  // Disbanding: every member gets its own entry, the old keeper is plain again.
  const after2 = prepareSquadLeave([a, b]);
  delete a._flags.squad; delete b._flags.squad;
  await after2();
  assert.deepEqual(combat.combatants.map(cb => cb.tokenId).sort(), ['A', 'B', 'C']);
  const old = combat.combatants.find(cb => cb.tokenId === 'A');
  assert.equal(old.name, 'A');
  assert.equal(old._flags.squadId, undefined);
}

console.log('squad-initiative: all assertions passed');
