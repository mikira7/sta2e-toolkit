// node tests/squad-data.mjs
//
// The optional squad rule: the hit bonus (ground per two NPCs, ships per ship
// after the leader), who may form a squad, and the one-die purchase cap.
// squad-data.js is a leaf, so it loads under node with no stubs.
import assert from 'node:assert/strict';

const { squadAttackBonus, squadBonusLabel, checkSquadGroup, purchaseLimits, SQUAD_MAX_PURCHASED_DICE,
  volleySchedule, VOLLEY_STEP_MS, VOLLEY_JITTER_MS, squadExtraHitCost, squadFollowPlan, FOLLOW_STEP_MS } = await import('../scripts/squad-data.js');

// ── Hit bonus ──────────────────────────────────────────────────────────────
// Ground: +1 Severity for every two NPCs in the squad.
assert.equal(squadAttackBonus(1, 'ground'), 0, 'one NPC is no squad');
assert.equal(squadAttackBonus(2, 'ground'), 1);
assert.equal(squadAttackBonus(3, 'ground'), 1);
assert.equal(squadAttackBonus(4, 'ground'), 2);
assert.equal(squadAttackBonus(5, 'ground'), 2);
assert.equal(squadAttackBonus(6, 'ground'), 3);
// Ships: +1 Damage per ship after the leader (the system's Squadron counts so).
assert.equal(squadAttackBonus(1, 'ship'), 0);
assert.equal(squadAttackBonus(2, 'ship'), 1);
assert.equal(squadAttackBonus(3, 'ship'), 2);
assert.equal(squadAttackBonus(5, 'ship'), 4);
assert.equal(squadAttackBonus(4, 'other'), 0);
assert.equal(squadAttackBonus('x', 'ship'), 0);

assert.equal(squadBonusLabel('ground', 2), 'Squad +2');
assert.equal(squadBonusLabel('ship', 3), 'Squadron +3');
assert.equal(squadBonusLabel('ship', 0), '');

// ── Who may form a squad ───────────────────────────────────────────────────
const m = (name, baseActorId, kind = 'ground') => ({ name, baseActorId, kind });
assert.equal(checkSquadGroup([m('A', 'jh')]).ok, false, 'needs two');
assert.deepEqual(checkSquadGroup([m('A', 'jh'), m('B', 'jh'), m('C', 'jh')]), { ok: true, kind: 'ground' });
assert.deepEqual(checkSquadGroup([m('BoP 1', 'bop', 'ship'), m('BoP 2', 'bop', 'ship')]), { ok: true, kind: 'ship' });
{
  const r = checkSquadGroup([m('A', 'jh'), m('Weyoun', 'wy', null)]);
  assert.equal(r.ok, false);
  assert.match(r.reason, /Weyoun/, 'names the token that cannot join');
}
{
  const r = checkSquadGroup([m('A', 'jh'), m('B', 'cardie')]);
  assert.equal(r.ok, false, 'a different type');
  assert.match(r.reason, /same type/);
}
{
  const r = checkSquadGroup([m('A', 'jh'), m('Ship', 'jh', 'ship')]);
  assert.equal(r.ok, false, 'ground and ships do not mix');
}
assert.equal(checkSquadGroup([m('A', null), m('B', null)]).ok, false, 'no base actor never matches');

// ── One extra die at most ──────────────────────────────────────────────────
assert.equal(SQUAD_MAX_PURCHASED_DICE, 1);
assert.deepEqual(purchaseLimits({}), { slots: 6, maxExtra: 3, thresholds: [0, 1, 3, 6] }, 'unchanged without a squad');
assert.deepEqual(purchaseLimits({ freeDie: true }), { slots: 5, maxExtra: 3, thresholds: [0, 2, 5] });
assert.deepEqual(purchaseLimits({ squad: true }), { slots: 1, maxExtra: 1, thresholds: [0, 1] });
// A free die is not bought: the squad may still buy one more on top of it.
assert.deepEqual(purchaseLimits({ squad: true, freeDie: true }), { slots: 2, maxExtra: 2, thresholds: [0, 2] });

// ── Attacking a squad: one more member per 2 Momentum, 1 with Area ────────
assert.equal(squadExtraHitCost(), 2);
assert.equal(squadExtraHitCost(false), 2);
assert.equal(squadExtraHitCost(true), 1);

// ── Volley timing ──────────────────────────────────────────────────────────
assert.deepEqual(volleySchedule(0), { delays: [], leaderAt: 0 }, 'no members: the leader fires at once');
{
  const { delays, leaderAt } = volleySchedule(3, () => 0);
  assert.deepEqual(delays, [0, VOLLEY_STEP_MS, 2 * VOLLEY_STEP_MS]);
  assert.equal(leaderAt, 3 * VOLLEY_STEP_MS, 'the leader fires a beat after the last member');
}
{
  const { delays, leaderAt } = volleySchedule(4, () => 0.999);
  delays.forEach((d, i) => {
    assert.ok(d >= i * VOLLEY_STEP_MS && d <= i * VOLLEY_STEP_MS + VOLLEY_JITTER_MS, 'jitter stays inside its spread');
  });
  assert.ok(leaderAt > Math.max(...delays), 'the impact shot is always last');
}

// ── A squadron follows its leader, keeping formation ─────────────────────
{
  const plan = squadFollowPlan({ x: 100, y: 100 }, { x: 600, y: 300 }, [
    { id: 'B', center: { x: 200, y: 100 } },   // a square to starboard
    { id: 'C', center: { x: 100, y: 250 } },   // astern
  ]);
  assert.deepEqual(plan.map(f => f.destination), [{ x: 700, y: 300 }, { x: 600, y: 450 }], 'same move, offsets kept');
  assert.deepEqual(plan.map(f => f.delayMs), [FOLLOW_STEP_MS, 2 * FOLLOW_STEP_MS], 'one after another');
  assert.deepEqual(squadFollowPlan({ x: 0, y: 0 }, { x: 1, y: 1 }, []), [], 'no one else, nothing to plan');
  assert.deepEqual(squadFollowPlan(null, { x: 1, y: 1 }, [{ id: 'B', center: { x: 0, y: 0 } }]), []);
  assert.equal(squadFollowPlan({ x: 0, y: 0 }, { x: 1, y: 1 }, [{ id: 'B', center: { x: NaN, y: 0 } }]).length, 0, 'a member with no position is skipped');
}

console.log('squad-data: all assertions passed');
