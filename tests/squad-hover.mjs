// node tests/squad-hover.mjs
//
// Hovering a squad member outlines the rest of its squad (squad-hover.js):
// who is outlined, that the outline is the configured colour, glow vs border,
// and that everything is taken down again. PIXI, Hooks and the canvas are
// stubbed; the stub Graphics records what was drawn.
import assert from 'node:assert/strict';

const settings = { squadRules: true, squadHoverHighlight: true, squadHoverColor: '#123456', tokenSelectGlow: false };
const hooks = {};
globalThis.Hooks = { on: (n, fn) => { (hooks[n] ??= []).push(fn); } };
globalThis.game = { settings: { get: (_m, k) => settings[k] }, i18n: { localize: k => k } };
globalThis.CONFIG = { Canvas: { objectBorderThickness: 4 } };

class Graphics {
  constructor() { this.strokes = []; this.destroyed = false; this.parent = null; }
  lineStyle(w, c) { if (w) this.strokes.push({ w, c }); }
  drawRoundedRect() {}
  destroy() { this.destroyed = true; }
}
class GlowFilter { constructor(o) { this.opts = o; } destroy() { this.dead = true; } }
globalThis.PIXI = { Graphics, filters: { GlowFilter } };

const { squadHoverPeers, registerSquadHover } = await import('../scripts/squad-hover.js');
registerSquadHover();
const hover = (t, on) => hooks.hoverToken.forEach(fn => fn(t, on));

const placeables = [];
globalThis.canvas = { tokens: { get placeables() { return placeables; } } };
function tok(id, { squad = 'S', actorId = 'bop', visible = true } = {}) {
  const t = {
    id, name: id, w: 100, h: 100, visible, isVisible: visible, destroyed: false, children: [],
    mesh: { destroyed: false, filters: [] },
    document: { id, actorId, getFlag: (_m, k) => (k === 'squad' ? squad : undefined) },
    addChild(g) { g.parent = this; this.children.push(g); },
    removeChild(g) { this.children = this.children.filter(c => c !== g); g.parent = null; },
  };
  placeables.push(t);
  return t;
}

const a = tok('A'), b = tok('B'), c = tok('C');
const other = tok('X', { squad: 'T' });
const loner = tok('L', { squad: null });
const stranger = tok('W', { actorId: 'warbird' });
const cloaked = tok('H', { visible: false });

// ── Who is outlined ────────────────────────────────────────────────────────
assert.deepEqual(squadHoverPeers(a, placeables).map(t => t.id), ['B', 'C'],
  'same squad and base actor only; not itself, another squad, a loner, another type, or a member this client cannot see');
assert.deepEqual(squadHoverPeers(loner, placeables), [], 'a token in no squad outlines nothing');
settings.squadRules = false;
assert.deepEqual(squadHoverPeers(a, placeables), [], 'squad rule off');
settings.squadRules = true;

// ── Border mode (select glow off): a rectangle in the squad colour ─────────
hover(a, true);
for (const t of [b, c]) {
  assert.equal(t.children.length, 1, `${t.id} outlined`);
  assert.deepEqual(t.children[0].strokes.map(s => s.c), [0x000000, 0x123456], 'dark under-stroke, then the squad colour');
  assert.equal(t.children[0].eventMode, 'none', 'never takes the pointer');
}
for (const t of [a, other, loner, stranger, cloaked]) assert.equal(t.children.length, 0, `${t.id} not outlined`);

// Moving to another member moves the outline with it.
hover(a, false);
hover(b, true);
assert.equal(b.children.length, 0, 'the old outline on B is gone');
assert.equal(a.children.length, 1);
assert.equal(c.children.length, 1);
const g = c.children[0];
hover(b, false);
assert.ok(g.destroyed, 'hover out destroys the outline');
assert.equal(c.children.length, 0);

// A stale hover-out (another token) leaves the current outline alone.
hover(a, true);
hover(other, false);
assert.equal(b.children.length, 1);
hover(a, false);

// ── Glow mode: a GlowFilter appended to each member's mesh ─────────────────
settings.tokenSelectGlow = true;
const foreign = { name: 'transporter shimmer' };
b.mesh.filters = [foreign];
hover(a, true);
assert.equal(b.mesh.filters.length, 2);
assert.equal(b.mesh.filters[0], foreign, 'other filters kept, ours appended');
assert.equal(b.mesh.filters[1].opts.color, 0x123456);
assert.equal(b.children.length, 0, 'no rectangle in glow mode');
hover(a, false);
assert.deepEqual(b.mesh.filters, [foreign], 'only our filter removed');
assert.equal(c.mesh.filters, null, 'an emptied filter list is reset');

// ── Switched off ───────────────────────────────────────────────────────────
settings.tokenSelectGlow = false;
settings.squadHoverHighlight = false;
hover(a, true);
assert.equal(b.children.length, 0);
settings.squadHoverHighlight = true;

// ── A redrawn member or a canvas teardown drops the outline ────────────────
hover(a, true);
const g2 = b.children[0];
hooks.drawToken.forEach(fn => fn(c));
assert.ok(g2.destroyed, 'redrawing any outlined member clears the set');
hover(a, true);
hooks.canvasTearDown.forEach(fn => fn());
assert.equal(b.children.length, 0);

console.log('squad-hover: all assertions passed');
