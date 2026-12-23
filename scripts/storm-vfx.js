/**
 * sta2e-toolkit | storm-vfx.js
 *
 * Draws one Storm Vortex behavior on this client. The lifecycle is the Water
 * Surface's (attach on `behaviorViewed`, rebuild on `regionBoundary`, refresh
 * on a behavior update, sweep on `canvasReady`), one instance per behavior uuid
 * and one ticker callback each.
 *
 * Four things it rests on:
 *
 *  - **No socket, and every client draws the same storm.** The rotation and
 *    flow phases come from the wall clock (`stormClock`), and the lightning from
 *    a PRNG seeded by the behavior's uuid and the time slot (`strikesBetween`),
 *    so two screens agree to the frame. A GM's Strike Now is a behavior flag
 *    stamped with `Date.now()`, seeded from the stamp.
 *  - **The Region's shape is a mask texture**, its polygons filled even-odd
 *    (holes are polygons) onto a canvas and blurred by Edge Softness; the shader
 *    remaps it so the feather lies inside the Region. Rebuilt only when the
 *    shape or the softness changes (`regionMaskKey`).
 *  - **Bolts are Graphics, drawn once per strike** (two strokes, wide-soft then
 *    thin-bright, additive) and faded by their container's alpha — never
 *    re-traced per frame. Only a bolt whose strike point is inside the Region is
 *    drawn; its flash still lights the clouds.
 *  - **Thunder plays locally on every client** (`AudioHelper.play(…, false)`),
 *    since each client finds the same strikes; pushing it would multiply it by
 *    the number of players. At most one roll every 1.5 s.
 */

import { effectLayer, passThrough, VFX_Z_BASE, parseHexColor, addBlend, strokePolyline } from "./starfield-common.js";
import { regionPolygons, regionBounds, regionContainsPoint } from "./spawn-regions.js";
import { createStormMesh, resetStormShaderProbe, MAX_FLASHES } from "./storm-shader.js";
import { stormPresetDefaults } from "./storm-presets.js";
import {
  stormClock, strikesBetween, calledStrike, strikeIntensity, hashString,
  SLOT_S, STRIKE_LIFE_S, CYCLE_S, sunVector, coreClock, cycleSecondsFor,
} from "./storm-lightning.js";
import {
  collapseState, debrisParticles, particleAt, shockFronts, shockArrivalS,
} from "./storm-collapse.js";
import { createShockMesh } from "./storm-shock-shader.js";
import { playCanvasShakeLocal } from "./scene-effects.js";
import { isShipActor } from "./scene-warp.js";

const MODULE = "sta2e-toolkit";
const MASK_MAX = 512;
const THUNDER_GAP_MS = 1500;

const _instances = new Map();

// ── Config ──────────────────────────────────────────────────────────────────

function _num(v, fb) {
  if (v === null || v === undefined || v === "") return fb;
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}
function _numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function _rgb(c) { return [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255]; }
const _pct = (v, fb) => _num(v, fb) / 100;

export function stormQuality() {
  try { return game.settings.get(MODULE, "stormQuality") ?? "high"; } catch { return "high"; }
}

/** The behavior's fields, defaulted from its preset where unset. */
export function readStormConfig(behavior) {
  const s = behavior?.system ?? {};
  const d = stormPresetDefaults(s.preset);
  const col = (key, fb) => parseHexColor(String(s[key] ?? d[key]), fb);
  return {
    cloud:      col("cloudColor", 0xeef2f5),
    shadow:     col("shadowColor", 0x56677a),
    eye:        col("eyeColor", 0xffffff),
    plasmaCol:  col("plasmaColor", 0x8fbfff),
    lightCol:   col("lightningColor", 0xe8f0ff),
    opacity:    _pct(s.opacity, d.opacity),
    coverage:   _pct(s.coverage, d.coverage),
    cloudScale: Math.max(0.25, _num(s.cloudScale, d.cloudScale)),
    stormSize:  _pct(s.stormSize, d.stormSize),
    edge:       Math.max(0, _num(s.edgeSoftness, d.edgeSoftness)),
    spinSpeed:  _num(s.spinSpeed, d.spinSpeed),
    dir:        (s.spinDirection ?? d.spinDirection) === "cw" ? 1 : -1,
    shear:      _pct(s.shear, d.shear),
    inflow:     _pct(s.inflow, d.inflow),
    arms:       Math.round(Math.min(8, Math.max(1, _num(s.arms, d.arms)))),
    twist:      _pct(s.twist, d.twist),
    armStrength:_pct(s.armStrength, d.armStrength),
    eyeSize:    _pct(s.eyeSize, d.eyeSize),
    eyewall:    _pct(s.eyewall, d.eyewall),
    turbulence: _pct(s.turbulence, d.turbulence),
    plasma:     _pct(s.plasma, d.plasma),
    pulse:      _pct(s.plasmaPulse, d.plasmaPulse),
    lightning:  Math.max(0, _num(s.lightning, d.lightning)),
    boltSize:   _pct(s.boltSize, d.boltSize),
    flashGlow:  _pct(s.flashGlow, d.flashGlow),
    volume:     _pct(s.volume, d.volume),
    groundShadow: _pct(s.groundShadow, d.groundShadow),
    cloudHeight: Math.max(0, _num(s.cloudHeight, d.cloudHeight)),
    lightAngle: _num(s.lightAngle, d.lightAngle),
    coreCol:    col("coreColor", 0xffffff),
    coreGlow:   _pct(s.coreGlow, d.coreGlow),
    coreSize:   _pct(s.coreSize, d.coreSize),
    coreFlare:  _pct(s.coreFlare, d.coreFlare),
    corePulse:  _num(s.corePulse, d.corePulse),
    gravity:    _pct(s.gravity, d.gravity),
    gravityWaves: _pct(s.gravityWaves, d.gravityWaves),
    centerX:    _numOrNull(s.centerX),
    centerY:    _numOrNull(s.centerY),
    aboveTokens: s.aboveTokens !== false,
    thunder:    String(s.thunderSound ?? "").trim(),
    thunderVol: _pct(s.thunderVolume, 60),
    strikeAt:   Number(behavior?.flags?.[MODULE]?.strikeAt) || 0,
    collapseAt: Number(behavior?.flags?.[MODULE]?.collapseAt) || 0,
    collapseTime: Math.max(1, _num(s.collapseTime, 4)),
    collapsePause: Math.max(0, _num(s.collapsePause, 1.5)),
    debris:     _pct(s.debris, 100),
    collapseSound: String(s.collapseSound ?? "").trim(),
    blastSound: String(s.blastSound ?? "").trim(),
    hitSound:   String(s.hitSound ?? "").trim(),
    blastVol:   _pct(s.blastVolume, 80),
    collapseDamage: Math.max(0, Math.round(_num(s.collapseDamage, 0))),
    collapsePiercing: s.collapsePiercing === true,
    collapseBypassShields: s.collapseBypassShields === true,
    collapseHighYield: s.collapseHighYield === true,
    collapseDestroy: ["lethal", "all"].includes(s.collapseDestroy) ? s.collapseDestroy : "normal",
  };
}

function _grid() { return canvas?.dimensions?.size || 100; }

/** Centre and radius of the storm in canvas px. */
function _geometry(region, cfg) {
  const b = regionBounds(region);
  if (!b) return null;
  // The bounds' centre, not regionCentre: that one can fall back to a random
  // point, and every client must put the eye in the same place.
  const cx = cfg.centerX ?? b.x + b.width / 2, cy = cfg.centerY ?? b.y + b.height / 2;
  const radius = Math.max(_grid(), 0.5 * Math.min(b.width, b.height) * cfg.stormSize);
  return { cx, cy, radius, bounds: b };
}

/** The eye (canvas px) and radius of a behavior's storm, for the damage scheduler. */
export function stormGeometry(behavior) {
  const region = behavior?.parent ?? behavior?.region ?? null;
  if (!region) return null;
  return _geometry(region, readStormConfig(behavior));
}

/** How far a detonation's shockwave runs: from the eye to the Region's farthest corner. */
export function shockReach(geo) {
  if (!geo?.bounds) return 0;
  const b = geo.bounds;
  let far = 0;
  for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
    far = Math.max(far, Math.hypot(x - geo.cx, y - geo.cy));
  }
  return far * 1.05;
}

/** What the mask encodes. Shared with anomaly-vfx.js; `cfg` needs only `edge`. */
export function regionMaskKey(region, cfg) {
  const b = regionBounds(region);
  const polys = regionPolygons(region);
  let n = 0;
  for (const p of polys) n += p.length;
  return [b?.x, b?.y, b?.width, b?.height, polys.length, n, cfg.edge, _grid()].join("|");
}

/** Region polygons, even-odd, feathered by Edge Softness, onto a padded canvas. */
export function buildRegionMask(region, cfg) {
  const b = regionBounds(region);
  const polys = regionPolygons(region);
  if (!b || !polys.length) return null;
  const featherPx = cfg.edge * _grid() * 0.5;
  const pad = Math.ceil(featherPx * 2) + 2;
  const qx = b.x - pad, qy = b.y - pad, qw = b.width + pad * 2, qh = b.height + pad * 2;
  const scale = Math.min(1, MASK_MAX / Math.max(qw, qh));
  const w = Math.max(2, Math.ceil(qw * scale)), h = Math.max(2, Math.ceil(qh * scale));
  const oc = document.createElement("canvas");
  oc.width = w; oc.height = h;
  const ctx = oc.getContext("2d");
  if (featherPx > 0) { try { ctx.filter = `blur(${(featherPx * scale).toFixed(2)}px)`; } catch { /**/ } }
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (const verts of polys) {
    verts.forEach((p, i) => {
      const x = (p.x - qx) * scale, y = (p.y - qy) * scale;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }
  ctx.fill("evenodd");
  return { canvas: oc, x: qx, y: qy, width: qw, height: qh };
}

// ── Instances ───────────────────────────────────────────────────────────────

function _applyUniforms(inst, cfg) {
  inst.container.zIndex = cfg.aboveTokens ? VFX_Z_BASE + 5 : -VFX_Z_BASE + 5;
  inst.geo = _geometry(inst.region, cfg);
  inst.cfg = cfg;
  const mesh = inst.mesh;
  if (!mesh || mesh.destroyed || !inst.geo || !inst.mask) return;
  const u = mesh.shader.uniforms;
  const g = inst.geo, m = inst.mask;
  u.uMask = inst.maskTex;
  u.uOrigin = [m.x, m.y];
  u.uSize = [m.width, m.height];
  u.uCenter = [g.cx, g.cy];
  u.uRadius = g.radius;
  u.uDir = cfg.dir;
  u.uShape = [cfg.arms, cfg.twist, cfg.armStrength, cfg.eyeSize];
  u.uMotion = [cfg.shear * 0.6, cfg.inflow, cfg.turbulence, cfg.coverage];
  u.uCycleT = cycleSecondsFor(cfg.shear, cfg.gravity);
  u.uScale = g.radius / (cfg.cloudScale * _grid());
  u.uOct = stormQuality() === "low" ? 3 : 5;
  u.uCloud = _rgb(cfg.cloud);
  u.uShadow = _rgb(cfg.shadow);
  u.uEye = _rgb(cfg.eye);
  u.uPlasma = _rgb(cfg.plasmaCol);
  u.uFlashColor = _rgb(cfg.lightCol);
  u.uLook = [cfg.plasma, cfg.pulse, cfg.eyewall, cfg.opacity];
  u.uFlashGlow = cfg.flashGlow;
  const sun = sunVector(cfg.lightAngle);
  u.uSun = [sun.x, sun.y];
  u.uVolume = [cfg.volume, cfg.groundShadow, (cfg.cloudHeight * _grid()) / g.radius, stormQuality() === "low" ? 0 : 1];
  u.uCore = [cfg.coreGlow, cfg.coreSize, cfg.coreFlare, cfg.gravity];
  u.uCoreColor = _rgb(cfg.coreCol);
}

function _destroyMesh(inst) {
  try { inst.mesh?.destroy?.(); } catch { /**/ }
  try { inst.maskTex?.destroy?.(true); } catch { /**/ }
  inst.mesh = inst.maskTex = inst.mask = null;
}

function _build(inst) {
  const cfg = readStormConfig(inst.behavior);
  _destroyMesh(inst);
  inst.maskKey = regionMaskKey(inst.region, cfg);
  const mask = buildRegionMask(inst.region, cfg);
  if (!mask) return;
  inst.mask = mask;
  const mesh = createStormMesh();
  if (mesh) {
    inst.maskTex = PIXI.Texture.from(mask.canvas);
    mesh.position.set(mask.x, mask.y);
    mesh.scale.set(mask.width, mask.height);
    passThrough(mesh);
    inst.cloudLayer.addChild(mesh);
    inst.mesh = mesh;
  }
  _applyUniforms(inst, cfg);
}

function _destroyInstance(inst) {
  if (inst.finished) return;
  inst.finished = true;
  try { canvas?.app?.ticker?.remove(inst.tick); } catch { /**/ }
  _destroyMesh(inst);
  try { inst.container.destroy({ children: true }); } catch { /**/ }
  if (inst.blast) _endJolts(inst.blast);
  // The sprites, never their shared textures.
  try { inst.blast?.layer.destroy({ children: true, texture: false }); } catch { /**/ }
}

function _drawBolt(inst, strike) {
  const g = inst.geo;
  if (!strike.bolt || !g) return null;
  const px = g.cx + strike.x * g.radius, py = g.cy + strike.y * g.radius;
  if (!regionContainsPoint(inst.region, { x: px, y: py })) return null;
  const gfx = passThrough(new PIXI.Graphics());
  gfx.blendMode = addBlend();
  const tr = p => ({ x: g.cx + p.x * g.radius, y: g.cy + p.y * g.radius });
  const scale = Math.max(0.6, _grid() / 60);
  const lines = [strike.bolt.main, ...strike.bolt.branches].map(l => l.map(tr));
  for (const line of lines) strokePolyline(gfx, { width: 7 * scale, color: inst.cfg.lightCol, alpha: 0.35 }, line);
  for (const [i, line] of lines.entries()) {
    strokePolyline(gfx, { width: (i ? 1.4 : 2.2) * scale, color: 0xffffff, alpha: 1 }, line);
  }
  gfx.alpha = 0;
  inst.boltLayer.addChild(gfx);
  return gfx;
}

function _thunder(inst, strike) {
  const src = inst.cfg?.thunder;
  if (!src) return;
  const now = Date.now();
  // A strike found late (a tab coming back) is silent.
  if (now / 1000 - strike.at > 0.5) return;
  if (now - inst.lastThunder < THUNDER_GAP_MS) return;
  inst.lastThunder = now;
  // Thunder lags the flash a little.
  const delay = 250 + Math.abs(strike.y) * 900;
  setTimeout(() => {
    if (inst.finished) return;
    try {
      foundry.audio.AudioHelper.play({
        src, volume: inst.cfg.thunderVol * Math.min(1, strike.strength), loop: false, channel: "environment",
      }, false);
    } catch (err) { console.warn("STA2e Toolkit | Storm thunder failed", src, err); }
  }, delay);
}

function _addStrike(inst, strike) {
  strike.gfx = _drawBolt(inst, strike);
  inst.strikes.push(strike);
  _thunder(inst, strike);
}

// ── Collapse & detonation ───────────────────────────────────────────────────

// Shared textures, built once and never destroyed with an instance.
const _tex = {};
function _canvasTex(key, size, paint) {
  if (_tex[key] && !_tex[key].destroyed) return _tex[key];
  const oc = document.createElement("canvas");
  oc.width = oc.height = size;
  paint(oc.getContext("2d"), size);
  _tex[key] = PIXI.Texture.from(oc);
  return _tex[key];
}
function _radial(ctx, size, stops) {
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
}
const _dotTex = () => _canvasTex("dot", 64, (c, n) => _radial(c, n, [
  [0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,0.85)"], [0.6, "rgba(255,255,255,0.18)"], [1, "rgba(255,255,255,0)"],
]));
const _flashTex = () => _canvasTex("flash", 256, (c, n) => _radial(c, n, [
  [0, "rgba(255,255,255,1)"], [0.12, "rgba(255,255,255,0.95)"], [0.35, "rgba(255,255,255,0.35)"], [1, "rgba(255,255,255,0)"],
]));
// A shock front: a crisp bright outer edge with a soft wake trailing inward.
const _ringTex = () => _canvasTex("ring", 512, (c, n) => _radial(c, n, [
  [0, "rgba(255,255,255,0)"], [0.62, "rgba(255,255,255,0)"], [0.86, "rgba(255,255,255,0.22)"],
  [0.955, "rgba(255,255,255,0.95)"], [0.975, "rgba(255,255,255,1)"], [1, "rgba(255,255,255,0)"],
]));

function _sprite(tex, tint) {
  const sp = passThrough(new PIXI.Sprite(tex));
  sp.anchor.set(0.5);
  sp.blendMode = addBlend();
  sp.tint = tint;
  sp.visible = false;
  return sp;
}

function _playLocal(src, volume) {
  if (!src) return;
  try {
    foundry.audio.AudioHelper.play({ src, volume, loop: false, channel: "environment" }, false);
  } catch (err) { console.warn("STA2e Toolkit | Storm sound failed", src, err); }
}

/** A new collapse stamp: throw this collapse's debris and play its opening sound. */
function _armCollapse(inst, cfg) {
  const bl = inst.blast;
  bl.stamp = cfg.collapseAt;
  bl.blastHeard = false;
  for (const sp of bl.parts) { try { sp.destroy(); } catch { /**/ } }
  bl.parts = [];
  bl.debris = [];
  bl.shaken = false;
  bl.jolts = null;
  _endJolts(bl);
  bl.ring2.tint = cfg.plasmaCol;
  bl.implode.tint = cfg.coreCol;
  bl.ring1.tint = 0xffffff;
  if (!cfg.collapseAt) return;
  if (!bl.shock) {
    bl.shock = createShockMesh();
    if (bl.shock) { passThrough(bl.shock); bl.layer.addChildAt(bl.shock, 0); }
  }
  const n = Math.round(cfg.debris * (stormQuality() === "low" ? 120 : 320));
  bl.debris = debrisParticles((inst.seed ^ (cfg.collapseAt % 2147483647)) >>> 0, n);
  const tints = [0xffffff, cfg.coreCol, cfg.plasmaCol];
  for (const d of bl.debris) {
    const sp = _sprite(_dotTex(), tints[d.tint]);
    bl.layer.addChild(sp);
    bl.parts.push(sp);
  }
  // A collapse already well under way when we arrived is silent.
  if (Date.now() - cfg.collapseAt < 500) _playLocal(cfg.collapseSound, cfg.blastVol);
}

function _shakeEnabled() {
  try { return game.settings.get(MODULE, "stormCameraShake") !== false; } catch { return true; }
}

/**
 * The camera shakes as the front passes the middle of THIS client's view, harder
 * the nearer the eye; a view beyond the reach feels only the detonation, faintly.
 * Seeded from the stamp, so everyone looking at the same spot feels the same.
 */
function _shakeView(inst, cfg, b, reach) {
  const bl = inst.blast, g = inst.geo;
  if (bl.shaken || !_shakeEnabled()) return;
  const view = canvas?.stage?.pivot;
  if (!view) return;
  const frac = Math.hypot(view.x - g.cx, view.y - g.cy) / reach;
  const at = frac <= 1 ? shockArrivalS(frac) : 0;
  if (b < at) return;
  bl.shaken = true;
  if (b - at > 0.6) return;                           // a tab coming back: no late shake
  const near = Math.max(0, 1 - Math.min(frac, 1.6) / 1.6);
  playCanvasShakeLocal({ mode: "impact", strength: 3 + 17 * near * near, duration: 0.9 + 1.1 * near, frequency: 26 },
    (bl.stamp >>> 0) ^ 0x51ed27);
}

/**
 * Ships inside the Region are knocked about as the front reaches them: a shove
 * outward that rings down, with a little yaw. Drawn by moving the token's mesh
 * from its own position, then handing it back to core with a refresh, so the
 * document never moves. Local on every client.
 */
function _jolt(inst, b, reach) {
  const bl = inst.blast, g = inst.geo;
  if (!bl.jolts) {
    bl.jolts = [];
    for (const t of canvas?.tokens?.placeables ?? []) {
      if (!t.actor || !isShipActor(t.actor) || !t.mesh || !regionContainsPoint(inst.region, t.center)) continue;
      const dx = t.center.x - g.cx, dy = t.center.y - g.cy;
      const dist = Math.hypot(dx, dy);
      bl.jolts.push({
        token: t, at: shockArrivalS(Math.min(1, dist / reach)) ?? 0,
        ux: dist > 1 ? dx / dist : 1, uy: dist > 1 ? dy / dist : 0,
        k: 0.5 + 0.5 * (1 - Math.min(1, dist / reach)), base: null, done: false,
        // Read now, before the active GM's damage lands on the same frame.
        shielded: !inst.cfg.collapseBypassShields && (Number(t.actor.system?.shields?.value) || 0) > 0,
        fx: null, fxDone: false,
      });
    }
  }
  const amp = Math.max(6, _grid() * 0.22);
  for (const j of bl.jolts) {
    const t = j.token, mesh = t.mesh;
    const age = b - j.at;
    if (age < 0) continue;
    if (!j.fxDone) _hitFx(inst, j, age);
    if (j.done) continue;
    if (!mesh || mesh.destroyed || t.destroyed) { j.done = true; continue; }
    if (age > 0.9) { _releaseJolt(j); continue; }
    if (!j.base) j.base = { x: mesh.position.x, y: mesh.position.y, angle: mesh.angle };
    const ring = Math.exp(-age * 5) * Math.cos(age * 28);
    const push = amp * j.k * (Math.min(1, age / 0.06) * Math.exp(-age * 3.2) + 0.35 * ring);
    const side = amp * j.k * 0.25 * Math.exp(-age * 6) * Math.sin(age * 41);
    mesh.position.set(j.base.x + j.ux * push - j.uy * side, j.base.y + j.uy * push + j.ux * side);
    mesh.angle = j.base.angle + 4 * j.k * Math.exp(-age * 4) * Math.sin(age * 19);
  }
}

const HIT_FX_S = 1.1;
/** Ship hit sounds: at most this many in any HIT_SOUND_WINDOW_MS, so a fleet struck at once is not one wall of noise. */
const HIT_SOUND_MAX = 3;
const HIT_SOUND_WINDOW_MS = 150;

function _hitSound(inst, j, age) {
  const cfg = inst.cfg, bl = inst.blast;
  if (!cfg.hitSound || age > 0.25) return;            // a late arrival is silent
  const now = Date.now();
  bl.hitSounds = (bl.hitSounds ?? []).filter(t => now - t < HIT_SOUND_WINDOW_MS);
  if (bl.hitSounds.length >= HIT_SOUND_MAX) return;
  bl.hitSounds.push(now);
  // Nearer the eye, louder; never below half.
  _playLocal(cfg.hitSound, cfg.blastVol * (0.5 + 0.5 * j.k));
}
const HIT_SPARKS = 16;

/**
 * The front striking one ship, drawn by every client that can see it: the hull
 * flashing (a copy of the token's own art, additive, riding the jolted mesh), a
 * shield arc on the side facing the eye (or, with the shields down or bypassed,
 * an impact glow on the hull there), and sparks thrown off away from the eye.
 * Never drawn for a token this client cannot see, so it gives no cloaked ship away.
 */
function _hitFx(inst, j, age) {
  const t = j.token, mesh = t.mesh;
  if (age > HIT_FX_S || t.destroyed || !mesh || mesh.destroyed) { _endHitFx(j); return; }
  if (!j.fx) {
    if (!t.visible || !mesh.texture) { j.fxDone = true; return; }
    const cfg = inst.cfg;
    const c = passThrough(new PIXI.Container());
    const hull = passThrough(new PIXI.Sprite(mesh.texture));
    hull.blendMode = addBlend();
    hull.tint = cfg.coreCol;
    const glowTex = j.shielded ? _ringTex() : _flashTex();
    const impact = _sprite(glowTex, j.shielded ? cfg.plasmaCol : 0xffffff);
    impact.visible = true;
    c.addChild(hull, impact);
    const rnd = (() => { let a = (hashString(t.id) ^ (inst.blast.stamp >>> 0)) >>> 0;
      return () => { a = (a + 0x6d2b79f5) >>> 0; let q = a; q = Math.imul(q ^ (q >>> 15), q | 1);
        q ^= q + Math.imul(q ^ (q >>> 7), q | 61); return ((q ^ (q >>> 14)) >>> 0) / 4294967296; }; })();
    const tints = [0xffffff, cfg.coreCol, cfg.plasmaCol];
    const sparks = [];
    for (let i = 0; i < HIT_SPARKS; i++) {
      const sp = _sprite(_dotTex(), tints[Math.floor(rnd() * 3)]);
      c.addChild(sp);
      sparks.push({ sp, spread: (rnd() - 0.5) * 1.9, v: 4 + 7 * rnd(), drag: 4 + 3 * rnd(),
        life: 0.35 + 0.5 * rnd(), size: 0.5 + rnd() });
    }
    inst.blast.layer.addChild(c);
    j.fx = { c, hull, impact, sparks };
    _hitSound(inst, j, age);
  }
  const fx = j.fx, g = _grid();
  const half = Math.max(t.w, t.h) / 2;
  // The hull flash rides the mesh, jolt and all.
  fx.hull.anchor.copyFrom(mesh.anchor);
  fx.hull.position.copyFrom(mesh.position);
  fx.hull.scale.copyFrom(mesh.scale);
  fx.hull.rotation = mesh.rotation;
  fx.hull.alpha = 0.95 * Math.exp(-age * 5.5) * Math.min(1, age / 0.03);
  // Where the front meets the ship: the side facing the eye.
  const cx = mesh.position.x, cy = mesh.position.y;
  const hx = cx - j.ux * half * (j.shielded ? 1.15 : 0.55), hy = cy - j.uy * half * (j.shielded ? 1.15 : 0.55);
  if (j.shielded) {
    // A shield bubble lighting up round the ship, brightest toward the eye.
    fx.impact.position.set(cx - j.ux * half * 0.12, cy - j.uy * half * 0.12);
    fx.impact.width = fx.impact.height = half * 2.5 * (1 + 0.15 * age);
    fx.impact.alpha = 0.9 * Math.exp(-age * 4) * Math.min(1, age / 0.04);
  } else {
    fx.impact.position.set(hx, hy);
    fx.impact.width = fx.impact.height = half * (1.1 + 0.8 * age);
    fx.impact.alpha = Math.exp(-age * 4.5) * Math.min(1, age / 0.03);
  }
  // Sparks, thrown on away from the eye.
  const base = Math.atan2(j.uy, j.ux);
  for (const s of fx.sparks) {
    if (age > s.life) { s.sp.visible = false; continue; }
    const slow = 1 - Math.exp(-s.drag * age);
    const dist = (s.v * g * slow) / s.drag;
    const ang = base + s.spread;
    const speed = s.v * Math.exp(-s.drag * age);
    s.sp.visible = true;
    s.sp.position.set(hx + Math.cos(ang) * dist, hy + Math.sin(ang) * dist);
    s.sp.rotation = ang;
    const w = Math.max(3, g * 0.07) * s.size;
    s.sp.width = Math.max(w, Math.min(g * 0.6, speed * g * 0.06));
    s.sp.height = w * 0.55;
    s.sp.alpha = Math.pow(1 - age / s.life, 1.2);
  }
}

function _endHitFx(j) {
  j.fxDone = true;
  // Children only: the hull sprite shares the TOKEN's texture, the rest the shared ones.
  try { j.fx?.c.destroy({ children: true, texture: false, baseTexture: false }); } catch { /**/ }
  j.fx = null;
}

function _releaseJolt(j) {
  j.done = true;
  if (!j.base) return;
  try {
    const t = j.token;
    if (!t.destroyed && t.mesh && !t.mesh.destroyed) {
      t.mesh.position.set(j.base.x, j.base.y);
      t.mesh.angle = j.base.angle;
      t.renderFlags?.set({ refreshPosition: true, refreshRotation: true });
    }
  } catch { /**/ }
}

function _endJolts(bl) {
  for (const j of bl.jolts ?? []) {
    if (!j.done) _releaseJolt(j);
    if (!j.fxDone) _endHitFx(j);
  }
}

function _tickBlast(inst, cfg, st) {
  const bl = inst.blast, g = inst.geo;
  if (!bl || !g) return;
  if (st.phase === "none" || st.phase === "done") { _endJolts(bl); bl.layer.visible = false; return; }
  bl.layer.visible = true;
  const reach = shockReach(g);

  // The converging ring: everything drawn into the core in the last moments.
  const imp = bl.implode;
  if (st.implode > 0 && st.phase === "collapse") {
    const r = g.radius * Math.max(0.04, 1 - Math.pow(st.implode, 0.7));
    imp.visible = true;
    imp.position.set(g.cx, g.cy);
    imp.width = imp.height = r * 2;
    imp.alpha = 0.75 * Math.sin(Math.PI * st.implode);
  } else imp.visible = false;

  const b = st.blastS;
  if (st.phase === "blast" && !bl.blastHeard) {
    bl.blastHeard = true;
    if (b < 0.5) _playLocal(cfg.blastSound, cfg.blastVol);
  }

  // The detonation flash: brilliant and small, then swelling as it fades.
  const fl = bl.flash;
  if (st.flash > 0) {
    fl.visible = true;
    fl.position.set(g.cx, g.cy);
    fl.width = fl.height = g.radius * (0.5 + 2.8 * (1 - st.flash));
    fl.alpha = Math.min(1, st.flash * 1.2);
  } else fl.visible = false;

  // The shockwave: the shader where this client can draw it, else two ring
  // sprites (a white-hot front and a coloured echo).
  const sf = shockFronts(b);
  const mesh = bl.shock;
  if (mesh && !mesh.destroyed) {
    bl.ring1.visible = bl.ring2.visible = false;
    const live = b >= 0 && (sf.frontK > 0 || sf.echoK > 0 || sf.rays > 0);
    mesh.visible = live;
    if (live) {
      const half = reach * 1.15;
      mesh.position.set(g.cx - half, g.cy - half);
      mesh.scale.set(half * 2, half * 2);
      const u = mesh.shader.uniforms;
      u.uOrigin = [g.cx - half, g.cy - half];
      u.uSize = [half * 2, half * 2];
      u.uCenter = [g.cx, g.cy];
      u.uReach = reach;
      u.uFront = [sf.front, sf.echo, sf.frontK, sf.echoK];
      u.uBlast = [b, st.flash, sf.rays, (bl.stamp % 9973) / 9973];
      u.uFringe = _rgb(cfg.plasmaCol);
      u.uCoreCol = _rgb(cfg.coreCol);
    }
  } else {
    for (const [ring, r, k] of [[bl.ring1, sf.front, sf.frontK], [bl.ring2, sf.echo, sf.echoK]]) {
      if (b < 0 || k <= 0) { ring.visible = false; continue; }
      ring.visible = true;
      ring.position.set(g.cx, g.cy);
      ring.width = ring.height = Math.max(4, reach * r) * 2;
      ring.alpha = k;
    }
  }
  if (b >= 0) {
    _shakeView(inst, cfg, b, reach);
    _jolt(inst, b, reach);
  }

  // The debris rain from the eye.
  const sparkW = Math.max(3, _grid() * 0.09);
  for (let i = 0; i < bl.parts.length; i++) {
    const sp = bl.parts[i];
    const at = b >= 0 ? particleAt(bl.debris[i], b) : null;
    if (!at || at.alpha <= 0.01) { sp.visible = false; continue; }
    const d = bl.debris[i];
    sp.visible = true;
    sp.position.set(g.cx + at.x * g.radius, g.cy + at.y * g.radius);
    sp.alpha = at.alpha;
    if (d.kind === 0) {
      const w = sparkW * d.size;
      // Streaks as long as the speed, capped so the first instant is a starburst, not spokes.
      sp.width = Math.max(w, Math.min(g.radius * 0.3, at.speed * g.radius * 0.07));
      sp.height = w * 0.55;
      sp.rotation = at.heading;
    } else {
      sp.rotation = 0;
      sp.width = sp.height = sparkW * 1.8 * d.size;
    }
  }
}

function _tick(inst) {
  if (inst.finished) return;
  const behavior = inst.behavior;
  if (!behavior?.parent || behavior.disabled || !inst.region?.object || inst.container.destroyed) {
    detachStorm(inst.uuid);
    return;
  }
  const cfg = inst.cfg;
  const nowMs = Date.now();
  const now = nowMs / 1000;
  if (cfg.collapseAt !== inst.blast.stamp) _armCollapse(inst, cfg);
  const st = collapseState(nowMs, cfg.collapseAt, cfg.collapseTime, cfg.collapsePause);
  // A storm that has detonated stays gone until the GM restores it.
  inst.container.visible = st.phase !== "done";
  _tickBlast(inst, cfg, st);
  if (st.phase === "done") return;
  const opts = { eye: cfg.eyeSize, boltSize: cfg.boltSize };

  // Scheduled strikes since the last frame (capped, so a tab coming back after
  // a long sleep does not unload a minute of lightning at once).
  const slot = Math.floor(now / SLOT_S);
  const from = Math.max(inst.lastSlot, slot - 8);
  // No new lightning once the clouds are going (the pause) or gone.
  if (st.cloudFade <= 0) for (const s of strikesBetween(inst.seed, from, slot, cfg.lightning, opts)) _addStrike(inst, s);
  inst.lastSlot = slot;
  // A strike the GM called.
  if (cfg.strikeAt && cfg.strikeAt !== inst.calledSeen) {
    inst.calledSeen = cfg.strikeAt;
    if (nowMs - cfg.strikeAt < STRIKE_LIFE_S * 1000) _addStrike(inst, calledStrike(inst.seed, cfg.strikeAt, opts));
  }

  // Age out and fade.
  const live = [];
  for (const s of inst.strikes) {
    const age = now - s.at;
    if (age > STRIKE_LIFE_S) { try { s.gfx?.destroy(); } catch { /**/ } continue; }
    s.k = strikeIntensity(s, age);
    if (s.gfx) s.gfx.alpha = Math.min(1, s.k);
    live.push(s);
  }
  inst.strikes = live;

  const mesh = inst.mesh;
  if (mesh && !mesh.destroyed && inst.geo) {
    const u = mesh.shader.uniforms;
    const clk = stormClock(nowMs, cfg.spinSpeed, inst.seed, cycleSecondsFor(cfg.shear, cfg.gravity));
    u.uPhase = (clk.phase + st.extraPhase) % (Math.PI * 2);
    u.uCycle = clk.cycle;
    u.uOffsets = clk.offsets;
    const core = coreClock(nowMs, cfg.corePulse);
    u.uCoreTime = [core.pulse, core.ripple, Math.max(cfg.gravityWaves, st.p * 0.8), 0];
    // Falling in: the core blazes, the well deepens. A storm with no core grows one.
    u.uCore = [
      // ...then, for the held breath, dims almost to nothing before it goes.
      // During the pause it is an ember that beats like a heart.
      Math.max(cfg.coreGlow, st.p * 0.7) * (1 + 2 * st.heat) * (1 - 0.9 * st.hush + 0.55 * st.hush * st.throb),
      Math.max(cfg.coreSize, 0.04 * st.p),
      Math.max(cfg.coreFlare, st.heat),
      Math.max(cfg.gravity, st.p * 0.9),
    ];
    u.uCollapse = [st.scale, st.heat, st.fade, st.cloudFade];
    const arr = u.uFlashes;
    arr.fill(0);
    const g = inst.geo;
    const list = live.slice(-MAX_FLASHES);
    for (let i = 0; i < list.length; i++) {
      arr[i * 4] = g.cx + list[i].x * g.radius;
      arr[i * 4 + 1] = g.cy + list[i].y * g.radius;
      arr[i * 4 + 2] = g.radius * 0.35;
      arr[i * 4 + 3] = list[i].k ?? 0;
    }
  }
}

/** Start drawing a behavior. Idempotent. */
export function attachStorm(model) {
  const behavior = model?.behavior ?? model ?? null;
  const region = model?.region ?? behavior?.region ?? behavior?.parent ?? null;
  if (!behavior?.uuid || !region) return;
  detachStorm(behavior.uuid);
  if (!region.object || !canvas?.app?.ticker) return;
  if (stormQuality() === "off") return;
  const layer = effectLayer();
  if (!layer) return;

  const container = passThrough(new PIXI.Container());
  const cloudLayer = passThrough(new PIXI.Container());
  const boltLayer = passThrough(new PIXI.Container());
  container.addChild(cloudLayer, boltLayer);
  layer.addChild(container);
  // The blast is drawn above tokens and outside the Region's mask: a shockwave
  // runs past the edge of the storm.
  const blastLayer = passThrough(new PIXI.Container());
  blastLayer.zIndex = VFX_Z_BASE + 7;
  blastLayer.visible = false;
  layer.addChild(blastLayer);
  const blast = {
    layer: blastLayer, stamp: 0, blastHeard: false, parts: [], debris: [], shock: null, shaken: false, jolts: null,
    implode: _sprite(_ringTex(), 0xffffff),
    ring1: _sprite(_ringTex(), 0xffffff),
    ring2: _sprite(_ringTex(), 0xffffff),
    flash: _sprite(_flashTex(), 0xffffff),
  };
  blastLayer.addChild(blast.implode, blast.ring2, blast.ring1, blast.flash);
  const now = Date.now();
  const inst = {
    uuid: behavior.uuid, behavior, region, container, cloudLayer, boltLayer, blast,
    mesh: null, maskTex: null, mask: null, maskKey: "", geo: null, cfg: null,
    seed: hashString(behavior.uuid), strikes: [],
    lastSlot: Math.floor(now / 1000 / SLOT_S), calledSeen: 0, lastThunder: 0, finished: false,
  };
  // A called strike already over before we arrived is not replayed.
  const cfg0 = readStormConfig(behavior);
  inst.calledSeen = cfg0.strikeAt;
  // Forces _armCollapse on the first frame, so a storm viewed mid-collapse
  // picks it up where it stands (its sound only plays inside the first 0.5 s).
  blast.stamp = -1;
  inst.tick = () => _tick(inst);
  try {
    _build(inst);
  } catch (err) {
    console.error("STA2e Toolkit | Storm Vortex: could not build", err);
    _destroyInstance(inst);
    return;
  }
  _instances.set(inst.uuid, inst);
  canvas.app.ticker.add(inst.tick);
}

export function detachStorm(uuid) {
  const inst = _instances.get(uuid);
  if (!inst) return;
  _instances.delete(uuid);
  _destroyInstance(inst);
}

/** The Region was reshaped: always rebuild the mask. */
export function rebuildStorm(model) {
  const uuid = model?.behavior?.uuid ?? model?.uuid ?? model;
  const inst = _instances.get(uuid);
  if (!inst || inst.finished) return;
  try { _build(inst); } catch (err) { console.error("STA2e Toolkit | Storm Vortex: rebuild failed", err); }
}

/** A field changed: rebuild the mask only if it encodes the change, else retune. */
export function refreshStorm(behavior) {
  const inst = _instances.get(behavior?.uuid);
  if (!inst || inst.finished) return;
  inst.behavior = behavior;
  const cfg = readStormConfig(behavior);
  if (regionMaskKey(inst.region, cfg) !== inst.maskKey) { rebuildStorm(behavior.uuid); return; }
  _applyUniforms(inst, cfg);
}

/** Drop everything — canvasReady / canvasTearDown. */
export function sweepStorms() {
  for (const inst of _instances.values()) _destroyInstance(inst);
  _instances.clear();
  resetStormShaderProbe();
}

export function isStormActive(uuid) { return _instances.has(uuid); }
