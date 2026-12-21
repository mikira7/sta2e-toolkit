// node tests/storm-vortex.mjs
//
// Storm Vortex: every preset writes the same fields inside the schema's ranges,
// and the clock and the lightning schedule are the same on every client (pure
// functions of the wall clock and the behavior's uuid), continuous, and at the
// rate asked for.
import assert from 'node:assert/strict';
import {
  STORM_PRESETS, STORM_PRESET_FIELDS, STORM_FIELD_RANGES, STORM_SPIN_DIRECTIONS,
  stormPresetDefaults, stormPresetChoices, DEFAULT_STORM_PRESET, isStormPresetId,
} from '../scripts/storm-presets.js';
import {
  stormClock, strikesBetween, calledStrike, strikeIntensity, hashString, mulberry32,
  seededBoltPath, sunVector, coreClock, cycleSecondsFor, SLOT_S, STRIKE_LIFE_S, CYCLE_S,
} from '../scripts/storm-lightning.js';
import {
  collapseState, shockRadiusFrac, shockArrivalS, debrisParticles, particleAt, shockFronts, HUSH_S, detonationS,
  SHOCK_S, BLAST_S, COLLAPSED_SCALE, DEBRIS_LIFE_MAX_S,
} from "../scripts/storm-collapse.js";

// ── Presets ──────────────────────────────────────────────────────────────────
const hex = /^#[0-9a-f]{6}$/i;
assert.ok(isStormPresetId(DEFAULT_STORM_PRESET));
assert.deepEqual(Object.keys(stormPresetChoices()), Object.keys(STORM_PRESETS));
for (const [id, preset] of Object.entries(STORM_PRESETS)) {
  const d = preset.defaults;
  assert.deepEqual(Object.keys(d).sort(), [...STORM_PRESET_FIELDS].sort(), `${id}: same fields`);
  for (const key of ['cloudColor', 'shadowColor', 'eyeColor', 'plasmaColor', 'lightningColor']) assert.match(d[key], hex, `${id}.${key}`);
  assert.ok(d.spinDirection in STORM_SPIN_DIRECTIONS, `${id}.spinDirection`);
  assert.ok(Number.isInteger(d.arms), `${id}.arms is whole`);
  for (const [key, [min, max]] of Object.entries(STORM_FIELD_RANGES)) {
    if (!(key in d)) continue;
    assert.ok(typeof d[key] === 'number' && d[key] >= min && d[key] <= max, `${id}.${key} = ${d[key]} in [${min}, ${max}]`);
  }
  const copy = stormPresetDefaults(id);
  copy.opacity = -1;
  assert.notEqual(STORM_PRESETS[id].defaults.opacity, -1);
}
assert.deepEqual(stormPresetDefaults('nope'), stormPresetDefaults(DEFAULT_STORM_PRESET));

// ── PRNG and hash ────────────────────────────────────────────────────────────
assert.equal(hashString('Scene.a.Region.b.RegionBehavior.c'), hashString('Scene.a.Region.b.RegionBehavior.c'));
assert.notEqual(hashString('a'), hashString('b'));
{
  const r = mulberry32(42);
  let lo = 1, hi = 0;
  for (let i = 0; i < 2000; i++) { const v = r(); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  assert.ok(lo >= 0 && hi < 1 && lo < 0.01 && hi > 0.99, 'mulberry32 spans [0, 1)');
}

// ── Clock ────────────────────────────────────────────────────────────────────
const NOW = Date.UTC(2026, 11, 21, 18, 30); // wall-clock magnitude
{
  const seed = hashString('storm');
  const a = stormClock(NOW, 60, seed), b = stormClock(NOW, 60, seed);
  assert.deepEqual(a, b, 'two clients at the same instant agree');
  assert.ok(a.phase >= 0 && a.phase < Math.PI * 2);
  // Flow phases are half a cycle apart and in [0, 1).
  const [s0, s1] = a.cycle;
  assert.ok(s0 >= 0 && s0 < 1 && s1 >= 0 && s1 < 1);
  assert.ok(Math.abs(((s1 - s0 + 1) % 1) - 0.5) < 1e-9);
  // Rotation is smooth frame to frame (no float32-style wobble at 1.8e12 ms).
  const step = stormClock(NOW + 16, 60, seed).phase - a.phase;
  assert.ok(Math.abs(step - 0.016 * 0.6 * 0.35) < 1e-6, `phase step ${step}`);
  // A phase's noise offset may only change while that phase's weight is ~0,
  // i.e. when its s wraps to 0.
  for (let t = 0; t < CYCLE_S * 3000; t += 50) {
    const p = stormClock(NOW + t, 60, seed), q = stormClock(NOW + t + 50, 60, seed);
    for (const k of [0, 1]) {
      const changed = p.offsets[k * 2] !== q.offsets[k * 2];
      if (changed) assert.ok(q.cycle[k] < 0.02, `offset ${k} changed at s=${q.cycle[k]}`);
    }
  }
  assert.equal(stormClock(NOW, 0, seed).phase, 0, 'spin 0 holds still');
}

// ── Strikes ──────────────────────────────────────────────────────────────────
{
  const seed = hashString('Scene.x.Region.y.RegionBehavior.z');
  const opts = { eye: 0.12, boltSize: 0.3 };
  const s0 = Math.floor(NOW / 1000 / SLOT_S);
  const a = strikesBetween(seed, s0, s0 + 2400, 30, opts); // ten minutes at 30 / min
  const b = strikesBetween(seed, s0, s0 + 2400, 30, opts);
  assert.deepEqual(a, b, 'same strikes on every client');
  // Chunked the way the renderer asks (frame by frame) gives the same list.
  const chunked = [];
  for (let s = s0; s < s0 + 2400; s += 3) chunked.push(...strikesBetween(seed, s, Math.min(s + 3, s0 + 2400), 30, opts));
  assert.deepEqual(chunked, a, 'chunked == one pass');
  assert.ok(a.length > 240 && a.length < 360, `~300 strikes in 10 min at 30/min, got ${a.length}`);
  for (const st of a) {
    const r = Math.hypot(st.x, st.y);
    assert.ok(r >= 0.12 * 1.2 && r <= 0.9 + 1e-9, `strike outside the eye, inside the rim (r=${r})`);
    assert.ok(st.at >= (s0 + 1) * SLOT_S && st.at < (s0 + 2401) * SLOT_S);
    assert.ok(st.bolt && st.bolt.main.length === 11);
  }
  assert.equal(strikesBetween(seed, s0, s0 + 2400, 0, opts).length, 0, 'rate 0 never strikes');
  assert.ok(strikesBetween(seed, s0, s0 + 2400, 30, { eye: 0.1, boltSize: 0 }).every(s => s.bolt === null), 'bolt length 0 draws no bolt');
  const other = strikesBetween(hashString('another storm'), s0, s0 + 2400, 30, opts);
  assert.notDeepEqual(other.slice(0, 5), a.slice(0, 5), 'two storms strike differently');

  const c1 = calledStrike(seed, NOW, opts), c2 = calledStrike(seed, NOW, opts);
  assert.deepEqual(c1, c2);
  assert.equal(c1.at, NOW / 1000);
  assert.ok(c1.bolt, 'a called strike always has a bolt');
}

// ── Bolt path ────────────────────────────────────────────────────────────────
{
  const { main } = seededBoltPath(mulberry32(7), 0, 0, 1, 0);
  assert.deepEqual(main[0], { x: 0, y: 0 }, 'bolt starts on its point');
  assert.ok(Math.abs(main.at(-1).x - 1) < 1e-9 && Math.abs(main.at(-1).y) < 1e-9, 'bolt ends on its point');
}

// ── Intensity ────────────────────────────────────────────────────────────────
{
  const st = { strength: 1, restrikes: [0, 0.12] };
  assert.equal(strikeIntensity(st, -0.1), 0);
  assert.equal(strikeIntensity(st, STRIKE_LIFE_S + 0.01), 0);
  assert.ok(strikeIntensity(st, 0.02) > 0.95);
  assert.ok(strikeIntensity(st, 0.14) > strikeIntensity(st, 0.11), 're-strike brightens again');
  assert.ok(strikeIntensity(st, STRIKE_LIFE_S - 0.001) < 0.01, 'fades out by the end');
}

// ── Sun ──────────────────────────────────────────────────────────────────────
{
  const near = (v, x, y) => Math.abs(v.x - x) < 1e-9 && Math.abs(v.y - y) < 1e-9;
  assert.ok(near(sunVector(0), 0, -1), 'bearing 0: sun at the top of the map (y up is negative)');
  assert.ok(near(sunVector(90), 1, 0), 'bearing 90: sun to the right');
  assert.ok(near(sunVector(180), 0, 1), 'bearing 180: sun at the bottom');
  assert.ok(near(sunVector(undefined), 0, -1), 'unset bearing falls back to 0');
}

// ── Singularity ───────────────────────────────────────────────────────────────
{
  const a = coreClock(NOW, 80), b = coreClock(NOW, 80);
  assert.deepEqual(a, b, "core pulse agrees across clients");
  assert.ok(a.pulse >= 0 && a.pulse <= 1 && a.ripple >= 0 && a.ripple < 1);
  // Smooth frame to frame at wall-clock magnitudes.
  assert.ok(Math.abs(coreClock(NOW + 16, 80).pulse - a.pulse) < 0.03, "pulse is smooth (steepest step at 0.48 Hz is 0.024 a frame)");
  assert.equal(coreClock(NOW, 0).pulse, 0.5, "pulse 0 holds steady");
  // The flow cycle shortens as the inner storm speeds up, never lengthens.
  assert.equal(cycleSecondsFor(0, 0), CYCLE_S);
  assert.ok(cycleSecondsFor(0.85, 0.8) < cycleSecondsFor(0.85, 0) && cycleSecondsFor(0.85, 0) < CYCLE_S);
  // A shorter cycle keeps the offset rule: an offset changes only as its phase resets.
  const T = cycleSecondsFor(0.85, 0.8), seed = hashString("well");
  for (let t = 0; t < T * 3000; t += 40) {
    const p = stormClock(NOW + t, 100, seed, T), q = stormClock(NOW + t + 40, 100, seed, T);
    for (const k of [0, 1]) if (p.offsets[k * 2] !== q.offsets[k * 2]) assert.ok(q.cycle[k] < 0.03);
  }
  const sing = STORM_PRESETS.singularity.defaults;
  assert.ok(sing.coreGlow > 0 && sing.gravity > 0, "the singularity preset has a core and a well");
  for (const [id, p] of Object.entries(STORM_PRESETS)) if (id !== "singularity") assert.equal(p.defaults.gravity, 0, id + " has no gravity well");
}

// ── Collapse ─────────────────────────────────────────────────────────────────
{
  const T0 = NOW, C = 4;
  assert.equal(collapseState(T0, 0, C).phase, "none", "no stamp, no collapse");
  assert.equal(collapseState(T0 - 10, T0, C).phase, "none", "a stamp in the future has not started");
  const a = collapseState(T0 + 1000, T0, C), b = collapseState(T0 + 3000, T0, C);
  assert.equal(a.phase, "collapse");
  assert.ok(b.scale < a.scale && a.scale < 1 && b.heat > a.heat, "it shrinks and heats as it falls in");
  // Continuous through detonation: the scale meets the collapsed size, the spin has no jump.
  const pre = collapseState(T0 + C * 1000 - 1, T0, C), post = collapseState(T0 + C * 1000 + 1, T0, C);
  assert.ok(Math.abs(pre.scale - COLLAPSED_SCALE) < 0.01 && post.scale === COLLAPSED_SCALE);
  const dPhase = Math.abs(((post.extraPhase - pre.extraPhase + Math.PI) % (Math.PI * 2)) - Math.PI);
  assert.ok(dPhase < 0.05, "extra spin is continuous across detonation");
  assert.equal(post.phase, "blast");
  assert.ok(post.flash > 0.99 && post.fade < 0.02, "the flash starts at full, the disc has not yet gone");
  assert.equal(collapseState(T0 + (C + 1) * 1000, T0, C).fade, 1, "the storm's disc is gone a second after");
  assert.equal(collapseState(T0 + (C + BLAST_S + 0.1) * 1000, T0, C).phase, "done", "and stays gone");
  // The shockwave: the arrival time inverts the radius curve.
  for (const frac of [0, 0.1, 0.5, 0.9, 1]) {
    const t = shockArrivalS(frac);
    assert.ok(Math.abs(shockRadiusFrac(t / SHOCK_S) - frac) < 1e-9, `arrival at ${frac}`);
  }
  assert.equal(shockArrivalS(1.2), null, "past the reach it never arrives");
  assert.ok(shockArrivalS(0.2) < shockArrivalS(0.8), "near ships are hit first");
  // The held breath: the converging ring has closed and the core dims, then it goes.
  const hushMid = collapseState(T0 + (C - HUSH_S / 2) * 1000, T0, C);
  assert.ok(hushMid.hush > 0.3 && hushMid.hush < 0.7 && hushMid.implode === 0, "the hush follows the implosion");
  assert.equal(collapseState(T0 + 1000, T0, C).hush, 0, "no hush early on");
  // The fronts: the leading one ahead of its echo, both gone by the end; rays only at first.
  const f1 = shockFronts(0.8);
  assert.ok(f1.front > f1.echo && f1.frontK > 0 && f1.echoK > 0 && f1.rays > 0);
  const f2 = shockFronts(BLAST_S);
  assert.ok(f2.frontK === 0 && f2.echoK === 0 && f2.rays === 0, "nothing left at the end");
  assert.equal(shockFronts(-0.1).frontK, 0, "nothing before detonation");
  // The suspense pause: collapsed and holding, then it goes.
  {
    const P = 1.5;
    assert.equal(detonationS(C, P), C + P);
    const hold = collapseState(T0 + (C + 0.8) * 1000, T0, C, P);
    assert.equal(hold.phase, "collapse", "still collapsing (holding) during the pause");
    assert.ok(hold.scale === COLLAPSED_SCALE && hold.hush === 1 && hold.blastS < 0, "fully in, dimmed, not yet blown");
    assert.ok(Math.abs(hold.paused - 0.8 / P) < 1e-9);
    assert.equal(hold.cloudFade, 1, "the clouds are gone during the pause: only the ember is left");
    assert.equal(collapseState(T0 + (C - 0.01) * 1000, T0, C, P).cloudFade, 0, "the clouds are there until it is fully in");
    assert.equal(collapseState(T0 + (C + 0.01) * 1000, T0, C, 0).cloudFade, 1, "with no pause they go at detonation");
    assert.equal(collapseState(T0 + (C - 0.1) * 1000, T0, C, P).hush, 0, "with a pause the dimming waits for it");
    assert.equal(collapseState(T0 + (C + P + 0.01) * 1000, T0, C, P).phase, "blast", "detonates after the pause");
    // The heartbeat quickens: the gaps between beats shrink.
    const peaks = [];
    let last = 0;
    for (let ms = 1; ms < P * 1000; ms++) {
      const k = collapseState(T0 + C * 1000 + ms, T0, C, P).throb;
      if (k > 0.98 && last <= 0.98) peaks.push(ms);
      last = k;
    }
    assert.ok(peaks.length >= 2, `beats: ${peaks}`);
    for (let i = 2; i < peaks.length; i++) assert.ok(peaks[i] - peaks[i - 1] < peaks[i - 1] - peaks[i - 2], "quickening");
    // Spin stays continuous into the pause and out of it.
    for (const at of [C, C + P]) {
      const x = collapseState(T0 + at * 1000 - 1, T0, C, P).extraPhase, y = collapseState(T0 + at * 1000 + 1, T0, C, P).extraPhase;
      assert.ok(Math.abs(((y - x + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.05, `spin continuous at ${at}`);
    }
  }
  // Debris: the same on every client, born after detonation, dead by the end.
  const d1 = debrisParticles(1234, 200), d2 = debrisParticles(1234, 200);
  assert.deepEqual(d1, d2, "debris is seeded");
  assert.notDeepEqual(debrisParticles(1235, 5), d1.slice(0, 5));
  for (const p of d1) {
    assert.equal(particleAt(p, p.emit - 0.01), null, "unborn");
    assert.equal(particleAt(p, BLAST_S + 0.01), null, "gone by the end");
    assert.ok(p.life <= DEBRIS_LIFE_MAX_S && p.emit + p.life <= BLAST_S + 1e-9);
    const mid = particleAt(p, p.emit + p.life / 2);
    assert.ok(mid && Number.isFinite(mid.x) && mid.alpha > 0 && mid.alpha <= 1);
    const later = particleAt(p, p.emit + p.life * 0.9);
    assert.ok(Math.hypot(later.x, later.y) >= Math.hypot(mid.x, mid.y), "it flies outward");
  }
}

console.log('storm-vortex: all checks passed');
