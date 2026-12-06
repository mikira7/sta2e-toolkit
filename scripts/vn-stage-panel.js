/**
 * sta2e-toolkit | vn-stage-panel.js
 *
 * The GM's control panel for the Visual Novel Stage: who stands where, in
 * which pose, and what the backdrop is. A floating LCARS panel built the way
 * scene-warp-panel.js is — a plain element, inline colours from
 * `getLcTokens()` at render time, dragged by its header, clamped by
 * hud-position.js, position kept in localStorage.
 *
 * Every control writes the scene flag `vnStage` and nothing else; the Scene
 * update reaches the other clients, and each re-derives the stage itself.
 * Overrides are keyed by token, so moving a figure the scene added from a
 * token is the same write as moving one the GM added by hand.
 */

import { getLcTokens } from "./lcars-theme.js";
import { clampHudPos, clampHudElement, onViewportResize } from "./hud-position.js";
import { isActiveGM } from "./gm-authority.js";
import { MODULE, MODE_FLAG, STAGE_FLAG, SLOTS, newEntryKey } from "./vn-stage-data.js";
import { describeCast, vnModeOf, vnStageOf, isVnScene } from "./vn-stage.js";

const PANEL_ID = "sta2e-vn-stage-panel";
const POS_KEY  = "sta2e-toolkit.vnStagePanelPos";
const NUDGE    = 0.05;

const _esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ── Writing the scene flag ───────────────────────────────────────────────────

/** Patch one cast member: an override for a token figure, the entry itself for a manual one. */
export async function patchStageEntry(scene, key, patch) {
  if (!scene || !game.user.isGM) return;
  const state = vnStageOf(scene);
  if (key.startsWith("t:")) {
    const id = key.slice(2);
    state.overrides[id] = { ...(state.overrides[id] ?? {}), ...patch };
  } else {
    const m = state.manual.find(e => e.key === key.slice(2));
    if (!m) return;
    Object.assign(m, patch);
  }
  await scene.setFlag(MODULE, STAGE_FLAG, state);
}

/** Put an actor (or a token's actor) on stage by hand. */
export async function addStageActor(scene, actorId, { x = null, pose = "" } = {}) {
  if (!scene || !actorId || !game.user.isGM) return;
  const state = vnStageOf(scene);
  state.manual.push({ key: newEntryKey(), actorId, x, pose, flip: false, hidden: false });
  await scene.setFlag(MODULE, STAGE_FLAG, state);
}

export async function removeStageEntry(scene, key) {
  if (!scene || !game.user.isGM) return;
  const state = vnStageOf(scene);
  if (key.startsWith("t:")) state.overrides[key.slice(2)] = { ...(state.overrides[key.slice(2)] ?? {}), hidden: true };
  else state.manual = state.manual.filter(e => e.key !== key.slice(2));
  await scene.setFlag(MODULE, STAGE_FLAG, state);
}

/** Empty the stage: manual entries go, token figures go back to automatic. */
export async function clearStage(scene) {
  if (!scene || !game.user.isGM) return;
  // v14's operator form; the "-=" prefix is deprecated.
  const Del = foundry.data.operators?.ForcedDeletion;
  await scene.update(Del
    ? { [`flags.${MODULE}.${STAGE_FLAG}`]: new Del() }
    : { [`flags.${MODULE}.-=${STAGE_FLAG}`]: null });
}

// ── Panel ────────────────────────────────────────────────────────────────────

class VnStagePanel {
  constructor() {
    this._el = null;
    this._body = null;
    this._visible = false;
    this._hookIds = [];
    this._queued = false;
    this._dismissed = new Set();   // scene ids the GM closed the panel on
  }

  toggle() { this._visible ? this.hide() : this.show(); }

  show() {
    if (!game.user?.isGM) { ui.notifications.warn("The Visual Novel Stage panel is GM-only."); return; }
    if (!this._el) this._build();
    this._el.style.display = "flex";
    this._visible = true;
    this._registerHooks();
    this.render();
    const pos = clampHudElement(this._el);
    if (pos) this._savePos(pos);
  }

  hide() {
    if (this._el) this._el.style.display = "none";
    this._visible = false;
    if (canvas?.scene) this._dismissed.add(canvas.scene.id);
    for (const [name, id] of this._hookIds) Hooks.off(name, id);
    this._hookIds = [];
  }

  /** Opened by itself when the active GM arrives on a marked scene, once per scene per session. */
  offer() {
    if (this._visible || !game.user.isGM || !isActiveGM()) return;
    const scene = canvas?.scene;
    if (!scene || !isVnScene(scene) || this._dismissed.has(scene.id)) return;
    this.show();
  }

  _queueRender() {
    if (this._queued || !this._visible) return;
    this._queued = true;
    requestAnimationFrame(() => { this._queued = false; if (this._visible) this.render(); });
  }

  _registerHooks() {
    if (this._hookIds.length) return;
    const r = () => this._queueRender();
    this._hookIds = ["updateScene", "canvasReady", "createToken", "deleteToken", "updateToken", "updateActor"]
      .map(name => [name, Hooks.on(name, r)]);
  }

  _build() {
    const LC = getLcTokens();
    const el = document.createElement("div");
    el.id = PANEL_ID;
    el.style.cssText = `
      position: fixed; z-index: 9998; display: flex; flex-direction: column; width: 300px;
      background: ${LC.bg}; border: 1px solid ${LC.border}; border-left: 4px solid ${LC.primary};
      border-radius: 2px; box-shadow: 0 4px 20px rgba(0,0,0,0.85);
      font-family: ${LC.font}; color: ${LC.text}; user-select: none; overflow: hidden;`;
    const pos = this._loadPos();
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;

    const header = document.createElement("div");
    header.style.cssText = `display:flex;align-items:center;justify-content:space-between;background:${LC.primary};padding:4px 8px;cursor:grab;`;
    header.innerHTML = `
      <span style="font-size:9px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;color:${LC.bg};">Visual Novel Stage</span>
      <button type="button" data-vn="close" title="Close" style="background:none;border:none;color:${LC.bg};font-size:13px;cursor:pointer;padding:0 2px;line-height:1;opacity:0.7;width:auto;">×</button>`;
    el.appendChild(header);

    const body = document.createElement("div");
    body.style.cssText = `display:flex;flex-direction:column;gap:4px;padding:6px 8px 8px;background:${LC.panel};max-height:72vh;overflow-y:auto;`;
    el.appendChild(body);
    this._body = body;

    document.body.appendChild(el);
    this._el = el;
    this._makeDraggable(header, el);
    onViewportResize(() => this._el, p => this._savePos(p));

    el.addEventListener("click", (ev) => this._onClick(ev));
    el.addEventListener("change", (ev) => this._onChange(ev));
    // Drop an actor (sidebar) or a token's actor to put them on stage.
    body.addEventListener("dragover", (ev) => ev.preventDefault());
    body.addEventListener("drop", (ev) => this._onDrop(ev));
  }

  render() {
    if (!this._body) return;
    const LC = getLcTokens();
    const scene = canvas?.scene;
    const key = (attrs, label, title, color = LC.textDim, extra = "") => `
      <button type="button" ${attrs} title="${_esc(title)}" style="flex:0 0 auto;width:auto;min-width:22px;height:22px;padding:0 6px;
        background:transparent;border:1px solid ${LC.border};border-radius:2px;color:${color};font-family:${LC.font};
        font-size:10px;line-height:20px;cursor:pointer;${extra}">${label}</button>`;
    const label = (t) => `<div style="font-size:8px;letter-spacing:0.16em;text-transform:uppercase;color:${LC.textDim};margin-top:4px;">${t}</div>`;

    if (!scene) { this._body.innerHTML = `<div style="color:${LC.textDim};font-size:10px;">No scene is being viewed.</div>`; return; }
    const mode = vnModeOf(scene);
    if (!mode.enabled) {
      this._body.innerHTML = `
        <div style="font-size:10px;color:${LC.textDim};">This scene is not a Visual Novel Stage.</div>
        ${key(`data-vn="enable"`, `<i class="fas fa-power-off"></i> Make it one`, "Turn the stage on for this scene (Scene Config has the rest of the settings)", LC.primary, "width:100%;height:28px;")}`;
      return;
    }

    const state = vnStageOf(scene);
    const cast = describeCast(scene);
    const rows = cast.map(e => {
      const fig = e.figure;
      const poses = fig.stage?.poses ?? [];
      const select = poses.length > 1
        ? `<select data-vn-pose="${e.key}" style="flex:1 1 auto;min-width:0;height:22px;font-size:10px;">
             ${poses.map(p => `<option value="${_esc(p.name || p.id)}" ${p.id === fig.pose?.id ? "selected" : ""}>${_esc(p.name || "Unnamed")}</option>`).join("")}
           </select>`
        : `<span style="flex:1 1 auto;min-width:0;font-size:9px;color:${LC.textDim};">${fig.fallback ? "No stage art — portrait" : _esc(fig.pose?.name || "")}</span>`;
      const near = (x) => Math.abs(e.x - x) < 0.01;
      return `
        <div data-vn-row="${e.key}" style="display:flex;flex-direction:column;gap:3px;padding:4px 6px;border-left:2px solid ${e.tokenId ? LC.secondary : LC.tertiary};background:rgba(255,255,255,0.03);">
          <div style="display:flex;align-items:center;gap:6px;">
            <img src="${_esc(fig.src)}" alt="" style="width:22px;height:22px;object-fit:cover;object-position:top;border:none;border-radius:2px;">
            <span style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:${LC.text};"
              title="${e.tokenId ? "From a token on the scene" : "Added by hand"}">${_esc(fig.name)}${e.hiddenToken ? ` <i class="fas fa-eye-slash" title="Token hidden — players don't see this figure"></i>` : ""}</span>
            ${key(`data-vn="flip" data-key="${e.key}"`, `<i class="fas fa-left-right"></i>`, "Mirror", e.flip ? LC.primary : LC.textDim)}
            ${key(`data-vn="remove" data-key="${e.key}"`, `<i class="fas fa-${e.tokenId ? "eye-slash" : "xmark"}"></i>`, e.tokenId ? "Take off stage (the token stays)" : "Remove from stage")}
          </div>
          <div style="display:flex;align-items:center;gap:3px;">
            ${key(`data-vn="nudge" data-d="-1" data-key="${e.key}"`, "◀", "Nudge left")}
            ${key(`data-vn="slot" data-x="${SLOTS.left}" data-key="${e.key}"`, "L", "Stand left", near(SLOTS.left) ? LC.primary : LC.textDim)}
            ${key(`data-vn="slot" data-x="${SLOTS.center}" data-key="${e.key}"`, "C", "Stand centre", near(SLOTS.center) ? LC.primary : LC.textDim)}
            ${key(`data-vn="slot" data-x="${SLOTS.right}" data-key="${e.key}"`, "R", "Stand right", near(SLOTS.right) ? LC.primary : LC.textDim)}
            ${key(`data-vn="nudge" data-d="1" data-key="${e.key}"`, "▶", "Nudge right")}
            ${select}
          </div>
        </div>`;
    }).join("");

    // Token figures the GM took off stage, so they can come back.
    const off = Object.entries(state.overrides)
      .filter(([id, o]) => o.hidden && scene.tokens.get(id))
      .map(([id]) => {
        const td = scene.tokens.get(id);
        return `<div style="display:flex;align-items:center;gap:6px;font-size:10px;color:${LC.textDim};">
          <span style="flex:1 1 auto;">${_esc(td.name)}</span>
          ${key(`data-vn="unhide" data-id="${id}"`, `<i class="fas fa-eye"></i> Back on`, "Put this token's figure back on stage")}
        </div>`;
      }).join("");

    const bgNow = state.background ? "Override" : (mode.background === "custom" && mode.customBackground ? "Scene image" : "Level backdrop");
    this._body.innerHTML = `
      ${label(`On stage · ${cast.length}`)}
      ${rows || `<div style="font-size:10px;color:${LC.textDim};">Nobody on stage. ${mode.followTokens ? "Place a character token, or drop" : "Drop"} an actor here.</div>`}
      <div style="font-size:9px;color:${LC.textDim};border:1px dashed ${LC.border};padding:5px;text-align:center;">Drop an actor here to add them</div>
      ${off ? `${label("Off stage")}${off}` : ""}
      ${label(`Backdrop · ${bgNow}`)}
      <div style="display:flex;gap:3px;flex-wrap:wrap;">
        ${key(`data-vn="bg-pick"`, `<i class="fas fa-image"></i> Image…`, "Show a different backdrop for now")}
        ${state.background ? key(`data-vn="bg-clear"`, `<i class="fas fa-rotate-left"></i> Back to scene`, "Drop the override") : ""}
      </div>
      ${label("Stage")}
      <div style="display:flex;gap:3px;flex-wrap:wrap;">
        ${key(`data-vn="follow"`, `<i class="fas fa-${mode.followTokens ? "toggle-on" : "toggle-off"}"></i> Follow tokens`, "Characters' tokens on this scene stand on stage by themselves", mode.followTokens ? LC.primary : LC.textDim)}
        ${key(`data-vn="map"`, `<i class="fas fa-map"></i> ${mode.showMap ? "Map shown" : "Map hidden"}`, "Show the map under the figures instead of a backdrop", mode.showMap ? LC.primary : LC.textDim)}
        ${key(`data-vn="clear"`, `<i class="fas fa-broom"></i> Reset`, "Remove hand-added figures and every position, pose and hide")}
        ${key(`data-vn="disable"`, `<i class="fas fa-power-off"></i> Off`, "Turn the stage off for this scene", LC.red ?? LC.textDim)}
      </div>`;
  }

  async _onClick(ev) {
    const btn = ev.target.closest("[data-vn]");
    if (!btn) return;
    const scene = canvas?.scene;
    const k = btn.dataset.key;
    const entry = k ? describeCast(scene).find(e => e.key === k) : null;
    const modePatch = (patch) => scene.setFlag(MODULE, MODE_FLAG, { ...vnModeOf(scene), ...patch });
    switch (btn.dataset.vn) {
      case "close":   this.hide(); break;
      case "enable":  await modePatch({ enabled: true }); break;
      case "disable": await modePatch({ enabled: false }); break;
      case "follow":  await modePatch({ followTokens: !vnModeOf(scene).followTokens }); break;
      case "map":     await modePatch({ showMap: !vnModeOf(scene).showMap }); break;
      case "clear": {
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: "Reset Stage" },
          content: "<p>Remove hand-added figures and every position, pose and hide on this scene?</p>",
        }).catch(() => false);
        if (ok) await clearStage(scene);
        break;
      }
      case "flip":   if (entry) await patchStageEntry(scene, k, { flip: !entry.flip }); break;
      case "remove": if (entry) await removeStageEntry(scene, k); break;
      case "slot":   if (entry) await patchStageEntry(scene, k, { x: Number(btn.dataset.x) }); break;
      case "nudge":
        if (entry) await patchStageEntry(scene, k, { x: Math.min(1, Math.max(0, Math.round((entry.x + NUDGE * Number(btn.dataset.d)) * 100) / 100)) });
        break;
      case "unhide": await patchStageEntry(scene, `t:${btn.dataset.id}`, { hidden: false }); break;
      case "bg-clear": {
        const state = vnStageOf(scene);
        state.background = "";
        await scene.setFlag(MODULE, STAGE_FLAG, state);
        break;
      }
      case "bg-pick": {
        const FP = foundry.applications.apps.FilePicker.implementation;
        new FP({
          type: "imagevideo",
          current: vnStageOf(scene).background || "",
          callback: async (path) => {
            const state = vnStageOf(scene);
            state.background = path;
            await scene.setFlag(MODULE, STAGE_FLAG, state);
          },
        }).render(true);
        break;
      }
    }
  }

  async _onChange(ev) {
    const sel = ev.target.closest("[data-vn-pose]");
    if (sel) await patchStageEntry(canvas?.scene, sel.dataset.vnPose, { pose: sel.value });
  }

  async _onDrop(ev) {
    ev.preventDefault();
    let data = null;
    try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
    if (!data?.uuid || !["Actor", "Token"].includes(data.type)) return;
    const doc = await fromUuid(data.uuid).catch(() => null);
    const actor = doc?.documentName === "Token" ? (doc.baseActor ?? game.actors.get(doc.actorId)) : doc;
    if (!actor?.id || actor.pack) { ui.notifications.warn("Drop an actor from the world's Actors directory."); return; }
    await addStageActor(canvas?.scene, actor.id);
  }

  _makeDraggable(handle, el) {
    let sx, sy, sl, st;
    const move = (e) => {
      const p = clampHudPos(el, sl + e.clientX - sx, st + e.clientY - sy);
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      handle.style.cursor = "grab";
      this._savePos({ x: parseInt(el.style.left), y: parseInt(el.style.top) });
    };
    handle.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      sx = e.clientX; sy = e.clientY;
      sl = parseInt(el.style.left) || 160; st = parseInt(el.style.top) || 180;
      handle.style.cursor = "grabbing";
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });
  }

  _savePos(p) { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /**/ } }
  _loadPos() {
    try { const p = JSON.parse(localStorage.getItem(POS_KEY)); if (p?.x != null) return p; } catch { /**/ }
    return { x: 180, y: 160 };
  }
}

let _panel = null;
export function vnStagePanel() { return (_panel ??= new VnStagePanel()); }
export function openVnStagePanel() { vnStagePanel().show(); }
export function toggleVnStagePanel() { vnStagePanel().toggle(); }

/** Wire the panel's self-offer: the active GM gets it on arriving at a marked scene. */
export function registerVnStagePanel() {
  Hooks.on("canvasReady", () => { vnStagePanel().offer(); });
  Hooks.on("updateScene", (scene, changes) => {
    if (scene.id !== canvas?.scene?.id) return;
    if (foundry.utils.hasProperty(changes, `flags.${MODULE}.${MODE_FLAG}.enabled`)) vnStagePanel().offer();
  });
}
