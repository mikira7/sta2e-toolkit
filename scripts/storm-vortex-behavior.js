/**
 * sta2e-toolkit | storm-vortex-behavior.js
 *
 * The `sta2e-toolkit.stormVortex` RegionBehaviorType: a rotating storm drawn
 * inside a Region — a hurricane seen from above, a plasma storm, an ion storm,
 * a dust devil, a firestorm — with spiral arms, an eye, emissive plasma veins
 * and lightning. It is the LOOK only: for rules, stack a Terrain Hazard,
 * Difficult Terrain or Sensor Shroud behavior on the same Region.
 *
 * Like the Water Surface, the sheet is core's generated one. Three controls are
 * injected: the Preset select writes a preset's defaults into the native inputs
 * (saved by ordinary submission); Set Storm Centre takes one canvas click (and
 * Use Region Centre clears it); Strike Lightning Now stamps a flag every client
 * turns into the same strike.
 *
 * Registering the type needs the manifest entry
 * `documentTypes.RegionBehavior.stormVortex` and a WORLD RELAUNCH.
 */

import {
  awaitCanvasClick, cursorPoint, showOverlay, setCrosshairCursor, crosshair, stroked,
} from "./spawn-picker.js";
import {
  attachStorm, detachStorm, rebuildStorm, refreshStorm, sweepStorms,
  readStormConfig, stormGeometry, shockReach,
} from "./storm-vfx.js";
import { collapseState, shockArrivalS, detonationS, DEFAULT_PAUSE_S } from "./storm-collapse.js";
import { regionContainsPoint } from "./spawn-regions.js";
import { isActiveGM } from "./gm-authority.js";
import { isShipActor } from "./scene-warp.js";
import {
  STORM_PRESETS, STORM_FIELD_RANGES, STORM_SPIN_DIRECTIONS, STORM_PRESET_FIELDS,
  DEFAULT_STORM_PRESET, stormPresetChoices, stormPresetDefaults,
} from "./storm-presets.js";

export const STORM_TYPE = "sta2e-toolkit.stormVortex";
const TYPE_LABEL_KEY = `TYPES.RegionBehavior.${STORM_TYPE}`;
const TYPE_HINT_KEY = `TYPES.HINTS.RegionBehavior.${STORM_TYPE}`;

const D = STORM_PRESETS[DEFAULT_STORM_PRESET].defaults;
const R = STORM_FIELD_RANGES;

export class StormVortexBehaviorType extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["BEHAVIOR.TYPES.base"];

  /** No `_createEventsField()`: the storm never reacts to token events itself. */
  static defineSchema() {
    const f = foundry.data.fields;
    const num = (key, label, hint, step, initial = D[key]) => new f.NumberField({
      required: true, nullable: false, initial, min: R[key][0], max: R[key][1], step, label, hint,
    });
    const color = (key, label, hint) => new f.ColorField({ required: true, nullable: false, initial: D[key], label, hint });
    return {
      preset: new f.StringField({
        required: true, blank: false, initial: DEFAULT_STORM_PRESET, choices: stormPresetChoices(),
        label: "Preset",
        hint: "A starting look. Choosing one fills in every setting below; tune from there.",
      }),

      cloudColor: color("cloudColor", "Cloud Colour", "The lit tops of the clouds."),
      shadowColor: color("shadowColor", "Shadow Colour", "The thin edges and the gaps between the bands."),
      eyeColor: color("eyeColor", "Eyewall Colour", "The ring of cloud round the eye."),
      opacity: num("opacity", "Opacity (%)", "", 5),
      coverage: num("coverage", "Cloud Cover (%)", "How much of the storm is cloud rather than gaps.", 5),
      cloudScale: num("cloudScale", "Cloud Size (squares)", "How big the cloud detail is, in grid squares.", 0.25),

      stormSize: num("stormSize", "Storm Size (%)",
        "100 fits the storm's disc to the Region's shorter side. The Region's outline always clips it.", 5),
      edgeSoftness: num("edgeSoftness", "Edge Softness (squares)", "How gently the storm fades out at the Region's edge.", 0.25),
      centerX: new f.NumberField({
        required: false, nullable: true, initial: null, label: "Eye X (px)",
        hint: "Blank: the middle of the Region. Use Set Storm Centre to click it.",
      }),
      centerY: new f.NumberField({ required: false, nullable: true, initial: null, label: "Eye Y (px)" }),

      spinSpeed: num("spinSpeed", "Spin Speed (%)", "How fast the whole storm turns. 0 holds it still.", 5),
      spinDirection: new f.StringField({
        required: true, blank: false, initial: D.spinDirection, choices: { ...STORM_SPIN_DIRECTIONS },
        label: "Spin Direction",
        hint: "Seen from above. Northern-hemisphere hurricanes turn counter-clockwise.",
      }),
      shear: num("shear", "Inner Spin (%)", "How much faster the inner storm turns than its rim.", 5),
      inflow: num("inflow", "Inflow (%)", "How fast clouds are drawn in toward the eye.", 5),

      arms: num("arms", "Spiral Arms", "", 1),
      twist: num("twist", "Arm Twist (%)", "How tightly the arms wind round the eye.", 5),
      armStrength: num("armStrength", "Arm Definition (%)", "0 is a shapeless swirl; 100 is clean bands with clear sky between.", 5),
      eyeSize: num("eyeSize", "Eye Size (%)", "The clear eye, as a share of the storm's radius. 0 for none.", 1),
      eyewall: num("eyewall", "Eyewall (%)", "How bright and thick the ring round the eye is.", 5),
      turbulence: num("turbulence", "Turbulence (%)", "How torn and churning the clouds are.", 5),

      volume: num("volume", "Volume (%)",
        "Sunlit relief: the cloud is lit as a 3D deck, with bright sun-facing crests, dark lee sides "
        + "and towers shadowing the cloud behind them. 0 for a flat painted storm.", 5),
      lightAngle: num("lightAngle", "Sun Bearing (°)",
        "Where the light comes from. 0 the top of the map, 90 the right, 180 the bottom.", 5),
      groundShadow: num("groundShadow", "Ground Shadow (%)",
        "The storm's shadow on the map beneath it, which makes it read as floating above the ground. 0 for none.", 5),
      cloudHeight: num("cloudHeight", "Cloud Height (squares)",
        "How high the storm floats: how far its shadow falls from it, away from the sun.", 0.1),

      plasmaColor: color("plasmaColor", "Plasma Colour", ""),
      plasma: num("plasma", "Plasma (%)",
        "Glowing plasma veins running through the clouds, for plasma, ion and fire storms. 0 for an ordinary storm.", 5),
      plasmaPulse: num("plasmaPulse", "Plasma Pulse (%)", "How fast the veins flicker and crawl.", 5),

      coreColor: color("coreColor", "Core Colour", "The glow round the core; its centre always burns white."),
      coreGlow: num("coreGlow", "Core Glow (%)",
        "A blinding core at the eye — a subspace singularity, a collapsing star. It lights the clouds round it. 0 for none.", 5),
      coreSize: num("coreSize", "Core Size (%)", "As a share of the storm's radius. The accretion ring sits just outside it.", 0.5),
      coreFlare: num("coreFlare", "Core Flare (%)", "Lens-flare streaks across the core.", 5),
      corePulse: num("corePulse", "Core Pulse (%)", "How fast the core throbs. 0 for a steady glow.", 5),
      gravity: num("gravity", "Gravity Well (%)",
        "Pulls the storm into a gravity well: orbits race near the core and infalling cloud is wound into tight streaks round it.", 5),
      gravityWaves: num("gravityWaves", "Gravity Waves (%)", "Faint rings rippling inward toward the core.", 5),

      lightningColor: color("lightningColor", "Lightning Colour", ""),
      lightning: num("lightning", "Lightning (strikes / min)", "On average. 0 for none. Every player sees the same strikes.", 1),
      boltSize: num("boltSize", "Bolt Length (%)", "As a share of the storm's radius. 0 for flashes in the cloud only.", 5),
      flashGlow: num("flashGlow", "Flash Glow (%)", "How strongly a strike lights the clouds round it.", 5),
      thunderSound: new f.FilePathField({
        required: false, categories: ["AUDIO"], label: "Thunder Sound",
        hint: "Optional. Plays on each strike (at most one every 1.5 s).",
      }),
      thunderVolume: num("thunderVolume", "Thunder Volume (%)", "", 5, 60),

      collapseTime: num("collapseTime", "Collapse Time (s)",
        "How long the storm takes to fall in on its core before it detonates. Use Collapse & Detonate to start it.", 0.5, 4),
      collapsePause: num("collapsePause", "Suspense Pause (s)",
        "Once it has fallen in, the storm holds as a dim, pulsing ember for this long before it detonates. 0 for none.",
        0.25, DEFAULT_PAUSE_S),
      debris: num("debris", "Debris Burst (%)", "How much debris explodes out of the eye when it detonates.", 5, 100),
      collapseDamage: num("collapseDamage", "Shockwave Damage", "Damage to every ship inside the Region when the "
        + "shockwave reaches it, through shields and Resistance as any hit. 0 for a harmless blast.", 1, 0),
      collapsePiercing: new f.BooleanField({
        required: true, initial: false, label: "Shockwave Pierces",
        hint: "Ignores Resistance, like the Piercing weapon quality.",
      }),
      collapseBypassShields: new f.BooleanField({
        required: true, initial: false, label: "Shockwave Bypasses Shields",
        hint: "The shockwave lands as if every ship's shields were down: a breach, with the shields left as they are.",
      }),
      collapseHighYield: new f.BooleanField({
        required: true, initial: false, label: "Shockwave High Yield",
        hint: "Like the High Yield weapon quality: a ship that suffers a breach suffers one more, to the same system.",
      }),
      collapseDestroy: new f.StringField({
        required: true, blank: false, initial: "normal", choices: { ...STORM_DESTROY_CHOICES },
        label: "Shockwave Destroys",
        hint: "Normal: a hit that would destroy a ship gives you the usual Destruction Imminent card. "
          + "When lethal: such a ship is destroyed the moment the shockwave hits it. "
          + "Every ship it hits: destroyed outright, whatever its damage or state.",
      }),
      collapseSound: new f.FilePathField({
        required: false, categories: ["AUDIO"], label: "Collapse Sound", hint: "Optional. Plays as the collapse begins.",
      }),
      blastSound: new f.FilePathField({
        required: false, categories: ["AUDIO"], label: "Detonation Sound", hint: "Optional. Plays at the detonation.",
      }),
      hitSound: new f.FilePathField({
        required: false, categories: ["AUDIO"], label: "Ship Hit Sound",
        hint: "Optional. Plays as the shockwave strikes each ship you can see.",
      }),
      blastVolume: num("blastVolume", "Collapse Volume (%)", "", 5, 80),

      aboveTokens: new f.BooleanField({
        required: true, initial: true, label: "Draw Above Tokens",
        hint: "On: ships and figures fly inside the storm. Off: it lies on the map under them.",
      }),
    };
  }

  static events = {
    [CONST.REGION_EVENTS.BEHAVIOR_VIEWED]: function () { attachStorm(this); },
    [CONST.REGION_EVENTS.BEHAVIOR_UNVIEWED]: function () { detachStorm(this.behavior?.uuid); },
    [CONST.REGION_EVENTS.REGION_BOUNDARY]: function () { rebuildStorm(this.behavior?.uuid); },
  };
}

// ── Hooks ───────────────────────────────────────────────────────────────────

function _onBehaviorUpdate(behavior) {
  if (behavior?.type !== STORM_TYPE) return;
  if (behavior.parent?.parent?.id !== canvas?.scene?.id) return;
  refreshStorm(behavior);
}

function _onBehaviorDelete(behavior) {
  if (behavior?.type !== STORM_TYPE) return;
  detachStorm(behavior.uuid);
}

// ── Sheet ───────────────────────────────────────────────────────────────────

function _setSheetValue(root, name, value) {
  const el = root.querySelector(`[name="${name}"]`);
  if (!el) return;
  if (el.type === "checkbox") { el.checked = !!value; return; }
  try { el.value = value ?? ""; } catch { /**/ }
  for (const inner of el.querySelectorAll?.("input") ?? []) inner.value = value ?? "";
}

function _wirePresetSelect(root) {
  const sel = root.querySelector('select[name="system.preset"]');
  if (!sel || sel.dataset.sta2eStorm) return;
  sel.dataset.sta2eStorm = "1";
  sel.addEventListener("change", () => {
    const d = stormPresetDefaults(sel.value);
    for (const key of STORM_PRESET_FIELDS) _setSheetValue(root, `system.${key}`, d[key]);
  });
}

/** One canvas click. Resolves to {x, y} or null. */
export async function pickStormCentre(title = "STORM EYE", hint = "Click where the eye should sit") {
  if (!canvas?.ready) return null;
  const overlay = showOverlay(title, `${hint} · [RMB/Esc] abort`);
  setCrosshairCursor(true);
  try {
    const p = await awaitCanvasClick({
      onMove: g => {
        const c = cursorPoint();
        stroked(g, { width: 2, color: 0xffffff, alpha: 0.95 }, gg => crosshair(gg, c.x, c.y, 14));
      },
    });
    return p ? { x: Math.round(p.x), y: Math.round(p.y) } : null;
  } finally {
    setCrosshairCursor(false);
    overlay.remove();
  }
}

function _injectCentrePicker(app, root) {
  if (root.querySelector(".sta2e-storm-centre")) return;
  const group = root.querySelector('[name="system.centerY"]')?.closest(".form-group");
  if (!group) return;
  const row = document.createElement("div");
  row.className = "form-group sta2e-storm-centre";
  row.innerHTML = `
    <label>Storm Eye <span style="opacity:0.6;font-size:0.85em;">(STA Toolkit)</span></label>
    <div class="form-fields">
      <button type="button" data-act="pick"><i class="fa-solid fa-crosshairs"></i> Set Storm Centre</button>
      <button type="button" data-act="clear"><i class="fa-solid fa-arrows-to-dot"></i> Use Region Centre</button>
    </div>`;
  group.after(row);
  row.querySelector('[data-act="pick"]').addEventListener("click", async () => {
    try { await app.minimize?.(); } catch { /**/ }
    let p = null;
    try { p = await pickStormCentre(); } finally { try { await app.maximize?.(); } catch { /**/ } }
    if (!p) return;
    _setSheetValue(root, "system.centerX", p.x);
    _setSheetValue(root, "system.centerY", p.y);
    ui.notifications.info("Storm eye set — save the behavior to apply it.");
  });
  row.querySelector('[data-act="clear"]').addEventListener("click", () => {
    _setSheetValue(root, "system.centerX", "");
    _setSheetValue(root, "system.centerY", "");
  });
}

/**
 * Call a big lightning strike on a storm now, for everyone. A flag stamped with
 * the wall-clock time; every client seeds the same strike from the stamp.
 */
export async function strikeStormLightning(behaviorOrUuid) {
  const behavior = typeof behaviorOrUuid === "string" ? await fromUuid(behaviorOrUuid) : behaviorOrUuid;
  if (behavior?.type !== STORM_TYPE) {
    ui.notifications.warn("That is not a Storm Vortex behavior.");
    return;
  }
  await behavior.setFlag("sta2e-toolkit", "strikeAt", Date.now());
}

// ── Collapse ────────────────────────────────────────────────────────────────

const MODULE = "sta2e-toolkit";

/** What the shockwave does about destruction. */
export const STORM_DESTROY_CHOICES = Object.freeze({
  normal: "Normal — the usual Destruction Imminent card",
  lethal: "When lethal — destroy a ship the hit would destroy",
  all: "Every ship it hits — destroyed outright",
});

/** Does this blast do anything to ships at all? */
function _blastHarms(cfg) { return cfg.collapseDamage > 0 || cfg.collapseDestroy === "all"; }

async function _resolve(behaviorOrUuid) {
  const b = typeof behaviorOrUuid === "string" ? await fromUuid(behaviorOrUuid) : behaviorOrUuid;
  if (b?.type !== STORM_TYPE) { ui.notifications.warn("That is not a Storm Vortex behavior."); return null; }
  return b;
}

/** Where this storm's collapse stands now ("none", "collapse", "blast", "done"). */
export function stormCollapsePhase(behavior) {
  const cfg = readStormConfig(behavior);
  return collapseState(Date.now(), cfg.collapseAt, cfg.collapseTime, cfg.collapsePause).phase;
}

/**
 * Collapse a storm and detonate it, for everyone: a flag stamped with the wall
 * clock, which every client plays from (no socket). The active GM times each
 * ship's shockwave damage off the same stamp. GM only.
 * @param {object} [opts]
 * @param {boolean} [opts.confirm=true]  Ask first when the blast will do damage.
 */
export async function collapseStorm(behaviorOrUuid, { confirm = true } = {}) {
  if (!game.user.isGM) { ui.notifications.warn("Only a GM can collapse a storm."); return false; }
  const behavior = await _resolve(behaviorOrUuid);
  if (!behavior) return false;
  const phase = stormCollapsePhase(behavior);
  if (phase === "collapse" || phase === "blast") { ui.notifications.info("That storm is already collapsing."); return false; }
  const cfg = readStormConfig(behavior);
  if (confirm && _blastHarms(cfg)) {
    const ships = _shipsInRegion(behavior).length;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Collapse & Detonate" },
      content: `<p>The storm will fall in on itself for ${cfg.collapseTime} s${cfg.collapsePause > 0 ? `, hold for ${cfg.collapsePause} s` : ""} and detonate. The shockwave
        ${stormBlastWords(cfg)} every ship inside the Region when it reaches it
        (${ships} there now; ships that get out first are spared).</p>`,
    });
    if (!ok) return false;
  }
  await behavior.setFlag(MODULE, "collapseAt", Date.now());
  return true;
}

/** Bring a collapsed storm back. GM only. */
export async function restoreStorm(behaviorOrUuid) {
  if (!game.user.isGM) return false;
  const behavior = await _resolve(behaviorOrUuid);
  if (!behavior) return false;
  await behavior.unsetFlag(MODULE, "collapseAt");
  return true;
}

/** Ship tokens whose centre is inside the storm's Region, on the viewed canvas. */
function _shipsInRegion(behavior) {
  const region = behavior?.parent;
  if (!region || region.parent?.id !== canvas?.scene?.id) return [];
  return (canvas.tokens?.placeables ?? []).filter(t =>
    t.actor && isShipActor(t.actor) && regionContainsPoint(region, t.center));
}

/** " piercing, high-yield, shield-bypassing" — the blast's qualities, for the dialog and panel. */
export function stormDamageWords(cfg) {
  const q = [];
  if (cfg.collapsePiercing) q.push("piercing");
  if (cfg.collapseHighYield) q.push("high-yield");
  if (cfg.collapseBypassShields) q.push("shield-bypassing");
  return q.length ? " " + q.join(", ") : "";
}

/** "deals 6 piercing damage to" / "DESTROYS" — what the blast does, for the dialog and panel. */
export function stormBlastWords(cfg) {
  if (cfg.collapseDestroy === "all") return "<b>destroys</b>";
  if (cfg.collapseDamage <= 0) return "does nothing to";
  return `deals <b>${cfg.collapseDamage}${stormDamageWords(cfg)} damage</b>${cfg.collapseDestroy === "lethal" ? " (destroying any it would destroy)" : ""} to`;
}

const _scheduled = new Set();

/**
 * The active GM's half of a collapse: at detonation, find the ships inside the
 * Region, and hit each one as the shockwave front reaches it — the same front
 * every client is drawing. Runs on the active GM's client, which must be
 * viewing the scene (CombatHUD.applyDamage works on canvas tokens).
 */
function _scheduleCollapseDamage(behavior, stamp) {
  const key = `${behavior.uuid}|${stamp}`;
  if (_scheduled.has(key)) return;
  _scheduled.add(key);
  const cfg = readStormConfig(behavior);
  if (!_blastHarms(cfg)) return;
  const uuid = behavior.uuid;
  const wait = stamp + detonationS(cfg.collapseTime, cfg.collapsePause) * 1000 - Date.now();
  if (wait < -1000) return;                          // long past: not replayed
  setTimeout(() => _detonate(uuid, stamp).catch(err =>
    console.error("STA2e Toolkit | Storm collapse damage failed", err)), Math.max(0, wait));
}

async function _detonate(uuid, stamp) {
  const behavior = fromUuidSync(uuid);
  if (!behavior || behavior.disabled) return;
  const cfg = readStormConfig(behavior);
  if (cfg.collapseAt !== stamp || !_blastHarms(cfg)) return;   // restored or re-fired
  const region = behavior.parent;
  if (region?.parent?.id !== canvas?.scene?.id) {
    ui.notifications.warn(`Storm collapse on "${region?.parent?.name ?? "another scene"}": view that scene to apply shockwave damage — none was applied.`);
    return;
  }
  const geo = stormGeometry(behavior);
  const reach = shockReach(geo);
  if (!geo || !reach) return;
  const { CombatHUD } = await import("./combat-hud.js");
  // A wreck is not hit again.
  const ships = _shipsInRegion(behavior).filter(t => CombatHUD.getShipStatus(t.actor) !== "destroyed");
  if (!ships.length) return;
  ui.notifications.info(`Shockwave: ${ships.length} vessel${ships.length === 1 ? "" : "s"} in the blast.`);
  for (const token of ships) {
    const dist = Math.hypot(token.center.x - geo.cx, token.center.y - geo.cy);
    const at = shockArrivalS(Math.min(1, dist / reach)) ?? 0;
    setTimeout(async () => {
      try {
        if (!token.document?.parent || token.destroyed) return;
        const actor = token.actor;
        const why = `Torn apart by the singularity's shockwave. ${actor.name} is destroyed.`;
        if (cfg.collapseDestroy === "all") {
          if (CombatHUD.getShipStatus(actor) !== "destroyed") await CombatHUD._destroyShip(actor, token, why);
          return;
        }
        const resistance = cfg.collapsePiercing ? 0 : (Number(actor.system?.resistance) || 0);
        const finalDamage = Math.max(0, cfg.collapseDamage - resistance);
        if (finalDamage <= 0) {
          ui.notifications.info(`${token.name}: the shockwave is turned aside by its Resistance.`);
          return;
        }
        await CombatHUD.applyDamage({
          tokenId: token.id, actorId: actor.id, sceneId: canvas.scene.id,
          finalDamage, noDevastating: true, piercing: cfg.collapsePiercing,
          highYield: cfg.collapseHighYield, bypassShields: cfg.collapseBypassShields,
          weaponName: "Singularity Shockwave",
          destroyOutright: cfg.collapseDestroy === "lethal", destroyReason: why,
        });
      } catch (err) { console.error("STA2e Toolkit | Shockwave damage failed", token?.name, err); }
    }, at * 1000);
  }
}

function _onCollapseFlag(behavior, changes) {
  if (behavior?.type !== STORM_TYPE || !isActiveGM()) return;
  const stamp = Number(foundry.utils.getProperty(changes, `flags.${MODULE}.collapseAt`)) || 0;
  if (stamp) _scheduleCollapseDamage(behavior, stamp);
}

function _injectCollapse(app, root) {
  if (root.querySelector(".sta2e-storm-collapse")) return;
  const group = root.querySelector('[name="system.blastVolume"]')?.closest(".form-group");
  const doc = app?.document ?? app?.object ?? null;
  if (!group || !doc?.id) return;
  const row = document.createElement("div");
  row.className = "form-group sta2e-storm-collapse";
  row.innerHTML = `
    <label>Collapse <span style="opacity:0.6;font-size:0.85em;">(STA Toolkit)</span></label>
    <div class="form-fields">
      <button type="button" data-act="collapse"><i class="fa-solid fa-explosion"></i> Collapse &amp; Detonate</button>
      <button type="button" data-act="restore"><i class="fa-solid fa-rotate-left"></i> Restore Storm</button>
    </div>
    <p class="hint">Uses the saved settings: save first if you changed any. The storm stays gone until restored.</p>`;
  group.after(row);
  row.querySelector('[data-act="collapse"]').addEventListener("click", () => collapseStorm(doc));
  row.querySelector('[data-act="restore"]').addEventListener("click", () => restoreStorm(doc));
}

function _injectStrikeNow(app, root) {
  if (root.querySelector(".sta2e-storm-strike")) return;
  const group = root.querySelector('[name="system.lightning"]')?.closest(".form-group");
  const doc = app?.document ?? app?.object ?? null;
  if (!group || !doc?.id) return;
  const row = document.createElement("div");
  row.className = "form-group sta2e-storm-strike";
  row.innerHTML = `
    <label>Lightning <span style="opacity:0.6;font-size:0.85em;">(STA Toolkit)</span></label>
    <div class="form-fields">
      <button type="button"><i class="fa-solid fa-bolt"></i> Strike Lightning Now</button>
    </div>
    <p class="hint">A big strike, for everyone, right now — even with Lightning at 0.</p>`;
  group.after(row);
  row.querySelector("button").addEventListener("click", () => strikeStormLightning(doc));
}

/** A Pop Out Controls key at the top of the sheet. The panel is imported on use (it imports this file). */
function _injectPopOut(app, root) {
  if (root.querySelector(".sta2e-storm-popout") || !game.user.isGM) return;
  const group = root.querySelector('select[name="system.preset"]')?.closest(".form-group");
  const doc = app?.document ?? app?.object ?? null;
  if (!group || !doc?.id) return;
  const row = document.createElement("div");
  row.className = "form-group sta2e-storm-popout";
  row.innerHTML = `
    <label>Controls <span style="opacity:0.6;font-size:0.85em;">(STA Toolkit)</span></label>
    <div class="form-fields">
      <button type="button"><i class="fa-solid fa-up-right-from-square"></i> Pop Out Storm Controls</button>
    </div>
    <p class="hint">A small floating panel — strike, collapse, restore and quick sliders — so this sheet can be closed.</p>`;
  group.before(row);
  row.querySelector("button").addEventListener("click", async () => {
    const { openStormPanel } = await import("./storm-panel.js");
    openStormPanel(doc);
  });
}

function _onRenderConfig(app, html) {
  const doc = app?.document ?? app?.object ?? null;
  if (doc?.type !== STORM_TYPE) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  _wirePresetSelect(root);
  _injectPopOut(app, root);
  _injectCentrePicker(app, root);
  _injectStrikeNow(app, root);
  _injectCollapse(app, root);
}

/** Redraw every storm on the viewed scene — the quality setting changed. */
export function resyncStorms() {
  sweepStorms();
  if (!canvas?.ready) return;
  for (const region of canvas.scene?.regions ?? []) {
    for (const behavior of region.behaviors ?? []) {
      if (behavior.type === STORM_TYPE && !behavior.disabled) attachStorm(behavior.system);
    }
  }
}

// ── Registration ────────────────────────────────────────────────────────────

export function registerStormVortexBehavior() {
  CONFIG.RegionBehavior.dataModels[STORM_TYPE] = StormVortexBehaviorType;
  CONFIG.RegionBehavior.typeLabels[STORM_TYPE] = TYPE_LABEL_KEY;
  CONFIG.RegionBehavior.typeHints[STORM_TYPE] = TYPE_HINT_KEY;
  CONFIG.RegionBehavior.typeIcons[STORM_TYPE] = "fa-solid fa-hurricane";

  try {
    const types = getDocumentClass("RegionBehavior")?.TYPES ?? [];
    if (!types.includes(STORM_TYPE)) {
      console.warn(
        `STA2e Toolkit | "${STORM_TYPE}" is not in game.model.RegionBehavior — the Storm Vortex `
        + "behavior will not appear in the Add Behavior list until the world is relaunched "
        + "(a browser reload does not re-read module.json).",
      );
    }
  } catch { /* diagnostic only */ }

  Hooks.on("renderRegionBehaviorConfig", _onRenderConfig);
  Hooks.on("updateRegionBehavior", _onBehaviorUpdate);
  Hooks.on("updateRegionBehavior", _onCollapseFlag);
  Hooks.on("deleteRegionBehavior", _onBehaviorDelete);
  Hooks.on("canvasReady", () => { sweepStorms(); });
  Hooks.on("canvasTearDown", () => { sweepStorms(); });
}
