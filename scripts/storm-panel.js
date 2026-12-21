/**
 * sta2e-toolkit | storm-panel.js
 *
 * A small floating GM panel for Storm Vortex behaviors, popped out from the
 * behavior sheet (Pop Out Controls) or `game.sta2eToolkit.openStormPanel`, so
 * the Region config need not stay open mid-scene. It drives one storm at a
 * time, picked from every Storm Vortex on the viewed scene: Strike Lightning,
 * Collapse & Detonate, Restore, the preset, on/off, and quick sliders.
 *
 * It owns no state. Every control writes the behavior (one update per slider
 * release, not per pixel of drag), and the panel re-renders from the document
 * on `updateRegionBehavior`, so two GMs' panels and the sheet stay in step.
 * The collapse phase is derived from the wall clock, so a half-second pulse
 * keeps the status line current with no document update behind it.
 *
 * Dragged by its header, clamped by hud-position.js, position in localStorage —
 * the Warp Viewscreen panel's pattern.
 */

import { getLcTokens } from "./lcars-theme.js";
import { clampHudPos, clampHudElement } from "./hud-position.js";
import { STORM_FIELD_RANGES, stormPresetChoices, stormPresetDefaults, STORM_PRESET_FIELDS } from "./storm-presets.js";
import {
  STORM_TYPE, strikeStormLightning, collapseStorm, restoreStorm, stormCollapsePhase, stormBlastWords, STORM_DESTROY_CHOICES,
} from "./storm-vortex-behavior.js";
import { readStormConfig } from "./storm-vfx.js";

const PANEL_ID = "sta2e-storm-panel";
const POS_KEY = "sta2e-toolkit.stormPanelPos";
const PANEL_W = 270;

/** The quick sliders: [field, label, step]. Ranges come from STORM_FIELD_RANGES. */
const SLIDERS = [
  ["opacity", "Opacity", 5],
  ["spinSpeed", "Spin", 5],
  ["lightning", "Lightning / min", 1],
  ["plasma", "Plasma", 5],
  ["coreGlow", "Core Glow", 5],
  ["gravity", "Gravity Well", 5],
  ["collapseTime", "Collapse (s)", 0.5],
  ["collapsePause", "Pause (s)", 0.25],
  ["collapseDamage", "Shockwave Dmg", 1],
];

const PHASE_TEXT = {
  none: ["ACTIVE", "#7fe0a0"],
  collapse: ["COLLAPSING", "#ffb04a"],
  blast: ["DETONATION", "#ff6655"],
  done: ["COLLAPSED", "#999"],
};

function _esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Every Storm Vortex behavior on the viewed scene. */
function _storms() {
  const out = [];
  for (const region of canvas?.scene?.regions ?? []) {
    for (const b of region.behaviors ?? []) if (b.type === STORM_TYPE) out.push(b);
  }
  return out;
}

class StormPanel {
  constructor() {
    this._el = null;
    this._visible = false;
    this._uuid = null;
    this._hooks = [];
    this._pulse = null;
    this._lastPhase = null;
  }

  get behavior() {
    const all = _storms();
    return all.find(b => b.uuid === this._uuid) ?? all[0] ?? null;
  }

  show(uuid) {
    if (!game.user?.isGM) { ui.notifications.warn("The Storm panel is GM-only."); return; }
    if (uuid) this._uuid = uuid;
    if (!this._el) this._build();
    this._el.style.display = "flex";
    this._visible = true;
    this._registerHooks();
    this._pulse ??= setInterval(() => {
      const b = this.behavior;
      const phase = b ? stormCollapsePhase(b) : null;
      if (phase !== this._lastPhase) this.render();
    }, 500);
    this.render();
    const pos = clampHudElement(this._el);
    if (pos) this._savePos(pos.x, pos.y);
  }

  hide() {
    if (this._el) this._el.style.display = "none";
    this._visible = false;
    for (const [name, id] of this._hooks) Hooks.off(name, id);
    this._hooks = [];
    if (this._pulse) clearInterval(this._pulse);
    this._pulse = null;
  }

  // ── Build ──────────────────────────────────────────────────────────────────

  _build() {
    const LC = getLcTokens();
    const el = document.createElement("div");
    el.id = PANEL_ID;
    el.style.cssText = `
      position: fixed; z-index: 9998; display: flex; flex-direction: column; width: ${PANEL_W}px;
      background: ${LC.bg}; border: 1px solid ${LC.border}; border-left: 4px solid ${LC.primary};
      border-radius: 2px; box-shadow: 0 4px 20px rgba(0,0,0,0.85);
      font-family: ${LC.font}; color: ${LC.text}; user-select: none; overflow: hidden;`;
    const pos = this._loadPos();
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;

    const header = document.createElement("div");
    header.style.cssText = `display:flex;align-items:center;justify-content:space-between;
      background:${LC.primary};padding:4px 8px;cursor:grab;`;
    header.innerHTML = `<span style="font-size:9px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;color:${LC.bg};">
      <i class="fa-solid fa-hurricane"></i> Storm Control</span>`;
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.title = "Close";
    close.style.cssText = `background:none;border:none;color:${LC.bg};font-size:13px;cursor:pointer;padding:0 2px;line-height:1;opacity:0.7;width:auto;`;
    close.addEventListener("click", e => { e.stopPropagation(); this.hide(); });
    header.append(close);
    el.append(header);

    const body = document.createElement("div");
    body.dataset.role = "body";
    body.style.cssText = `display:flex;flex-direction:column;gap:5px;padding:6px 8px 8px;background:${LC.panel};
      max-height:76vh;overflow-y:auto;scrollbar-width:thin;`;
    el.append(body);
    this._body = body;

    body.addEventListener("click", e => this._onClick(e));
    body.addEventListener("change", e => this._onChange(e));
    body.addEventListener("input", e => {
      const t = e.target;
      if (t.type !== "range") return;
      const out = t.closest("[data-row]")?.querySelector("[data-out]");
      if (out) out.textContent = t.value;
    });

    this._drag(header, el);
    document.body.append(el);
    this._el = el;
  }

  render() {
    if (!this._visible || !this._body) return;
    const LC = getLcTokens();
    const all = _storms();
    const b = this.behavior;
    if (!b) {
      this._lastPhase = null;
      this._body.innerHTML = `<div style="font-size:11px;opacity:0.75;padding:6px 2px;">
        No Storm Vortex on this scene. Add one to a Region's behaviors.</div>`;
      return;
    }
    this._uuid = b.uuid;
    const s = b.system;
    const cfg = readStormConfig(b);
    const phase = stormCollapsePhase(b);
    this._lastPhase = phase;
    const [phaseText, phaseCol] = b.disabled ? ["OFF", "#888"] : PHASE_TEXT[phase];
    const busy = phase === "collapse" || phase === "blast";

    const field = `background:${LC.bg};color:${LC.text};border:1px solid ${LC.border};border-radius:2px;font-size:11px;height:22px;`;
    const key = (act, label, icon, col, disabled = false) => `<button type="button" data-act="${act}" ${disabled ? "disabled" : ""}
      style="flex:1;min-width:0;height:24px;padding:0 4px;font-size:10px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;
      background:${col};color:${LC.bg};border:none;border-radius:2px;cursor:pointer;${disabled ? "opacity:0.35;cursor:default;" : ""}
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><i class="fa-solid ${icon}"></i> ${label}</button>`;
    const caption = t => `<div style="font-size:9px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${LC.primary};margin-top:3px;">${t}</div>`;

    const opts = all.map(x => `<option value="${_esc(x.uuid)}" ${x.uuid === b.uuid ? "selected" : ""}>
      ${_esc(x.parent?.name ?? "Region")}${x.name ? ` — ${_esc(x.name)}` : ""}</option>`).join("");
    const presets = Object.entries(stormPresetChoices()).map(([id, label]) =>
      `<option value="${id}" ${id === s.preset ? "selected" : ""}>${_esc(label)}</option>`).join("");

    const sliders = SLIDERS.map(([k, label, step]) => {
      const [min, max] = STORM_FIELD_RANGES[k];
      const v = Number(s[k] ?? 0);
      return `<div data-row style="display:grid;grid-template-columns:92px 1fr 34px;align-items:center;gap:6px;font-size:10px;">
        <span style="opacity:0.8;">${label}</span>
        <input type="range" data-field="${k}" min="${min}" max="${max}" step="${step}" value="${v}" style="width:100%;accent-color:${LC.primary};">
        <span data-out style="text-align:right;font-variant-numeric:tabular-nums;">${v}</span></div>`;
    }).join("");

    const dmg = `the shockwave ${stormBlastWords(cfg).replace(/<\/?b>/g, "")} ships in the Region`;

    this._body.innerHTML = `
      ${all.length > 1 ? `<select data-act="pick" style="${field}">${opts}</select>` : `<div style="font-size:11px;font-weight:700;">${_esc(b.parent?.name ?? "Storm")}</div>`}
      <div style="display:flex;align-items:center;justify-content:space-between;font-size:10px;">
        <span style="font-weight:700;letter-spacing:0.1em;color:${phaseCol};">● ${phaseText}</span>
        <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
          <input type="checkbox" data-act="enabled" ${b.disabled ? "" : "checked"}> Shown</label>
      </div>
      <div style="display:flex;gap:4px;">
        ${key("strike", "Strike", "fa-bolt", LC.tertiary ?? LC.primary, phase === "done")}
        ${key("collapse", "Collapse", "fa-explosion", LC.red ?? "#cc4444", busy || phase === "done")}
        ${key("restore", "Restore", "fa-rotate-left", LC.secondary ?? LC.primary, !cfg.collapseAt)}
      </div>
      <div style="font-size:9.5px;opacity:0.7;line-height:1.3;">Detonation: ${dmg}.</div>
      ${caption("Look")}
      <select data-act="preset" style="${field}">${presets}</select>
      <div style="display:flex;gap:4px;">
        ${key("dir", s.spinDirection === "cw" ? "Clockwise" : "Counter-CW", "fa-arrows-rotate", LC.secondary ?? LC.primary)}
        ${key("sheet", "Full Settings", "fa-sliders", LC.secondary ?? LC.primary)}
      </div>
      ${caption("Quick Settings")}
      ${sliders}
      <label style="display:flex;align-items:center;gap:6px;font-size:10px;cursor:pointer;">
        <input type="checkbox" data-act="piercing" ${s.collapsePiercing ? "checked" : ""}> Shockwave pierces Resistance</label>
      <div style="display:grid;grid-template-columns:92px 1fr;align-items:center;gap:6px;font-size:10px;">
        <span style="opacity:0.8;">Destroys</span>
        <select data-act="destroy" style="${field}">${Object.entries(STORM_DESTROY_CHOICES).map(([k, v]) =>
          `<option value="${k}" ${k === (s.collapseDestroy ?? "normal") ? "selected" : ""}>${_esc(v.split(" — ")[0])}</option>`).join("")}</select>
      </div>
      <label style="display:flex;align-items:center;gap:6px;font-size:10px;cursor:pointer;">
        <input type="checkbox" data-act="bypass" ${s.collapseBypassShields ? "checked" : ""}> Shockwave bypasses shields</label>
      <label style="display:flex;align-items:center;gap:6px;font-size:10px;cursor:pointer;">
        <input type="checkbox" data-act="highyield" ${s.collapseHighYield ? "checked" : ""}> Shockwave is High Yield</label>`;
  }

  // ── Controls ───────────────────────────────────────────────────────────────

  async _onClick(e) {
    const btn = e.target.closest("button[data-act]");
    if (!btn || btn.disabled) return;
    const b = this.behavior;
    if (!b) return;
    switch (btn.dataset.act) {
      case "strike": return strikeStormLightning(b);
      case "collapse": return collapseStorm(b);
      case "restore": return restoreStorm(b);
      case "dir": return b.update({ "system.spinDirection": b.system.spinDirection === "cw" ? "ccw" : "cw" });
      case "sheet": return b.sheet?.render(true);
    }
  }

  async _onChange(e) {
    const t = e.target;
    const b = this.behavior;
    if (!b) return;
    if (t.dataset.act === "pick") { this._uuid = t.value; this.render(); return; }
    if (t.dataset.act === "enabled") return b.update({ disabled: !t.checked });
    if (t.dataset.act === "piercing") return b.update({ "system.collapsePiercing": t.checked });
    if (t.dataset.act === "destroy") return b.update({ "system.collapseDestroy": t.value });
    if (t.dataset.act === "bypass") return b.update({ "system.collapseBypassShields": t.checked });
    if (t.dataset.act === "highyield") return b.update({ "system.collapseHighYield": t.checked });
    if (t.dataset.act === "preset") {
      // A preset writes its whole look in one update, as the sheet's select does.
      const d = stormPresetDefaults(t.value);
      const upd = { "system.preset": t.value };
      for (const k of STORM_PRESET_FIELDS) upd[`system.${k}`] = d[k];
      return b.update(upd);
    }
    if (t.dataset.field) {
      const v = Number(t.value);
      if (Number.isFinite(v)) return b.update({ [`system.${t.dataset.field}`]: v });
    }
  }

  _registerHooks() {
    if (this._hooks.length) return;
    const rerender = doc => {
      if (doc?.type && doc.type !== STORM_TYPE) return;
      // Leave a slider alone while it is being dragged.
      if (this._el?.contains(document.activeElement) && document.activeElement.type === "range"
        && document.activeElement.matches(":active")) return;
      this.render();
    };
    this._hooks = [
      ["updateRegionBehavior", Hooks.on("updateRegionBehavior", rerender)],
      ["createRegionBehavior", Hooks.on("createRegionBehavior", rerender)],
      ["deleteRegionBehavior", Hooks.on("deleteRegionBehavior", rerender)],
      ["canvasReady", Hooks.on("canvasReady", () => { this._uuid = null; this.render(); })],
    ];
  }

  // ── Drag + position ────────────────────────────────────────────────────────

  _drag(handle, el) {
    let sx, sy, sl, st;
    const move = e => {
      const p = clampHudPos(el, sl + e.clientX - sx, st + e.clientY - sy);
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      handle.style.cursor = "grab";
      this._savePos(parseInt(el.style.left), parseInt(el.style.top));
    };
    handle.addEventListener("mousedown", e => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      sx = e.clientX; sy = e.clientY;
      sl = parseInt(el.style.left) || 140; st = parseInt(el.style.top) || 160;
      handle.style.cursor = "grabbing";
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });
  }

  _savePos(x, y) { try { localStorage.setItem(POS_KEY, JSON.stringify({ x, y })); } catch { /**/ } }
  _loadPos() {
    try {
      const p = JSON.parse(localStorage.getItem(POS_KEY));
      if (p?.x != null) return p;
    } catch { /**/ }
    return { x: 140, y: 160 };
  }
}

let _panel = null;

/** Open the panel, on a behavior (or its UUID) if one is given. GM only. */
export async function openStormPanel(behaviorOrUuid) {
  _panel ??= new StormPanel();
  const uuid = typeof behaviorOrUuid === "string" ? behaviorOrUuid : behaviorOrUuid?.uuid;
  _panel.show(uuid);
  return _panel;
}
