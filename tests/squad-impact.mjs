// node tests/squad-impact.mjs
//
// The optional squad rule on extended tasks: a squad's successful roll adds
// Impact, +1 per two NPCs (ground) or +1 per ship after the leader, read from
// the roll's `squadRoll` (the roller's state, or the card's rollData when the
// Working Results card is resolved elsewhere). task-maker.js loads under node
// with Foundry's globals stubbed.
import assert from 'node:assert/strict';

globalThis.game = { settings: { get: () => null }, i18n: { localize: k => k } };
globalThis.foundry = {
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c, DialogV2: class {} } },
  utils: {},
};
globalThis.Hooks = { on() {}, once() {} };
globalThis.CONFIG = {};

const { squadImpactBonus } = await import('../scripts/squad-data.js');
const { extendedTalentImpactBenefits } = await import('../scripts/task-maker.js');

// ── the rule ───────────────────────────────────────────────────────────────
assert.equal(squadImpactBonus(1, 'ground'), 0);
assert.equal(squadImpactBonus(2, 'ground'), 1);
assert.equal(squadImpactBonus(3, 'ground'), 1);
assert.equal(squadImpactBonus(4, 'ground'), 2);
assert.equal(squadImpactBonus(3, 'ship'), 1, 'squadrons use the ground rule: +1 per two');
assert.equal(squadImpactBonus(4, 'ship'), 2);

// ── on an extended task's result ──────────────────────────────────────────
const npc = { items: [] };
const task = { extendedTask: {} };
const squad = (size, kind = 'ground') => ({ kind, size, source: 'tokens', memberTokenIds: [] });

{
  const r = extendedTalentImpactBenefits(npc, task, true, { squad: squad(4) });
  assert.equal(r.impactBonus, 2, 'a squad of four: +2 Impact');
  assert.deepEqual(r.notes.map(n => n.name), ['Squad']);
  assert.match(r.notes[0].text, /\+2 Impact \(4 NPCs\)/);
}
{
  // Resolved from the card: the squad rides in rollData.
  const r = extendedTalentImpactBenefits(npc, task, true, { rollData: { squadRoll: squad(4, 'ship') } });
  assert.equal(r.impactBonus, 2, 'a squadron of four: +2, as on the ground');
  assert.equal(r.notes[0].name, 'Squadron');
}
assert.equal(extendedTalentImpactBenefits(npc, task, false, { squad: squad(4) }).impactBonus, 0, 'only on a success');
assert.equal(extendedTalentImpactBenefits(npc, task, true, {}).impactBonus, 0, 'no squad, no bonus');
assert.equal(extendedTalentImpactBenefits(npc, task, true, { squad: squad(1) }).impactBonus, 0);
{
  // Stacks with a talent the leader has.
  const r = extendedTalentImpactBenefits({ items: [{ name: 'In the Nick of Time' }] }, task, true,
    { squad: squad(2), officerDiscKey: 'engineering' });
  assert.equal(r.impactBonus, 2, 'talent +1, squad +1');
}

console.log('squad-impact: all assertions passed');
