// node tests/spatial-anomaly.mjs
//
// Spatial Anomaly: presets write the same fields inside the schema's ranges; the
// aperture timeline is continuous, interruptible and self-closing; arcs are the
// same on every client; and, against stubbed Foundry globals, the real behavior
// opens, closes and answers to approaching ships, the renderer flares for a
// passing token and cleans up, and the Region Logic node branches on the mouth.
import assert from 'node:assert/strict';
import {
  ANOMALY_PRESETS, ANOMALY_PRESET_FIELDS, ANOMALY_FIELD_RANGES, ANOMALY_FORMS, ANOMALY_FORM_INDEX, tiltAfterPreset,
  ANOMALY_SPIN_DIRECTIONS, DEFAULT_ANOMALY_PRESET, anomalyPresetDefaults, anomalyPresetChoices,
} from '../scripts/anomaly-presets.js';
import {
  apertureState, apertureLook, unsteady, arcsAt, fitHalfLength, transitFlare, isOpenPhase, MAX_ARCS, CLOSE_FLASH_S, TRANSIT_FLARE_S,
} from '../scripts/anomaly-aperture.js';

// ── Presets ──────────────────────────────────────────────────────────────────
assert.deepEqual(Object.keys(ANOMALY_FORM_INDEX), Object.keys(ANOMALY_FORMS));
assert.deepEqual(Object.keys(anomalyPresetChoices()), Object.keys(ANOMALY_PRESETS));
for (const [id, { defaults: d }] of Object.entries(ANOMALY_PRESETS)) {
  assert.deepEqual(Object.keys(d).sort(), [...ANOMALY_PRESET_FIELDS].sort(), `${id}: same fields`);
  assert.ok(d.form in ANOMALY_FORMS && d.spinDirection in ANOMALY_SPIN_DIRECTIONS, id);
  for (const [k, v] of Object.entries(d)) {
    if (k.endsWith('Color')) assert.match(v, /^#[0-9a-f]{6}$/i, `${id}.${k}`);
    else if (typeof v === 'number') {
      const [min, max] = ANOMALY_FIELD_RANGES[k];
      assert.ok(v >= min && v <= max, `${id}.${k} = ${v}`);
    }
  }
}
// The tilt follows a preset only while it is one nobody chose.
assert.equal(tiltAfterPreset('0', 'bajoran', 'blackHole'), 72);
assert.equal(tiltAfterPreset('72', 'blackHole', 'unstable'), 0);
assert.equal(tiltAfterPreset('40', 'bajoran', 'blackHole'), 40);
assert.equal(tiltAfterPreset('0', 'bajoran', 'unstable'), 0);
assert.equal(tiltAfterPreset('0', 'blackHole', 'blackHole'), 0);
assert.ok(tiltAfterPreset(0, 'bajoran', 'blackHole') <= ANOMALY_FIELD_RANGES.tilt[1]);
assert.deepEqual(anomalyPresetDefaults('nope'), anomalyPresetDefaults(DEFAULT_ANOMALY_PRESET));

// ── The aperture ─────────────────────────────────────────────────────────────
const T0 = 1_790_000_000_000;
const ap = { open: true, at: T0, from: 0, openTime: 3, closeTime: 2, stayOpen: 0 };
const at = (s, a = ap) => apertureState(T0 + s * 1000, a);
assert.equal(apertureState(T0, { ...ap, at: 0 }).phase, 'open');
assert.equal(apertureState(T0, { ...ap, at: 0, open: false }).open, 0);
assert.ok(at(0).open < 0.01 && at(0).phase === 'opening');
assert.equal(at(3).open, 1);
assert.equal(at(-5).open, at(0).open, 'a client whose clock is behind waits at the start');
const smooth = (a, to) => {
  let prev = at(0, a);
  for (let s = 0.01; s < to; s += 0.01) {
    const st = at(s, a);
    assert.ok(Math.abs(st.open - prev.open) < 0.05, `open jumps at ${s.toFixed(2)}`);
    assert.ok(Math.abs(st.flash - prev.flash) < 0.12, `flash jumps at ${s.toFixed(2)}`);
    assert.ok(st.open >= 0 && st.open < 1.1 && st.flash >= 0 && st.flash <= 1);
    prev = st;
  }
};
smooth(ap, 5);
smooth({ ...ap, stayOpen: 4 }, 12);
// Interrupted part-way: the close starts from exactly where the bloom was.
const mid = at(0.6).open;
const shut = { ...ap, open: false, from: mid };
assert.ok(Math.abs(at(0, shut).open - mid) < 1e-9);
smooth(shut, 4);
assert.equal(at(2, shut).phase, 'closed');
assert.equal(at(2 + CLOSE_FLASH_S, shut).flash, 0);
// Closes by itself.
const own = { ...ap, stayOpen: 4 };
assert.deepEqual([6.9, 7.1, 9.1].map(s => at(s, own).phase), ['open', 'closing', 'closed']);
assert.deepEqual(['opening', 'open', 'closing', 'closed'].map(isOpenPhase), [true, true, false, false]);

// The eye: shut until the mouth has formed, then open for good; and never a jump.
assert.equal(at(1.7).eye, 0);
assert.ok(at(3).eye > 0.1 && at(3).eye < 0.9 && at(4.9).eye === 1);
assert.equal(apertureState(T0, { ...ap, at: 0 }).eye, 1);
for (const [a, to] of [[ap, 6], [own, 12], [{ ...ap, open: false, from: 1, fromEye: 0.4 }, 3], [{ ...ap, from: 0.5, fromEye: 0.3 }, 6], [{ ...ap, stayOpen: 0.5 }, 7]]) {
  if (a.fromEye) assert.ok(Math.abs(at(0, a).eye - a.fromEye) < 1e-9, 'an interruption starts from where the eye was');
  for (let s = 0.01, prev = at(0, a).eye; s < to; s += 0.01) {
    const { eye } = at(s, a);
    assert.ok(eye >= 0 && eye <= 1 && Math.abs(eye - prev) < 0.05, `eye jumps at ${s.toFixed(2)}`);
    prev = eye;
  }
}
// The jet: out of the corkscrew, back in as the eye opens, and never a jump.
assert.equal(at(0.5).jet, 0);
assert.ok(at(2).jet > 0.99, 'full reach while the corkscrew is up');
assert.ok(at(3).jet > 0.05 && at(3).jet < at(2.6).jet, 'on its way back');
assert.equal(at(4).jet, 0);
assert.equal(apertureState(T0, { ...ap, at: 0 }).jet, 0, 'none on a mouth that is simply open');
for (const [a, to] of [[ap, 6], [{ ...ap, stayOpen: 0.2 }, 7], [{ ...ap, open: false, from: 1, fromJet: 0.8 }, 3], [{ ...ap, from: 0.6, fromJet: 0.8 }, 6]]) {
  if (a.fromJet) assert.ok(Math.abs(at(0, a).jet - 0.8) < 1e-9, 'an interrupted jet starts from where it was');
  for (let s = 0.01, prev = at(0, a).jet; s < to; s += 0.01) {
    const { jet } = at(s, a);
    assert.ok(jet >= 0 && jet <= 1 && Math.abs(jet - prev) < 0.05, `jet jumps at ${s.toFixed(2)}`);
    prev = jet;
  }
}
// Instability: nothing at 0 or while shut; bounded, repeatable and never a jump.
{
  const open = apertureState(T0, { ...ap, at: 0 }), shut = apertureState(T0, { ...ap, open: false, at: 0 });
  for (const [st, k] of [[open, 0], [shut, 1], [at(2), 0]]) {
    const u = unsteady(st, T0, 7, k);
    assert.deepEqual([u.scale, u.eye, u.jet, u.flicker], [1, st.eye, st.jet, 0]);
  }
  assert.deepEqual(unsteady(open, T0, 7, 0.8), unsteady(open, T0, 7, 0.8));
  assert.deepEqual([unsteady(at(2), T0, 7, 1).jet], [at(2).jet], 'the opening jet is left alone');
  let prev = null, jets = 0, bearings = new Set(), wide = 0, clenched = 1;
  for (let ms = 0; ms < 60000; ms += 10) {
    const u = unsteady(open, T0 + ms, 7, 1);
    assert.ok(u.eye >= 0 && u.eye <= 1 && u.jet >= 0 && u.jet <= 1 && Math.abs(u.scale - 1) < 0.1 && u.flicker >= -0.5 && u.flicker <= 1);
    if (prev) {
      assert.ok(Math.abs(u.scale - prev.scale) < 0.01 && Math.abs(u.eye - prev.eye) < 0.05 && Math.abs(u.jet - prev.jet) < 0.06, `jump at ${ms}`);
      if (u.bearing !== prev.bearing) assert.ok(u.jet < 0.06 && prev.jet < 0.001, 'only turns while it is in');
    }
    if (u.jet > 0.5) { jets++; bearings.add(u.bearing); }
    wide = Math.max(wide, u.eye); clenched = Math.min(clenched, u.eye);
    prev = u;
  }
  assert.ok(jets && bearings.size > 5 && wide > 0.85 && clenched < 0.3, 'it spits, in many directions, and its eye works');
  for (let s = 0.01, p = unsteady(at(0), T0, 7, 1); s < 9; s += 0.01) {       // through the opening
    const u = unsteady(at(s), T0 + s * 1000, 7, 1);
    assert.ok(Math.abs(u.jet - p.jet) < 0.06 && Math.abs(u.eye - p.eye) < 0.06, `opening jumps at ${s.toFixed(2)}`);
    p = u;
  }
}
assert.equal(at(2, { ...ap, open: false, from: 1 }).eye, 0, 'wound shut before the mouth goes');

assert.deepEqual(apertureLook(0, 0), { scale: 0, alpha: 0 });
assert.equal(apertureLook(1, 0).alpha, 1);
assert.ok(apertureLook(0, 0.5).alpha > 0.2 && apertureLook(0, 0.5).scale > 0);
assert.equal(transitFlare(-1), 0);
assert.equal(transitFlare(TRANSIT_FLARE_S), 0);
assert.ok(transitFlare(0.1) > 0.5);

// ── Fit ──────────────────────────────────────────────────────────────────────
assert.equal(fitHalfLength(400, 200, 1, 0), 100);
assert.ok(Math.abs(fitHalfLength(400, 200, 0.2, 0) - 200) < 1e-9, 'a long rift uses the length');
assert.ok(Math.abs(fitHalfLength(200, 400, 0.2, 90) - 200) < 1e-9, '... whichever way it lies');

// ── Arcs ─────────────────────────────────────────────────────────────────────
assert.deepEqual(arcsAt(T0, 5, 0.6), arcsAt(T0, 5, 0.6));
assert.equal(arcsAt(T0, 5, 0.6).length, MAX_ARCS);
assert.ok(arcsAt(T0, 5, 0).every(a => a.k === 0));
let lit = 0, n = 0;
for (let i = 0; i < 3000; i++) for (const a of arcsAt(T0 + i * 97, 5, 0.5, { rift: true, aspect: 0.3 })) {
  n++; if (a.k > 0) lit++;
  assert.ok(a.k >= 0 && a.k <= 1 && Math.abs(a.x) <= 0.7 && a.y === 0);
}
assert.ok(Math.abs(lit / n - 0.5) < 0.06, `half the slots are lit, got ${lit / n}`);

// ── The real modules, on stubs ───────────────────────────────────────────────
let now = T0;
Date.now = () => now;
const hooks = {};
const timers = [];
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms) => { timers.push({ fn, at: now + ms, id: timers.length + 1 }); return timers.length; };
globalThis.clearTimeout = id => { if (timers[id - 1]) timers[id - 1].fn = null; };
const run = async ms => {
  now += ms;
  for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); }
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
class Field { constructor(o = {}) { this.o = o; } }
class Node2 {
  constructor() {
    this.children = []; this.destroyed = false; this.visible = true; this.alpha = 1; this.parent = null;
    const pt = () => ({ x: 0, y: 0, set(x, y = x) { this.x = x; this.y = y; } });
    this.position = pt(); this.scale = pt(); this.anchor = pt();
  }
  addChild(...c) { this.children.push(...c); return c[0]; }
  destroy() { this.destroyed = true; }
}
const played = [];
const ctx2d = new Proxy({}, { get: (t, k) => t[k] ?? (() => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ getContext: () => ctx2d }) };
globalThis.PIXI = { Container: Node2, Sprite: Node2, Graphics: Node2, BLEND_MODES: { ADD: 1 }, Texture: { from: () => ({ destroy() {} }) } };
globalThis.CONST = { REGION_EVENTS: new Proxy({}, { get: (_, k) => k }) };
globalThis.Hooks = { on: (k, f) => { (hooks[k] ??= []).push(f); }, once() {}, off() {} };
globalThis.CONFIG = { RegionBehavior: { dataModels: {}, typeLabels: {}, typeHints: {}, typeIcons: {} } };
globalThis.getDocumentClass = () => ({ TYPES: ['sta2e-toolkit.spatialAnomaly'] });
class Shader { constructor(u) { this.uniforms = u; } static make() { const s = new this({ ...this.defaultUniforms }); s._configure(); return s; } }
class QuadMesh extends Node2 { constructor(cls) { super(); this.shader = cls.make(); } }
globalThis.foundry = {
  data: { fields: new Proxy({}, { get: () => Field }), regionBehaviors: { RegionBehaviorType: class {} } },
  audio: { AudioHelper: { play: (d, push) => { assert.equal(push, false); played.push(d.src); } } },
  canvas: { containers: { QuadMesh }, rendering: { shaders: { AbstractBaseShader: Shader } } },
  applications: { api: { DialogV2: class {} } }, utils: {},
};
globalThis.HTMLElement = class {};
const user = { id: 'gm', isGM: true, active: true };
globalThis.game = { user, users: Object.assign([user], { get: () => user, activeGM: user }), scenes: [], settings: { get: (_, k) => (k === 'anomalyQuality' ? 'high' : k === 'activeGmUserId' ? 'gm' : null) } };
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
const ticks = new Set();
const layer = new Node2();

const scene = { id: 's', grid: { size: 100 }, tokens: [], regions: [] };
const region = {
  id: 'r', name: 'Wormhole', parent: scene, behaviors: [], documentName: 'Region',
  polygons: [[1000, 1000, 1600, 1000, 1600, 1600, 1000, 1600]], bounds: { x: 1000, y: 1000, width: 600, height: 600 },
};
region.object = { bounds: region.bounds };
scene.regions.push(region);
const token = {
  id: 't', parent: scene, hidden: false, actor: { type: 'starship' }, _source: { x: 5000, y: 1250, width: 1, height: 1 },
  getSize: () => ({ width: 100, height: 100 }), regions: new Set(),
};
token.object = { document: token, visible: true, center: { x: 5050, y: 1300 }, movementAnimationPromise: null };
scene.tokens.push(token);
globalThis.canvas = {
  ready: true, scene, dimensions: { size: 100 }, app: { renderer: { gl: {} }, ticker: { add: f => ticks.add(f), remove: f => ticks.delete(f) } },
  tokens: Object.assign(layer, { get: id => (id === 't' ? token.object : null) }),
};

const B = await import('../scripts/spatial-anomaly-behavior.js');
const V = await import('../scripts/anomaly-vfx.js');
const behavior = {
  uuid: 'Scene.s.Region.r.RegionBehavior.b', id: 'b', type: B.ANOMALY_TYPE, parent: region, disabled: false, flags: {},
  system: { preset: 'bajoran', ...anomalyPresetDefaults('bajoran'), openTime: 3, closeTime: 2, stayOpen: 0, startsOpen: true, openSound: 'open.ogg', closeSound: 'close.ogg' },
  async setFlag(scope, key, value) {
    this.flags = { ...this.flags, [scope]: { ...this.flags[scope], [key]: value } };
    for (const f of hooks.updateRegionBehavior) f(this, { flags: { [scope]: { [key]: value } } });
  },
};
region.behaviors.push(behavior);
globalThis.fromUuidSync = () => behavior;
globalThis.fromUuid = async () => behavior;
B.registerSpatialAnomalyBehavior();
assert.ok(CONFIG.RegionBehavior.dataModels[B.ANOMALY_TYPE]);
const schema = B.SpatialAnomalyBehaviorType.defineSchema();
for (const k of ANOMALY_PRESET_FIELDS) assert.ok(schema[k], `schema has ${k}`);
// Core refuses a number off its field's step (counted from min), so every
// initial and every preset value must sit on it.
// This is core's Number#toNearest (common/primitives/number.mjs), copied.
const toNearest = (n, interval, base) => {
  const float = base + Math.round((n - base) / interval) * interval;
  const digits = x => Number.isInteger(x) ? 0 : String(x).length - 2;
  return Number(float.toFixed(Math.max(digits(base), digits(interval))));
};
const onStep = (k, v, where, fields = schema) => {
  const { step, min = 0 } = fields[k].o;
  if (typeof v !== 'number' || !step) return;
  assert.equal(toNearest(v, step, min), v, `${where}.${k} = ${v} is not ${min} + a multiple of ${step}`);
};
for (const [k, f] of Object.entries(schema)) onStep(k, f.o.initial, 'initial');
for (const [id, p] of Object.entries(ANOMALY_PRESETS)) for (const [k, v] of Object.entries(p.defaults)) onStep(k, v, id);
// The Storm Vortex presets had the same fault.
const { StormVortexBehaviorType } = await import('../scripts/storm-vortex-behavior.js');
const { STORM_PRESETS } = await import('../scripts/storm-presets.js');
const storm = StormVortexBehaviorType.defineSchema();
for (const [id, p] of Object.entries(STORM_PRESETS)) for (const [k, v] of Object.entries(p.defaults)) onStep(k, v, `storm ${id}`, storm);
const { WaterSurfaceBehaviorType } = await import('../scripts/water-surface-behavior.js');
const { WATER_PRESETS } = await import('../scripts/water-presets.js');
const water = WaterSurfaceBehaviorType.defineSchema();
for (const [id, p] of Object.entries(WATER_PRESETS)) for (const [k, v] of Object.entries(p.defaults)) onStep(k, v, `water ${id}`, water);
const frame = () => { for (const f of [...ticks]) f(); };

// Drawing, opening and closing.
V.attachAnomaly({ behavior, region });
assert.equal(ticks.size, 1);
frame();
const box = layer.children.at(-1), mesh = box.children.at(-1);
assert.ok(box.visible && mesh.shader.uniforms.uAperture[0] === 1);
assert.deepEqual([mesh.shader.uniforms.uFrame[0], ...mesh.shader.uniforms.uCenter], [300, 1300, 1300]);
assert.equal(played.length, 0, 'opening the scene is silent');
assert.equal(await B.setAnomalyOpen(behavior, true), false, 'already open');
assert.equal(await B.setAnomalyOpen(behavior), true);
assert.equal(B.isAnomalyOpen(behavior), false);
frame();
assert.deepEqual(played, ['close.ogg']);
await run(5000); frame();
assert.equal(box.visible, false, 'nothing is drawn while closed');
await B.setAnomalyOpen(behavior, true);
frame();
assert.deepEqual(played, ['close.ogg', 'open.ogg']);
await run(4000); frame();

// Stay Open: closes itself; opening again while open only restarts the clock.
behavior.system.stayOpen = 10;
await run(60000);
assert.ok(B.isAnomalyOpen(behavior), 'changing the field does not close one already open');
await B.setAnomalyOpen(behavior, true);
assert.equal(V.anomalyState(behavior).open, 1, 'no second bloom');
await run(9000); assert.ok(B.isAnomalyOpen(behavior));
await run(2000); assert.ok(!B.isAnomalyOpen(behavior));
behavior.system.stayOpen = 0;
assert.ok(!B.isAnomalyOpen(behavior), '... nor bring back one that has closed');
await run(5000);

// The transit flare: only once the token is drawn at the mouth.
await B.setAnomalyOpen(behavior, true);
await run(5000); frame();
const flash = () => { frame(); return mesh.shader.uniforms.uAperture[2]; };
token.regions.add(region);
token.object.center = { x: 1020, y: 1300 };
token.object.movementAnimationPromise = {};
V.noteAnomalyEntry(behavior.uuid, token);
await run(400); assert.equal(flash(), 0);
token.object.center = { x: 1290, y: 1300 };
flash(); await run(100); assert.ok(flash() > 0.4);
await run(2000); assert.equal(flash(), 0);
// Teleported away on entering: it went through.
token.object.center = { x: 1020, y: 1300 }; token.object.movementAnimationPromise = null;
V.noteAnomalyEntry(behavior.uuid, token);
flash(); await run(300); assert.equal(flash(), 0);
token.regions.delete(region); flash(); await run(100); assert.ok(flash() > 0.4);
await run(2000);
// Stopped short, or unseen: no flare.
token.regions.add(region);
V.noteAnomalyEntry(behavior.uuid, token); flash(); await run(3000); flash();
token.object.center = { x: 1300, y: 1300 }; await run(100); assert.equal(flash(), 0);
token.object.visible = false; V.noteAnomalyEntry(behavior.uuid, token); await run(100); assert.equal(flash(), 0);
token.object.visible = true;

// Opens for ships.
const move = async x => { token._source.x = x; for (const f of hooks.updateToken) f(token, { x }); await run(0); };
behavior.flags = {};
behavior.system.approach = true; behavior.system.approachRange = 4; behavior.system.stayOpen = 5;
assert.equal(B.isAnomalyOpen(behavior), false, 'starts closed');
await move(4000); assert.ok(!B.isAnomalyOpen(behavior));
token.hidden = true; await move(1900); assert.ok(!B.isAnomalyOpen(behavior), 'a cloaked ship does not open it');
token.hidden = false; await move(1950); assert.ok(B.isAnomalyOpen(behavior));
await run(60000); assert.ok(B.isAnomalyOpen(behavior), 'stays open while a ship is near');
await move(4000); await run(4000); assert.ok(B.isAnomalyOpen(behavior));
await move(1900); await run(20000); assert.ok(B.isAnomalyOpen(behavior), 'coming back cancels the close');
await B.setAnomalyOpen(behavior, false); await run(3000);
await move(1880); assert.ok(!B.isAnomalyOpen(behavior), 'a GM who closed it is not overruled by a nudge');
await move(4000); await move(1900); assert.ok(B.isAnomalyOpen(behavior), '... but a fresh approach opens it');
await move(4000); await run(5100); assert.ok(!B.isAnomalyOpen(behavior), 'closes when they have gone');
user.isGM = false;
assert.equal(await B.setAnomalyOpen(behavior, true), false, 'GM only');
user.isGM = true;

// The Region Logic node.
const { REGION_LOGIC_NODES } = await import('../scripts/region-logic-nodes.js');
await import('../scripts/region-logic-nodes-toolkit.js');
const desc = REGION_LOGIC_NODES.get('anomaly');
const go = input => desc.run({ ctx: { behavior: { parent: region } }, config: { target: '', waitDone: false }, input });
assert.equal(await go('check'), 'no');
assert.equal(await go('open'), 'out');
assert.equal(await go('check'), 'yes');
await go('toggle'); assert.equal(await go('check'), 'no');

// Clean-up.
V.sweepAnomalies();
assert.equal(ticks.size, 0);
assert.ok(box.destroyed && mesh.destroyed);
// With no shader it still opens and closes, as a plain glow.
foundry.canvas.containers.QuadMesh = null;
V.attachAnomaly({ behavior, region });
await B.setAnomalyOpen(behavior, true); await run(4000); frame();
assert.ok(layer.children.at(-1).visible && layer.children.at(-1).children[0].width > 500);
globalThis.setTimeout = realSetTimeout;
// ── Tilt ──
{
  const { tiltUniform } = await import('../scripts/anomaly-shader.js');
  const near = (a, b) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 1e-9, `${a} vs ${b}`));
  near(tiltUniform({ tilt: 0, tiltToward: 0, depth: 0.7 }), [0, -1, 0, 0.7]);
  near(tiltUniform({ tilt: 45, tiltToward: 90, depth: 1 }), [1, 0, Math.PI / 4, 1]);
  near(tiltUniform({ tilt: 30, tiltToward: 180, depth: 0 }), [0, 1, Math.PI / 6, 0]);
  const { readAnomalyConfig: read } = await import('../scripts/anomaly-vfx.js');
  const bare = read({ system: {} });
  assert.deepEqual([bare.tilt, bare.tiltToward], [0, 0], 'an anomaly made before tilt existed lies flat');
  assert.equal(read({ system: { tilt: 90 } }).tilt, 75, 'never fully edge-on');
  // Saved before the twister existed: each takes its own preset's.
  const M = B.SpatialAnomalyBehaviorType;
  assert.equal(M.migrateData({ preset: 'bajoran', rimColor: '#3f7dff' }).twister, 100);
  assert.equal(M.migrateData({ preset: 'transwarp' }).twister, 0);
  assert.equal(M.migrateData({ preset: 'unstable' }).instability, 80);
  assert.equal(M.migrateData({ preset: 'bajoran' }).instability, 0);
  assert.equal(M.migrateData({ preset: 'bajoran', twister: 0 }).twister, 0, 'a value already set is kept');
  assert.deepEqual(M.migrateData({ tilt: 30 }), { tilt: 30 });
  for (const k of ['tilt', 'tiltToward', 'depth', 'thickness']) assert.ok(schema[k] && !ANOMALY_PRESET_FIELDS.includes(k), `${k} is a field no preset writes`);
}

console.log('spatial-anomaly: all checks passed');
process.exit(0);
