/**
 * sta2e-toolkit | anomaly-vfx.js
 *
 * Draws one Spatial Anomaly behavior on this client. The lifecycle is the Storm
 * Vortex's (attach on `behaviorViewed`, rebuild on `regionBoundary`, refresh on
 * a behavior update, sweep on `canvasReady`), and so is the Region mask, which
 * storm-vfx.js builds for both.
 *
 *  - **No socket.** Churn, arcs and the aperture all come from the wall clock,
 *    the behavior's uuid and the `aperture` flag (anomaly-aperture.js).
 *  - **Sounds play locally on every client**, as each finds a phase starting;
 *    one found late (a tab coming back, a scene opened mid-bloom) is silent.
 *  - **The transit flare is local too.** `tokenEnter` reaches every client but
 *    fires when the move is WRITTEN, so an entering token is watched until it is
 *    drawn at the mouth — or gone, which is what a teleport out of the Region
 *    looks like. A token this client cannot see never flares, so a cloaked ship
 *    is not given away.
 */

import {
  effectLayer, passThrough, VFX_Z_BASE, parseHexColor, addBlend, buildRadialTexture,
} from "./starfield-common.js";
import { regionBounds } from "./spawn-regions.js";
import { buildRegionMask, regionMaskKey } from "./storm-vfx.js";
import { stormClock, coreClock, hashString, CYCLE_S } from "./storm-lightning.js";
import { createAnomalyMesh, resetAnomalyShaderProbe, anomalyLookUniforms, tiltUniform, vortexUniform, jetUniform } from "./anomaly-shader.js";
import { anomalyPresetDefaults, ANOMALY_FORM_INDEX } from "./anomaly-presets.js";
import {
  apertureState, apertureLook, unsteady, arcsAt, fitHalfLength, transitFlare, isOpenPhase, TRANSIT_FLARE_S,
} from "./anomaly-aperture.js";

const MODULE = "sta2e-toolkit";
/** An entering token not seen to arrive within this long is forgotten. */
const INBOUND_MS = 30000;
/** ...and one that stops short of the mouth, within this long of stopping. */
const REST_MS = 2500;

const _instances = new Map();
let _glowTex = null;

// ── Config ──────────────────────────────────────────────────────────────────

function _num(v, fb) {
  if (v === null || v === undefined || v === "") return fb;
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}
const _rgb = c => [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255];

export function anomalyQuality() {
  try { return game.settings.get(MODULE, "anomalyQuality") ?? "high"; } catch { return "high"; }
}

/** The behavior's fields, defaulted from its preset where unset, as the renderer wants them. */
export function readAnomalyConfig(behavior) {
  const s = behavior?.system ?? {};
  const d = anomalyPresetDefaults(s.preset);
  const pct = key => _num(s[key], d[key]) / 100;
  const col = key => parseHexColor(String(s[key] ?? d[key]), 0xffffff);
  const form = Object.hasOwn(ANOMALY_FORM_INDEX, s.form) ? s.form : d.form;
  const approach = s.approach === true;
  const stayOpen = Math.max(0, _num(s.stayOpen, 0));
  const flag = behavior?.flags?.[MODULE]?.aperture ?? null;
  return {
    form, formIndex: ANOMALY_FORM_INDEX[form],
    rim: _rgb(col("rimColor")), body: _rgb(col("bodyColor")), core: _rgb(col("coreColor")), arc: _rgb(col("arcColor")),
    rimHex: col("rimColor"),
    opacity: pct("opacity"), glow: pct("glow"),
    size: pct("size"), aspect: Math.max(0.05, pct("aspect")), angle: _num(s.angle, d.angle),
    tilt: Math.max(0, Math.min(75, _num(s.tilt, 0))), tiltToward: _num(s.tiltToward, 0), depth: _num(s.depth, 70) / 100,
    thickness: _num(s.thickness, 70) / 100, twister: pct("twister"), eye: pct("eye"), jet: pct("jet"), instability: pct("instability"),
    edge: Math.max(0, _num(s.edgeSoftness, d.edgeSoftness)),
    detail: Math.max(1, _num(s.detail, d.detail)),
    spinSpeed: _num(s.spinSpeed, d.spinSpeed),
    dir: (s.spinDirection ?? d.spinDirection) === "cw" ? 1 : -1,
    twist: pct("twist"), inflow: pct("inflow"), turbulence: pct("turbulence"), raggedness: pct("raggedness"),
    throat: pct("throat"), stars: pct("stars"),
    coreGlow: pct("coreGlow"), coreSize: Math.max(0.01, pct("coreSize")), flare: pct("flare"),
    pulse: _num(s.pulse, d.pulse), ripples: pct("ripples"), arcs: pct("arcs"),
    centerX: _num(s.centerX, null), centerY: _num(s.centerY, null),
    aboveTokens: s.aboveTokens === true,
    transitFlash: s.transitFlash !== false,
    closedTrace: _num(s.closedTrace, 0) / 100,
    approach, approachRange: Math.max(0, _num(s.approachRange, 4)), stayOpen,
    openSound: String(s.openSound ?? "").trim(), closeSound: String(s.closeSound ?? "").trim(),
    volume: _num(s.soundVolume, 80) / 100,
    aperture: {
      // Until someone opens or closes it: Starts Open, unless it waits for ships.
      open: flag ? flag.open === true : (!approach && s.startsOpen !== false),
      at: Number(flag?.at) || 0,
      from: Math.max(0, Math.min(1, Number(flag?.from) || 0)),
      fromEye: Math.max(0, Math.min(1, Number(flag?.eye ?? flag?.from) || 0)),
      fromJet: Math.max(0, Math.min(1, Number(flag?.jet) || 0)),
      openTime: Math.max(0.5, _num(s.openTime, 3)), closeTime: Math.max(0.5, _num(s.closeTime, 2)),
      // As it was when it opened, never the live field: editing Stay Open must not
      // bring back a mouth that has already closed by itself.
      stayOpen: Math.max(0, Number(flag?.stay) || 0),
    },
  };
}

/** Where an anomaly's aperture stands now. */
export function anomalyState(behavior, nowMs = Date.now()) {
  return apertureState(nowMs, readAnomalyConfig(behavior).aperture);
}

/**
 * Centre and half-length in canvas px. Works for a Region on a scene that is
 * not being viewed. The bounds' centre, not regionCentre: that one can fall
 * back to a random point.
 */
export function anomalyGeometry(region, cfg) {
  const b = regionBounds(region);
  if (!b) return null;
  return {
    cx: cfg.centerX ?? b.x + b.width / 2, cy: cfg.centerY ?? b.y + b.height / 2,
    half: Math.max(8, fitHalfLength(b.width, b.height, cfg.aspect, cfg.angle) * cfg.size),
  };
}

// ── Instances ───────────────────────────────────────────────────────────────

function _applyConfig(inst, cfg) {
  inst.container.zIndex = cfg.aboveTokens ? VFX_Z_BASE + 5 : -VFX_Z_BASE + 6;
  inst.cfg = cfg;
  inst.geo = anomalyGeometry(inst.region, cfg);
  const g = inst.geo, m = inst.mask;
  if (!g) return;
  if (inst.glow) {
    inst.glow.position.set(g.cx, g.cy);
    inst.glow.rotation = cfg.angle * Math.PI / 180;
    inst.glow.tint = cfg.rimHex;
  }
  if (!inst.mesh || inst.mesh.destroyed || !m) return;
  const u = inst.mesh.shader.uniforms;
  const a = cfg.angle * Math.PI / 180;
  u.uMask = inst.maskTex;
  u.uOrigin = [m.x, m.y];
  u.uSize = [m.width, m.height];
  u.uCenter = [g.cx, g.cy];
  u.uFrame = [g.half, cfg.aspect, Math.cos(a), Math.sin(a)];
  u.uCycleT = CYCLE_S;
  Object.assign(u, anomalyLookUniforms(cfg, { low: anomalyQuality() === "low" }));
}

function _destroyDrawn(inst) {
  try { inst.mesh?.destroy?.(); } catch { /**/ }
  try { inst.maskTex?.destroy?.(true); } catch { /**/ }
  // The glow's texture is shared.
  try { inst.glow?.destroy({ texture: false }); } catch { /**/ }
  inst.mesh = inst.maskTex = inst.mask = inst.glow = null;
}

function _build(inst) {
  const cfg = readAnomalyConfig(inst.behavior);
  _destroyDrawn(inst);
  inst.maskKey = regionMaskKey(inst.region, cfg);
  const mask = buildRegionMask(inst.region, cfg);
  if (!mask) return;
  inst.mask = mask;
  const mesh = createAnomalyMesh();
  if (mesh) {
    inst.maskTex = PIXI.Texture.from(mask.canvas);
    mesh.position.set(mask.x, mask.y);
    mesh.scale.set(mask.width, mask.height);
    inst.container.addChild(passThrough(mesh));
    inst.mesh = mesh;
  } else {
    // No shader here: a plain glow of the right size and colour that still
    // opens and closes, so this player knows something is there.
    if (!_glowTex || _glowTex.destroyed) _glowTex = buildRadialTexture();
    inst.glow = passThrough(new PIXI.Sprite(_glowTex));
    inst.glow.anchor.set(0.5);
    inst.glow.blendMode = addBlend();
    inst.container.addChild(inst.glow);
  }
  _applyConfig(inst, cfg);
}

function _destroyInstance(inst) {
  if (inst.finished) return;
  inst.finished = true;
  try { canvas?.app?.ticker?.remove(inst.tick); } catch { /**/ }
  _destroyDrawn(inst);
  try { inst.container.destroy({ children: true }); } catch { /**/ }
}

function _play(src, volume) {
  if (!src) return;
  try {
    foundry.audio.AudioHelper.play({ src, volume, loop: false, channel: "environment" }, false);
  } catch (err) { console.warn("STA2e Toolkit | Spatial Anomaly sound failed", src, err); }
}

/** Flare once a token seen entering is drawn at the mouth, or has gone through. */
function _watchInbound(inst, nowMs, open) {
  if (!inst.inbound.size) return;
  const g = inst.geo;
  for (const [id, entry] of inst.inbound) {
    if (nowMs - entry.since > INBOUND_MS || !open) { inst.inbound.delete(id); continue; }
    const token = canvas.tokens?.get(id);
    const moving = !!token?.movementAnimationPromise;
    // Out of the Region and not merely flying across it: taken somewhere else.
    const gone = !token || (!moving && !token.document.regions?.has(inst.region));
    if (!gone && Math.hypot(token.center.x - g.cx, token.center.y - g.cy) > g.half * 0.45) {
      // Stopped short of the middle: it entered the Region, not the mouth. A
      // teleport still has a moment to take it.
      if (moving) entry.rest = 0;
      else entry.rest ||= nowMs;
      if (entry.rest && nowMs - entry.rest > REST_MS) inst.inbound.delete(id);
      continue;
    }
    inst.inbound.delete(id);
    inst.flareAt = nowMs;
  }
}

function _tick(inst) {
  if (inst.finished) return;
  const behavior = inst.behavior;
  if (!behavior?.parent || behavior.disabled || !inst.region?.object || inst.container.destroyed) {
    detachAnomaly(inst.uuid);
    return;
  }
  const cfg = inst.cfg, g = inst.geo;
  if (!cfg || !g) return;
  const now = Date.now();
  const st = apertureState(now, cfg.aperture);
  if (st.phase !== inst.phase) {
    if (inst.phase !== null && st.age < 0.5) {
      if (st.phase === "opening") _play(cfg.openSound, cfg.volume);
      if (st.phase === "closing") _play(cfg.closeSound, cfg.volume);
    }
    inst.phase = st.phase;
  }
  _watchInbound(inst, now, isOpenPhase(st.phase));
  const flash = Math.min(1, st.flash + transitFlare((now - inst.flareAt) / 1000));
  const look = apertureLook(st.open, cfg.closedTrace);
  const un = unsteady(st, now, inst.seed, cfg.instability);
  look.scale *= un.scale;
  const shown = (look.alpha > 0.002 && look.scale > 0.002) || flash > 0.002;
  inst.container.visible = shown;
  if (!shown) return;

  if (inst.glow) {
    inst.glow.width = g.half * 2 * Math.max(look.scale, flash * 0.5);
    inst.glow.height = inst.glow.width * cfg.aspect;
    inst.glow.alpha = Math.min(1, look.alpha * cfg.opacity * 0.8 + flash);
  }
  const mesh = inst.mesh;
  if (!mesh || mesh.destroyed) return;
  const u = mesh.shader.uniforms;
  const clk = stormClock(now, cfg.spinSpeed, inst.seed, CYCLE_S);
  const core = coreClock(now, cfg.pulse);
  u.uPhase = clk.phase;
  u.uCycle = clk.cycle;
  u.uOffsets = clk.offsets;
  u.uWave = [core.pulse, core.ripple, cfg.ripples, cfg.thickness];
  u.uAperture = [look.scale, look.alpha, flash, st.wind];
  u.uVortex = vortexUniform(cfg, un.eye, { low: anomalyQuality() === "low" });
  u.uJet = jetUniform(cfg, un.jet, now, un.bearing);
  u.uChaos = [cfg.instability, un.flicker];
  const arcs = arcsAt(now, inst.seed, cfg.arcs, { rift: cfg.form === "rift", aspect: cfg.aspect });
  arcs.forEach((a, i) => u.uArcs.set([a.x, a.y, a.angle, a.k], i * 4));
}

/** Start drawing a behavior. Idempotent. */
export function attachAnomaly(model) {
  const behavior = model?.behavior ?? model ?? null;
  const region = model?.region ?? behavior?.region ?? behavior?.parent ?? null;
  if (!behavior?.uuid || !region) return;
  detachAnomaly(behavior.uuid);
  if (!region.object || !canvas?.app?.ticker) return;
  if (anomalyQuality() === "off") return;
  const layer = effectLayer();
  if (!layer) return;
  const container = passThrough(new PIXI.Container());
  layer.addChild(container);
  const inst = {
    uuid: behavior.uuid, behavior, region, container,
    mesh: null, glow: null, maskTex: null, mask: null, maskKey: "", geo: null, cfg: null,
    seed: hashString(behavior.uuid), phase: null, inbound: new Map(), flareAt: -TRANSIT_FLARE_S * 2000, finished: false,
  };
  inst.tick = () => _tick(inst);
  try {
    _build(inst);
  } catch (err) {
    console.error("STA2e Toolkit | Spatial Anomaly: could not build", err);
    _destroyInstance(inst);
    return;
  }
  _instances.set(inst.uuid, inst);
  canvas.app.ticker.add(inst.tick);
}

export function detachAnomaly(uuid) {
  const inst = _instances.get(uuid);
  if (!inst) return;
  _instances.delete(uuid);
  _destroyInstance(inst);
}

/** The Region was reshaped: always rebuild the mask. */
export function rebuildAnomaly(uuid) {
  const inst = _instances.get(uuid);
  if (!inst || inst.finished) return;
  try { _build(inst); } catch (err) { console.error("STA2e Toolkit | Spatial Anomaly: rebuild failed", err); }
}

/** A field or the aperture changed: rebuild the mask only if it encodes the change. */
export function refreshAnomaly(behavior) {
  const inst = _instances.get(behavior?.uuid);
  if (!inst || inst.finished) return;
  inst.behavior = behavior;
  const cfg = readAnomalyConfig(behavior);
  if (regionMaskKey(inst.region, cfg) !== inst.maskKey) { rebuildAnomaly(behavior.uuid); return; }
  _applyConfig(inst, cfg);
}

/** Show a tilt on this client only, while a slider is dragged. The next refresh settles it. */
export function previewAnomalyTilt(uuid, tilt, tiltToward) {
  const inst = _instances.get(uuid);
  if (!inst?.cfg || !inst.mesh || inst.mesh.destroyed) return;
  inst.mesh.shader.uniforms.uTilt = tiltUniform({ ...inst.cfg, tilt, tiltToward });
}

/** A token entered the Region: watch for it going through the mouth. */
export function noteAnomalyEntry(uuid, tokenDoc) {
  const inst = _instances.get(uuid);
  if (!inst?.cfg?.transitFlash || !tokenDoc?.object?.visible) return;
  if (tokenDoc.hidden) return;                        // not even for the GM: players would see nothing
  inst.inbound.set(tokenDoc.id, { since: Date.now(), rest: 0 });
}

/**
 * Flare now: a token is going into, or coming out of, the mouth (anomaly-transit.js).
 * It takes the place of the flare noteAnomalyEntry would give the same token.
 */
export function flareAnomaly(uuid, tokenDoc) {
  const inst = _instances.get(uuid);
  if (!inst?.cfg?.transitFlash || tokenDoc?.hidden) return;
  inst.inbound.delete(tokenDoc.id);
  const now = Date.now();
  if (now - inst.flareAt > TRANSIT_FLARE_S * 1000) inst.flareAt = now;
}

/** Drop everything — canvasReady / canvasTearDown. */
export function sweepAnomalies() {
  for (const inst of _instances.values()) _destroyInstance(inst);
  _instances.clear();
  resetAnomalyShaderProbe();
}
