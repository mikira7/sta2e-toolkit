/**
 * sta2e-toolkit | toolkit-api.js
 * Public API exposed as game.sta2eToolkit.
 * Macros and external modules (like the warp calculator) use this
 * instead of touching internals directly.
 */

import {
  getSceneZones, getZoneAtPoint as _getZoneAtPoint,
  getZoneDistance as _getZoneDistance,
  getZonesForToken as _getZonesForToken,
  getZoneDistanceBetweenTokens as _getZoneDistanceBetweenTokens,
  isMultiZoneToken as _isMultiZoneToken,
} from "./zone-data.js";
import {
  getRangeContext as _getRangeContext,
  measureTokenRange as _measureTokenRange,
  tokensSharingZone as _tokensSharingZone,
} from "./zone-dynamic.js";
import { TransporterVFX } from "./transporter-vfx.js";
import { setDoorLightState as _setDoorLightState, resetDoorLightUses as _resetDoorLightUses } from "./door-light-behavior.js";
import { resetRandomTeleport as _resetRandomTeleport } from "./random-teleport-behavior.js";
import { sendWaterSet as _sendWaterSet } from "./water-surface-behavior.js";
import {
  strikeStormLightning as _strikeStormLightning, collapseStorm as _collapseStorm, restoreStorm as _restoreStorm,
} from "./storm-vortex-behavior.js";
import { setAnomalyOpen as _setAnomalyOpen, isAnomalyOpen as _isAnomalyOpen } from "./spatial-anomaly-behavior.js";
import {
  fireRegionLogic as _fireRegionLogic, setRegionLogicGraph as _setRegionLogicGraph,
  resetRegionLogic as _resetRegionLogic, convertToRegionLogic as _convertToRegionLogic,
  setRegionLogicNodeEnabled as _setRegionLogicNodeEnabled,
} from "./region-logic-behavior.js";
import { registerRegionLogicNode as _registerRegionLogicNode } from "./region-logic-nodes.js";
import { openRegionLogicEditor as _openRegionLogicEditor } from "./region-logic-editor.js";
import { getLcTokens } from "./lcars-theme.js";
import { isChatCardFrame, lcarsChatCard } from "./chat-card-frame.js";
import { openInteriorGenerator as _openInteriorGenerator } from "./interior-generator.js";
import { generateInterior as _generateInterior } from "./interior-layout.js";
import { createInteriorScene as _createInteriorScene } from "./interior-scene.js";
import { openPrefabInteriorGenerator as _openPrefabInteriorGenerator } from "./interior-prefab-generator.js";
import { createPrefabInteriorScene as _createPrefabInteriorScene } from "./interior-prefab-scene.js";
import { loadPuzzleLibrary, generatePuzzle, createPuzzleScene } from "./interior-prefab-puzzle.js";
import { previewTransporterShader } from "./transporter-shader.js";
import { refreshTurnMarkerSizes as _refreshTurnMarkerSizes } from "./combat/initiative-turn-marker.js";
import {
  getTurnOrder as _getTurnOrder,
  expectedSide as _expectedSide,
  sideOf as _sideOf,
  getTurnActions as _getTurnActions,
  requestTurnOrderSpend as _requestTurnOrderSpend,
} from "./combat/initiative-order.js";

/** "2371-04-12" → "12 Apr 2371", or null. */
function _fmtWarpDate(iso) {
  if (!iso) return null;
  const [y, m, d] = String(iso).split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return months[parseInt(m, 10) - 1] ? `${d} ${months[parseInt(m, 10) - 1]} ${y}` : null;
}

/**
 * The framed warp card's body. Shapes the frames' body passes recognise: the
 * two readouts are 1px-bordered tiles (padding 3px), the travel time a
 * left-border note, the stardates a bordered plate. Under the TNG frame the
 * keys are the task card's keypad (task-card-tng.css); elsewhere they are
 * plain buttons the frame repaints from their inline colour.
 */
function _warpCardBody({ shipName, destination, warpFactor, speedStr, distanceLY, timeParts, deltaEncoded, departure, arrival, timeLabel }) {
  const LC = getLcTokens();
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const cap = `font-size:9px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${LC.textDim};`;
  const tile = (label, value, unit, colour) => `
    <div style="flex:1 1 0;min-width:0;border:1px solid ${LC.borderDim};padding:3px 8px 5px;">
      <div style="${cap}">${label}</div>
      <div style="font-size:15px;font-weight:700;color:${colour};">${value}<span style="font-size:10px;margin-left:4px;color:${LC.textDim};">${unit}</span></div>
    </div>`;
  const tng = isChatCardFrame();
  const keys = tng
    ? `<div class="sta2e-warp-buttons tbc-pad" style="margin-top:8px;">
        <button type="button" class="sta2e-confirm-travel tbc-key" data-delta="${deltaEncoded}" style="background:${LC.primary};color:#000000;">Confirm Travel</button>
        <button type="button" class="sta2e-cancel-travel tbc-key" style="background:${LC.red};color:#000000;">Cancel</button>
      </div>`
    : `<div class="sta2e-warp-buttons" style="margin-top:8px;display:flex;gap:6px;">
        <button type="button" class="sta2e-confirm-travel" data-delta="${deltaEncoded}" style="flex:1 1 auto;padding:6px 10px;border:1px solid ${LC.primary};color:${LC.primary};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;cursor:pointer;">Confirm Travel</button>
        <button type="button" class="sta2e-cancel-travel" style="flex:0 1 auto;padding:6px 12px;border:1px solid ${LC.red};color:${LC.red};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;cursor:pointer;">Cancel</button>
      </div>`;
  return `
  <div style="padding:2px 2px 0;">
    <div style="${cap}">Destination Route</div>
    <div style="font-size:14px;font-weight:700;color:${LC.tertiary};letter-spacing:0.04em;text-transform:uppercase;">
      ${esc(shipName)} <span style="color:${LC.primary};">▶</span> ${esc(destination)}</div>
  </div>
  <div style="display:flex;gap:6px;margin-top:6px;">
    ${tile("Distance", Number(distanceLY).toFixed(2), "LY", LC.text)}
    ${tile("Warp", esc(warpFactor), speedStr ? `${speedStr}c` : "", LC.primary)}
  </div>
  <div style="margin-top:6px;border-left:3px solid ${LC.primary};padding:3px 8px;">
    <div style="${cap}">Travel Time</div>
    <div style="font-size:12px;font-weight:700;color:${LC.text};">${timeParts.join(", ")}</div>
  </div>
  ${departure && arrival ? `
  <div style="margin-top:6px;border:1px solid ${LC.borderDim};padding:4px 8px;display:flex;align-items:center;gap:8px;">
    <div style="flex:1 1 0;min-width:0;"><div style="${cap}">Departure ${timeLabel}</div><div style="font-size:12px;font-weight:700;color:${LC.text};">${esc(departure)}</div></div>
    <div style="color:${LC.primary};">▶</div>
    <div style="flex:1 1 0;min-width:0;text-align:right;"><div style="${cap}">Arrival ${timeLabel}</div><div style="font-size:12px;font-weight:700;color:${LC.text};">${esc(arrival)}</div></div>
  </div>` : ""}
  ${keys}`;
}

export class ToolkitAPI {

  /** Open the GM's procedural starship / station interior generator. */
  openInteriorGenerator(recipe = {}) { return _openInteriorGenerator(recipe); }

  /** Deterministic geometry only; safe for macro previews, without document changes. */
  generateInterior(recipe = {}) { return _generateInterior(recipe); }

  /** GM only. Save artwork and create a new scene from a reproducible recipe. */
  createInteriorScene(recipe = {}, options = {}) { return _createInteriorScene(recipe, options); }

  /** GM only. Preview the fixed Starfleet habitation starter. */
  openPrefabInteriorGenerator(recipe = {}) { return _openPrefabInteriorGenerator(recipe); }

  /** GM only. Create the fitted starter with native walls, windows and working doors. */
  createPrefabInteriorScene(recipe = {}, options = {}) { return _createPrefabInteriorScene(recipe, options); }

  /** Deterministic puzzle-piece geometry for the current habitation library. */
  async generatePrefabLayout(recipe = {}) { return generatePuzzle(await loadPuzzleLibrary(), recipe); }

  /** GM only. Render and save an automatically assembled habitation scene. */
  createAssembledInteriorScene(recipe = {}, options = {}) { return createPuzzleScene(recipe, options); }

  /**
   * GM only. Switch a Door & Light Control Region behavior: `true` on, `false`
   * off, `"toggle"` to the other state. Takes the behavior or its UUID.
   */
  setDoorLightState(behaviorOrUuid, want = "toggle") { return _setDoorLightState(behaviorOrUuid, want); }

  /**
   * GM only. Let tokens trigger a Once Per Token Random Teleport again — one
   * token (document or UUID), or every token that has used it when omitted.
   */
  resetRandomTeleport(behaviorOrUuid, tokenOrUuid = null) { return _resetRandomTeleport(behaviorOrUuid, tokenOrUuid); }

  /**
   * GM only. Roll a set of three big waves in along the whole shore of a Water
   * Surface behavior, for every client. Takes the behavior or its UUID.
   */
  sendWaterSet(behaviorOrUuid) { return _sendWaterSet(behaviorOrUuid); }

  /**
   * GM only. A big lightning strike in a Storm Vortex behavior, for every
   * client, right now. Takes the behavior or its UUID.
   */
  strikeStormLightning(behaviorOrUuid) { return _strikeStormLightning(behaviorOrUuid); }

  /**
   * GM only. Collapse a Storm Vortex in on its core and detonate it, for every
   * client. The shockwave deals the behavior's Shockwave Damage to every ship in
   * the Region as it reaches it. `{confirm: false}` skips the dialog.
   */
  collapseStorm(behaviorOrUuid, opts) { return _collapseStorm(behaviorOrUuid, opts); }

  /** GM only. Bring back a storm that has collapsed. */
  restoreStorm(behaviorOrUuid) { return _restoreStorm(behaviorOrUuid); }

  /** GM only. The floating control panel for a Storm Vortex behavior. */
  async openStormPanel(behaviorOrUuid) {
    const { openStormPanel } = await import("./storm-panel.js");
    return openStormPanel(behaviorOrUuid);
  }

  /**
   * GM only. Open or close a Spatial Anomaly (wormhole, rift) for every client:
   * true, false or "toggle". Takes the behavior or its UUID.
   */
  setAnomalyOpen(behaviorOrUuid, open = "toggle") { return _setAnomalyOpen(behaviorOrUuid, open); }

  /** Is a Spatial Anomaly open (or opening) now? Takes the behavior or its UUID. */
  isAnomalyOpen(behaviorOrUuid) {
    return _isAnomalyOpen(typeof behaviorOrUuid === "string" ? fromUuidSync(behaviorOrUuid) : behaviorOrUuid);
  }

  /**
   * GM only. Fly tokens into a Spatial Anomaly and out of another:
   * sendThroughAnomaly(behavior, canvas.tokens.controlled, { destination: regionOrUuid }).
   * With no destination they are held until brought out.
   */
  async sendThroughAnomaly(behaviorOrUuid, tokens, options) {
    return (await import("./anomaly-transit.js")).sendThroughAnomaly(behaviorOrUuid, tokens, options);
  }

  /** GM only. The floating panel with an Open / Close key per anomaly on the scene. */
  async openAnomalyPanel() { return (await import("./anomaly-panel.js")).openAnomalyPanel(); }
  async toggleAnomalyPanel() { return (await import("./anomaly-panel.js")).toggleAnomalyPanel(); }

  /** GM only. The same reset for a Once Per Token Door & Light Control behavior. */
  resetDoorLightUses(behaviorOrUuid, tokenOrUuid = null) { return _resetDoorLightUses(behaviorOrUuid, tokenOrUuid); }

  /**
   * GM only. Press a Region Logic behavior's Button trigger — the one with
   * this label or node id, or every one of its buttons when omitted.
   */
  fireRegionLogic(behaviorOrUuid, labelOrNodeId = null) { return _fireRegionLogic(behaviorOrUuid, labelOrNodeId); }

  /** GM only. Replace a Region Logic behavior's graph ({nodes, wires}). */
  setRegionLogicGraph(behaviorOrUuid, graph) { return _setRegionLogicGraph(behaviorOrUuid, graph); }

  /** GM only. Clear a Region Logic behavior's Once Per Token marks and cooldowns. */
  // Also enables every node an Enable / Disable node (or a macro) disabled.
  resetRegionLogic(behaviorOrUuid) { return _resetRegionLogic(behaviorOrUuid); }

  /**
   * GM only. Enable or disable one Region Logic node by id; `seconds` > 0 makes
   * a disable re-enable itself after that long.
   */
  setRegionLogicNodeEnabled(behaviorOrUuid, nodeId, enabled, seconds = 0) {
    return _setRegionLogicNodeEnabled(behaviorOrUuid, nodeId, enabled, seconds);
  }

  /**
   * GM only. Rebuild a Door & Light Control or Random Teleport behavior as a
   * Region Logic behavior on the same Region, and disable the original.
   */
  convertToRegionLogic(behaviorOrUuid) { return _convertToRegionLogic(behaviorOrUuid); }

  /**
   * Add a node type to Region Logic. `desc` is {type, label, icon, category,
   * inputs, outputs, defaults, fields?, trigger?, accepts?, summary?, run} —
   * see region-logic-graph.js; `fields` (region-logic-nodes.js) is what the
   * editor's inspector shows.
   */
  registerRegionLogicNode(desc) { return _registerRegionLogicNode(desc); }

  /** GM only. Open the visual flow editor for a Region Logic behavior (document or UUID). */
  openRegionLogicEditor(behaviorOrUuid) { return _openRegionLogicEditor(behaviorOrUuid); }

  constructor({ campaignStore, hud, dateEditor, campaignManager }) {
    this.campaignStore = campaignStore;
    this.hud = hud;
    this.dateEditor = dateEditor;
    this.campaignManager = campaignManager;
  }

  /**
   * Re-render the HUD on all connected clients.
   * Call this any time world settings change that players need to see
   * (time advance, theme change, campaign switch, etc.)
   * The GM's own client re-renders immediately; the socket message
   * triggers re-render on all player clients.
   */
  broadcastHUDRender() {
    this.hud?.render();
    game.sta2eToolkit?.alertHud?._refreshTheme();
    // Re-render the combat HUD so it picks up any theme change immediately
    game.sta2eToolkit?.combatHud?._refresh?.();
    // Re-render the action ring so it follows the active campaign theme.
    game.sta2eToolkit?.lcarsRing?.refresh?.();
    // Re-stamp the SFX board's LCARS tokens so its buttons follow the theme.
    game.sta2eToolkit?.sfxWidget?.refresh?.();
    // Re-inject sheet CSS on the local (GM) client immediately
    game.sta2eToolkit?.refreshSheetTheme?.();
    // Re-render the combat tracker so the turn-order strip re-reads LC tokens.
    try { ui.combat?.render(); } catch {}
    // Socket message re-applies sheet CSS on all player clients too (see main.js renderHUD handler)
    game.socket.emit("module.sta2e-toolkit", { action: "renderHUD" });
  }

  // ---------------------------------------------------------------------------
  // Round-robin turn order
  // ---------------------------------------------------------------------------

  /**
   * Snapshot of the current round's turn order.
   * @returns {{round, firstSide, lastSide, sequence, hold, expected}|null}
   */
  getTurnOrder(combat = game.combat) { return _getTurnOrder(combat); }

  /** Which side ("crew"|"npc") should act next. */
  getExpectedSide(combat = game.combat) { return _expectedSide(combat); }

  /** Which side a combatant fights on. Safe on tokenless crew combatants. */
  getCombatSide(combatant) { return _sideOf(combatant); }

  /** A combatant's Minor/Major budget for the turn it is currently taking. */
  getTurnActions(combatant) { return _getTurnActions(combatant); }

  /**
   * Buy a turn-order spend. Routes itself — the GM applies it directly, a player
   * asks the responsible GM over the socket.
   * @param {"keep"|"seize"|"extraMinor"|"extraMajor"} kind
   * @param {string} combatantId
   * @param {"momentum"|"threat"} payment
   */
  declareTurnOrderSpend(kind, combatantId, payment = "momentum") {
    return _requestTurnOrderSpend({ kind, combatantId, payment });
  }

  /** Convenience wrappers for macros. */
  declareKeepInitiative(combatantId, payment = "momentum") {
    return this.declareTurnOrderSpend("keep", combatantId, payment);
  }

  seizeInitiative(combatantId = null) {
    return this.declareTurnOrderSpend("seize", combatantId, "threat");
  }

  /** Re-size every active turn marker — called when the scale settings change. */
  refreshTurnMarkerSizes() { return _refreshTurnMarkerSizes(); }

  // ---------------------------------------------------------------------------
  // Campaign data access
  // ---------------------------------------------------------------------------

  /**
   * Get the current active campaign snapshot.
   * @returns {object|null}
   * {
   *   id, name, era,
   *   stardate,           // number e.g. 49523.7
   *   calendarDate,       // ISO string e.g. "2372-03-14" or null
   *   time: { hours, minutes },
   *   dailyRate           // for TOS/custom
   * }
   */
  getActiveCampaign() {
    return this.campaignStore.getActiveCampaign();
  }

  /**
   * Get the current stardate as a number.
   * @returns {number}
   */
  getCurrentStardate() {
    return this.campaignStore.getActiveCampaign()?.stardate ?? 0;
  }

  /**
   * Get all campaigns.
   * @returns {object[]}
   */
  getCampaigns() {
    return this.campaignStore.getCampaigns();
  }

  // ---------------------------------------------------------------------------
  // Pool persistence — Momentum & Threat auto-sync per campaign
  //
  // Pools are kept in sync automatically:
  //   • Whenever sta.momentum or sta.threat changes in the STA tracker, the
  //     new value is silently saved to the active campaign (wired in main.js).
  //   • Whenever a campaign becomes active (scene change or switchCampaign),
  //     its saved pool values are automatically restored into the tracker.
  //
  // The two methods below are provided for macros that want explicit control.
  // ---------------------------------------------------------------------------

  /**
   * Manually snapshot the current live pool values into the active campaign.
   * (Auto-sync makes this unnecessary in normal play; useful for edge cases.)
   *
   * @example
   * await game.sta2eToolkit.savePoolsToActiveCampaign();
   */
  async savePoolsToActiveCampaign() {
    await this.campaignStore.savePoolsToActiveCampaign();
  }

  /**
   * Manually push a campaign's saved pool values back into the live tracker.
   * (Normally happens automatically on campaign switch.)
   *
   * @param {string} id  Campaign id to restore pools from.
   *
   * @example
   * await game.sta2eToolkit.restorePoolsFromCampaign("abc123");
   */
  async restorePoolsFromCampaign(id) {
    await this.campaignStore.restorePoolsFromCampaign(id);
  }

  /**
   * Switch the active campaign.
   * Automatically restores the incoming campaign's saved Momentum and Threat.
   * (Current pool values are already kept up-to-date by the auto-sync hook,
   * so there's no need to explicitly save before switching.)
   *
   * @param {string} id  Campaign id to switch to.
   *
   * @example
   * const campB = game.sta2eToolkit.getCampaigns().find(c => c.name === "Campaign B");
   * await game.sta2eToolkit.switchCampaign(campB.id);
   */
  async switchCampaign(id) {
    await this.campaignStore.setActiveCampaign(id);
  }

  // ---------------------------------------------------------------------------
  // Time advancement (used by warp calculator confirm travel)
  // ---------------------------------------------------------------------------

  /**
   * Advance the active campaign by a duration.
   * Automatically recalculates stardate based on era.
   *
   * @param {{ days?: number, hours?: number, minutes?: number }} delta
   *   Use negative values to go back in time.
   *
   * @example
   * // Warp calculator confirms travel of 4 days 7 hours
   * await game.sta2eToolkit.advanceByDuration({ days: 4, hours: 7 });
   */
  async advanceByDuration(delta) {
    await this.campaignStore.advanceByDuration(delta);
  }

  /**
   * Directly set the stardate and/or calendar date/time for the active campaign.
   * @param {{ stardate?, calendarDate?, time?: { hours, minutes } }} data
   */
  async setDateTime(data) {
    await this.campaignStore.setActiveDateTime(data);
  }

  // ---------------------------------------------------------------------------
  // Chat card helper — used by warp calculator confirm button
  // ---------------------------------------------------------------------------

  /**
   * Post a warp travel chat card with a "Confirm Travel" button.
   * The button will call advanceByDuration when clicked.
   *
   * @param {object} opts
   * @param {string} opts.shipName
   * @param {string} opts.destination
   * @param {number} opts.warpFactor
   * @param {number} opts.distanceLY
   * @param {{ days: number, hours: number, minutes: number }} opts.travelTime
   *
   * @example
   * await game.sta2eToolkit.postWarpCard({
   *   shipName: "USS Navajo",
   *   destination: "Caldos II",
   *   warpFactor: 7,
   *   distanceLY: 14.3,
   *   travelTime: { days: 4, hours: 7, minutes: 0 }
   * });
   */
  async postWarpCard({ shipName, destination, warpFactor, speedC, distanceLY, travelTime }) {
    const campaign = this.getActiveCampaign();
    if (!campaign) {
      ui.notifications.warn("STA2e Toolkit: No active campaign set.");
      return;
    }

    const { formatStardate, formatCalendarDate, formatTime, advanceCalendarTime, calcTNGStardate, calcTOSStardate, tosStardateToCalendar, advanceCustomStardate } =
      await import("./stardate-calc.js");

    // Calculate arrival stardate/date
    const { calendarDate: arrivalDate, time: arrivalTime } = advanceCalendarTime(
      campaign.calendarDate,
      campaign.time ?? { hours: 0, minutes: 0 },
      travelTime
    );

    let arrivalStardate;
    if ((campaign.era === "tng" || campaign.era === "tos") && arrivalDate) {
      const [y, m, d] = arrivalDate.split("-").map(Number);
      arrivalStardate = campaign.era === "tng"
        ? calcTNGStardate(y, m, d, arrivalTime.hours, arrivalTime.minutes)
        : calcTOSStardate(y, m, d, arrivalTime.hours, arrivalTime.minutes);
    } else if (campaign.era === "tos") {
      // TOS campaign with no calendarDate — reverse stardate to date, advance, recalculate
      const reversed = tosStardateToCalendar(campaign.stardate);
      const isoBase = `${reversed.year}-${String(reversed.month).padStart(2,"0")}-${String(reversed.day).padStart(2,"0")}`;
      const readvanced = advanceCalendarTime(isoBase, campaign.time ?? { hours: 0, minutes: 0 }, travelTime);
      const [y, m, d] = readvanced.calendarDate.split("-").map(Number);
      arrivalStardate = calcTOSStardate(y, m, d, readvanced.time.hours, readvanced.time.minutes);
    } else {
      const totalDays = travelTime.days + travelTime.hours / 24 + travelTime.minutes / (24 * 60);
      arrivalStardate = advanceCustomStardate(campaign.stardate, totalDays, 0, 0, campaign.dailyRate ?? 1.0);
    }

    const travelLabel = [
      travelTime.days ? `${travelTime.days}d` : "",
      travelTime.hours ? `${travelTime.hours}h` : "",
      travelTime.minutes ? `${travelTime.minutes}m` : ""
    ].filter(Boolean).join(" ") || "0h";

    // Encode delta for the confirm button
    const deltaEncoded = encodeURIComponent(JSON.stringify(travelTime));

    // --- Shared values ---
    const depSD    = formatStardate(campaign.stardate);
    const arrSD    = formatStardate(arrivalStardate);
    const speedStr = speedC != null ? speedC.toFixed(1) : null;

    // Full travel time string e.g. "Warp 9 (1516.0c): 1 day, 2 hours, 25 minutes"
    const timeParts = [];
    if (travelTime.years  > 0) timeParts.push(`${travelTime.years} year${travelTime.years   !== 1 ? "s" : ""}`);
    if (travelTime.days   > 0) timeParts.push(`${travelTime.days}  day${travelTime.days    !== 1 ? "s" : ""}`);
    timeParts.push(`${travelTime.hours} hour${travelTime.hours !== 1 ? "s" : ""}`);
    timeParts.push(`${travelTime.minutes} minute${travelTime.minutes !== 1 ? "s" : ""}`);
    const timeFullStr = (speedStr ? `Warp ${warpFactor} (${speedStr}c): ` : `Warp ${warpFactor}: `) + timeParts.join(", ");

    // --- Confirm / Cancel buttons (shared) ---
    const confirmBtns = `
      <div class="sta2e-warp-buttons" style="margin-top:8px;display:flex;gap:8px;">
        <button class="sta2e-confirm-travel" data-delta="${deltaEncoded}" style="flex:1;padding:7px;background:#1a1a1a;border:1px solid #555;color:#f90;font-family:'Antonio','Trebuchet MS',sans-serif;font-size:0.75em;letter-spacing:2px;cursor:pointer;border-radius:3px;">
          ▶ CONFIRM TRAVEL
        </button>
        <button class="sta2e-cancel-travel" style="padding:7px 12px;background:#1a1a1a;border:1px solid #333;color:#555;font-family:'Antonio','Trebuchet MS',sans-serif;font-size:0.75em;letter-spacing:2px;cursor:pointer;border-radius:3px;">
          ✕
        </button>
      </div>`;

    let content;

    if (campaign.era === "ent") {
      // --- ENT gunmetal/amber calendar style ---
      const fmtDate = (iso) => {
        if (!iso) return null;
        const [y, m, d] = iso.split("-");
        const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        return `${d} ${months[parseInt(m,10)-1]} ${y}`;
      };
      const depDate = fmtDate(campaign.calendarDate);
      const arrDate = fmtDate(arrivalDate);
      const dateRow = depDate && arrDate ? `
  <tr style="border-top:1px solid #111;">
    <td style="padding:0;width:5px;background:#3a3a3e;"></td>
    <td style="padding:7px 12px;">
      <div style="color:#555;font-size:0.52em;letter-spacing:0.12em;margin-bottom:3px;text-transform:uppercase;">Date</div>
      <div style="display:flex;align-items:center;gap:14px;">
        <div><div style="color:#555;font-size:0.54em;letter-spacing:0.1em;">Departure</div><div style="font-family:'Courier New',monospace;color:#dd9944;font-size:0.9em;letter-spacing:0.04em;text-shadow:0 0 6px rgba(200,140,40,0.4);">${depDate}</div></div>
        <div style="color:#443322;font-size:1.1em;">▶</div>
        <div><div style="color:#555;font-size:0.54em;letter-spacing:0.1em;">Arrival</div><div style="font-family:'Courier New',monospace;color:#dd9944;font-size:0.9em;letter-spacing:0.04em;text-shadow:0 0 6px rgba(200,140,40,0.4);">${arrDate}</div></div>
      </div>
    </td>
  </tr>` : "";
      const entConfirmBtns = `
      <div class="sta2e-warp-buttons" style="margin-top:8px;display:flex;gap:8px;">
        <button class="sta2e-confirm-travel" data-delta="${deltaEncoded}" style="flex:1;padding:7px;background:linear-gradient(180deg,#3a3a3e 0%,#252528 100%);border:1px solid #cc8833;color:#cc8833;font-family:'Helvetica Neue',Arial,sans-serif;font-size:0.75em;letter-spacing:0.1em;cursor:pointer;border-radius:3px;">
          ▶ CONFIRM TRAVEL
        </button>
        <button class="sta2e-cancel-travel" style="padding:7px 12px;background:linear-gradient(180deg,#2a2a2e 0%,#1e1e20 100%);border:1px solid #333;color:#555;font-family:'Helvetica Neue',Arial,sans-serif;font-size:0.75em;letter-spacing:0.1em;cursor:pointer;border-radius:3px;">
          ✕
        </button>
      </div>`;
      content = `
<div style="background:linear-gradient(180deg,#2c2c2e 0%,#1e1e20 100%);border:1px solid #111;border-top:none;border-bottom:3px solid #0a0a0a;border-radius:0 0 5px 5px;font-family:'Helvetica Neue',Arial,sans-serif;max-width:420px;overflow:hidden;">
  <div style="background:linear-gradient(180deg,#1a1a1c 0%,#111113 100%);padding:9px 14px;border-bottom:2px solid #0a0a0a;display:flex;justify-content:space-between;align-items:flex-start;">
    <div>
      <div style="color:#cc8833;font-size:0.72em;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;">UESPA Navigational Analysis</div>
      <div style="font-family:'Courier New',monospace;color:#dd9944;font-size:0.9em;letter-spacing:0.04em;margin-top:3px;text-shadow:0 0 6px rgba(200,140,40,0.4);">${shipName.toUpperCase()} <span style="color:#443322;">▶</span> ${destination.toUpperCase()}</div>
    </div>
    ${depDate ? `<div style="background:#111;border:1px solid #333;border-radius:3px;padding:3px 8px;text-align:right;"><div style="color:#555;font-size:0.48em;letter-spacing:0.12em;display:block;">DATE</div><span style="font-family:'Courier New',monospace;color:#dd9944;font-size:0.8em;letter-spacing:0.04em;">${depDate}</span></div>` : ""}
  </div>
  <table style="width:100%;border-collapse:collapse;">
    <tr>
      <td style="padding:0;width:5px;background:#3a3a3e;"></td>
      <td style="padding:7px 12px;">
        <div style="color:#555;font-size:0.52em;letter-spacing:0.12em;margin-bottom:2px;text-transform:uppercase;">Distance</div>
        <div style="font-family:'Courier New',monospace;color:#dd9944;font-size:1em;letter-spacing:0.04em;text-shadow:0 0 6px rgba(200,140,40,0.4);">${distanceLY.toFixed(2)} <span style="color:#886622;font-size:0.65em;">LIGHT YEARS</span></div>
      </td>
    </tr>
    <tr style="border-top:1px solid #111;">
      <td style="padding:0;width:5px;background:#4a4a3a;"></td>
      <td style="padding:7px 12px;">
        <div style="color:#555;font-size:0.52em;letter-spacing:0.12em;margin-bottom:2px;text-transform:uppercase;">Travel Time</div>
        <div style="color:#aa6622;font-size:0.92em;font-family:'Courier New',monospace;letter-spacing:0.04em;">${timeFullStr}</div>
      </td>
    </tr>
    ${dateRow}
  </table>
  <div style="padding:8px 12px;border-top:1px solid #111;">
    ${entConfirmBtns}
  </div>
  <div style="background:linear-gradient(180deg,#1a1a1c 0%,#111113 100%);border-top:2px solid #0a0a0a;padding:5px 14px;display:flex;justify-content:space-between;">
    <div style="color:#2a2a2a;font-size:0.52em;letter-spacing:0.1em;text-transform:uppercase;">Earth Starfleet · UESPA</div>
    <div style="color:#2a2a2a;font-size:0.52em;letter-spacing:0.08em;">Cochrane Warp Drive Mk IV</div>
  </div>
</div>`;

    } else if (campaign.era === "tos") {
      // --- TOS/TMP dark panel style ---
      const sdRow = `
  <tr style="border-top:1px solid #1a1a1a;">
    <td style="padding:0;width:6px;background:#8B0000;"></td>
    <td style="padding:7px 12px;">
      <div style="color:#ff4444;font-size:0.52em;letter-spacing:2px;margin-bottom:3px;">STARDATE</div>
      <div style="display:flex;align-items:center;gap:12px;">
        <div><div style="color:#aaa;font-size:0.56em;letter-spacing:1px;">DEPARTURE</div><div style="color:#ffcc44;font-size:0.95em;letter-spacing:2px;">${depSD}</div></div>
        <div style="color:#ff4444;font-size:1.2em;">▶</div>
        <div><div style="color:#aaa;font-size:0.56em;letter-spacing:1px;">ARRIVAL</div><div style="color:#ffcc44;font-size:0.95em;letter-spacing:2px;">${arrSD}</div></div>
      </div>
    </td>
  </tr>`;
      content = `
<div style="background:#0a0a0a;border:1px solid #444;border-top:3px solid #cc2200;border-radius:4px;overflow:hidden;font-family:'Share Tech Mono','Courier New',monospace;max-width:420px;">
  <div style="background:linear-gradient(180deg,#1a0a00 0%,#0d0500 100%);padding:10px 14px 8px;border-bottom:1px solid #333;display:flex;justify-content:space-between;align-items:flex-start;">
    <div>
      <div style="color:#cc2200;font-size:0.58em;letter-spacing:3px;margin-bottom:2px;">STARFLEET · NAVIGATIONAL ANALYSIS</div>
      <div style="color:#ffcc44;font-size:0.95em;letter-spacing:1px;">${shipName.toUpperCase()} <span style="color:#cc2200;">▶</span> ${destination.toUpperCase()}</div>
    </div>
    <div style="background:#1a0500;border:1px solid #551100;border-radius:2px;padding:3px 8px;text-align:right;"><div style="color:#cc2200;font-size:0.48em;letter-spacing:2px;">SD</div><div style="color:#ffcc44;font-size:0.82em;letter-spacing:1px;">${depSD}</div></div>
  </div>
  <table style="width:100%;border-collapse:collapse;">
    <tr>
      <td style="padding:0;width:6px;background:#1a3a6a;"></td>
      <td style="padding:7px 12px;">
        <div style="color:#4499ff;font-size:0.52em;letter-spacing:2px;margin-bottom:2px;">DISTANCE</div>
        <div style="color:#fff;font-size:1.05em;letter-spacing:1px;">${distanceLY.toFixed(2)} <span style="color:#4499ff;font-size:0.65em;">LIGHT YEARS</span></div>
      </td>
    </tr>
    <tr style="border-top:1px solid #1a1a1a;">
      <td style="padding:0;width:6px;background:#8B4500;"></td>
      <td style="padding:7px 12px;">
        <div style="color:#ff8800;font-size:0.52em;letter-spacing:2px;margin-bottom:2px;">TRAVEL TIME</div>
        <div style="color:#fff;font-size:0.95em;">${timeFullStr}</div>
      </td>
    </tr>
    ${sdRow}
  </table>
  <div style="padding:8px 12px;border-top:1px solid #222;">
    ${confirmBtns}
  </div>
  <div style="background:#0d0500;border-top:1px solid #222;padding:5px 12px;display:flex;justify-content:space-between;">
    <div style="color:#441100;font-size:0.5em;letter-spacing:2px;">FEDERATION NAVIGATIONAL SYSTEMS</div>
    <div style="color:#441100;font-size:0.5em;letter-spacing:1px;">MK VII · WARP NAV</div>
  </div>
</div>`;

    } else {  // TNG / default LCARS
      // --- TNG/default LCARS orange style ---
      const sdFooter = `
  <div style="display:flex;border-bottom:1px solid #222;">
    <div style="background:#cc7700;width:8px;flex-shrink:0;"></div>
    <div style="padding:7px 14px;flex:1;display:flex;justify-content:space-between;align-items:center;">
      <div><div style="color:#cc7700;font-size:0.54em;letter-spacing:2px;margin-bottom:1px;">DEPARTURE STARDATE</div><div style="color:#fff;font-size:0.95em;letter-spacing:1px;">${depSD}</div></div>
      <div style="color:#f90;font-size:1em;padding:0 10px;">▶</div>
      <div style="text-align:right;"><div style="color:#cc7700;font-size:0.54em;letter-spacing:2px;margin-bottom:1px;">ARRIVAL STARDATE</div><div style="color:#fff;font-size:0.95em;letter-spacing:1px;">${arrSD}</div></div>
    </div>
  </div>`;
      content = `
<div style="background:#000;border-radius:12px;overflow:hidden;font-family:'Antonio','Trebuchet MS',sans-serif;border:2px solid #f90;max-width:420px;">
  <div style="height:44px;display:flex;align-items:center;background:#ff9900;border-radius:10px 0 0 0;padding:0 14px;">
    <div style="color:#000;font-size:0.68em;letter-spacing:3px;font-weight:bold;flex:1;">NAVIGATIONAL ANALYSIS</div>
    <div style="background:#cc7700;color:#000;padding:0 12px;height:44px;line-height:44px;font-size:0.62em;letter-spacing:2px;font-weight:bold;white-space:nowrap;">SD ${depSD}</div>
  </div>
  <div style="background:#111;padding:8px 16px 6px;border-bottom:1px solid #333;">
    <div style="color:#f90;font-size:0.56em;letter-spacing:3px;margin-bottom:3px;">DESTINATION ROUTE</div>
    <div style="color:#fff;font-size:1em;letter-spacing:1px;">${shipName.toUpperCase()} <span style="color:#f90;">▶</span> ${destination.toUpperCase()}</div>
  </div>
  <div style="display:flex;border-bottom:1px solid #222;">
    <div style="background:#9999ff;width:8px;flex-shrink:0;"></div>
    <div style="padding:8px 14px;flex:1;">
      <div style="color:#9999ff;font-size:0.54em;letter-spacing:2px;margin-bottom:2px;">DISTANCE</div>
      <div style="color:#fff;font-size:1.1em;">${distanceLY.toFixed(2)} <span style="color:#9999ff;font-size:0.65em;">LIGHT YEARS</span></div>
    </div>
  </div>
  <div style="display:flex;border-bottom:1px solid #222;">
    <div style="background:#f90;width:8px;flex-shrink:0;"></div>
    <div style="padding:8px 14px;flex:1;">
      <div style="color:#f90;font-size:0.54em;letter-spacing:2px;margin-bottom:2px;">TRAVEL TIME</div>
      <div style="color:#fff;font-size:0.95em;">${timeFullStr}</div>
    </div>
  </div>
  ${sdFooter}
  <div style="padding:8px 12px;border-bottom:1px solid #1a1a1a;">
    ${confirmBtns}
  </div>
  <div style="height:26px;display:flex;align-items:center;background:#ff9900;border-radius:0 0 0 10px;padding:0 12px;">
    <div style="color:#000;font-size:0.52em;letter-spacing:2px;flex:1;">WARP NAVIGATION SYSTEMS</div>
    <div style="background:#cc7700;color:#000;padding:0 10px;height:20px;line-height:20px;font-size:0.52em;letter-spacing:2px;border-radius:2px;">WARP NAV v2.4</div>
  </div>
</div>`;
    }

    // Under a theme with a chat card frame (TNG / First Contact, TOS, TMP, ENT,
    // Klingon, Romulan) the card wears that frame like every other card; the
    // era designs above stay as the legacy path for the rest. The body is
    // written in theme tokens and plain LCARS shapes so each frame's body pass
    // can redraw it. The confirm wiring in main.js finds the buttons by class.
    const legacyContent = content;
    content = lcarsChatCard({
      title: "Navigational Analysis",
      body: _warpCardBody({
        shipName, destination, warpFactor, speedStr, distanceLY, timeParts, deltaEncoded,
        // ENT keeps dates rather than stardates, as its legacy card does.
        departure: campaign.era === "ent" ? _fmtWarpDate(campaign.calendarDate) : depSD,
        arrival:   campaign.era === "ent" ? _fmtWarpDate(arrivalDate) : arrSD,
        timeLabel: campaign.era === "ent" ? "Date" : "Stardate",
      }),
      rootClass: "sta2e-warp-card",
      legacy: () => legacyContent,
    });

    await ChatMessage.create({
      content,
      speaker: ChatMessage.getSpeaker(),
      flags: { "sta2e-toolkit": { type: "warpCard", delta: travelTime } }
    });
  }

  // ---------------------------------------------------------------------------
  // Transporter VFX — dev / test helper
  // ---------------------------------------------------------------------------

  /**
   * Fire a native transporter VFX on all currently selected tokens.
   * Use this from the browser console to preview the effect without
   * opening the transporter dialog.
   *
   *   game.sta2eToolkit.testVFX("tngFed")          // beam-out (default)
   *   game.sta2eToolkit.testVFX("klingon", "in")   // beam-in
   *
   * Valid types: voyFed tngFed tmpFed tosFed entFed klingon cardassian romulan ferengi borg dominion
   *
   * @param {string}        type   Faction key
   * @param {"out"|"in"}    phase  "out" or "in"
   */
  testVFX(type = "tngFed", phase = "out") {
    TransporterVFX.test(type, phase);
  }

  /** Local, document-free preview. Returned handles can be stopped individually. */
  testTransporterShader(type = "tngFed", phase = "out", options = {}) {
    return previewTransporterShader(type, phase, options);
  }

  // ---------------------------------------------------------------------------
  // Zone system — public API
  // ---------------------------------------------------------------------------

  /**
   * Get all zones defined on the current scene.
   * @returns {object[]}
   */
  getZones() {
    return getSceneZones();
  }

  /**
   * Get the zone containing a canvas point.
   * @param {number} x
   * @param {number} y
   * @returns {object|null}
   */
  getZoneAtPoint(x, y) {
    return _getZoneAtPoint(x, y, getSceneZones());
  }

  /**
   * Get the zone a token is currently in. Center-based; for tokens flagged
   * as multi-zone, falls back to the first footprint-overlapped zone when
   * the center sits outside every zone. Use getZonesForToken() for the
   * full set.
   * @param {Token|TokenDocument} token
   * @returns {object|null}
   */
  getZoneForToken(token) {
    const obj = token?.object ?? token;
    const center = obj?.center ?? { x: obj?.x ?? 0, y: obj?.y ?? 0 };
    const centerZone = this.getZoneAtPoint(center.x, center.y);
    if (centerZone) return centerZone;
    if (_isMultiZoneToken(token)) {
      return _getZonesForToken(token, getSceneZones())[0] ?? null;
    }
    return null;
  }

  /**
   * Get every zone a token occupies. Tokens with the "Occupies Multiple
   * Zones" token-config flag test their full footprint; others return at
   * most their center zone.
   * @param {Token|TokenDocument} token
   * @returns {object[]}
   */
  getZonesForToken(token) {
    return _getZonesForToken(token, getSceneZones());
  }

  /**
   * Calculate zone-based distance between two tokens. Multi-zone tokens
   * measure from their nearest occupied zone.
   * @param {Token|TokenDocument} tokenA
   * @param {Token|TokenDocument} tokenB
   * @returns {{ zoneCount: number, rangeBand: string, momentumCost: number, fromZone: object|null, toZone: object|null, path: string[] }}
   */
  getZoneDistance(tokenA, tokenB) {
    // Dynamic Zones (a scene with no zone grid) answer in the same shape,
    // with `dynamic: true` and `distancePx`, and null fromZone/toZone.
    const ctx = _getRangeContext();
    if (ctx.mode === "dynamic") return _measureTokenRange(tokenA, tokenB, ctx);
    return _getZoneDistanceBetweenTokens(tokenA, tokenB, getSceneZones());
  }

  /**
   * Tokens sharing a zone with `token` — the same drawn zone, or within the
   * Dynamic Zone radius of its footprint. Empty when the scene uses neither.
   * @param {Token} token
   * @returns {Token[]}
   */
  getTokensInZone(token) {
    return _tokensSharingZone(token?.object ?? token).targets;
  }

  /**
   * How this scene measures range.
   * @returns {{mode: "drawn"|"dynamic"|null, radius: number}}
   */
  getZoneMode(scene = canvas?.scene) {
    const { mode, radius } = _getRangeContext(scene);
    return { mode, radius };
  }
}
