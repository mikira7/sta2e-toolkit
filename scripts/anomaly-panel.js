/**
 * sta2e-toolkit | anomaly-panel.js
 *
 * A small floating GM panel: every Spatial Anomaly on the viewed scene, each
 * with its state, an Open / Close key, its settings and two sliders for the angle
 * it is seen from (previewed here while dragged, written on release). Popped out from the
 * behavior sheet or `game.sta2eToolkit.openAnomalyPanel`, so the sheet need not
 * stay open mid-scene.
 *
 * Under each, Send Selected flies the selected tokens in, to another anomaly or
 * to be held, and Bring Out flies a held group out (anomaly-transit.js).
 *
 * It owns no state. A key writes the behavior's flag; the panel redraws from the
 * documents, and a half-second pulse catches an anomaly that closes by itself,
 * which no document update announces. Dragged by its header, clamped by
 * hud-position.js, position in localStorage — the Storm panel's pattern.
 */

import { getLcTokens } from "./lcars-theme.js";
import { clampHudPos, clampHudElement } from "./hud-position.js";
import { ANOMALY_TYPE, sceneAnomalies, setAnomalyOpen } from "./spatial-anomaly-behavior.js";
import { ANOMALY_FIELD_RANGES as R } from "./anomaly-presets.js";
import { anomalyState, previewAnomalyTilt } from "./anomaly-vfx.js";
import { isOpenPhase } from "./anomaly-aperture.js";
import { HOLD_SETTING, bringOutHeld, listAnomalies, sendThroughAnomaly } from "./anomaly-transit.js";

const PANEL_ID = "sta2e-anomaly-panel";
const POS_KEY = "sta2e-toolkit.anomalyPanelPos";
const PHASE = { open: ["OPEN", "#7fe0a0"], opening: ["OPENING", "#ffb04a"], closing: ["CLOSING", "#ffb04a"], closed: ["CLOSED", "#999"] };

const _esc = v => foundry.utils.escapeHTML(String(v ?? ""));

let _el = null, _body = null, _pulse = null, _drawn = "", _hooks = [], _dragging = false;
let _held = [];                        // the groups held inside, as last drawn
const _to = new Map(), _group = new Map();   // what each anomaly's two lists are set to

/** Where Send Selected can send them: held, this anomaly's own destinations, any other anomaly. */
function _destinations(b, all) {
  const out = [["hold", "Hold inside, bring out later"]], seen = new Set();
  const add = (region, label) => { if (region && !seen.has(region.uuid)) { seen.add(region.uuid); out.push([region.uuid, label]); } };
  for (const uuid of b.system.destinations ?? []) {
    let r = null;
    try { r = fromUuidSync(uuid, { relative: b }); } catch { /* gone */ }
    if (r?.documentName === "Region") add(r, `${r.name} — ${r.parent.name}`);
  }
  for (const a of all) if (a.behavior !== b) add(a.behavior.parent, a.label);
  return out;
}

function _render(force = false) {
  if (!_el || _dragging) return;                       // a redraw would take the slider away
  const rows = sceneAnomalies().map(b => ({
    b, phase: b.disabled ? "off" : anomalyState(b).phase, name: b.name || b.parent?.name || "Anomaly",
  }));
  const all = listAnomalies();
  const held = game.settings.get("sta2e-toolkit", HOLD_SETTING);
  _held = Array.isArray(held) ? held : [];
  for (const r of rows) r.to = r.phase === "off" ? [] : _destinations(r.b, all);
  const key = JSON.stringify([rows.map(r => [r.b.uuid, r.phase, r.name, r.b.system.approach, r.b.system.tilt, r.b.system.tiltToward, r.to]),
    _held.map(g => g.groupId)]);
  // An open list would be snatched away.
  if (!force && _body.contains(document.activeElement) && document.activeElement.matches("select")) return;
  if (!force && key === _drawn) return;
  _drawn = key;
  const LC = getLcTokens();
  const btn = (act, uuid, text, col, title) => `<button type="button" data-act="${act}" data-uuid="${_esc(uuid)}" title="${title}"
    style="height:24px;padding:0 9px;font-size:10px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;width:auto;
    background:${col};color:${LC.bg};border:none;border-radius:2px;cursor:pointer;">${text}</button>`;
  const slider = (b, field, label) => {
    const v = Number(b.system[field]) || 0;
    return `<label style="display:grid;grid-template-columns:42px minmax(0,1fr) 30px;align-items:center;gap:5px;font-size:10px;grid-column:1/-1;">
      <span>${label}</span>
      <input type="range" data-field="${field}" data-uuid="${_esc(b.uuid)}" min="${R[field][0]}" max="${R[field][1]}" step="1" value="${v}"
        style="width:100%;margin:0;accent-color:${LC.primary};">
      <span data-value style="text-align:right;">${v}°</span></label>`;
  };
  const list = (role, uuid, options, chosen, title) => `<select data-pick="${role}" data-uuid="${_esc(uuid)}" title="${title}"
    style="height:24px;min-width:0;width:100%;font-size:10px;padding:0 3px;background:${LC.bg};color:${LC.text};border:1px solid ${LC.border};border-radius:2px;">
    ${options.map(([v, t]) => `<option value="${_esc(v)}"${v === chosen ? " selected" : ""}>${_esc(t)}</option>`).join("")}</select>`;
  const line = html => `<div style="grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) 122px;gap:5px;">${html}</div>`;
  const transit = (b, to) => {
    const own = b.system.transit === "teleport" ? to[1]?.[0] : null;
    const want = _to.get(b.uuid), dest = to.some(([v]) => v === want) ? want : (own ?? "hold");
    const groups = _held.map(g => [g.groupId, `${g.entries.map(e => e.name).join(", ")}`]);
    return line(list("to", b.uuid, to, dest, "Where they go")
        + btn("send", b.uuid, "Send Selected", LC.primary, "Fly the selected tokens into it"))
      + (groups.length ? line(list("group", b.uuid, groups, _group.get(b.uuid), "Held inside")
        + btn("bring", b.uuid, "Bring Out", LC.tertiary ?? LC.primary, "Fly this group out here")) : "");
  };
  _body.innerHTML = rows.map(({ b, phase, name, to }) => {
    const [text, col] = PHASE[phase] ?? ["OFF", "#888"];
    const open = isOpenPhase(phase);
    return `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:5px;">
      <div style="min-width:0;"><div style="font-size:11px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${_esc(name)}</div>
        <div style="font-size:9px;font-weight:700;letter-spacing:0.1em;color:${col};">● ${text}${b.system.approach ? " · FOR SHIPS" : ""}</div></div>
      ${phase === "off" ? "<span></span>" : btn(open ? "close" : "open", b.uuid, open ? "Close" : "Open", open ? LC.secondary : LC.primary, open ? "Close it for everyone" : "Open it for everyone")}
      ${btn("sheet", b.uuid, '<i class="fa-solid fa-sliders"></i>', LC.secondary, "Settings")}
      ${phase === "off" ? "" : slider(b, "tilt", "Tilt") + slider(b, "tiltToward", "Faces") + transit(b, to)}</div>`;
  }).join("") || `<div style="font-size:11px;opacity:0.75;">No Spatial Anomaly on this scene. Add one to a Region's behaviors.</div>`;
}

async function _onClick(e) {
  const btn = e.target.closest("button[data-act]");
  const b = btn && fromUuidSync(btn.dataset.uuid);
  if (!b) return;
  const pick = role => btn.parentElement.querySelector(`select[data-pick="${role}"]`)?.value;
  if (btn.dataset.act === "sheet") b.sheet?.render(true);
  else if (btn.dataset.act === "send") {
    const tokens = [...(canvas.tokens?.controlled ?? [])], to = pick("to");
    if (!tokens.length) { ui.notifications.warn("Select the ships or tokens to send through first."); return; }
    btn.disabled = true;
    try { await sendThroughAnomaly(b, tokens, { destination: to === "hold" ? null : to }); }
    finally { btn.disabled = false; }
  } else if (btn.dataset.act === "bring") {
    btn.disabled = true;
    try { await bringOutHeld(pick("group"), b); }
    finally { btn.disabled = false; }
  } else await setAnomalyOpen(b, btn.dataset.act === "open");
}

function _onSlide(e) {
  const el = e.target.closest("input[data-field]");
  if (!el) return;
  _dragging = true;
  el.parentElement.querySelector("[data-value]").textContent = `${el.value}°`;
  const of = f => Number(_body.querySelector(`input[data-field="${f}"][data-uuid="${CSS.escape(el.dataset.uuid)}"]`)?.value) || 0;
  previewAnomalyTilt(el.dataset.uuid, of("tilt"), of("tiltToward"));
}

async function _onSlid(e) {
  const sel = e.target.closest("select[data-pick]");
  if (sel) { (sel.dataset.pick === "to" ? _to : _group).set(sel.dataset.uuid, sel.value); sel.blur(); return; }
  const el = e.target.closest("input[data-field]");
  if (!el) return;
  _dragging = false;
  const b = fromUuidSync(el.dataset.uuid);
  await b?.update({ [`system.${el.dataset.field}`]: Number(el.value) });
}

function _loadPos() {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY));
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) return p;
  } catch { /**/ }
  return { x: 160, y: 180 };
}

function _place(x, y) {
  const p = clampHudPos(_el, x, y);
  _el.style.left = `${p.x}px`;
  _el.style.top = `${p.y}px`;
  return p;
}

function _build() {
  const LC = getLcTokens();
  _el = document.createElement("div");
  _el.id = PANEL_ID;
  _el.style.cssText = `position:fixed;z-index:9998;display:flex;flex-direction:column;width:320px;
    background:${LC.bg};border:1px solid ${LC.border};border-left:4px solid ${LC.primary};border-radius:2px;
    box-shadow:0 4px 20px rgba(0,0,0,0.85);font-family:${LC.font};color:${LC.text};user-select:none;overflow:hidden;`;
  _el.innerHTML = `
    <div data-role="head" style="display:flex;align-items:center;justify-content:space-between;background:${LC.primary};
      padding:4px 8px;cursor:grab;touch-action:none;">
      <span style="font-size:9px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;color:${LC.bg};">
        <i class="fa-solid fa-bullseye"></i> Spatial Anomalies</span>
      <button type="button" data-role="close" title="Close" style="background:none;border:none;color:${LC.bg};font-size:13px;
        cursor:pointer;padding:0 2px;line-height:1;opacity:0.7;width:auto;height:auto;">×</button></div>
    <div data-role="body" style="display:flex;flex-direction:column;gap:7px;padding:7px 8px 8px;background:${LC.panel};
      max-height:70vh;overflow-y:auto;scrollbar-width:thin;"></div>`;
  _body = _el.querySelector('[data-role="body"]');
  _body.addEventListener("click", _onClick);
  _body.addEventListener("input", _onSlide);
  _body.addEventListener("change", _onSlid);
  // A slider dragged back to where it began fires no change.
  _body.addEventListener("pointerup", () => { _dragging = false; });
  _el.querySelector('[data-role="close"]').addEventListener("click", closeAnomalyPanel);
  const head = _el.querySelector('[data-role="head"]');
  head.addEventListener("pointerdown", e => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    head.setPointerCapture(e.pointerId);
    const dx = _el.offsetLeft - e.clientX, dy = _el.offsetTop - e.clientY;
    const move = ev => _place(ev.clientX + dx, ev.clientY + dy);
    const up = () => {
      head.removeEventListener("pointermove", move);
      try { localStorage.setItem(POS_KEY, JSON.stringify({ x: _el.offsetLeft, y: _el.offsetTop })); } catch { /**/ }
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("lostpointercapture", up, { once: true });
  });
  document.body.append(_el);
}

export function closeAnomalyPanel() {
  clearInterval(_pulse);
  for (const [name, id] of _hooks) Hooks.off(name, id);
  _el?.remove();
  _el = _body = _pulse = null;
  _hooks = [];
  _dragging = false;
}

/** Open the panel, or close it if it is open: the toolkit widget's button. */
export function toggleAnomalyPanel() {
  if (_el) closeAnomalyPanel(); else openAnomalyPanel();
}

/** Open the panel. GM only. */
export function openAnomalyPanel() {
  if (!game.user?.isGM) { ui.notifications.warn("The Spatial Anomaly panel is GM-only."); return; }
  if (_el) return;
  _build();
  _render(true);
  const pos = _loadPos();
  _place(pos.x, pos.y);
  clampHudElement(_el);
  _pulse = setInterval(_render, 500);
  const on = name => _hooks.push([name, Hooks.on(name, doc => { if (!doc?.type || doc.type === ANOMALY_TYPE) _render(); })]);
  ["createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior", "canvasReady"].forEach(on);
  _hooks.push(["sta2eAnomalyHoldChanged", Hooks.on("sta2eAnomalyHoldChanged", () => _render())]);
}
