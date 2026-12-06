/**
 * sta2e-toolkit | squad-formation.js
 *
 * Where a squad's members go when the GM puts it into a formation from the
 * toolkit arrowhead's Squad section. Pure geometry — the writes are in
 * squad-hud.js — so it is covered by tests/squad-formation.mjs.
 *
 * Two kinds of formation:
 *  - **Leader formations** (wedge, V, line abreast, column, echelon): the leader
 *    stays where it is and keeps its facing; the formation is laid out off that
 *    facing with the spawner's own geometry (calcSpawnOffsets), moved so the
 *    lead slot sits on the leader, and every other member takes the free slot
 *    nearest to it, so nobody crosses the whole formation to get there.
 *  - **Surround**: every member, leader included, rings the target at an even
 *    spacing, facing inward. The ring clears the target's footprint and is wide
 *    enough that neighbours never overlap.
 *
 * All points are token centres. Rotations are Foundry token rotation in degrees
 * (0 = facing down the screen), the same convention ship-card-movement.js uses.
 */

import { calcSpawnOffsets } from "./spawn-patterns.js";

/** Formation id → { label, icon, pattern for calcSpawnOffsets }. */
export const SQUAD_FORMATIONS = Object.freeze({
  wedge:    { label: "Wedge",         icon: "fas fa-caret-up",          pattern: "formation" },
  v:        { label: "V",             icon: "fas fa-angle-up",          pattern: "v_formation" },
  abreast:  { label: "Line Abreast",  icon: "fas fa-grip-lines",        pattern: "line" },
  column:   { label: "Column",        icon: "fas fa-grip-lines-vertical", pattern: "line_vertical" },
  echelon:  { label: "Echelon",       icon: "fas fa-signal",            pattern: "diagonal" },
  surround: { label: "Surround Target", icon: "fas fa-crosshairs",      pattern: null },
});

const DEG = 180 / Math.PI;

/** Foundry token rotation (degrees, 0 = down) → canvas bearing in radians. */
export function rotationToBearing(rotationDeg) {
  return ((Number(rotationDeg) || 0) + 90) / DEG;
}

/** Canvas bearing in radians → Foundry token rotation in degrees. */
export function bearingToRotation(bearingRad) {
  return bearingRad * DEG - 90;
}

/**
 * Give each member the free slot nearest to it, nearest pairs first, so short
 * moves win and paths rarely cross.
 * @returns {Map<string, number>} member id → slot index
 */
function _assign(members, slots) {
  const pairs = [];
  members.forEach((m, mi) => slots.forEach((s, si) => {
    pairs.push({ mi, si, d: Math.hypot(s.x - m.center.x, s.y - m.center.y) });
  }));
  pairs.sort((a, b) => a.d - b.d);
  const out = new Map();
  const usedSlot = new Set();
  for (const p of pairs) {
    const id = members[p.mi].id;
    if (out.has(id) || usedSlot.has(p.si)) continue;
    out.set(id, p.si);
    usedSlot.add(p.si);
  }
  return out;
}

/**
 * Plan a formation.
 * @param {string} formation  a key of SQUAD_FORMATIONS
 * @param {object} args
 * @param {{id:string, center:{x,y}, rotation:number, size:number}} args.leader
 *   size = the token's larger side in pixels
 * @param {Array<{id:string, center:{x,y}, size:number}>} args.members  the others
 * @param {{center:{x,y}, size:number}} [args.target]  required for surround
 * @param {number} args.gridSize
 * @returns {{ok: true, moves: Array<{id, center:{x,y}, rotation:number}>} | {ok: false, reason: string}}
 */
export function planSquadFormation(formation, { leader, members = [], target = null, gridSize = 100 } = {}) {
  const spec = SQUAD_FORMATIONS[formation];
  if (!spec) return { ok: false, reason: `Unknown formation "${formation}".` };
  if (!leader?.center) return { ok: false, reason: "No leader to form on." };
  const all = [leader, ...members].filter(m => m?.id && Number.isFinite(m.center?.x) && Number.isFinite(m.center?.y));
  if (all.length < 2) return { ok: false, reason: "A formation needs at least two living members." };
  const biggest = Math.max(gridSize, ...all.map(m => Number(m.size) || gridSize));

  if (formation === "surround") {
    if (!target?.center) return { ok: false, reason: "Target one token to surround." };
    const n = all.length;
    const gap = biggest * 1.25;                                    // centre to centre round the ring
    const clear = (Number(target.size) || gridSize) / 2 + biggest / 2 + gridSize * 0.5;
    const radius = Math.max(clear, (n * gap) / (2 * Math.PI));
    // Start the ring on the side the leader is already on, so it moves least.
    const start = Math.atan2(leader.center.y - target.center.y, leader.center.x - target.center.x);
    const slots = Array.from({ length: n }, (_, i) => {
      const a = start + (i / n) * 2 * Math.PI;
      return {
        x: target.center.x + radius * Math.cos(a),
        y: target.center.y + radius * Math.sin(a),
        rotation: bearingToRotation(a + Math.PI),                   // face the target
      };
    });
    const pick = _assign(all, slots);
    return { ok: true, moves: all.map(m => ({ id: m.id, center: { x: slots[pick.get(m.id)].x, y: slots[pick.get(m.id)].y }, rotation: slots[pick.get(m.id)].rotation })) };
  }

  // Leader formations. calcSpawnOffsets' step is half its spacing argument.
  const heading = rotationToBearing(leader.rotation);
  const offsets = calcSpawnOffsets(spec.pattern, all.length, biggest * 1.3 * 2, { headingRad: heading });
  // The lead slot: the most forward one (largest projection on the heading);
  // for a line or column with no single point, the one nearest the middle.
  const fwd = { x: Math.cos(heading), y: Math.sin(heading) };
  const proj = o => o.x * fwd.x + o.y * fwd.y;
  let lead = 0;
  if (spec.pattern === "line") {
    let best = Infinity;
    offsets.forEach((o, i) => { const d = Math.hypot(o.x, o.y); if (d < best - 1e-6) { best = d; lead = i; } });
  } else {
    offsets.forEach((o, i) => { if (proj(o) > proj(offsets[lead]) + 1e-6) lead = i; });
  }
  const base = offsets[lead];
  const slots = offsets.map(o => ({
    x: leader.center.x + o.x - base.x,
    y: leader.center.y + o.y - base.y,
  }));
  const free = slots.filter((_, i) => i !== lead);
  const pick = _assign(members.filter(m => all.includes(m)), free);
  const rotation = Number(leader.rotation) || 0;
  const moves = [];
  for (const m of all) {
    if (m === leader) continue;
    const s = free[pick.get(m.id)];
    if (s) moves.push({ id: m.id, center: { x: s.x, y: s.y }, rotation });
  }
  return { ok: true, moves };
}
