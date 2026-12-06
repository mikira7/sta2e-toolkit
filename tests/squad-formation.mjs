// node tests/squad-formation.mjs
//
// Squad formations (squad-formation.js): the leader stays put and the others
// take the slots of a wedge, V, line, column or echelon built off its facing;
// Surround rings a target, everyone facing in, with no two ships overlapping.
import assert from 'node:assert/strict';

const { planSquadFormation, SQUAD_FORMATIONS, rotationToBearing, bearingToRotation } =
  await import('../scripts/squad-formation.js');

const G = 100;
const ship = (id, x, y, rotation = 0) => ({ id, center: { x, y }, rotation, size: 200 });
const leader = ship('L', 1000, 1000, 180);          // rotation 180 = facing up the screen
const members = [ship('A', 900, 1300), ship('B', 1100, 1300), ship('C', 1000, 1500)];
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

assert.ok(near(bearingToRotation(rotationToBearing(37)), 37), 'rotation and bearing round-trip');

for (const id of Object.keys(SQUAD_FORMATIONS).filter(f => f !== 'surround')) {
  const r = planSquadFormation(id, { leader, members, gridSize: G });
  assert.equal(r.ok, true, id);
  assert.equal(r.moves.length, 3, `${id}: every other member moves, the leader does not`);
  assert.ok(!r.moves.some(m => m.id === 'L'), `${id}: leader stays put`);
  const pts = [leader.center, ...r.moves.map(m => m.center)];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    assert.ok(dist(pts[i], pts[j]) >= 200, `${id}: no two ships overlap`);
  }
  assert.ok(r.moves.every(m => m.rotation === 180), `${id}: members take the leader's heading`);
}

{
  // Wedge facing up: the leader is the point, everyone else is behind it (larger y).
  const r = planSquadFormation('wedge', { leader, members, gridSize: G });
  assert.ok(r.moves.every(m => m.center.y > leader.center.y), 'wedge trails behind its point');
  // Column facing up: everyone directly astern.
  const c = planSquadFormation('column', { leader, members, gridSize: G });
  assert.ok(c.moves.every(m => near(m.center.x, 1000, 1e-6) && m.center.y > 1000), 'column lines up astern');
}

{
  const target = { center: { x: 3000, y: 1000 }, size: 300 };
  const r = planSquadFormation('surround', { leader, members, target, gridSize: G });
  assert.equal(r.ok, true);
  assert.equal(r.moves.length, 4, 'the leader joins the ring too');
  const radii = r.moves.map(m => dist(m.center, target.center));
  assert.ok(radii.every(d => near(d, radii[0], 1e-6)), 'one ring');
  assert.ok(radii[0] >= 150 + 100, 'clear of the target');
  for (const m of r.moves) {
    const facing = rotationToBearing(m.rotation);
    const toTarget = Math.atan2(target.center.y - m.center.y, target.center.x - m.center.x);
    assert.ok(near(Math.cos(facing - toTarget), 1, 1e-9), 'faces the target');
  }
  for (let i = 0; i < r.moves.length; i++) for (let j = i + 1; j < r.moves.length; j++) {
    assert.ok(dist(r.moves[i].center, r.moves[j].center) >= 200, 'neighbours do not overlap');
  }
  // A big squad widens the ring.
  const many = Array.from({ length: 11 }, (_, i) => ship(`M${i}`, 0, i * 300));
  const big = planSquadFormation('surround', { leader, members: many, target, gridSize: G });
  const pts = big.moves.map(m => m.center).sort((a, b) =>
    Math.atan2(a.y - 1000, a.x - 3000) - Math.atan2(b.y - 1000, b.x - 3000));
  assert.ok(dist(pts[0], pts[1]) >= 240, 'twelve ships still spaced');
}

assert.equal(planSquadFormation('surround', { leader, members, gridSize: G }).ok, false, 'surround needs a target');
assert.equal(planSquadFormation('wedge', { leader, members: [], gridSize: G }).ok, false, 'needs two');
assert.equal(planSquadFormation('nope', { leader, members, gridSize: G }).ok, false);

console.log('squad-formation: all assertions passed');
