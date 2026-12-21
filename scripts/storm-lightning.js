/**
 * sta2e-toolkit | storm-lightning.js
 *
 * Where and when a Storm Vortex strikes. A LEAF with NO IMPORTS.
 *
 * **Every client works the strikes out for itself, from the wall clock and a
 * seed, so they agree without a socket.** Time is cut into `SLOT_S` slots; a
 * slot's PRNG is seeded from the behavior's uuid and the slot number, and
 * decides whether that slot strikes, when inside it, where, and the bolt's
 * whole path. A client that joins mid-storm sees the same strikes as everyone
 * else from then on. `Math.random` must never be used here — the shared
 * `buildLightningPath` in starfield-common.js does, which is why the bolt path
 * has its own seeded copy.
 *
 * A strike the GM calls (the sheet's Strike Now) is the same thing seeded from
 * its stamp instead of a slot, so it too is the same on every client.
 *
 * Positions are in STORM space: the unit disc, centre 0,0, radius 1. The
 * renderer scales them into canvas px.
 */

export const SLOT_S = 0.25;
export const STRIKE_LIFE_S = 0.7;

/** Seconds per flow-map phase in the shader (see storm-shader.js). */
export const CYCLE_S = 7;
/** Rigid spin at 100% Spin Speed, radians a second. */
export const BASE_SPIN = 0.35;

/**
 * Seconds per flow-map phase for a storm. The faster the inner storm turns
 * (Inner Spin, 0..1, and Gravity Well, 0..1), the further the two phases drift
 * apart before they cross-fade, which shows as ghosting and a beat; so the
 * cycle shortens as they rise. A pure function of the fields, so every client
 * runs the same cycle and the clock stays shared.
 */
export function cycleSecondsFor(shear = 0, gravity = 0) {
  return CYCLE_S / (1 + Math.max(0, shear) * 0.6 + Math.max(0, gravity) * 1.6);
}

/**
 * The storm's clock-driven uniforms at `nowMs` (wall clock): the rigid
 * rotation phase and the two flow-map phases with their noise offsets. Worked
 * out here in double precision, so the shader never sees a large number, and
 * from the wall clock, so every client draws the same storm. Each phase's
 * offset is re-rolled when that phase resets — while its weight is zero — so
 * the pattern never visibly repeats.
 */
export function stormClock(nowMs, spinPct, seedBase = 0, cycleS = CYCLE_S) {
  const t = nowMs / 1000;
  const omega = (Math.max(0, spinPct) / 100) * BASE_SPIN;
  const phase = ((t * omega) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const c = t / cycleS;
  const s0 = c - Math.floor(c);
  const c1 = c + 0.5;
  const s1 = c1 - Math.floor(c1);
  const off = idx => {
    const rand = mulberry32(_slotSeed(seedBase ^ 0x27d4eb2f, idx));
    return [rand() * 40, rand() * 40];
  };
  const [ax, ay] = off(Math.floor(c));
  const [bx, by] = off(Math.floor(c1));
  return { phase, cycle: [s0, s1, 0, 0], offsets: [ax, ay, bx, by] };
}

/**
 * The singularity's clock-driven values at `nowMs`: the core's pulse (0..1, a
 * sine at up to 0.6 Hz at 100%) and the gravity-wave phase (0..1, one ring
 * every ~3 s). Reduced to a fraction in double precision before any sine, for
 * the same reason as `stormClock`.
 */
export function coreClock(nowMs, pulsePct) {
  const t = nowMs / 1000;
  const cyc = (t * (Math.max(0, pulsePct) / 100) * 0.6) % 1;
  const pulse = 0.5 + 0.5 * Math.sin(cyc * Math.PI * 2);
  const ripple = (t * 0.35) % 1;
  return { pulse, ripple };
}

/**
 * A compass bearing the light comes FROM (0 the top of the map, clockwise) →
 * the unit vector toward the sun in screen space, y down. The shader's height
 * samples step along it.
 */
export function sunVector(bearing) {
  const b = (Number(bearing) || 0) * Math.PI / 180;
  return { x: Math.sin(b), y: -Math.cos(b) };
}

/** 32-bit FNV-1a of a string. */
export function hashString(s) {
  let h = 0x811c9dc5;
  const str = String(s ?? "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small, well-mixed seeded PRNG returning [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function _slotSeed(base, slot) {
  // Mix the slot in two halves: slot numbers run past 2^32 / 4 at wall-clock
  // magnitudes, and Math.imul only takes 32 bits.
  const lo = slot % 4294967296;
  const hi = Math.floor(slot / 4294967296);
  return (Math.imul(base ^ lo, 0x9e3779b1) ^ Math.imul(hi + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
}

/**
 * A seeded lightning bolt between two points: a jagged main run whose sideways
 * displacement tapers to nothing at both ends (so it meets the points it was
 * asked to join), plus a few forks. Same shape as `buildLightningPath`.
 */
export function seededBoltPath(rand, x0, y0, x1, y1, { segments = 10, jitter = 0.16, forks = 2 } = {}) {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const main = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const off = (rand() * 2 - 1) * jitter * len * Math.sin(t * Math.PI);
    main.push({ x: x0 + dx * t + nx * off, y: y0 + dy * t + ny * off });
  }
  const branches = [];
  const base = Math.atan2(dy, dx);
  for (let f = 0; f < forks; f++) {
    if (rand() > 0.6) continue;
    const at = main[1 + Math.floor(rand() * Math.max(1, segments - 2))];
    const ang = base + (rand() < 0.5 ? -1 : 1) * (0.4 + rand() * 0.7);
    const bl = len * (0.18 + rand() * 0.22);
    const pts = [];
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const off = (rand() * 2 - 1) * jitter * 0.8 * bl * Math.sin(t * Math.PI);
      pts.push({
        x: at.x + Math.cos(ang) * bl * t - Math.sin(ang) * off,
        y: at.y + Math.sin(ang) * bl * t + Math.cos(ang) * off,
      });
    }
    branches.push(pts);
  }
  return { main, branches };
}

/**
 * One strike from a seeded PRNG. `eye` and `boltSize` are fractions of the
 * radius. The flash sits on the strike point; the bolt is a chord THROUGH it,
 * so it reads as lightning arcing past rather than ending neatly on screen.
 */
export function makeStrike(rand, { eye = 0.1, boltSize = 0.25, strength = 1 } = {}) {
  const inner = Math.min(0.85, eye * 1.2 + 0.05);
  const r = inner + rand() * (0.9 - inner);
  const a = rand() * Math.PI * 2;
  const x = Math.cos(a) * r, y = Math.sin(a) * r;
  const s = strength * (0.6 + rand() * 0.4);
  let bolt = null;
  if (boltSize > 0) {
    const half = boltSize * (0.6 + rand() * 0.6) * 0.5;
    const ba = rand() * Math.PI * 2;
    const t = 0.25 + rand() * 0.5; // where along the chord the strike point falls
    const x0 = x - Math.cos(ba) * half * 2 * t, y0 = y - Math.sin(ba) * half * 2 * t;
    const x1 = x + Math.cos(ba) * half * 2 * (1 - t), y1 = y + Math.sin(ba) * half * 2 * (1 - t);
    bolt = seededBoltPath(rand, x0, y0, x1, y1);
  }
  // Re-strikes: real lightning flickers two or three times along one channel.
  const restrikes = [0, 0.09 + rand() * 0.06];
  if (rand() < 0.5) restrikes.push(0.22 + rand() * 0.12);
  return { x, y, strength: s, bolt, restrikes };
}

/**
 * Strikes that START in the slots (fromSlot, toSlot] — the renderer calls this
 * each frame with the last slot it checked. `ratePerMin` 0 never strikes.
 * Returns `{ at (s, wall clock), ...strike }`.
 */
export function strikesBetween(seedBase, fromSlot, toSlot, ratePerMin, opts = {}) {
  const out = [];
  if (!(ratePerMin > 0) || !(toSlot > fromSlot)) return out;
  const chance = Math.min(1, (ratePerMin / 60) * SLOT_S);
  for (let slot = fromSlot + 1; slot <= toSlot; slot++) {
    const rand = mulberry32(_slotSeed(seedBase, slot));
    if (rand() >= chance) continue;
    const at = slot * SLOT_S + rand() * SLOT_S;
    out.push({ at, ...makeStrike(rand, opts) });
  }
  return out;
}

/** A strike the GM called, seeded from its stamp (ms). Always a big one. */
export function calledStrike(seedBase, stampMs, opts = {}) {
  const rand = mulberry32(_slotSeed(seedBase ^ 0x5bd1e995, Math.floor(stampMs)));
  return { at: stampMs / 1000, ...makeStrike(rand, { ...opts, boltSize: Math.max(0.35, opts.boltSize ?? 0), strength: 1.4 }) };
}

/**
 * How bright a strike is `age` seconds after it began: each re-strike is a
 * sharp rise and a fast fall, the last one fading out over the strike's life.
 */
export function strikeIntensity(strike, age) {
  if (age < 0 || age > STRIKE_LIFE_S) return 0;
  let v = 0;
  for (const t0 of strike.restrikes ?? [0]) {
    const a = age - t0;
    if (a < 0) continue;
    v = Math.max(v, a < 0.02 ? a / 0.02 : Math.exp(-(a - 0.02) * 11));
  }
  const tail = 1 - Math.max(0, (age - STRIKE_LIFE_S * 0.6) / (STRIKE_LIFE_S * 0.4));
  return v * tail * (strike.strength ?? 1);
}
