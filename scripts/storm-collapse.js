/**
 * sta2e-toolkit | storm-collapse.js
 *
 * The timeline of a Storm Vortex collapse — the storm falling in on its core,
 * the detonation, the shockwave and the rain of debris from the eye — as pure
 * functions of the wall clock and the GM's stamp. A leaf with NO imports, so
 * the renderer, the damage scheduler and the tests share one answer.
 *
 * Everything is ANALYTIC: where a particle is, how far the shockwave has run,
 * how hard the storm is squeezed, are computed from elapsed time alone, never
 * integrated frame by frame. That is what lets a client that joins (or whose
 * tab wakes) mid-collapse land on the same frame as everyone else, and lets
 * the active GM time each ship's damage to the moment the front reaches it.
 */

/** Seconds from detonation until the shockwave reaches its full reach. */
export const SHOCK_S = 2.0;
/** Seconds the detonation flash takes to fade. */
export const FLASH_S = 1.0;
/** Seconds after detonation over which the eye keeps raining debris. */
export const DEBRIS_EMIT_S = 0.6;
/** The burst: nearly every particle leaves the eye inside this first instant. */
export const DEBRIS_BURST_S = 0.06;
/** The longest a debris particle lives. */
export const DEBRIS_LIFE_MAX_S = 2.8;
/** Seconds after detonation until nothing is left to draw. */
export const BLAST_S = DEBRIS_EMIT_S + DEBRIS_LIFE_MAX_S;
/** How small the storm is squeezed at the instant it detonates (share of its radius). */
export const COLLAPSED_SCALE = 0.08;
/**
 * The held breath: the last HUSH_S of the collapse, when the converging ring has
 * closed and the core dims almost to nothing before it detonates.
 */
export const HUSH_S = 0.35;
/** Extra spin at the end of the collapse, rad/s, on top of the storm's own. */
const SPIN_BOOST = 9;

const clamp01 = v => Math.max(0, Math.min(1, v));

/** The default suspense pause, seconds, between the storm falling in and detonating. */
export const DEFAULT_PAUSE_S = 1.5;

/** Seconds from the stamp to the detonation. */
export function detonationS(collapseS, pauseS = 0) {
  return Math.max(0.5, Number(collapseS) || 4) + Math.max(0, Number(pauseS) || 0);
}

/**
 * Where a collapse stands at `nowMs`. Three beats: the storm falls in
 * (`collapseS`), holds collapsed for the suspense pause (`pauseS`), detonates.
 *
 *  - `phase`: "none" (no stamp, or one in the future), "collapse" (falling in
 *    or holding), "blast" (after detonation, while anything is still drawn) or
 *    "done" (the storm is gone until the GM restores it).
 *  - `p`: 0..1 through the fall; 1 through the pause.
 *  - `paused`: 0..1 through the suspense pause, 0 outside it.
 *  - `scale`: the storm's size, 1 → COLLAPSED_SCALE, slow at first then rushing.
 *  - `heat`: 0..1, how white-hot the compressed cloud and core burn.
 *  - `extraPhase`: radians to add to the storm's spin (it spins up as it falls in),
 *    reduced mod 2π in double precision.
 *  - `fade`: 0..1, the storm's own disc vanishing at detonation.
 *  - `blastS`: seconds since detonation (negative before it).
 *  - `flash`: 0..1, the detonation flash.
 *  - `shock`: 0..1 through the shockwave's run (−1 before detonation, >1 after).
 *  - `implode`: 0..1 through the last second of the fall, for the converging
 *    ring that draws everything into the core.
 *  - `hush`: 0..1, the core dimming to an ember before it goes — over the
 *    pause's first moments, or (with no pause) the last HUSH_S of the fall.
 *  - `cloudFade`: 0..1, the clouds alone fading away, leaving the core's
 *    ember by itself: over the pause's first moments (or at detonation).
 *  - `throb`: 0..1, the ember's heartbeat during the pause, quickening as the
 *    detonation nears.
 */
export function collapseState(nowMs, stampMs, collapseS, pauseS = 0) {
  const C = Math.max(0.5, Number(collapseS) || 4);
  const P = Math.max(0, Number(pauseS) || 0);
  const none = {
    phase: "none", p: 0, paused: 0, scale: 1, heat: 0, extraPhase: 0, fade: 0,
    blastS: -1, flash: 0, shock: -1, implode: 0, hush: 0, throb: 0, cloudFade: 0,
  };
  if (!stampMs || !Number.isFinite(stampMs)) return none;
  const t = (nowMs - stampMs) / 1000;
  if (t < 0) return none;

  // The spin-up: ω = SPIN_BOOST·p², integrated over the fall; full speed after.
  const spinAt = p => (SPIN_BOOST * C * p * p * p) / 3;
  const TAU = Math.PI * 2;
  const D = C + P;

  if (t < C) {
    const p = t / C;
    const squeeze = Math.pow(p, 2.2);
    // With no pause the held breath comes out of the end of the fall.
    const hushS = P > 0 ? 0 : Math.min(HUSH_S, C * 0.15);
    const win = Math.min(1, C * 0.35);
    const impl = clamp01((t - (C - hushS - win)) / win);
    const hush = hushS > 0 ? clamp01((t - (C - hushS)) / hushS) : 0;
    return {
      phase: "collapse", p, paused: 0,
      scale: 1 - (1 - COLLAPSED_SCALE) * squeeze,
      heat: Math.pow(p, 3),
      extraPhase: spinAt(p) % TAU,
      fade: 0, blastS: t - D, flash: 0, shock: -1, implode: hush > 0 ? 0 : impl, hush, throb: 0, cloudFade: 0,
    };
  }
  if (t < D) {
    const pt = t - C;
    // A heartbeat that quickens: 1.1 beats/s rising to ~3 by the end of the pause.
    const beats = 1.1 * pt + (0.95 * pt * pt) / Math.max(P, 0.5);
    const throb = Math.pow(0.5 + 0.5 * Math.cos(TAU * beats), 8);
    return {
      phase: "collapse", p: 1, paused: pt / P,
      scale: COLLAPSED_SCALE,
      heat: 1,
      extraPhase: (spinAt(1) + SPIN_BOOST * pt) % TAU,
      fade: 0, blastS: t - D, flash: 0, shock: -1, implode: 0,
      hush: clamp01(pt / Math.min(0.4, P)), throb,
      cloudFade: clamp01(pt / Math.min(0.35, P)),
    };
  }
  const b = t - D;
  return {
    phase: b > BLAST_S ? "done" : "blast", p: 1, paused: 0,
    scale: COLLAPSED_SCALE,
    heat: 1,
    extraPhase: (spinAt(1) + SPIN_BOOST * (P + b)) % TAU,
    fade: clamp01(b / 0.35),
    blastS: b,
    flash: b < FLASH_S ? Math.pow(1 - b / FLASH_S, 1.5) : 0,
    shock: b / SHOCK_S,
    implode: 0, hush: 0, throb: 0, cloudFade: 1,
  };
}

/** The shockwave's radius at `q` (0..1 through its run), as a share of its reach. Eases out. */
export function shockRadiusFrac(q) {
  const k = clamp01(q);
  return 1 - (1 - k) * (1 - k);
}

/**
 * The shockwave's two fronts at `blastS` seconds after detonation: radius as a
 * share of the reach and strength 0..1 for the leading front and its echo, and
 * the light rays from the eye (0..1). Shared by the shader and the sprite fallback.
 */
export function shockFronts(blastS) {
  const q1 = blastS / SHOCK_S;
  const q2 = (blastS - 0.22) / (SHOCK_S * 1.2);
  const live = q => q > 0 && q < 1;
  return {
    front: live(q1) ? shockRadiusFrac(q1) : 0,
    frontK: live(q1) ? Math.pow(1 - q1, 1.1) : 0,
    echo: live(q2) ? shockRadiusFrac(q2) : 0,
    echoK: live(q2) ? 0.7 * Math.pow(1 - q2, 1.1) : 0,
    rays: blastS >= 0 && blastS < 1.4 ? Math.pow(1 - blastS / 1.4, 1.6) : 0,
  };
}

/**
 * Seconds after detonation that the shockwave front reaches `frac` of its reach
 * (the inverse of `shockRadiusFrac`). Past the reach, null: it never gets there.
 */
export function shockArrivalS(frac) {
  if (!(frac >= 0)) return 0;
  if (frac > 1) return null;
  return SHOCK_S * (1 - Math.sqrt(1 - frac));
}

// ── Debris ──────────────────────────────────────────────────────────────────

function _mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The debris for one collapse — a sudden explosion, not a shower: 85% of it
 * leaves the eye in the first DEBRIS_BURST_S at high speed and is braked hard
 * by drag, so it bursts out and hangs; the rest are slower embers drifting out
 * over DEBRIS_EMIT_S. `count` particles from a PRNG seeded by the storm and
 * the GM's stamp, so every client throws the same ones.
 *
 * A particle: `emit` (s after detonation; most leave early), `angle`, `speed`
 * (storm radii / s at launch), `drag` (1/s), `life` (s), `size` (0.5..1.7),
 * `kind` (0 a streaking spark, 1 a glowing ember), `tint` (0 white, 1 core,
 * 2 plasma), `swirl` (radians the path curls by as it slows — the gravity
 * well's last pull).
 */
export function debrisParticles(seed, count) {
  const rnd = _mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const out = [];
  const n = Math.max(0, Math.floor(count));
  for (let i = 0; i < n; i++) {
    const burst = rnd() < 0.85;
    const spark = burst ? rnd() < 0.7 : rnd() < 0.2;
    out.push({
      emit: burst ? DEBRIS_BURST_S * rnd() : DEBRIS_BURST_S + (DEBRIS_EMIT_S - DEBRIS_BURST_S) * Math.pow(rnd(), 1.5),
      angle: rnd() * Math.PI * 2,
      // Launch speed (radii/s) over drag (1/s) is how far it gets: up to ~2 radii.
      speed: burst
        ? (spark ? 3.5 + 7 * rnd() * rnd() : 1.6 + 3 * rnd())
        : 0.4 + 0.9 * rnd(),
      drag: burst ? 3.2 + 2.4 * rnd() : 1.4 + 1.2 * rnd(),
      life: Math.min(DEBRIS_LIFE_MAX_S, spark ? 0.7 + 0.9 * rnd() : 1.4 + 1.4 * rnd()),
      size: 0.5 + 1.2 * rnd(),
      kind: spark ? 0 : 1,
      tint: rnd() < 0.35 ? 0 : rnd() < 0.6 ? 1 : 2,
      swirl: (rnd() - 0.5) * 1.2,
    });
  }
  return out;
}

/**
 * One particle `blastS` seconds after detonation, or null while it is unborn or
 * dead. `x`, `y` are in storm radii from the eye; `heading` is the direction
 * it is moving (radians); `speed` its current speed (radii / s); `alpha` 0..1.
 */
export function particleAt(part, blastS) {
  const age = blastS - part.emit;
  if (age < 0 || age > part.life) return null;
  const slow = 1 - Math.exp(-part.drag * age);
  const dist = (part.speed * slow) / part.drag;
  const ang = part.angle + part.swirl * slow;
  const speed = part.speed * Math.exp(-part.drag * age);
  // Heading: radial, bent by the curl's rate of change.
  const curlRate = part.swirl * part.drag * Math.exp(-part.drag * age);
  const heading = ang + Math.atan2(dist * curlRate, Math.max(1e-6, speed));
  const fadeIn = clamp01(age / 0.08);
  const alpha = fadeIn * Math.pow(1 - age / part.life, 1.3);
  return { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist, heading, speed, alpha };
}
