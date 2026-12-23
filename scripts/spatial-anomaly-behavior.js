/**
 * sta2e-toolkit | spatial-anomaly-behavior.js
 *
 * The `sta2e-toolkit.spatialAnomaly` RegionBehaviorType: a wormhole, a rift or a
 * spatial distortion drawn inside a Region, which can open and close. What
 * happens to a ship that flies into the eye (At the Eye) is anomaly-transit.js.
 * For other rules, stack a Terrain Hazard or Sensor Shroud on the same Region,
 * or use Region Logic's Spatial Anomaly node.
 *
 * **Open or closed is one flag** (`aperture`, see anomaly-aperture.js), written
 * by a GM and replicated by the document update, so there is no socket.
 * Opening for approaching ships is worked out by the active GM alone, off token
 * moves, and written the same way.
 *
 * Registering the type needs the manifest entry
 * `documentTypes.RegionBehavior.spatialAnomaly` and a WORLD RELAUNCH.
 */

import { pickStormCentre } from "./storm-vortex-behavior.js";
import {
  attachAnomaly, detachAnomaly, rebuildAnomaly, refreshAnomaly, sweepAnomalies,
  readAnomalyConfig, anomalyState, anomalyGeometry, noteAnomalyEntry,
} from "./anomaly-vfx.js";
import { isOpenPhase } from "./anomaly-aperture.js";
import { isActiveGM } from "./gm-authority.js";
import { isShipActor } from "./scene-warp.js";
import { towBox } from "./tractor-tow.js";
import {
  ANOMALY_FORMS, ANOMALY_PRESETS, ANOMALY_FIELD_RANGES, ANOMALY_SPIN_DIRECTIONS, ANOMALY_PRESET_FIELDS,
  DEFAULT_ANOMALY_PRESET, anomalyPresetChoices, anomalyPresetDefaults, tiltAfterPreset,
} from "./anomaly-presets.js";

const MODULE = "sta2e-toolkit";
export const ANOMALY_TYPE = `${MODULE}.spatialAnomaly`;
const TYPE_LABEL_KEY = `TYPES.RegionBehavior.${ANOMALY_TYPE}`;
const TYPE_HINT_KEY = `TYPES.HINTS.RegionBehavior.${ANOMALY_TYPE}`;

const D = ANOMALY_PRESETS[DEFAULT_ANOMALY_PRESET].defaults;
const R = ANOMALY_FIELD_RANGES;

export class SpatialAnomalyBehaviorType extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["BEHAVIOR.TYPES.base"];

  static defineSchema() {
    const f = foundry.data.fields;
    const num = (key, label, hint, step, initial = D[key]) => new f.NumberField({
      required: true, nullable: false, initial, min: R[key][0], max: R[key][1], step, label, hint,
    });
    const color = (key, label, hint = "") => new f.ColorField({ required: true, nullable: false, initial: D[key], label, hint });
    const bool = (label, hint, initial) => new f.BooleanField({ required: true, initial, label, hint });
    const sound = (label, hint) => new f.FilePathField({ required: false, categories: ["AUDIO"], label, hint });
    return {
      preset: new f.StringField({
        required: true, blank: false, initial: DEFAULT_ANOMALY_PRESET, choices: anomalyPresetChoices(),
        label: "Preset", hint: "A starting look. Choosing one fills in every look setting below; tune from there.",
      }),

      startsOpen: bool("Starts Open",
        "Whether it is open until someone first opens or closes it. Ignored with Opens for Ships, which starts closed.", true),
      openTime: num("openTime", "Opening Time (s)", "How long the mouth takes to bloom open.", 0.25, 3),
      closeTime: num("closeTime", "Closing Time (s)", "", 0.25, 2),
      stayOpen: num("stayOpen", "Stay Open (s)",
        "Closes by itself this long after opening; 0 stays open until closed. With Opens for Ships, "
        + "counted from when the last ship has left.", 1, 0),
      approach: bool("Opens for Ships",
        "Closed until a ship comes near, as the Bajoran wormhole is. Hidden and cloaked ships do not open it. "
        + "Needs a GM connected.", false),
      approachRange: num("approachRange", "Approach Range (squares)",
        "With Opens for Ships: how near a ship must come, measured from the mouth's edge.", 0.5, 4),
      closedTrace: num("closedTrace", "Closed Trace (%)",
        "A small, faint shimmer left while it is closed. 0 for nothing at all.", 5, 0),
      transitFlash: bool("Transit Flash", "Flares as a ship or figure passes through the open mouth.", true),

      transit: new f.StringField({
        required: true, blank: false, initial: "none", label: "At the Eye",
        choices: { none: "Nothing happens", teleport: "Goes to a Destination", hold: "Held until brought out" },
        hint: "What becomes of a token that flies into the middle while it is open. Held tokens keep their damage and "
          + "conditions; bring them out of any anomaly from the spawn window or the Spatial Anomalies panel. Needs a GM connected.",
      }),
      transitWho: new f.StringField({
        required: true, blank: false, initial: "ships", label: "Who Goes Through",
        choices: { ships: "Ships only", all: "Any token" },
      }),
      destinations: new f.SetField(
        new f.DocumentUUIDField({ type: "Region", nullable: false, relative: true, relativize: true }),
        { label: "Destinations", hint: "With Goes to a Destination: the Regions it may come out of, on this scene or another. With "
          + "several, one is picked at random. A Region with a Spatial Anomaly opens and lets the token fly out." }),

      openSound: sound("Opening Sound", "Optional."),
      closeSound: sound("Closing Sound", "Optional."),
      soundVolume: num("soundVolume", "Sound Volume (%)", "", 5, 80),

      form: new f.StringField({
        required: true, blank: false, initial: D.form, choices: { ...ANOMALY_FORMS }, label: "Form",
      }),
      rimColor: color("rimColor", "Rim Colour", "The outer cloud of a wormhole, the glowing edge of a rift."),
      bodyColor: color("bodyColor", "Inner Colour", "Down the throat of a wormhole, or the space inside a rift."),
      coreColor: color("coreColor", "Core Colour", "The light in the middle and the opening flash; the brightest part burns white."),
      arcColor: color("arcColor", "Arc Colour"),
      opacity: num("opacity", "Opacity (%)", "", 5),
      glow: num("glow", "Glow (%)", "", 5),

      size: num("size", "Size (%)", "100 is the largest that fits the Region. The Region's outline always clips it.", 5),
      aspect: num("aspect", "Width (%)", "As a share of its length. 100 is round; lower for an oval wormhole or a narrow rift.", 1),
      angle: num("angle", "Angle (°)", "Turns the long axis clockwise. 0 lies left to right, 90 top to bottom.", 1),
      tilt: num("tilt", "Tilt (°)",
        "Leans it so it is seen at an angle, in three dimensions. 0 faces straight up at you; 75 is nearly side on. "
        + "Choosing a preset leaves a tilt you have set alone.", 1, 0),
      tiltToward: num("tiltToward", "Faces Toward (°)",
        "With a tilt: the way its mouth leans. 0 is up the map, 90 right, 180 down, 270 left. The throat trails off the other way.", 1, 0),
      depth: num("depth", "Depth (%)", "With a tilt: how deep a wormhole's throat or a rift runs. 0 is a flat disc.", 5, 70),
      thickness: num("thickness", "Cloud Thickness (%)",
        "With a tilt: how thick a wormhole's cloud is. From the side it hides the throat and the core glows through it. "
        + "0 leaves only a thin skin. Wormholes only.", 5, 70),
      centerX: new f.NumberField({
        required: false, nullable: true, initial: null, label: "Centre X (px)",
        hint: "Blank: the middle of the Region. Use Set Centre to click it.",
      }),
      centerY: new f.NumberField({ required: false, nullable: true, initial: null, label: "Centre Y (px)" }),
      edgeSoftness: num("edgeSoftness", "Edge Softness (squares)", "How gently it fades out at the Region's edge.", 0.25),

      detail: num("detail", "Detail", "How many cloud features span it. Higher is finer.", 0.5),
      spinSpeed: num("spinSpeed", "Spin Speed (%)", "", 5),
      spinDirection: new f.StringField({
        required: true, blank: false, initial: D.spinDirection, choices: { ...ANOMALY_SPIN_DIRECTIONS },
        label: "Spin Direction", hint: "For a rift, which way its energy streams.",
      }),
      twist: num("twist", "Spiral Twist (%)", "How tightly the arms wind. No effect on a rift.", 5),
      twister: num("twister", "Twister (%)",
        "Wormholes only: how far its cloud is drawn out into rings and wound into a corkscrew at the middle. It hides the "
        + "eye as the mouth opens, then draws back from it. Spiral Twist has no effect on this part.", 5),
      eye: num("eye", "Eye (%)", "With a Twister: how big the glowing eye at its middle is. 0 leaves the corkscrew closed.", 5),
      jet: num("jet", "Opening Jet (%)", "Wormholes only: as the mouth opens, a plume of cloud shoots out of the middle and is "
        + "drawn back in. How solid it is; 0 is none.", 5),
      instability: num("instability", "Instability (%)", "How close it is to losing its shape: it lurches and flickers, and a wormhole "
        + "also warps, clenches its eye and spits jets of cloud (as solid as Opening Jet). Every player sees the same.", 5),
      inflow: num("inflow", "Inflow (%)", "How fast it streams inward, or along a rift.", 5),
      turbulence: num("turbulence", "Turbulence (%)", "How torn and churning it is.", 5),
      raggedness: num("raggedness", "Raggedness (%)", "How uneven its edge is, and how far a rift cracks space round it.", 5),
      throat: num("throat", "Throat Darkness (%)", "How dark it gets toward the middle.", 5),
      stars: num("stars", "Stars Within (%)", "A rift: stars of the space on the other side. A black hole: the stars behind it, their light bent round it.", 5),

      coreGlow: num("coreGlow", "Core Glow (%)", "The light at the bottom of the throat, along the middle of a rift, or at the inner edge of a black hole's disc.", 5),
      coreSize: num("coreSize", "Core Size (%)", "For a black hole, the size of its shadow.", 1),
      flare: num("flare", "Core Flare (%)", "Lens-flare streaks across the core. No effect on a rift.", 5),
      pulse: num("pulse", "Pulse (%)", "How fast it throbs. 0 holds it steady.", 5),
      ripples: num("ripples", "Space Ripples (%)", "Rings of distortion spreading out. No effect on a rift.", 5),
      arcs: num("arcs", "Energy Arcs (%)", "How often lightning crackles from it. Every player sees the same arcs.", 5),

      aboveTokens: bool("Draw Above Tokens", "Off: ships fly over the mouth. On: it covers them.", false),
    };
  }

  /** A behavior saved before a look field existed takes its own preset's value, not the default preset's. */
  static migrateData(source) {
    if (source?.preset) {
      const d = anomalyPresetDefaults(source.preset);
      for (const key of ["twister", "eye", "jet", "instability"]) source[key] ??= d[key];
    }
    return super.migrateData?.(source) ?? source;
  }

  static events = {
    [CONST.REGION_EVENTS.BEHAVIOR_VIEWED]: function () { attachAnomaly(this); },
    [CONST.REGION_EVENTS.BEHAVIOR_UNVIEWED]: function () { detachAnomaly(this.behavior?.uuid); },
    [CONST.REGION_EVENTS.REGION_BOUNDARY]: function () { rebuildAnomaly(this.behavior?.uuid); },
    [CONST.REGION_EVENTS.TOKEN_ENTER]: function (event) { noteAnomalyEntry(this.behavior?.uuid, event.data?.token); },
  };
}

// ── Open and close ──────────────────────────────────────────────────────────

async function _resolve(behaviorOrUuid) {
  const b = typeof behaviorOrUuid === "string" ? await fromUuid(behaviorOrUuid).catch(() => null) : behaviorOrUuid;
  if (b?.type !== ANOMALY_TYPE) { ui.notifications.warn("That is not a Spatial Anomaly behavior."); return null; }
  return b;
}

/** Is it open (or opening) now? Counts one that has closed by itself as closed. */
export function isAnomalyOpen(behavior) {
  return behavior?.type === ANOMALY_TYPE && isOpenPhase(anomalyState(behavior).phase);
}

/**
 * Open or close an anomaly, for everyone. GM only. Opening one already open
 * starts its Stay Open time again without replaying the bloom.
 * @param {RegionBehavior|string} behaviorOrUuid
 * @param {boolean|"toggle"} open
 * @returns {Promise<boolean>} Whether anything changed.
 */
export async function setAnomalyOpen(behaviorOrUuid, open = "toggle") {
  if (!game.user.isGM) { ui.notifications.warn("Only a GM can open or close an anomaly."); return false; }
  const behavior = await _resolve(behaviorOrUuid);
  if (!behavior) return false;
  const now = Date.now();
  const cfg = readAnomalyConfig(behavior);
  const st = anomalyState(behavior, now);
  const isOpen = isOpenPhase(st.phase);
  const want = open === "toggle" ? !isOpen : open === true;
  // Opened by ships, it closes when they have gone, which the active GM writes.
  const stay = cfg.approach ? 0 : cfg.stayOpen;
  if (want === isOpen) {
    if (!want || st.phase !== "open" || !(stay > 0)) return false;
    await behavior.setFlag(MODULE, "aperture", { open: true, at: now - cfg.aperture.openTime * 1000, from: 1, eye: st.eye, jet: st.jet, stay });
    return true;
  }
  await behavior.setFlag(MODULE, "aperture", {
    open: want, at: now, from: Math.max(0, Math.min(1, st.open)), eye: st.eye, jet: st.jet, stay: want ? stay : 0,
  });
  return true;
}

/** Every Spatial Anomaly behavior on a scene. */
export function sceneAnomalies(scene = canvas?.scene) {
  const out = [];
  for (const region of scene?.regions ?? []) {
    for (const b of region.behaviors ?? []) if (b.type === ANOMALY_TYPE) out.push(b);
  }
  return out;
}

// ── Opens for ships (active GM only) ────────────────────────────────────────

/** Whether a ship was near each anomaly at the last look, and the closes waiting. */
const _near = new Map();
const _closing = new Map();

function _shipNear(behavior, cfg) {
  const region = behavior.parent, scene = region?.parent;
  const geo = region && anomalyGeometry(region, cfg);
  if (!geo) return false;
  const grid = scene.grid?.size || 100;
  return scene.tokens.some(t => {
    if (t.hidden || !isShipActor(t.actor)) return false;
    // Where it is going, not where it is drawn: the mouth opens ahead of it.
    const b = towBox(t, { gridSize: grid });
    const dist = Math.hypot(b.x + b.w / 2 - geo.cx, b.y + b.h / 2 - geo.cy);
    return dist - geo.half - Math.max(b.w, b.h) / 2 <= cfg.approachRange * grid;
  });
}

function _cancelClose(uuid) {
  clearTimeout(_closing.get(uuid));
  _closing.delete(uuid);
}

/**
 * Acts on ships arriving and leaving, not on their being there, so a GM who
 * closes the mouth by hand is not overruled by the next small move beside it.
 */
function _checkApproach(behavior) {
  const cfg = readAnomalyConfig(behavior), uuid = behavior.uuid;
  if (behavior.disabled || !cfg.approach) { _near.delete(uuid); _cancelClose(uuid); return; }
  const near = _shipNear(behavior, cfg);
  const was = _near.get(uuid) ?? isAnomalyOpen(behavior);
  _near.set(uuid, near);
  if (near) {
    _cancelClose(uuid);
    if (!was) setAnomalyOpen(behavior, true).catch(err => console.error("STA2e Toolkit | Spatial Anomaly", err));
  } else if (was && !_closing.has(uuid)) {
    _closing.set(uuid, setTimeout(() => {
      _closing.delete(uuid);
      const b = fromUuidSync(uuid);
      if (!b || !isActiveGM()) return;
      const c = readAnomalyConfig(b);
      if (c.approach && !_shipNear(b, c)) {
        setAnomalyOpen(b, false).catch(err => console.error("STA2e Toolkit | Spatial Anomaly", err));
      }
    }, cfg.stayOpen * 1000));
  }
}

function _onTokenChange(tokenDoc) {
  if (!isActiveGM()) return;
  for (const b of sceneAnomalies(tokenDoc?.parent)) if (b.system.approach) _checkApproach(b);
}

function _onTokenUpdate(tokenDoc, changes) {
  if (["x", "y", "hidden", "width", "height"].some(k => k in changes)) _onTokenChange(tokenDoc);
}

// ── Hooks ───────────────────────────────────────────────────────────────────

function _onBehaviorUpdate(behavior, changes) {
  if (behavior?.type !== ANOMALY_TYPE) return;
  if (behavior.parent?.parent?.id === canvas?.scene?.id) refreshAnomaly(behavior);
  if (isActiveGM() && (changes?.system || "disabled" in (changes ?? {}))) _checkApproach(behavior);
}

function _onBehaviorDelete(behavior) {
  if (behavior?.type !== ANOMALY_TYPE) return;
  detachAnomaly(behavior.uuid);
  _near.delete(behavior.uuid);
  _cancelClose(behavior.uuid);
}

// ── Sheet ───────────────────────────────────────────────────────────────────

function _setSheetValue(root, name, value) {
  const el = root.querySelector(`[name="${name}"]`);
  if (!el) return;
  try { el.value = value ?? ""; } catch { /**/ }
  for (const inner of el.querySelectorAll?.("input") ?? []) inner.value = value ?? "";
}

function _wirePresetSelect(root) {
  const sel = root.querySelector('select[name="system.preset"]');
  if (!sel || sel.dataset.sta2eAnomaly) return;
  sel.dataset.sta2eAnomaly = "1";
  let was = sel.value;
  sel.addEventListener("change", () => {
    const tilt = root.querySelector('[name="system.tilt"]')?.value;
    if (tilt != null) _setSheetValue(root, "system.tilt", tiltAfterPreset(tilt, was, sel.value));
    was = sel.value;
    const d = anomalyPresetDefaults(sel.value);
    for (const key of ANOMALY_PRESET_FIELDS) _setSheetValue(root, `system.${key}`, d[key]);
  });
}

/** A row of keys after (or before) a field's own row. `keys`: [act, icon, label]. */
function _keyRow(cls, label, keys, hint = "") {
  const row = document.createElement("div");
  row.className = `form-group ${cls}`;
  row.innerHTML = `
    <label>${label} <span style="opacity:0.6;font-size:0.85em;">(STA Toolkit)</span></label>
    <div class="form-fields">${keys.map(([act, icon, text]) =>
      `<button type="button" data-act="${act}"><i class="fa-solid ${icon}"></i> ${text}</button>`).join("")}</div>
    ${hint ? `<p class="hint">${hint}</p>` : ""}`;
  return row;
}
const _on = (row, act, fn) => row.querySelector(`[data-act="${act}"]`).addEventListener("click", fn);

function _injectControls(app, root, doc) {
  if (root.querySelector(".sta2e-anomaly-controls") || !game.user.isGM) return;
  const group = root.querySelector('select[name="system.preset"]')?.closest(".form-group");
  if (!group || !doc.id) return;
  const row = _keyRow("sta2e-anomaly-controls", "Controls", [
    ["open", "fa-circle-dot", "Open"], ["close", "fa-circle", "Close"],
    ["pop", "fa-up-right-from-square", "Pop Out"],
  ], "Uses the saved settings: save first if you changed any. Pop Out gives every anomaly on the scene an Open / Close key.");
  group.before(row);
  _on(row, "open", () => setAnomalyOpen(doc, true));
  _on(row, "close", () => setAnomalyOpen(doc, false));
  _on(row, "pop", async () => (await import("./anomaly-panel.js")).openAnomalyPanel());
}

/** A list of every other anomaly in the world, which fills in Destinations. */
function _injectDestinationPicker(root, doc) {
  const input = root.querySelector('[name="system.destinations"]');
  const group = input?.closest(".form-group");
  if (!group || root.querySelector(".sta2e-anomaly-dest")) return;
  const row = document.createElement("div");
  row.className = "form-group sta2e-anomaly-dest";
  row.innerHTML = `<label>Add an Anomaly <span style="opacity:0.6;font-size:0.85em;">(STA Toolkit)</span></label>
    <div class="form-fields"><select><option value="">Choose one…</option></select></div>`;
  const sel = row.querySelector("select");
  for (const scene of game.scenes ?? []) {
    for (const b of sceneAnomalies(scene)) {
      if (b.uuid !== doc.uuid) sel.append(new Option(`${b.name || b.parent.name} — ${scene.name}`, b.parent.uuid));
    }
  }
  if (sel.options.length === 1) sel.options[0].textContent = "No other anomaly in this world yet";
  sel.addEventListener("change", () => {
    if (!sel.value) return;
    const have = Array.isArray(input.value) ? input.value : [...(input.value ?? [])];
    input.value = [...new Set([...have, sel.value])];
    const act = root.querySelector('select[name="system.transit"]');
    if (act?.value === "none") act.value = "teleport";
    sel.value = "";
  });
  group.after(row);
}

function _injectCentrePicker(app, root) {
  if (root.querySelector(".sta2e-anomaly-centre")) return;
  const group = root.querySelector('[name="system.centerY"]')?.closest(".form-group");
  if (!group) return;
  const row = _keyRow("sta2e-anomaly-centre", "Centre", [
    ["pick", "fa-crosshairs", "Set Centre"], ["clear", "fa-arrows-to-dot", "Use Region Centre"],
  ]);
  group.after(row);
  const set = (x, y) => {
    _setSheetValue(root, "system.centerX", x);
    _setSheetValue(root, "system.centerY", y);
  };
  _on(row, "pick", async () => {
    try { await app.minimize?.(); } catch { /**/ }
    let p = null;
    try { p = await pickStormCentre("ANOMALY CENTRE", "Click where its middle should sit"); }
    finally { try { await app.maximize?.(); } catch { /**/ } }
    if (!p) return;
    set(p.x, p.y);
    ui.notifications.info("Centre set — save the behavior to apply it.");
  });
  _on(row, "clear", () => set("", ""));
}

function _onRenderConfig(app, html) {
  const doc = app?.document ?? app?.object ?? null;
  if (doc?.type !== ANOMALY_TYPE) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  _wirePresetSelect(root);
  _injectControls(app, root, doc);
  _injectCentrePicker(app, root);
  _injectDestinationPicker(root, doc);
}

/** Redraw every anomaly on the viewed scene — the quality setting changed. */
export function resyncAnomalies() {
  sweepAnomalies();
  if (!canvas?.ready) return;
  for (const b of sceneAnomalies()) if (!b.disabled) attachAnomaly(b.system);
}

// ── Registration ────────────────────────────────────────────────────────────

export function registerSpatialAnomalyBehavior() {
  CONFIG.RegionBehavior.dataModels[ANOMALY_TYPE] = SpatialAnomalyBehaviorType;
  CONFIG.RegionBehavior.typeLabels[ANOMALY_TYPE] = TYPE_LABEL_KEY;
  CONFIG.RegionBehavior.typeHints[ANOMALY_TYPE] = TYPE_HINT_KEY;
  CONFIG.RegionBehavior.typeIcons[ANOMALY_TYPE] = "fa-solid fa-bullseye";

  try {
    const types = getDocumentClass("RegionBehavior")?.TYPES ?? [];
    if (!types.includes(ANOMALY_TYPE)) {
      console.warn(
        `STA2e Toolkit | "${ANOMALY_TYPE}" is not in game.model.RegionBehavior — the Spatial Anomaly `
        + "behavior will not appear in the Add Behavior list until the world is relaunched "
        + "(a browser reload does not re-read module.json).",
      );
    }
  } catch { /* diagnostic only */ }

  Hooks.on("renderRegionBehaviorConfig", _onRenderConfig);
  Hooks.on("updateRegionBehavior", _onBehaviorUpdate);
  Hooks.on("deleteRegionBehavior", _onBehaviorDelete);
  Hooks.on("updateToken", _onTokenUpdate);
  Hooks.on("createToken", _onTokenChange);
  Hooks.on("deleteToken", _onTokenChange);
  Hooks.on("canvasReady", () => { sweepAnomalies(); });
  Hooks.on("canvasTearDown", () => { sweepAnomalies(); });
}
