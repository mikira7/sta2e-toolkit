/**
 * sta2e-toolkit | squad-hover.js
 *
 * Hovering a token that is in a squad outlines every other member of that
 * squad in one colour (client setting `squadHoverColor`), so the table can see
 * who belongs together. Core (or token-select-glow.js) still draws the hovered
 * token's own hover; this only adds the rest of the squad.
 *
 * The outline follows the hover style in use: with the toolkit's select glow on
 * (`tokenSelectGlow`) each member gets a GlowFilter on its mesh, following the
 * art's silhouette like the hover glow does; otherwise a rectangle like core's
 * border, as a child of the Token so it moves with it. Glow etiquette is
 * token-select-glow.js's: append to `mesh.filters`, remove by identity, so the
 * other filters on the mesh survive.
 *
 * Local to each client — no socket, nothing written. Members are the tokens
 * with the same `squad` flag and base actor on the scene, downed or not, and
 * only those this client can see, so a cloaked member is not given away.
 */

import { squadRulesOn, squadIdOf, baseActorIdOf } from "./squad.js";

const MODULE = "sta2e-toolkit";
const DEFAULT_COLOR = 0x7cff4a;

/** hovered token id → [{ token, filter?, graphics? }] */
let _current = null;

function _get(key, fallback) {
  try {
    const v = game.settings.get(MODULE, key);
    return v === undefined || v === null ? fallback : v;
  } catch { return fallback; }
}

function _color() {
  const raw = _get("squadHoverColor", null);
  const n = typeof raw === "number" ? raw : Number(raw?.valueOf?.());
  if (Number.isFinite(n)) return n;
  const m = /^#?([0-9a-f]{6})$/i.exec(String(raw ?? "").trim());
  return m ? parseInt(m[1], 16) : DEFAULT_COLOR;
}

/**
 * The other members of a hovered token's squad that this client may see.
 * @param {Token} token          the hovered token
 * @param {Token[]} placeables   the canvas tokens to look through
 * @returns {Token[]}
 */
export function squadHoverPeers(token, placeables) {
  if (!squadRulesOn()) return [];
  const doc = token?.document;
  const id = squadIdOf(doc);
  if (!id) return [];
  const base = baseActorIdOf(doc);
  return Array.from(placeables ?? []).filter(t =>
    t && t !== token && !t.destroyed
    && t.document?.id !== doc.id
    && squadIdOf(t.document) === id
    && baseActorIdOf(t.document) === base
    && t.visible !== false
    && (t.isVisible ?? true));
}

function _glow(peer, color) {
  const GlowFilter = globalThis.PIXI?.filters?.GlowFilter;
  const mesh = peer.mesh;
  if (!GlowFilter || !mesh || mesh.destroyed) return null;
  const distance = Number(_get("tokenSelectGlowDistance", 14)) || 14;
  const strength = Number(_get("tokenSelectGlowStrength", 2.6)) || 2.6;
  const filter = new GlowFilter({
    distance: Math.round(distance * 0.75),
    outerStrength: strength * 0.55,
    innerStrength: 0,
    color,
    quality: 0.35,
    knockout: false,
  });
  mesh.filters = (Array.isArray(mesh.filters) ? [...mesh.filters] : []).concat(filter);
  return { token: peer, mesh, filter };
}

function _border(peer, color) {
  const G = globalThis.PIXI?.Graphics;
  if (!G) return null;
  const g = new G();
  g.eventMode = "none";
  const t = Number(globalThis.CONFIG?.Canvas?.objectBorderThickness) || 4;
  const w = peer.w ?? peer.width ?? 0;
  const h = peer.h ?? peer.height ?? 0;
  const pad = t / 2;
  const draw = (width, c) => {
    if (typeof g.lineStyle === "function") {
      g.lineStyle(width, c, 1);
      g.drawRoundedRect(-pad, -pad, w + t, h + t, 3);
      g.lineStyle(0);
    } else {
      g.roundRect(-pad, -pad, w + t, h + t, 3);
      g.stroke({ width, color: c, alpha: 1 });
    }
  };
  draw(t + 2, 0x000000);   // dark under-stroke, as core's border has
  draw(t, color);
  peer.addChild(g);
  return { token: peer, graphics: g };
}

/** Take every outline down. */
export function clearSquadHover() {
  const entries = _current?.entries ?? [];
  _current = null;
  for (const e of entries) {
    try {
      if (e.filter && e.mesh && !e.mesh.destroyed && Array.isArray(e.mesh.filters)) {
        const rest = e.mesh.filters.filter(f => f !== e.filter);
        e.mesh.filters = rest.length ? rest : null;
      }
      e.filter?.destroy?.();
    } catch { /* mesh gone */ }
    try {
      if (e.graphics && !e.graphics.destroyed) {
        e.graphics.parent?.removeChild?.(e.graphics);
        e.graphics.destroy();
      }
    } catch { /* already torn down */ }
  }
}

/** Outline the rest of `token`'s squad. */
export function showSquadHover(token) {
  clearSquadHover();
  if (_get("squadHoverHighlight", true) !== true) return;
  const peers = squadHoverPeers(token, globalThis.canvas?.tokens?.placeables);
  if (!peers.length) return;
  const color = _color();
  const useGlow = _get("tokenSelectGlow", false) === true;
  const entries = [];
  for (const peer of peers) {
    try {
      const e = (useGlow ? _glow(peer, color) : null) ?? _border(peer, color);
      if (e) entries.push(e);
    } catch (err) {
      console.debug(`${MODULE} | squad hover outline failed for ${peer?.name}:`, err?.message);
    }
  }
  _current = { id: token.id, entries };
}

export function registerSquadHover() {
  Hooks.on("hoverToken", (token, hovered) => {
    try {
      if (hovered) showSquadHover(token);
      else if (_current?.id === token?.id) clearSquadHover();
    } catch { /* never break hovering */ }
  });
  // A redrawn or removed token loses its mesh and children: drop the lot
  // rather than hold dead references (the next hover rebuilds it).
  const drop = (id) => {
    if (_current && (_current.id === id || _current.entries.some(e => e.token?.id === id))) clearSquadHover();
  };
  Hooks.on("drawToken", token => drop(token?.id));
  Hooks.on("destroyToken", token => drop(token?.id));
  Hooks.on("deleteToken", doc => drop(doc?.id));
  Hooks.on("canvasTearDown", () => clearSquadHover());
}
