/**
 * sta2e-toolkit | anomaly-aperture.js
 *
 * When a Spatial Anomaly is open, how far, and where its arcs crackle. Imports
 * only the seeded PRNG from storm-lightning.js (itself a leaf).
 *
 * **The whole timeline is analytic.** A GM's open or close is one flag,
 * `aperture: {open, at, from, stay}`: the wanted state, the wall-clock stamp, how
 * far open it was at that instant, and the Stay Open time it opened with. Every client derives the frame from it, so
 * nothing is integrated, nothing is broadcast, and a client arriving mid-bloom
 * lands on the same frame. `from` is what lets a close interrupt an opening
 * without a jump; `eye` does the same for a twister's eye. Closing by itself after Stay Open is derived too: no one
 * writes a second update.
 */

import { hashString, mulberry32 } from "./storm-lightning.js";

/** The closing collapse leaves a flash that dies away over this long. */
export const CLOSE_FLASH_S = 0.6;
/** How long the flare of a ship passing through lasts. */
export const TRANSIT_FLARE_S = 1.4;
export const MAX_ARCS = 4;
/** When the eye starts to show and is fully open, in Opening Times. */
const EYE_FROM = 0.6, EYE_TO = 1.6;
/** The jet leaves the throat, is at full reach, turns back and is gone, in Opening Times. */
const JET = [0.28, 0.62, 0.74, 1.3];
function _jet(tau) {
  const out = 1 - _clamp01((tau - JET[0]) / (JET[1] - JET[0]));
  return (1 - out * out * out) * (1 - _smooth(JET[2], JET[3], tau));
}

const _clamp01 = x => Math.max(0, Math.min(1, x));
const _smooth = (a, b, x) => { const t = _clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Ease out with a slight overshoot: the mouth blooms a touch wide, then settles. */
function _bloom(t) {
  const c = 0.9, u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

/**
 * @param {number} nowMs
 * @param {object} a  {open, at (ms, 0 = settled), from (0..1), openTime, closeTime, stayOpen (s, 0 = stays)}
 *   fromEye (0..1): how far the eye was open at `at`; as `from` when left out.
 *   fromJet (0..1): how far out the jet was at `at`.
 * @returns {{phase: "opening"|"open"|"closing"|"closed", open: number, flash: number, wind: number, age: number, eye: number, jet: number}}
 *   open — 0..~1.05, the size of the mouth; flash — 0..1, the burst of light;
 *   eye — 0..1, how far a twister's middle has drawn back from its eye;
 *   jet — 0..1, the reach of the plume thrown out as it opens;
 *   wind — 0..1, extra twist wound into the spiral; age — seconds into the phase.
 */
export function apertureState(nowMs, { open, at = 0, from = 0, fromEye = from, fromJet = 0, openTime = 3, closeTime = 2, stayOpen = 0 }) {
  if (!at) return { phase: open ? "open" : "closed", open: open ? 1 : 0, flash: 0, wind: 0, age: Infinity, eye: open ? 1 : 0, jet: 0 };
  const s = Math.max(0, (nowMs - at) / 1000);
  // The twister holds the middle until the mouth has formed, then draws back
  // from the eye; that runs on past Opening Time.
  const eyeAt = sec => fromEye + (1 - fromEye) * _smooth(EYE_FROM * openTime, EYE_TO * openTime, sec);
  // Only a mouth opening from shut throws a full one; an old one is drawn in first.
  const jetAt = sec => Math.max((1 - from) * _jet(sec / openTime), fromJet * (1 - _smooth(0, 0.3, sec / openTime)));
  if (!open) return _closing(s, closeTime, from, fromEye, fromJet);
  if (s < openTime) {
    const t = s / openTime;
    return {
      phase: "opening",
      open: from + (1 - from) * _bloom(t),
      // A point of light, a burst as the mouth forms, dying away as it settles.
      flash: (1 - from) * _smooth(0, 0.12, t) * Math.pow(1 - t, 1.6),
      wind: (1 - from) * (1 - t) * (1 - t),
      age: s, eye: eyeAt(s), jet: jetAt(s),
    };
  }
  if (stayOpen > 0 && s >= openTime + stayOpen) return _closing(s - openTime - stayOpen, closeTime, 1, eyeAt(openTime + stayOpen), jetAt(openTime + stayOpen));
  return { phase: "open", open: 1, flash: 0, wind: 0, age: s - openTime, eye: eyeAt(s), jet: jetAt(s) };
}

function _closing(s, closeTime, from, fromEye, fromJet) {
  if (s < closeTime) {
    const t = s / closeTime;
    return { phase: "closing", open: from * (1 - t * t * t), flash: from * _smooth(0.7, 1, t), wind: from * t * t, age: s,
      eye: fromEye * (1 - _smooth(0, 0.6, t)), jet: fromJet * (1 - _smooth(0, 0.5, t)) };
  }
  const k = 1 - (s - closeTime) / CLOSE_FLASH_S;
  return { phase: "closed", open: 0, flash: from * Math.max(0, k) ** 2, wind: 1, age: s - closeTime, eye: 0, jet: 0 };
}

export const isOpenPhase = phase => phase === "open" || phase === "opening";

/**
 * How big and how strong to draw it. A closed anomaly with a Closed Trace keeps
 * a small faint shimmer, so the opening grows out of that rather than of nothing.
 */
export function apertureLook(open, trace) {
  const t = _clamp01(trace);
  return {
    scale: Math.max(open, t > 0 ? 0.25 : 0),
    alpha: t * 0.6 + (1 - t * 0.6) * _smooth(0, 0.25, open),
  };
}

/** Smooth seeded noise over time, 0..1: a value per slot, eased between. */
function _drift(t, seed, channel) {
  const slot = Math.floor(t), f = t - slot, e = f * f * (3 - 2 * f);
  const v = s => mulberry32(hashString(`${seed}|w${channel}|${s}`))();
  return v(slot) * (1 - e) + v(slot + 1) * e;
}
/** Which way the opening jet bends, in the anomaly's turned frame. */
export const JET_BEARING = Math.atan2(-0.60, -0.52);
/** An unsteady mouth's own spurts: one chance of one in every slot this long. */
const SPURT_S = 2.6;

/**
 * How an unsteady anomaly differs from `st` (apertureState) at this moment. Like
 * everything here it is a function of the wall clock and the behavior's seed
 * alone, so every client sees the same lurch. `k` is Instability, 0..1; at 0
 * nothing changes.
 * @returns {{scale: number, eye: number, jet: number, bearing: number, flicker: number}}
 *   scale — multiplies the mouth's size; eye — how open the eye is; jet and
 *   bearing — the plume's reach and which way it bends; flicker — -0.5..1, added light.
 */
export function unsteady(st, nowMs, seed, k) {
  const calm = { scale: 1, eye: st.eye, jet: st.jet, bearing: JET_BEARING, flicker: 0 };
  if (!(k > 0) || !(st.open > 0)) return calm;
  const t = nowMs / 1000;
  // The eye keeps clenching: now and then most of the way, with a tremor on top.
  const clench = _smooth(0.50, 0.80, _drift(t * 0.75, seed, "eye"));
  const eye = st.eye * (1 - k * (0.80 * clench + 0.16 * _drift(t * 3.4, seed, "tremor")));
  const scale = 1 + k * (0.13 * (_drift(t * 0.9, seed, "size") - 0.5) + 0.05 * (_drift(t * 4.3, seed, "shake") - 0.5));
  // Power surges: a jolt of light that stutters out, and dips between.
  const u = t / 0.9, slot = Math.floor(u), f = u - slot;
  const r = mulberry32(hashString(`${seed}|surge|${slot}`));
  const surge = r() < 0.45 * k ? (0.4 + 0.6 * r()) * Math.min(1, f / 0.05) * Math.pow(1 - f, 2) * (0.6 + 0.4 * Math.cos(f * 40)) : 0;
  const flicker = surge - 0.4 * k * _smooth(0.55, 0.9, _drift(t * 2.1, seed, "dim"));
  // Spurts of cloud in any direction, once the opening's own jet is back in.
  let { jet, bearing } = calm;
  if (st.jet <= 0) {
    const w = t / SPURT_S, ws = Math.floor(w), wf = w - ws;
    const q = mulberry32(hashString(`${seed}|spurt|${ws}`));
    if (q() < 0.8 * k) {
      const out = 1 - _clamp01(wf / 0.22);
      bearing = q() * Math.PI * 2;
      jet = (0.60 + 0.35 * q()) * (1 - out * out * out) * (1 - _smooth(0.32, 0.92, wf)) * _smooth(0.75, 1, st.eye);
    }
  }
  return { scale, eye, jet, bearing, flicker };
}

/** The extra flash while a ship passes through, `ageS` seconds after it crossed. */
export function transitFlare(ageS) {
  if (!(ageS >= 0) || ageS >= TRANSIT_FLARE_S) return 0;
  return 0.7 * _smooth(0, 0.08, ageS) * Math.pow(1 - ageS / TRANSIT_FLARE_S, 2);
}

/**
 * The half-length of the largest ellipse of this aspect, turned by `angle`
 * degrees, that fits a width × height box.
 */
export function fitHalfLength(width, height, aspect, angle) {
  const a = (Number(angle) || 0) * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a), k = aspect;
  const ex = Math.sqrt(c * c + k * k * s * s), ey = Math.sqrt(s * s + k * k * c * c);
  return Math.min(width / 2 / ex, height / 2 / ey);
}

/**
 * The energy arcs alight at `nowMs`, the same on every client: `MAX_ARCS`
 * channels, each cutting time into its own slots, and a PRNG seeded by the
 * behavior and the slot deciding whether, where and which way.
 * Positions are in half-lengths, in the anomaly's own turned frame.
 * @returns {{x, y, angle, k}[]}  k is the strength, 0 for a channel at rest.
 */
export function arcsAt(nowMs, seed, rate, { rift = false, aspect = 1 } = {}) {
  const out = [];
  for (let i = 0; i < MAX_ARCS; i++) {
    const len = 0.42 + i * 0.13;
    const u = nowMs / 1000 / len + i * 0.37;
    const slot = Math.floor(u), f = u - slot;
    const r = mulberry32(hashString(`${seed}|${i}|${slot}`));
    if (r() >= rate) { out.push({ x: 0, y: 0, angle: 0, k: 0 }); continue; }
    const strength = 0.5 + 0.5 * r();
    // Strikes hard, flickers, and is gone before the slot turns over.
    const k = strength * Math.min(1, f / 0.06) * Math.pow(1 - f, 1.5) * (0.65 + 0.35 * Math.cos(f * 34));
    if (rift) {
      const side = r() < 0.5 ? -1 : 1;
      out.push({ x: (r() * 2 - 1) * 0.7, y: 0, angle: side * (Math.PI / 2 + (r() - 0.5) * 1.6), k });
    } else {
      const th = r() * Math.PI * 2;
      out.push({ x: Math.cos(th) * 0.4, y: Math.sin(th) * 0.4 * aspect, angle: th + (r() - 0.5) * 1.8, k });
    }
  }
  return out;
}
