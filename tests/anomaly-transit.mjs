// node tests/anomaly-transit.mjs
//
// Going through a Spatial Anomaly: the eye's geometry, then the real transit
// module on stubbed scenes — a token flown in is teleported to another scene's
// anomaly or held whole, comes back exactly as it was, and nothing that only
// passes by, arrives while the mouth is shut, or is coming out is taken.
import assert from 'node:assert/strict';
import { eyeOf, inEye, pathEntersEye, throatPoint, exitHeading, exitPoints } from '../scripts/anomaly-eye.js';

// ── The eye ──────────────────────────────────────────────────────────────────
const geo = { cx: 1000, cy: 1000, half: 300 };
const wh = { form: 'wormhole', aspect: 1, angle: 0, tilt: 0, tiltToward: 0, depth: 1 };
const eye = eyeOf(geo, wh, 100);
assert.ok(inEye(eye, { x: 1100, y: 1000 }) && !inEye(eye, { x: 1110, y: 1000 }));
const P = (...v) => v.map(([x, y]) => ({ x, y }));
assert.ok(pathEntersEye(eye, P([0, 1000], [2000, 1000])), 'flying straight across goes in');
assert.ok(!pathEntersEye(eye, P([0, 700], [2000, 700])), 'crossing the cloud beside the eye does not');
assert.ok(!pathEntersEye(eye, P([1000, 1000], [2000, 1000])), 'leaving the eye does not');
assert.ok(pathEntersEye(eye, P([0, 0], [0, 1000], [1000, 1000])), 'every leg of a path counts');
assert.ok(!pathEntersEye(eye, P([0, 1000], [0, 1000])));
const rift = eyeOf(geo, { form: 'rift', aspect: 0.2, angle: 90 }, 40);
assert.ok(inEye(rift, { x: 1000, y: 1170 }) && !inEye(rift, { x: 1170, y: 1000 }), 'a rift is taken along its length');
assert.ok(eyeOf({ ...geo, half: 60 }, wh, 100).rx === 50, 'a small mouth can still be hit from a grid square');
assert.deepEqual(throatPoint(geo, wh), { x: 1000, y: 1000 });
const deep = throatPoint(geo, { ...wh, tilt: 30, tiltToward: 0 });
assert.ok(Math.abs(deep.x - 1000) < 1e-6 && Math.abs(deep.y - 1075) < 1e-6, 'facing up the map, its throat is below');
const rect = { x: 0, y: 0, width: 4000, height: 2000 };
assert.ok(Math.abs(exitHeading(geo, wh, rect)) < 1e-9, 'out toward the middle of the map');
assert.ok(Math.abs(exitHeading(geo, { ...wh, tilt: 45, tiltToward: 180 }, rect) - Math.PI / 2) < 1e-9, 'or the way it faces');
const out = exitPoints(geo, 0, Array(7).fill(100), rect);
for (const p of out) assert.ok(Math.hypot(p.x - 1000, p.y - 1000) > 300 + 50, 'clear of the mouth');
for (let i = 0; i < 7; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y) >= 149, 'nobody overlaps');
assert.ok(exitPoints({ cx: 50, cy: 50, half: 300 }, Math.PI, [200], rect)[0].x === 100, 'never off the map');

// ── The world ────────────────────────────────────────────────────────────────
globalThis.setTimeout = (st => (f, ms = 0) => st(f, ms / 100))(globalThis.setTimeout);   // 100x
const hooks = {}, settings = { anomalyHold: [], activeGmUserId: 'gm' };
globalThis.Hooks = { on: (k, f) => { (hooks[k] ??= []).push(f); }, once: (k, f) => { (hooks[k] ??= []).push(f); }, off() {}, callAll() {} };
globalThis.CONST = { REGION_EVENTS: new Proxy({}, { get: (_, k) => k }) };
class Field { constructor(o = {}) { this.o = o; } }
class RegionDocument {}
let ids = 0;
globalThis.foundry = {
  data: { fields: new Proxy({}, { get: () => Field }), regionBehaviors: { RegionBehaviorType: class {} } },
  documents: { RegionDocument }, canvas: { containers: {}, rendering: { shaders: {} } }, applications: { api: { DialogV2: class {} } },
  utils: { deepClone: structuredClone, randomID: () => `new${++ids}` },
};
globalThis.document = { hidden: false };
globalThis.HTMLElement = class {};
const said = [];
globalThis.ui = { notifications: { warn: m => said.push(m), info() {}, error: m => said.push(m) } };
const gm = { id: 'gm', isGM: true, active: true };
const actors = new Map([['ship', { type: 'starship' }], ['crew', { type: 'character' }]]);
globalThis.game = {
  user: gm, users: Object.assign([gm], { get: () => gm }), actors: { get: id => actors.get(id) },
  settings: { get: (_, k) => structuredClone(settings[k] ?? null), set: async (_, k, v) => { settings[k] = structuredClone(v); } },
};
const setPath = (o, path, v) => { const ks = path.split('.'); const last = ks.pop(); for (const k of ks) o = (o[k] ??= {}); o[last] = v; };
class Token {
  constructor(data, parent) {
    this._source = { alpha: 1, width: 1, height: 1, rotation: 0, hidden: false, flags: {}, texture: { scaleX: 1, scaleY: 1 }, ...structuredClone(data) };
    this.parent = parent; this.log = [];
    this.uuid = `Scene.${parent.id}.Token.${this.id}`;
  }
  get id() { return this._source._id; } get name() { return this._source.name; } get hidden() { return this._source.hidden; }
  get actorId() { return this._source.actorId; } get actor() { return actors.get(this.actorId); }
  getSize() { return { width: this._source.width * 100, height: this._source.height * 100 }; }
  getFlag(s, k) { return this._source.flags[s]?.[k]; }
  async unsetFlag(s, k) { delete this._source.flags[s]?.[k]; }
  toObject() { return structuredClone(this._source); }
  async update(ch, opt = {}) {
    assert.ok(this.parent.tokens.get(this.id) === this, 'never updates a deleted token');
    const origin = { x: this._source.x, y: this._source.y };
    for (const [k, v] of Object.entries(ch)) if (k !== 'action' && k !== '_id') setPath(this._source, k, v);
    this.log.push({ ch, opt });
    if ('x' in ch || 'y' in ch) {
      const wp = { x: this._source.x, y: this._source.y, action: ch.action ?? 'fly' };
      for (const f of hooks.moveToken ?? []) f(this, { origin, passed: { waypoints: [wp] } }, opt, gm);
    }
  }
}
const mkScene = (id, regions = []) => {
  regions.get = i => regions.find(r => r.id === i);
  const tokens = new Map();
  tokens[Symbol.iterator] = function () { return this.values(); };
  tokens.map = f => [...tokens.values()].map(f); tokens.some = f => [...tokens.values()].some(f);
  const s = {
    id, name: id, grid: { size: 100 }, tokens, regions, levels: { contents: [{ id: `${id}-level` }] }, isView: false,
    dimensions: { sceneRect: rect },
    async view() { s.isView = true; }, pullUsers() {},
    async createEmbeddedDocuments(_, rows) { return rows.map(r => { const t = new Token(r, s); tokens.set(t.id, t); return t; }); },
    async deleteEmbeddedDocuments(_, list) { list.forEach(i => tokens.delete(i)); },
    async updateEmbeddedDocuments(_, rows, opt) { for (const r of rows) await tokens.get(r._id).update(r, opt); },
  };
  return s;
};
const mkRegion = (id, scene, cx = 1000) => {
  const r = Object.assign(new RegionDocument(), {
    id, uuid: `Scene.${scene.id}.Region.${id}`, name: id, documentName: 'Region', parent: scene, behaviors: [], levels: new Set(),
    bounds: { x: cx - 300, y: 700, width: 600, height: 600 }, getFlag() {},
    async teleportTokens(docs, opt) {
      r.last = opt;
      const map = new Map();
      for (const d of docs) {
        const data = { ...d.toObject(), x: cx - 50, y: 950, level: opt.level };
        if (d.parent === scene) { await d.update({ x: data.x, y: data.y, action: 'displace' }); continue; }
        d.parent.tokens.delete(d.id);
        map.set(d, (await scene.createEmbeddedDocuments('Token', [data]))[0]);
      }
      return map;
    },
  });
  scene.regions.push(r);
  return r;
};
const byUuid = new Map();
globalThis.fromUuidSync = u => byUuid.get(u) ?? null;
globalThis.fromUuid = async u => byUuid.get(u) ?? null;

const V = await import('../scripts/spatial-anomaly-behavior.js');
const mkAnomaly = (region, system = {}) => {
  const b = {
    id: `b-${region.id}`, uuid: `${region.uuid}.b`, type: V.ANOMALY_TYPE, name: '', parent: region, disabled: false, flags: {},
    system: { preset: 'bajoran', size: 100, openTime: 1, closeTime: 1, startsOpen: true, transit: 'none', transitWho: 'ships', destinations: [], ...system },
    async setFlag(s, k, v) { this.flags = { [s]: { ...this.flags[s], [k]: v } }; },
  };
  region.behaviors.push(b); byUuid.set(b.uuid, b); byUuid.set(region.uuid, region);
  return b;
};
const A = mkScene('A'), Z = mkScene('Z');
A.isView = true;
game.scenes = [A, Z];
globalThis.canvas = { ready: true, scene: A, level: { id: 'A-level' }, dimensions: { size: 100 }, tokens: {} };
const ra = mkRegion('Bajor', A), rz = mkRegion('Gamma', Z);
const near = mkAnomaly(ra), far = mkAnomaly(rz, { startsOpen: false });
const T = await import('../scripts/anomaly-transit.js');
T.registerAnomalyTransit();
const add = async (id, data = {}) => (await A.createEmbeddedDocuments('Token', [{
  _id: id, name: id, actorId: 'ship', x: 3000, y: 950, texture: { scaleX: 1.4, scaleY: -1.4 }, alpha: 0.9,
  delta: { system: { shields: { value: 3 } } }, flags: { 'sta2e-toolkit': { shipStatus: 'disabled' } }, level: 'A-level', ...data,
}]))[0];
const idle = async () => { for (let i = 0; i < 400; i++) await new Promise(r => setTimeout(r, 100)); };
const sameLook = (t, id) => {
  assert.deepEqual([t._source.alpha, t._source.texture.scaleX, t._source.texture.scaleY], [0.9, 1.4, -1.4], `${id}: looks as it did`);
  assert.equal(t.getFlag('sta2e-toolkit', 'anomalyTransit'), undefined, `${id}: nothing left behind`);
  assert.equal(t.getFlag('sta2e-toolkit', 'shipStatus'), 'disabled'); assert.equal(t._source.delta.system.shields.value, 3);
};

// Sent to another scene's anomaly.
await add('Defiant'); await add('Rio');
assert.equal(await T.sendThroughAnomaly(near, [A.tokens.get('Defiant'), A.tokens.get('Rio')], { destination: rz }), true);
assert.equal(A.tokens.size, 0); assert.equal(Z.tokens.size, 2);
assert.equal(rz.last.level, 'Z-level'); assert.ok(Z.isView, 'the GM who sent them follows');
for (const t of Z.tokens.values()) {
  sameLook(t, t.id);
  assert.ok(Math.hypot(t._source.x + 50 - 1000, t._source.y + 50 - 1000) > 300, 'out of the mouth');
}
assert.ok(!V.isAnomalyOpen(far), 'the far mouth, shut before, shuts behind them');
Z.tokens.clear();

// Held, whole, and brought back.
await add('Odyssey'); await add('Prometheus', { width: 2, height: 2 });
assert.equal(await T.sendThroughAnomaly(near, [...A.tokens.values()]), true);
assert.equal(A.tokens.size, 0);
let [group] = settings.anomalyHold;
assert.deepEqual(group.entries.map(e => e.name), ['Odyssey', 'Prometheus']);
assert.equal(group.entries[0].data.alpha, 0.9); assert.equal(group.entries[0].data.flags['sta2e-toolkit'].anomalyTransit, undefined);
canvas.scene = Z; canvas.level = { id: 'Z-level' };
assert.equal(await T.bringOutHeld(group.groupId, far), true);
assert.equal(settings.anomalyHold.length, 0); assert.equal(Z.tokens.size, 2);
for (const t of Z.tokens.values()) { sameLook(t, t.id); assert.equal(t._source.level, 'Z-level'); }
Z.tokens.clear();
// Its actor gone: refused, and still held.
canvas.scene = A; canvas.level = { id: 'A-level' };
await add('Ghost', { actorId: 'crew' });
await T.sendThroughAnomaly(near, [A.tokens.get('Ghost')]);
actors.delete('crew');
[group] = settings.anomalyHold;
assert.equal(await T.bringOutHeld(group.groupId, near), false);
assert.equal(settings.anomalyHold.length, 1); settings.anomalyHold = [];
actors.set('crew', { type: 'character' });

// Flying into the eye.
near.system.transit = 'teleport'; near.system.destinations = [rz.uuid];
const fly = async (id, x, y = 950, opt = {}) => { await A.tokens.get(id).update({ x, y }, opt); await idle(); };
await add('Sisko');
await fly('Sisko', 1200); assert.ok(A.tokens.has('Sisko'), 'stopping in the cloud is not the eye');
await fly('Sisko', 960); assert.ok(Z.tokens.has('Sisko') && !A.tokens.has('Sisko')); sameLook(Z.tokens.get('Sisko'), 'Sisko');
Z.tokens.clear();
await add('Kira', { actorId: 'crew' });
await fly('Kira', 950); assert.ok(A.tokens.has('Kira'), 'ships only');
near.system.transitWho = 'all';
await fly('Kira', 3000); await fly('Kira', 950); assert.ok(Z.tokens.has('Kira'));
Z.tokens.clear();
await V.setAnomalyOpen(near, false); await add('Late');
await fly('Late', 950); assert.ok(A.tokens.has('Late'), 'a shut mouth takes nobody');
await V.setAnomalyOpen(near, true); await fly('Late', 3000); assert.ok(A.tokens.has('Late'), 'nor does flying back out');
A.tokens.clear();
// Impulse: many small moves, taken only once the last has ended.
await add('Arc');
for (const x of [2000, 1300, 1000]) await fly('Arc', x, 950, { sta2eScriptedMove: true });
assert.ok(A.tokens.has('Arc'), 'not while it is still flying');
await fly('Arc', 950); assert.ok(Z.tokens.has('Arc'));
Z.tokens.clear();
// Placed there by something else's teleport.
await add('Beamed'); await A.tokens.get('Beamed').update({ x: 950, y: 950, action: 'displace' }); await idle();
assert.ok(A.tokens.has('Beamed')); A.tokens.clear();
// No destination: it stays, and the GM is told why.
near.system.destinations = []; await add('Lost'); said.length = 0;
await fly('Lost', 950); assert.ok(A.tokens.has('Lost') && /no destination/.test(said[0])); A.tokens.clear();
// Two mouths on one scene that both take ships do not pass one back and forth.
const rb = mkRegion('Idran', A, 3000), back = mkAnomaly(rb, { transit: 'teleport', transitWho: 'all', destinations: [ra.uuid] });
near.system.destinations = [rb.uuid]; await add('Loop', { x: 2000, y: 100 });
await fly('Loop', 950); await idle();
const loop = A.tokens.get('Loop'); sameLook(loop, 'Loop');
assert.ok(Math.hypot(loop._source.x + 50 - 3000, loop._source.y - 950) > 300 && Math.abs(loop._source.x - 3000) < 700, 'out of the other one, and left alone');
assert.ok(back);
// Not the active GM: nothing.
settings.activeGmUserId = 'other'; game.users.push({ id: 'other', isGM: true, active: true });
game.users.get = id => game.users.find(u => u.id === id);
await fly('Loop', 2000, 100); await fly('Loop', 950); assert.ok(Math.abs(A.tokens.get('Loop')._source.x - 950) < 1);

console.log('anomaly-transit: all checks passed');
process.exit(0);
