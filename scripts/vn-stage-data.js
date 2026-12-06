/**
 * sta2e-toolkit | vn-stage-data.js
 *
 * The rules behind the Visual Novel Stage: who stands on stage, and where.
 * A leaf with **no imports**, so the node tests load it with no Foundry.
 *
 * The cast is DERIVED on every client, never stored: the tokens this client
 * can see on the scene (when the scene follows tokens) plus the GM's manual
 * entries, with the GM's per-token overrides on top. That is what makes the
 * stage need no socket — a token placed, hidden or deleted changes the cast on
 * every client through Foundry's own document sync, and nothing is written.
 *
 * Scene flags:
 *   `vnMode`  — settings, from Scene Config:
 *     { enabled, followTokens, background: "level"|"custom", customBackground,
 *       fit: "cover"|"contain", showMap }
 *   `vnStage` — live state, written by the GM only:
 *     { overrides: {[tokenId]: {x, pose, hidden, flip}},
 *       manual: [{key, actorId, x, pose, flip, hidden}],
 *       background }
 */

export const MODULE     = "sta2e-toolkit";
export const MODE_FLAG  = "vnMode";
export const STAGE_FLAG = "vnStage";

/** Named stage positions, as fractions of the stage width. */
export const SLOTS = { left: 0.2, center: 0.5, right: 0.8 };

const str = (v) => (typeof v === "string" ? v.trim() : "");

function _x(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null;
}

export function normalizeMode(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    enabled:          r.enabled === true,
    followTokens:     r.followTokens !== false,
    background:       r.background === "custom" ? "custom" : "level",
    customBackground: str(r.customBackground),
    fit:              r.fit === "contain" ? "contain" : "cover",
    showMap:          r.showMap === true,
  };
}

function _override(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return { x: _x(r.x), pose: str(r.pose), hidden: r.hidden === true, flip: r.flip === true };
}

export function normalizeStageState(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const overrides = {};
  for (const [id, o] of Object.entries(r.overrides && typeof r.overrides === "object" ? r.overrides : {})) {
    if (id) overrides[id] = _override(o);
  }
  const seen = new Set();
  const manual = [];
  for (const m of Array.isArray(r.manual) ? r.manual : []) {
    const actorId = str(m?.actorId);
    const key = str(m?.key);
    if (!actorId || !key || seen.has(key)) continue;
    seen.add(key);
    manual.push({ key, actorId, ..._override(m) });
  }
  return { overrides, manual, background: str(r.background) };
}

/**
 * Where `n` figures with no position of their own stand: evenly across the
 * stage, closer together the fewer there are. 1 → centre; 2 → 0.3 / 0.7;
 * 3 → 0.2 / 0.5 / 0.8; more spread toward the edges.
 */
export function autoLayout(n) {
  if (n <= 0) return [];
  if (n === 1) return [0.5];
  const lo = n === 2 ? 0.3 : Math.max(0.1, 0.2 - (n - 3) * 0.03);
  const step = (1 - 2 * lo) / (n - 1);
  return Array.from({ length: n }, (_, i) => Math.round((lo + i * step) * 1000) / 1000);
}

/**
 * The cast, in stage order (left to right, which is also back-to-front
 * stacking: later entries draw over earlier ones).
 *
 * @param {object} args
 * @param {{id, actorId, x?}[]} args.tokens  tokens this client can see; `x` is
 *   their canvas x, used to order the auto-placed ones as they stand on the map
 * @param {object} args.state     normalizeStageState output
 * @param {boolean} [args.followTokens=true]
 * @returns {{key, actorId, tokenId: string|null, x: number, pose: string, flip: boolean}[]}
 */
export function resolveCast({ tokens = [], state, followTokens = true } = {}) {
  const st = state ?? normalizeStageState(null);
  const out = [];
  const onStage = new Set();
  if (followTokens) {
    const sorted = [...tokens].filter(t => t?.id && t?.actorId)
      .sort((a, b) => (Number(a.x) || 0) - (Number(b.x) || 0));
    for (const t of sorted) {
      const o = st.overrides[t.id] ?? _override(null);
      if (o.hidden) continue;
      out.push({ key: `t:${t.id}`, actorId: t.actorId, tokenId: t.id, x: o.x, pose: o.pose, flip: o.flip });
      onStage.add(t.actorId);
    }
  }
  for (const m of st.manual) {
    // A character already standing there through a token is not doubled.
    if (m.hidden || onStage.has(m.actorId)) continue;
    out.push({ key: `m:${m.key}`, actorId: m.actorId, tokenId: null, x: m.x, pose: m.pose, flip: m.flip });
  }
  const free = out.filter(e => e.x === null);
  const auto = autoLayout(free.length);
  free.forEach((e, i) => { e.x = auto[i]; });
  return out.sort((a, b) => a.x - b.x);
}

/** A fresh manual-entry key (no `foundry.utils` in a leaf). */
export function newEntryKey() {
  return Math.random().toString(36).slice(2, 10);
}
