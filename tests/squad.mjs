// node tests/squad.mjs
//
// The Foundry side of token-group squads (squad.js): who is a member, who takes
// part in an attack (same weapon, in range), the bonus, the single-actor trait
// fallback, and forming / leaving one. Tokens, scenes and settings are stubbed.
import assert from 'node:assert/strict';

let rulesOn = true;
globalThis.game = {
  settings: { get: (_m, k) => (k === 'squadRules' ? rulesOn : undefined) },
  i18n: { localize: k => ({ 'sta.actor.character.squad': 'Squad', 'sta.actor.starship.squadron': 'Squadron' }[k] ?? k) },
};
let nextId = 0;
globalThis.foundry = { utils: { randomID: () => `sq${++nextId}` }, data: { operators: {} } };

const { getSquadMembers, getSquadAttack, squadKindOf, formSquad, leaveSquad, disbandSquad, squadBonusFor,
  squadExtraHitCandidates, squadDefeatCandidates, defeatSquadMember, isOutOfAction } = await import('../scripts/squad.js');

// ── stubs ──────────────────────────────────────────────────────────────────
function actor({ type = 'character', npcType = 'minor', player = false, weapons = [], traits = [], ship = false } = {}) {
  const items = [
    ...weapons.map(w => ({ type: ship ? 'starshipweapon2e' : 'characterweapon2e', name: w.name, system: { range: w.range ?? '' } })),
    ...traits.map(t => ({ type: 'trait', name: t.name, system: { quantity: t.qty } })),
  ];
  return {
    type: ship ? 'starship' : type,
    hasPlayerOwner: player,
    system: ship ? { systems: {} } : { npcType },
    items,
    statuses: new Set(),
  };
}

function scene() {
  const s = { id: 'scene1', tokens: { contents: [], get: id => s.tokens.contents.find(t => t.id === id) ?? null } };
  s.updateEmbeddedDocuments = async (_type, updates) => {
    for (const u of updates) {
      const t = s.tokens.contents.find(d => d.id === u._id);
      for (const [k, v] of Object.entries(u)) {
        if (k === '_id') continue;
        const key = k.split('.').pop().replace(/^-=/, '');
        if (k.includes('-=') || (v && typeof v === 'object' && v.constructor?.name === 'ForcedDeletion')) delete t._flags[key];
        else t._flags[key] = v;
      }
    }
  };
  return s;
}

function token(sc, id, { actorId = 'jh', a = actor(), squad = null, x = 0 } = {}) {
  const d = {
    id, name: id, actorId, actor: a, parent: sc, x, _flags: squad ? { squad } : {},
    getFlag(_m, k) { return k === 'conditions' ? (this._flags.conditions ?? []) : this._flags[k]; },
    async setFlag(_m, k, v) { this._flags[k] = v; },
    get uuid() { return `Scene.${sc.id}.Token.${id}`; },
    combatant: null,
  };
  a.toggleStatusEffect = async (s, { active }) => { if (active) a.statuses.add(s); else a.statuses.delete(s); };
  sc.tokens.contents.push(d);
  return d;
}

const rifle = { name: 'Polaron Rifle' };

// ── kinds ──────────────────────────────────────────────────────────────────
assert.equal(squadKindOf(actor()), 'ground');
assert.equal(squadKindOf(actor({ npcType: 'notable' })), null, 'only minor NPCs');
assert.equal(squadKindOf(actor({ player: true })), null, 'nothing a player owns');
assert.equal(squadKindOf(actor({ ship: true })), 'ship');
assert.equal(squadKindOf(actor({ ship: true, player: true })), null, 'not a player ship');

// ── membership and attack ──────────────────────────────────────────────────
{
  const sc = scene();
  const jh = () => actor({ weapons: [rifle] });
  const a = token(sc, 'A', { a: jh(), squad: 'S' });
  const b = token(sc, 'B', { a: jh(), squad: 'S' });
  const c = token(sc, 'C', { a: jh(), squad: 'S' });
  const d = token(sc, 'D', { a: jh(), squad: 'S' });
  token(sc, 'Other', { a: jh(), squad: 'T' });
  token(sc, 'Cardie', { actorId: 'card', a: jh(), squad: 'S' });

  assert.deepEqual(getSquadMembers(b).map(t => t.id), ['B', 'A', 'C', 'D'], 'this token first, other squads and types left out');

  let atk = getSquadAttack(a, { weaponName: rifle.name });
  assert.equal(atk.size, 4);
  assert.equal(atk.kind, 'ground');
  assert.equal(atk.bonus, 2, '+1 Severity per two NPCs');
  assert.equal(atk.label, 'Squad +2');
  assert.equal(atk.source, 'tokens');

  // Every living member assists: a different weapon or being out of range
  // does not matter (a squad of 3 rolls 2d20 + 2 assist dice).
  d.actor = actor({ weapons: [{ name: 'Kar\'takin' }] });
  atk = getSquadAttack(a, { weaponName: rifle.name });
  assert.deepEqual(atk.memberTokenIds, ['A', 'B', 'C', 'D']);

  // A member that is down neither rolls nor adds to the bonus.
  c._flags.conditions = ['dead'];
  atk = getSquadAttack(a, { weaponName: rifle.name });
  assert.deepEqual(atk.memberTokenIds, ['A', 'B', 'D']);
  assert.equal(atk.size, 3, '2d20 + 2 assist dice');
  assert.equal(atk.bonus, 1);
  d._flags.conditions = ['stun'];
  assert.deepEqual(getSquadAttack(a, {}).memberTokenIds, ['A', 'B'], 'an Incapacitated member is down');

  // Down to one → no squad attack.
  b.actor.statuses.add('unconscious');
  assert.equal(getSquadAttack(a, { weaponName: rifle.name }), null);

  // A downed leader makes no squad roll.
  b.actor.statuses.clear();
  a._flags.conditions = ['dying'];
  assert.equal(getSquadAttack(a, {}), null, 'the leader is down');
  a._flags.conditions = []; d._flags.conditions = [];

  rulesOn = false;
  c._flags.conditions = []; b.actor.statuses.clear();
  assert.equal(getSquadAttack(a, { weaponName: rifle.name }), null, 'off with the optional rule');
  rulesOn = true;
}

// ── ships: per ship after the leader ───────────────────────────────────────
{
  const sc = scene();
  const bop = () => actor({ ship: true, weapons: [{ name: 'Disruptor Cannons' }] });
  const ships = ['1', '2', '3'].map(n => token(sc, `BoP ${n}`, { actorId: 'bop', a: bop(), squad: 'W' }));
  let atk = getSquadAttack(ships[0], { weaponName: 'Disruptor Cannons' });
  assert.equal(atk.kind, 'ship');
  assert.equal(atk.size, 3, '2d20 + 2 assist dice, as on the ground');
  assert.equal(atk.bonus, 2);
  assert.equal(atk.label, 'Squadron +2');
  // A ship the Combat HUD marked Disabled or Destroyed is down.
  ships[2]._flags.shipStatus = 'destroyed';
  atk = getSquadAttack(ships[0], {});
  assert.equal(atk.size, 2);
  assert.equal(atk.bonus, 1, 'a downed ship adds no damage');
  ships[1]._flags.shipStatus = 'disabled';
  assert.equal(getSquadAttack(ships[0], {}), null);
}

// ── a status left on the sidebar actor does not down its unlinked copies ──
{
  const sc = scene();
  const bop = () => {
    const a = actor({ ship: true });
    // A synthetic actor inherits the base actor's flags: this B'rel was
    // destroyed in an earlier fight, on the actor rather than a token.
    a.getFlag = (_m, k) => (k === 'shipStatus' ? 'destroyed' : undefined);
    return a;
  };
  const ships = ['1', '2', '3'].map(n => token(sc, `BoP ${n}`, { actorId: 'bop', a: bop(), squad: 'W' }));
  assert.equal(isOutOfAction(ships[0]), false, 'only the token’s own status counts');
  assert.equal(getSquadAttack(ships[0], {})?.size, 3, 'all three B’rels take part');
}

// ── the single-actor Squad trait (ground) still counts ────────────────────
{
  const sc = scene();
  const t = token(sc, 'Squad', { a: actor({ weapons: [rifle], traits: [{ name: 'Squad', qty: 5 }] }) });
  const atk = getSquadAttack(t, { weaponName: rifle.name });
  assert.equal(atk.source, 'trait');
  assert.equal(atk.size, 5);
  assert.equal(atk.bonus, 2);
  // A ship's Squadron trait is left to the damage breakdown, which adds it already.
  const s = token(sc, 'Fighters', { actorId: 'f', a: actor({ ship: true, traits: [{ name: 'Squadron', qty: 3 }] }) });
  assert.equal(getSquadAttack(s, {}), null);
}

// ── stored squad bonus ─────────────────────────────────────────────────────
assert.equal(squadBonusFor({ kind: 'ship', bonus: 2 }, 'ship'), 2);
assert.equal(squadBonusFor({ kind: 'ship', bonus: 2 }, 'ground'), 0, 'kind must match');
assert.equal(squadBonusFor({ kind: 'ground', bonus: 1, active: false }, 'ground'), 0);
assert.equal(squadBonusFor(null, 'ground'), 0);

// ── attacking a squad, and losing members to complications ───────────────
{
  const sc = scene();
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(n => token(sc, n, { squad: 'S' }));
  assert.deepEqual(squadExtraHitCandidates(b).map(t => t.id), ['A', 'C', 'D'], 'the other members of the target squad');
  assert.deepEqual(squadExtraHitCandidates(b, ['C']).map(t => t.id), ['A', 'D'], 'tokens already hit directly are left out');
  assert.deepEqual(squadExtraHitCandidates(token(sc, 'Loner')), [], 'no squad, nothing to carry on to');

  const atk = { kind: 'ground', size: 3, source: 'tokens', memberTokenIds: ['A', 'B', 'C'] };
  // Any living member may be lost, not only those that fired — never the leader.
  assert.deepEqual(squadDefeatCandidates(atk, sc).map(m => m.name), ['B', 'C', 'D']);
  assert.equal(squadDefeatCandidates({ ...atk, source: 'trait' }, sc).length, 0, 'a single-actor squad has no tokens to lose');
  assert.equal(squadDefeatCandidates(null, sc).length, 0);

  assert.equal(await defeatSquadMember(c), true);
  assert.equal(c._flags.squadDefeated, true, 'flagged out of the squad');
  assert.equal(c._flags.conditions, undefined, 'its conditions are the GM’s call, left alone');
  assert.equal(isOutOfAction(c), true);
  assert.equal(await defeatSquadMember(c), false, 'already out of the fight');
  assert.deepEqual(squadDefeatCandidates(atk, sc).map(m => m.name), ['B', 'D']);
  assert.deepEqual(squadExtraHitCandidates(a).map(t => t.id), ['B', 'D']);

  const ship = token(sc, 'BoP', { actorId: 'bop', a: actor({ ship: true }), squad: 'W' });
  await defeatSquadMember(ship);
  assert.equal(ship._flags.squadDefeated, true);
  assert.equal(ship._flags.shipStatus, undefined, 'its ship status is left alone');
  assert.equal(isOutOfAction(ship), true);

  // Leaving (or re-forming) a squad clears the flag.
  await leaveSquad([c]);
  assert.equal(c._flags.squadDefeated, undefined);
  assert.equal(isOutOfAction(c), false);
  void d;
}

// ── forming, leaving, disbanding ───────────────────────────────────────────
{
  const sc = scene();
  const a = token(sc, 'A'); const b = token(sc, 'B'); const c = token(sc, 'C');
  const notable = token(sc, 'N', { a: actor({ npcType: 'notable' }) });
  let r = await formSquad([a, notable]);
  assert.equal(r.ok, false);
  assert.match(r.reason, /N cannot join/);
  r = await formSquad([a, b, c]);
  assert.equal(r.ok, true);
  assert.equal(a._flags.squad, r.id);
  assert.equal(c._flags.squad, r.id);
  assert.equal(await leaveSquad([c]), 1);
  assert.equal(c._flags.squad, undefined);
  assert.equal(await disbandSquad(a), 2);
  assert.equal(a._flags.squad, undefined);
  assert.equal(b._flags.squad, undefined);
}

console.log('squad: all assertions passed');
