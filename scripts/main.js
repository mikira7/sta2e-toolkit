/**
 * sta2e-toolkit | main.js
 * Module entry point — v13 native.
 */

import { registerSettings } from "./settings.js";
import { CampaignStore } from "./campaign-store.js";
import { StardateHUD } from "./stardate-hud.js";
import { DateEditor } from "./date-editor.js";
import { CampaignManager } from "./campaign-manager.js";
import { EffectConfigMenu } from "./effect-config.js";
import { VFXTestPanel } from "./vfx-test-panel.js";
import { SceneEffectsPanel } from "./scene-effects-panel.js";
import { HAZARD_VFX_ACTION, handleHazardVfxSocket, registerHazardVfxHooks } from "./hazard-vfx.js";
import { SCENE_SHAKE_ACTION, SCENE_SHAKE_STOP_ACTION, handleSceneEffectSocket, registerSceneEffectHooks, broadcastCanvasShake, broadcastStopCanvasShake } from "./scene-effects.js";
import { CONSOLE_EFFECT_ACTION, CONSOLE_EFFECT_STOP_ACTION, handleConsoleEffectSocket, registerConsoleEffectHooks, triggerConsoleEffects, stopConsoleEffects } from "./console-effects.js";
import { registerCoolantLeakHooks, syncCoolantLeak, startCoolantLeak, stopCoolantLeak, setCoolantLeakConfig } from "./coolant-leak.js";
import { SHIP_EXPLOSION_ACTION, playShipExplosionFromSocket, previewShipExplosion } from "./ship-explosion-vfx.js";
import { SHIP_MELTDOWN_ACTION, SHIP_MELTDOWN_STOP_ACTION, playShipMeltdownFromSocket, stopShipMeltdownFromSocket, previewShipMeltdown, playShipMeltdown } from "./ship-meltdown-vfx.js";
import { NativeTractorBeamVFX, registerTractorBeamVfxHooks } from "./tractor-beam-vfx.js";
import { captureTowOffset, towPose, towBox, resolveTowOffset } from "./tractor-tow.js";
import { registerTractorTowPin } from "./tractor-tow-pin.js";
import { openShipVfxAnchorEditor } from "./ship-vfx-anchors.js";
import { registerDestructibleObjects, isDestructible, requestObjectOperation } from "./destructible-objects.js";
import { registerDestructibleCombat } from "./destructible-combat.js";
import { ToolkitAPI } from "./toolkit-api.js";
import { registerInteriorGeneratorHooks } from "./interior-generator.js";
registerInteriorGeneratorHooks();
registerDestructibleObjects();
registerDestructibleCombat();
import { openWarpCalc } from "./warp-calc.js";
import { AlertHUD } from "./alert-hud.js";
import { registerConsoleHudHooks } from "./combat/combat-hud-console.js";
import { CombatHUD, hudCombat, BRIDGE_STATIONS, TASK_PARAMS, checkOpposedTaskForTokens, openWeaponAttackForOfficer, applyScanForWeakness, updateScanForWeaknessCard, applyDefenseModeForOfficer, applyModulateShieldsForOfficer, applyCalibrateWeaponsForOfficer, applyTargetingSolutionForOfficer, consumeTargetingSolutionForOfficer, applyPrepareForOfficer, applyImpulseForOfficer, applyThrustersForOfficer, applyCalibrateSensorsForOfficer, consumeCalibrateSensorsForOfficer, applyLaunchProbeForOfficer, applyDirectForOfficer, lockTractorBeam, applyWarpForOfficer, applyRamForOfficer, handleOfficerTaskResult, showRerouteSystemDialog, showTransportConfigDialog, hasRapidFireTorpedoLauncher, hasCloakingDevice, handleCloakActivateResult, applyCloakDeactivateForOfficer, runImpulseEngageCard, runWarpEngageCard, runWarpFleeCard, promptShipCardDestination, promptWarpFleeStyle, resolveTalentStressActor, applyTalentStressCost, rollDataHasAnyRerollUsed } from "./combat-hud.js";
import { buildWeaponContext, refreshToolkitSpriteCache } from "./weapon-configs.js";
import { spawnEngineTrail } from "./engine-trail-vfx.js";
import { registerBreachTrailHooks } from "./breach-trail-vfx.js";
registerBreachTrailHooks(
  token => CombatHUD._startBreachTrailFX(token),
  token => CombatHUD._stopBreachTrailFX(token),
);
import {
  DEFLECTOR_VFX_ACTION,
  STOP_DEFLECTOR_VFX_ACTION,
  playDeflectorEffect,
  stopDeflectorEffect,
} from "./deflector-vfx.js";
import { registerConditionHooks } from "./token-conditions.js";
import { buildPlayerRollCardHtml, openNpcRoller, openPlayerRoller } from "./npc-roller.js";
import { applyAssistPendingRequest } from "./assist-pending.js";
import {
  onTurnChanged, onRoundChanged, reconcileActivations, endBraceForImpactTurn,
  initiativeEnabled as turnOrderEnabled,
  applyTurnOrderSpend, setActionUsed, getExtraActionDifficulty,
} from "./combat/initiative-order.js";
import { registerInitiativeTrackerUI } from "./combat/initiative-tracker-ui.js";
import { registerShipTurnMarker } from "./combat/initiative-turn-marker.js";
// Importing these registers their tabs on the shared spawn window, in strip
// order — transporter, ships, Q.
import { openTransporter, registerTransporterSettings } from "./transporter.js";
import { receiveTransporterShader, teardownTransporterShaderPlayback } from "./transporter-shader-playback.js";
import { TransporterVFX } from "./transporter-vfx.js";
import { TRANSPORTER_SHADER_ACTION } from "./transporter-shader-config.js";
import { openShipSpawner } from "./ship-spawner.js";
import { openQSpawner } from "./q-spawner.js";
import { openSpawnWindow } from "./spawn-window.js";
import { playNativeQSceneFlash } from "./q-vfx.js";
import { ToolkitWidget } from "./toolkit-widget.js";
import { SfxWidget } from "./sfx-widget.js";
import { ToolkitPoolTracker } from "./toolkit-pool-tracker.js";
import { TraitManager } from "./trait-manager.js";
import { LcarsActionRing } from "./lcars-action-ring.js";
import { registerTraitItemSheetFields } from "./trait-item-sheet.js";
import { getCrewManifest, STATION_SLOTS, getAssignedShips, setAssignedShips, normalizeAssignedShips, readOfficerStats, openCrewManifest, findOfficerStation, stationLabel, SHIP_CREW_ACTION, applyShipCrewRequest } from "./crew-manifest.js";
import { registerShipCrewTab } from "./ship-crew-tab.js";
import { registerSquadInitiative } from "./squad-initiative.js";
import { registerSquadTasks } from "./squad-tasks.js";
import { registerSquadHover } from "./squad-hover.js";
import { squadIdOf } from "./squad.js";
import { registerTosSheetTheme, refreshTosSheets, sheetSkinOf, LCARS_SHEET_SKINS } from "./tos-sheet-theme.js";
import { getLcTokens, getActiveLcThemeKey, migrateRetiredThemes, withBaseLcTheme, withLcTheme } from "./lcars-theme.js";
import { lcarsChatCard } from "./chat-card-frame.js";
import { registerElevationRuler } from "./elevation-ruler.js";
import { applyWildcardName } from "./wildcard-namer.js";
import { ZoneOverlay } from "./zone-layer.js";
import { ZoneEditState, ZoneToolbar } from "./zone-editor.js";
import { getSceneZones, getZoneAtPoint, getZoneMeasurement } from "./zone-data.js";
import {
  isDynamicZonesEnabled, getDynamicZoneDistanceBetweenPoints,
  getDefaultDynamicZoneRadius, getRangeContext, measureMovement, isMovementMeasured,
} from "./zone-dynamic.js";
import { registerZoneTokenConfig } from "./zone-token-config.js";
import { registerRegionPadConfig } from "./region-pad-config.js";
import { registerRegionSplineTool } from "./region-spline-tool.js";
import { registerWarpViewscreenBehavior } from "./warp-viewscreen-behavior.js";
import { registerRegionTerrainBehaviors } from "./region-terrain-behaviors.js";
import { registerWaterSurfaceBehavior } from "./water-surface-behavior.js";
import { registerStormVortexBehavior } from "./storm-vortex-behavior.js";
import { registerSpatialAnomalyBehavior } from "./spatial-anomaly-behavior.js";
import { registerAnomalyTransit } from "./anomaly-transit.js";
import { registerWaterWake } from "./water-wake-vfx.js";
import { registerRandomTeleportBehavior } from "./random-teleport-behavior.js";
import { registerDoorLightBehavior } from "./door-light-behavior.js";
import { registerRegionLogicBehavior } from "./region-logic-behavior.js";
import { registerRegionLogicEditor } from "./region-logic-editor.js";
import { registerLightToggleSound } from "./light-toggle-sound.js";
import { registerForcefieldVfx, flareForcefield } from "./forcefield-vfx.js";
import { registerForcefieldConfig } from "./forcefield-config.js";
import { isActiveGM, SET_ACTIVE_GM_ACTION, handleSetActiveGmRequest } from "./gm-authority.js";
import { REVEAL_FLAG } from "./region-terrain.js";
import { CLOAK_HIT_SHIMMER_ACTION, playCloakHitShimmer } from "./cloak-hit-vfx.js";
import { registerSensorContacts, syncSensorContactMarkers, resolveSensorReveal, resolveSensorSweep } from "./sensor-contacts.js";
import { WarpViewscreenPanel } from "./warp-viewscreen-panel.js";
import { SceneWarpPanel } from "./scene-warp-panel.js";
import {
  syncSceneWarp,
  detachSceneWarp,
  rebuildSceneWarpFrame,
  registerSceneWarpDiceCoordination,
} from "./scene-warp-vfx.js";
import {
  isSceneHeadingLocked,
  isSceneAtFullWarp,
  isShipToken,
  sceneShipTokens,
  registerSceneWarpCache,
} from "./scene-warp.js";
import { registerStarfieldSettingsCache } from "./starfield-common.js";
import { registerTokenToolkitHud } from "./token-toolkit-hud.js";
import { registerAppearance, handleAppearanceRequest, applyLook, setWorn, applyMimic, endMimic, storeMimicForm, APPEARANCE_SOCKET_ACTION } from "./appearance.js";
import { registerAppearanceSheet } from "./appearance-sheet.js";
import { registerAppearanceHud } from "./appearance-hud.js";
import { openAppearanceManager } from "./appearance-manager.js";
import { registerVnStage, describeCast as describeVnCast } from "./vn-stage.js";
import { registerVnStagePanel, toggleVnStagePanel, addStageActor, patchStageEntry, clearStage } from "./vn-stage-panel.js";
import { normalizeMode as normalizeVnMode } from "./vn-stage-data.js";
import { pickArt } from "./art-browser.js";
import { openTokenMaker } from "./token-maker.js";
import { registerStarfleetRings } from "./starfleet-ring.js";
import { registerEmblemSettings } from "./token-emblems.js";
import { registerTrekFx } from "./trek-fx.js";
import { playNativeWarpFlash, playWarpChargeGlow, stopWarpChargeGlow } from "./warp-jump-vfx.js";
import { playWarpStretch, stopWarpStretch, registerWarpStretch } from "./warp-stretch-vfx.js";
import { registerRingDustWake } from "./ring-dust-wake-vfx.js";
import { shipHasWarpEffectChoice } from "./warp-effect-styles.js";
import {
  SHIP_BEAM_VFX_ACTION,
  playNativeTracerBetweenPoints,
  playShipBeamVfxFromSocket,
} from "./native-weapon-vfx.js";
import { GROUND_PHASER_VFX_ACTION, playGroundPhaserVfxFromSocket } from "./ground-phaser-vfx.js";
import { GROUND_ENERGY_VFX_ACTION, playGroundEnergyVfxFromSocket } from "./ground-energy-vfx.js";
import { GROUND_MELEE_VFX_ACTION, playGroundMeleeVfxFromSocket } from "./ground-melee-vfx.js";
import { GROUND_GOO_VFX_ACTION, playGroundGooVfxFromSocket } from "./ground-goo-vfx.js";
import { CHANGELING_WHIP_VFX_ACTION, playChangelingWhipVfxFromSocket } from "./changeling-whip-vfx.js";
import { BOLT_TRAVEL_VFX_ACTION, playBoltTravelLocal } from "./bolt-travel-vfx.js";
import { registerGroundWeaponItemSheetFields } from "./ground-weapon-item-sheet.js";
import {
  playShieldBubbleLocal,
  registerShieldBubbleVfxHooks,
  testShieldBubble,
} from "./shield-bubble-vfx.js";
import {
  registerShieldIdleVfxHooks,
  testShieldIdle,
} from "./shield-idle-vfx.js";
import { registerPersonalShieldVfxHooks } from "./personal-shield-vfx.js";
import { registerWearableLight } from "./wearable-light.js";
import { registerGearDamageCardButton, registerGearRepairRequests, registerGearDamageTraits, registerGrenadeTools } from "./gear-damage-ui.js";
import { registerComplicationCards } from "./complication-card.js";
import { playTorpedoTravelLocal } from "./torpedo-travel-vfx.js";
import { registerTokenElevationDisplay } from "./token-elevation-display.js";
import { registerTokenSelectGlow } from "./token-select-glow.js";
import { ZoneDragRuler } from "./zone-drag-ruler.js";
import { ZoneMovementLog } from "./zone-movement-log.js";
import { ZoneHazard } from "./zone-hazard.js";
import { ZoneVisibility, registerZoneVisibilityWrap } from "./zone-visibility.js";
import { ZoneMonitor } from "./zone-monitor.js";
import {
  createCharacterCreatorActorAsGM,
  openCharacterCreator,
  resolveCharacterCreatorActorCreationResponse,
} from "./character-creator.js";
import { cleanHardWrappedParagraphs, openTextFormatter } from "./text-formatter.js";
import {
  startOpposedTask,
  startGroundCombatOpposedTask,
  startStarshipCombatOpposedTask,
  wireOpposedTaskCard,
  applyOpposedRollResult,
} from "./opposed-task.js";
// openOpposedTaskSetup now opens the Task Maker on its Opposed Task tab.
import { applyExtendedTaskExtraWork, applyExtendedTaskIntervalExhaust, applyExtendedTaskIntervalSpend, applyExtendedTaskResult, openOpposedTaskSetup, openTaskMakerSetup, wireTaskRequestCard } from "./task-maker.js";
import { clearTokenLocalHullDecals, registerHullDecals } from "./hull-decals.js";
import { registerMomentumSpend } from "./momentum-spend.js";
import { registerMomentumTracker, decrementTracker, endTracker, _gmCreateTracker, setTrackerBucket, promptAddBonusMomentum, addBonusMomentum, openOverflowTracker } from "./momentum-tracker.js";
import { setPool } from "./pool-service.js";
import {
  createStarSystemActor,
  migrateStarSystemCompositeImages,
  openStarSystemSheet,
  openStarSystemTypeInfoPrompt,
  registerStarSystemActorDirectoryHooks,
  registerStarSystemActorSheet,
  repairStarSystemSheetBindings,
} from "./star-system-sheet.js";
import { registerStarSystemMapHover } from "./star-system-scene.js";
import { noteVfxReceived, registerVfxDiagnostics, resetVfxCounters, vfxCounters, vfxDrop } from "./vfx-diagnostics.js";
import { beamShaderAvailable } from "./beam-shader.js";

function getShipCardAllowedUserIds(message, payload = {}) {
  const toolkitFlags = message?.flags?.["sta2e-toolkit"] ?? {};
  if (Object.prototype.hasOwnProperty.call(toolkitFlags, "allowedUserIds")) {
    return Array.isArray(toolkitFlags.allowedUserIds) ? toolkitFlags.allowedUserIds : [];
  }

  const actor = canvas?.tokens?.get(payload.tokenId)?.actor
    ?? game.actors.get(payload.actorId)
    ?? null;
  if (!actor) return [];

  return game.users
    .filter(user => !user.isGM && actor.testUserPermission?.(user, "OWNER"))
    .map(user => user.id);
}

function getShipCardActorAccess(payload = {}) {
  const actor = canvas?.tokens?.get(payload.tokenId)?.actor
    ?? game.actors.get(payload.actorId)
    ?? null;
  if (!actor) return { actor: null, canUse: game.user.isGM };

  const isShip = actor.system?.systems !== undefined;
  const isNpc  = isShip
    ? CombatHUD.isNpcShip(actor)
    : CombatHUD.isGroundNpcActor(actor);

  return {
    actor,
    isNpc,
    canUse: game.user.isGM || (actor.isOwner && !isNpc),
  };
}

function getShipCardUserAccess(message, payload = {}, userId = game.user.id) {
  const actorAccess = getShipCardActorAccess(payload);
  const toolkitFlags = message?.flags?.["sta2e-toolkit"] ?? {};
  const hasExplicitAllowedUsers = Object.prototype.hasOwnProperty.call(toolkitFlags, "allowedUserIds");
  const allowedUserIds = getShipCardAllowedUserIds(message, payload);
  const requestingUser = game.users.get(userId);
  const fallbackCanUse = requestingUser?.isGM || (
    !!actorAccess.actor
    && !actorAccess.isNpc
    && actorAccess.actor.testUserPermission?.(requestingUser, "OWNER")
  );

  return {
    actor: actorAccess.actor,
    isNpc: actorAccess.isNpc,
    allowedUserIds,
    canUse: requestingUser?.isGM || (hasExplicitAllowedUsers
      ? allowedUserIds.includes(userId)
      : !!fallbackCanUse),
  };
}

/**
 * Tell the user who asked for a talent why the GM client refused it. A silent bail-out
 * leaves them staring at an unchanged card with no idea the cost was never paid.
 */
function whisperTalentRefusal(requesterUserId, reason) {
  console.warn(`STA2e Toolkit | Make Your Own Luck refused: ${reason}`);
  const recipients = [requesterUserId, ...game.users.filter(u => u.isGM).map(u => u.id)]
    .filter((id, i, arr) => id && arr.indexOf(id) === i);
  ChatMessage.create({
    content: `<p><strong>Make Your Own Luck</strong> — ${reason}</p>`,
    whisper: recipients,
  }).catch(e => console.error("STA2e Toolkit | talent refusal whisper failed:", e));
}

function canUserStartGroundOpposedTask(opts = {}, userId = game.user.id) {
  const requestingUser = game.users.get(userId);
  if (requestingUser?.isGM) return true;

  const attackerToken = opts.attackerTokenId ? canvas?.tokens?.get(opts.attackerTokenId) : null;
  const attackerActor = attackerToken?.actor ?? game.actors.get(opts.attackerActorId);
  if (!requestingUser || !attackerActor) return false;

  return attackerActor.testUserPermission?.(requestingUser, "OWNER")
    || attackerToken?.document?.testUserPermission?.(requestingUser, "OWNER")
    || false;
}

function applyShipCardLockToDom(messageId, flags = {}) {
  if (!messageId) return;
  const roots = document.querySelectorAll(`[data-message-id="${messageId}"]`);
  if (!roots.length) return;

  const impulseLocked = !!flags.impulseEngageConsumed;
  const warpLockState = flags.warpEngageConsumedAction ?? null;

  roots.forEach(root => {
    if (impulseLocked) {
      root.querySelectorAll(".sta2e-impulse-engage").forEach(btn => {
        btn.disabled = true;
        btn.style.opacity = "0.5";
        btn.textContent = "✓ ENGAGED";
      });
    }

    if (warpLockState) {
      root.querySelectorAll(".sta2e-warp-engage, .sta2e-warp-flee").forEach(btn => {
        btn.disabled = true;
        btn.style.opacity = "0.5";
      });
      root.querySelectorAll(".sta2e-warp-engage").forEach(btn => {
        btn.textContent = warpLockState === "engage" ? "✓ ENGAGED" : "⚡ ENGAGE";
      });
      root.querySelectorAll(".sta2e-warp-flee").forEach(btn => {
        btn.textContent = warpLockState === "flee" ? "✓ FLED" : "🚀 FLEE";
      });
    }
  });
}

function applyShipCardAccessToDom(messageId, flags = {}) {
  if (!messageId) return;
  if (game.user.isGM) return;
  if (!Object.prototype.hasOwnProperty.call(flags, "allowedUserIds")) return;

  const allowedUserIds = flags.allowedUserIds ?? [];
  if (allowedUserIds.includes(game.user.id)) return;

  const roots = document.querySelectorAll(`[data-message-id="${messageId}"]`);
  if (!roots.length) return;

  roots.forEach(root => {
    root.querySelectorAll(".sta2e-impulse-engage, .sta2e-warp-engage, .sta2e-warp-flee")
      .forEach(btn => btn.remove());
  });
}

function applyShipCardAccessToHtml(html, flags = {}) {
  if (game.user.isGM) return;
  if (!Object.prototype.hasOwnProperty.call(flags, "allowedUserIds")) return;

  const allowedUserIds = flags.allowedUserIds ?? [];
  if (allowedUserIds.includes(game.user.id)) return;

  html.querySelectorAll(".sta2e-impulse-engage, .sta2e-warp-engage, .sta2e-warp-flee")
    .forEach(btn => btn.remove());
}

function applyShipCardLockToHtml(html, flags = {}) {
  const impulseLocked = !!flags.impulseEngageConsumed;
  const warpLockState = flags.warpEngageConsumedAction ?? null;

  if (impulseLocked) {
    html.querySelectorAll(".sta2e-impulse-engage").forEach(btn => {
      btn.disabled = true;
      btn.style.opacity = "0.5";
      btn.textContent = "✓ ENGAGED";
    });
  }

  if (warpLockState) {
    html.querySelectorAll(".sta2e-warp-engage, .sta2e-warp-flee").forEach(btn => {
      btn.disabled = true;
      btn.style.opacity = "0.5";
    });
    html.querySelectorAll(".sta2e-warp-engage").forEach(btn => {
      btn.textContent = warpLockState === "engage" ? "✓ ENGAGED" : "⚡ ENGAGE";
    });
    html.querySelectorAll(".sta2e-warp-flee").forEach(btn => {
      btn.textContent = warpLockState === "flee" ? "✓ FLED" : "🚀 FLEE";
    });
  }
}

// ---------------------------------------------------------------------------
// init — register settings first
// ---------------------------------------------------------------------------

function _canWriteWorldSettings() {
  return game.permissions?.SETTINGS_MODIFY?.includes(game.user.role) ?? game.user.isGM;
}

// The designated active GM (gm-authority.js), falling back to the lowest-id
// connected GM. Assistant GMs never execute privileged socket work.
function _isResponsibleGM() {
  return isActiveGM(game.user);
}

// Assigned partway through the `ready` hook below; used by emitToolkitSocket.
let _toolkitSocketHandler = null;

// ── Socket subscription ──────────────────────────────────────────────────────
//
// The SUBSCRIPTION is made in `init` (below) and is deliberately decoupled from
// the handler it forwards to. It used to be `game.socket.on(...)` at the very
// end of the `ready` hook — roughly 1160 lines in, past twelve constructors and
// the whole chat-card wiring, with no try/catch. Anything that threw before it
// on one client left that client PERMANENTLY UNSUBSCRIBED: it drew its own
// effects and emitted fine, but silently received no broadcast VFX for the rest
// of the session, with nothing in the console tying the two together. That is
// exactly the shape of "the player who wasn't firing couldn't see it".
//
// Subscribing first and queueing until the handler exists means no amount of
// breakage further down `ready` can cost a client its inbound effects.
const _pendingSocketMsgs = [];
// A client stuck without a handler is already broken; the queue is here so the
// first few messages of a slow start are not lost, not to buffer a session.
const PENDING_SOCKET_MAX = 50;

function _runToolkitSocketHandler(msg) {
  // The handler is async and `game.socket.on` attaches no catch, so without
  // this a throw in any un-wrapped branch becomes a bare unhandled rejection.
  Promise.resolve(_toolkitSocketHandler(msg)).catch(err =>
    console.error("STA2e Toolkit | socket handler failed:", msg?.action, err));
}

function _dispatchToolkitSocket(msg) {
  if (typeof _toolkitSocketHandler === "function") {
    _runToolkitSocketHandler(msg);
    return;
  }
  if (_pendingSocketMsgs.length >= PENDING_SOCKET_MAX) _pendingSocketMsgs.shift();
  _pendingSocketMsgs.push(msg);
}

/**
 * Is this broadcast effect for the scene this client is looking at?
 *
 * A message with no `sceneId` predates the stamp and is always drawn. The
 * mismatch is traced rather than silently swallowed — "I saw nothing" and "I
 * was on another scene" are otherwise indistinguishable from the console.
 */
function _vfxSceneOk(msg) {
  if (!msg.sceneId || msg.sceneId === canvas?.scene?.id) return true;
  vfxDrop(msg.action, "scene-mismatch", { sent: msg.sceneId, viewing: canvas?.scene?.id ?? null });
  return false;
}

/**
 * Resolve a token this client must have on canvas to draw a token-anchored
 * effect. Unlike the point-to-point effects (beams, flashes, tracers), these
 * carry an id rather than coordinates and simply cannot be drawn without it.
 */
function _vfxToken(msg) {
  const tok = canvas?.tokens?.get(msg.tokenId);
  if (!tok) vfxDrop(msg.action, "token-not-on-canvas", { tokenId: msg.tokenId ?? null });
  return tok ?? null;
}

// ── VFX self-test ────────────────────────────────────────────────────────────

// Replies to the most recent `vfxPing`, keyed by user id. Only ever read by the
// client that sent the ping.
const _vfxPongs = new Map();

const VFX_PING_WAIT_MS = 2500;

function _vfxRow(LC, label, value, bad = false) {
  const colour = bad ? LC.red : LC.text;
  return `<div style="display:flex;justify-content:space-between;gap:8px;">
    <span style="opacity:.75;">${label}</span>
    <span style="color:${colour};font-weight:${bad ? 700 : 400};">${value}</span>
  </div>`;
}

/**
 * Ping every connected client and report who can actually draw broadcast VFX.
 *
 * The headline result is the SILENT client: a user who does not answer has no
 * live subscription on the toolkit socket, which means they have been quietly
 * missing every broadcast effect — beams, trails, warp flashes — for the whole
 * session, while their own actions looked completely normal to them. That is
 * indistinguishable from "the animation is broken" without this.
 */
async function diagnoseVfx() {
  // Resolved here, not at module load — the theme follows the active campaign.
  const LC = getLcTokens();
  _vfxPongs.clear();
  resetVfxCounters();

  game.socket.emit("module.sta2e-toolkit", { action: "vfxPing", fromUserId: game.userId });
  // Answer for ourselves too — sockets never loop back.
  _runToolkitSocketHandler({ action: "vfxPing", fromUserId: game.userId });

  await new Promise(resolve => setTimeout(resolve, VFX_PING_WAIT_MS));

  const active = (game.users?.contents ?? []).filter(u => u?.active);
  const silent = active.filter(u => !_vfxPongs.has(u.id));
  const answered = active.filter(u => _vfxPongs.has(u.id));
  const myScene = canvas?.scene?.id ?? null;

  const blocks = [];

  if (silent.length) {
    blocks.push(`<div style="border:1px solid ${LC.red};padding:6px;margin-bottom:8px;">
      <div style="color:${LC.red};font-weight:700;margin-bottom:4px;">NO RESPONSE — ${silent.length} client(s)</div>
      <div style="font-size:11px;opacity:.85;margin-bottom:4px;">
        The module's socket listener is not active for these users. They are receiving
        NO broadcast effects at all. Ask them to reload (F5) and check their browser
        console for a STA 2e Toolkit startup error.
      </div>
      <div>${silent.map(u => _escapeHtml(u.name)).join(", ")}</div>
    </div>`);
  }

  for (const user of answered) {
    const r = _vfxPongs.get(user.id);
    const sceneMismatch = r.viewedSceneId !== myScene;
    const rows = [
      _vfxRow(LC, "Scene", r.viewedSceneName ?? "—", sceneMismatch),
      _vfxRow(LC, "Canvas ready", r.canvasReady ? "yes" : "no", !r.canvasReady),
      _vfxRow(LC, "PIXI", r.hasPIXI ? "yes" : "no", !r.hasPIXI),
      _vfxRow(LC, "Sequencer", r.hasSequencer ? "yes" : "no — no torpedoes/bolts", !r.hasSequencer),
      _vfxRow(LC, "Beam shader", r.shaderAvailable === null ? "?" : (r.shaderAvailable ? "yes" : "no — falls back to strokes")),
      _vfxRow(LC, "Module version", r.moduleVersion ?? "—", r.moduleVersion !== game.modules?.get("sta2e-toolkit")?.version),
    ];
    const drops = Object.entries(r.dropped ?? {});
    if (drops.length) {
      rows.push(_vfxRow(LC, "Dropped", drops.map(([k, v]) => `${k} x${v}`).join(", "), true));
    }
    blocks.push(`<div style="border:1px solid ${LC.primary};padding:6px;margin-bottom:6px;">
      <div style="color:${LC.primary};font-weight:700;margin-bottom:4px;">
        ${_escapeHtml(r.userName)}${r.isGM ? " (GM)" : ""}
      </div>
      <div style="display:grid;gap:2px;font-size:11px;">${rows.join("")}</div>
    </div>`);
  }

  const body = `<div style="font-size:11px;opacity:.8;margin-bottom:8px;">
      ${answered.length} of ${active.length} connected client(s) answered.
      A scene shown in red is one this user is not viewing — effects for your
      current scene are correctly skipped there.
    </div>${blocks.join("")}`;

  const html = lcarsChatCard({
    title: "VFX Diagnostics",
    accent: silent.length ? LC.red : LC.primary,
    body,
    legacy: () => `<div style="border:1px solid ${LC.primary};padding:8px;">
      <div style="color:${LC.primary};font-weight:700;margin-bottom:6px;">VFX DIAGNOSTICS</div>${body}
    </div>`,
  });

  await ChatMessage.create({
    content: html,
    whisper: [game.userId],
  });

  return { silent: silent.map(u => u.name), answered: Object.fromEntries(_vfxPongs) };
}

let _socketSubscribed = false;

/**
 * Subscribe to the toolkit channel. Idempotent, and safe to call from `init`
 * before `ready` has built the handler — `_dispatchToolkitSocket` queues until
 * then. Returns whether this client is now listening.
 */
function _subscribeToolkitSocket() {
  if (_socketSubscribed) return true;
  try {
    game.socket.on("module.sta2e-toolkit", _dispatchToolkitSocket);
    _socketSubscribed = true;
  } catch (err) {
    console.error("STA2e Toolkit | could not subscribe to the module socket:", err);
  }
  return _socketSubscribed;
}

/** Replay anything that arrived before the handler was built. */
function _drainPendingSocketMsgs() {
  if (!_pendingSocketMsgs.length) return;
  console.warn(`STA2e Toolkit | replaying ${_pendingSocketMsgs.length} socket message(s) received during startup`);
  const queued = _pendingSocketMsgs.splice(0, _pendingSocketMsgs.length);
  for (const msg of queued) _runToolkitSocketHandler(msg);
}

// Foundry sockets never deliver a message back to the emitting client. Any
// action gated on the responsible GM therefore silently does nothing when the
// responsible GM is the one who clicked — the exact situation in solo-GM local
// testing. This wrapper emits for the other clients AND runs the handler
// locally when this client is itself the responsible GM.
function emitToolkitSocket(msg) {
  game.socket.emit("module.sta2e-toolkit", msg);
  if (_isResponsibleGM() && typeof _toolkitSocketHandler === "function") {
    _runToolkitSocketHandler(msg);
  }
}

Hooks.once("init", () => {
  console.log("STA 2e Toolkit | Initializing");

  // FIRST, before anything that could throw. See the note on
  // `_dispatchToolkitSocket` — losing this subscription costs a client every
  // broadcast effect for the session, silently. Wrapped because the whole point
  // is that nothing here can take the rest of init down with it; `ready`
  // re-attempts if this somehow did not take.
  _subscribeToolkitSocket();

  registerSettings();
  registerVfxDiagnostics();
  registerTractorBeamVfxHooks();
  registerShieldBubbleVfxHooks();
  registerShieldIdleVfxHooks();
  registerPersonalShieldVfxHooks();
  registerWearableLight();
  registerGearDamageCardButton();
  registerGearRepairRequests();
  registerGearDamageTraits();
  registerGrenadeTools();
  registerComplicationCards();
  registerTransporterSettings();
  registerMomentumSpend();
  registerMomentumTracker();
  registerZoneTokenConfig();
  // Memoise the per-frame settings reads both star renderers make, and thin the
  // scene field while Dice So Nice has a second WebGL context on screen.
  registerStarfieldSettingsCache();
  registerSceneWarpCache();
  registerSceneWarpDiceCoordination();
  registerSceneEffectHooks();
  registerHazardVfxHooks();
  registerConsoleEffectHooks();
  registerCoolantLeakHooks();
  registerRegionPadConfig();
  registerRegionSplineTool();
  registerWarpViewscreenBehavior();
  registerRegionTerrainBehaviors();
  registerWaterSurfaceBehavior();
  registerStormVortexBehavior();
  registerSpatialAnomalyBehavior();
  registerAnomalyTransit();
  registerRandomTeleportBehavior();
  registerDoorLightBehavior();
  registerRegionLogicBehavior();
  registerRegionLogicEditor();
  registerLightToggleSound();
  registerForcefieldVfx();
  registerForcefieldConfig();
  registerSensorContacts();
  registerTokenToolkitHud();
  registerAppearance();
  registerAppearanceSheet();
  registerAppearanceHud();
  registerVnStage();
  registerVnStagePanel();
  registerStarfleetRings();
  registerEmblemSettings();
  registerTrekFx();
  registerHullDecals();
  registerTraitItemSheetFields();
  registerGroundWeaponItemSheetFields();
  registerInitiativeTrackerUI();
  registerShipTurnMarker();
  registerStarSystemActorSheet();
  registerStarSystemActorDirectoryHooks();
  registerStarSystemMapHover();

  // ── Keybinding: toggle Combat HUD on selected token ───────────────────────
  game.keybindings.register("sta2e-toolkit", "toggleCombatHud", {
    name:     "STA2E.Keybinding.ToggleCombatHud.Name",
    hint:     "STA2E.Keybinding.ToggleCombatHud.Hint",
    editable: [{ key: "KeyH", modifiers: ["Shift"] }],
    onDown:   () => _combatHudToggle(),
    restricted: false,
  });

  // Opens on whichever tab was last in front — Transporter or Ship Spawner.
  game.keybindings.register("sta2e-toolkit", "openTransporter", {
    name:       "STA2E.Keybinding.OpenTransporter.Name",
    hint:       "STA2E.Keybinding.OpenTransporter.Hint",
    editable:   [{ key: "KeyB", modifiers: ["Shift"] }],
    onDown:     () => { if (game.user.isGM) openSpawnWindow(); },
    restricted: true,
  });

  game.keybindings.register("sta2e-toolkit", "openSocialOpposedTask", {
    name:       "STA2E.Keybinding.OpenSocialOpposedTask.Name",
    hint:       "STA2E.Keybinding.OpenSocialOpposedTask.Hint",
    editable:   [{ key: "KeyO", modifiers: ["Shift"] }],
    onDown:     () => { if (game.user.isGM) openOpposedTaskSetup({ kind: "social" }); },
    restricted: true,
  });

  game.keybindings.register("sta2e-toolkit", "openTaskMaker", {
    name:       "STA2E.Keybinding.OpenTaskMaker.Name",
    hint:       "STA2E.Keybinding.OpenTaskMaker.Hint",
    editable:   [{ key: "KeyM", modifiers: ["Shift"] }],
    onDown:     () => { if (game.user.isGM) openTaskMakerSetup(); },
    restricted: true,
  });

  game.keybindings.register("sta2e-toolkit", "toggleSceneWarp", {
    name:       "STA2E.Keybinding.ToggleSceneWarp.Name",
    hint:       "STA2E.Keybinding.ToggleSceneWarp.Hint",
    editable:   [{ key: "KeyW", modifiers: ["Shift"] }],
    onDown:     () => { if (game.user.isGM) game.sta2eToolkit?.sceneWarpPanel?.toggle(); },
    restricted: true,
  });

  game.keybindings.register("sta2e-toolkit", "toggleZoneEditor", {
    name:       "STA2E.Keybinding.ToggleZoneEditor.Name",
    hint:       "STA2E.Keybinding.ToggleZoneEditor.Hint",
    editable:   [{ key: "KeyZ", modifiers: ["Shift"] }],
    onDown:     () => {
      console.log("STA2e | toggleZoneEditor hotkey fired — isGM:", game.user.isGM, "sta2eToolkit:", game.sta2eToolkit, "zoneToolbar:", game.sta2eToolkit?.zoneToolbar);
      if (game.user.isGM) game.sta2eToolkit?.zoneToolbar?.toggle();
    },
    restricted: true,
  });
});

// ── Slash command: /opposed ─ opens the Opposed Task setup dialog ─────────────
// GM-only.  Accepts optional args:
//   /opposed                   → setup dialog, defaults
//   /opposed social            → setup dialog pre-set to social kind
//   /opposed skill "Task Name" → setup dialog with kind + task name prefilled
// Shared parser + launcher — used by both the chatMessage hook (v13 classic)
// and the chatInput pre-send catch (v13+ alternate).  Returns true when the
// message was a /opposed command and should be suppressed.
function _handleOpposedChatCommand(rawMessage) {
  if (typeof rawMessage !== "string") return false;
  const trimmed = rawMessage.trim();
  if (!/^\/opposed(\s|$)/i.test(trimmed)) return false;

  if (!game.user.isGM) {
    ui.notifications.warn("STA2e Toolkit: Only the GM can open the Opposed Task dialog.");
    return true;
  }

  const rest = trimmed.replace(/^\/opposed\s*/i, "");
  const prefill = {};
  const kindMatch = rest.match(/^(social|skill|stealth|custom)\b/i);
  if (kindMatch) prefill.kind = kindMatch[1].toLowerCase();
  const nameMatch = rest.match(/"([^"]+)"|'([^']+)'/);
  if (nameMatch) prefill.taskName = nameMatch[1] ?? nameMatch[2];

  openOpposedTaskSetup(prefill);
  return true;
}

// v13 classic chatMessage hook — fires before the message is processed.
// Returning false prevents the default chat echo.
Hooks.on("chatMessage", (_chatLog, message) => {
  if (_handleOpposedChatCommand(message)) return false;
});

// v13+ safety net: intercept the raw textarea input on Enter so a /opposed
// command is caught even if Foundry's chat-command parser has changed in a
// way that bypasses the chatMessage hook.  Idempotent with the hook above.
Hooks.once("ready", () => {
  const _textarea = document.querySelector("#chat-message, textarea[name=\"chat-message\"]");
  if (!_textarea) return;
  _textarea.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    const val = _textarea.value ?? "";
    if (!/^\s*\/opposed(\s|$)/i.test(val)) return;
    // Let the hook do the work if it's going to; also call the handler directly
    // in case the hook doesn't fire.  _handleOpposedChatCommand is idempotent
    // (it only opens the dialog, which is a GM-owned user action).
    if (_handleOpposedChatCommand(val)) {
      e.preventDefault();
      e.stopPropagation();
      _textarea.value = "";
    }
  }, true);  // capture phase — beats the system's own Enter handler
});

// ── Shared Combat HUD toggle logic ───────────────────────────────────────────
function _combatHudToggle() {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud) return;
  const token = canvas.tokens?.controlled[0];
  if (combatHud._el?.style.display !== "none" && combatHud._token) {
    combatHud.forceClose();
  } else if (token?.actor) {
    combatHud.open(token);
  } else {
    ui.notifications.warn(game.i18n.localize("STA2E.Notifications.SelectTokenFirst"));
  }
}

function _addCharacterCreatorActorDirectoryButton(_app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0] ?? html;
  if (!root) return;

  const actions = root.querySelector(".directory-header .header-actions")
    ?? root.querySelector(".header-actions")
    ?? root.querySelector(".directory-header");
  if (actions && !root.querySelector(".sta2e-open-character-creator-directory")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sta2e-open-character-creator-directory";
    button.innerHTML = '<i class="fas fa-user-astronaut"></i><span>Character Creator</span>';
    button.title = "Open STA2e Character Creator";
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      openCharacterCreator();
    });

    actions.appendChild(button);
  }

  _addCharacterCreatorFolderButtons(root);
}

function _folderContextElement(element) {
  return element instanceof HTMLElement ? element : element?.[0] ?? element;
}

function _actorFolderFromContextElement(element) {
  const root = _folderContextElement(element);
  const folderElement = root?.closest?.("[data-folder-id], [data-document-id], [data-entry-id], [data-folder], .folder")
    ?? root;
  const folderId = folderElement?.dataset?.folderId
    ?? folderElement?.dataset?.documentId
    ?? folderElement?.dataset?.entryId
    ?? folderElement?.dataset?.folder
    ?? folderElement?.dataset?.id
    ?? "";
  const folder = game.folders.get(folderId) ?? game.folders.find?.(f => f.id === folderId) ?? null;
  return folder?.type === "Actor" ? folder : null;
}

function _addCharacterCreatorFolderContextOption(options) {
  if (!Array.isArray(options)) return;
  if (options.some(option => option?.label === "STA2e Character Creator" || option?.name === "STA2e Character Creator")) return;

  const canOpenForFolder = element => !!_actorFolderFromContextElement(element);
  const openForFolder = element => {
    const folder = _actorFolderFromContextElement(element);
    if (!folder) return;
    openCharacterCreator({ folderId: folder.id });
  };

  options.push({
    name: "STA2e Character Creator",
    label: "STA2e Character Creator",
    icon: '<i class="fa-solid fa-user-astronaut"></i>',
    condition: canOpenForFolder,
    visible: canOpenForFolder,
    callback: openForFolder,
    onClick: (_event, element) => openForFolder(element),
  });
}

function _characterCreatorFolderContextHook(...args) {
  _addCharacterCreatorFolderContextOption(args.find(arg => Array.isArray(arg)));
}

function _addCharacterCreatorFolderButtons(root) {
  root.querySelectorAll(".directory-item.folder[data-folder-id] > .folder-header").forEach(header => {
    if (header.querySelector(".sta2e-folder-character-creator")) return;
    const folder = _actorFolderFromContextElement(header);
    if (!folder) return;

    const createEntryButton = header.querySelector(".create-entry");
    if (!createEntryButton) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "create-button sta2e-folder-character-creator icon fa-solid fa-user-astronaut";
    button.dataset.tooltip = "Open STA2e Character Creator";
    button.setAttribute("aria-label", "Open STA2e Character Creator");
    button.title = "Open STA2e Character Creator";
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      openCharacterCreator({ folderId: folder.id });
    });

    createEntryButton.insertAdjacentElement("afterend", button);
  });
}

// ── Shared NPC Roller launcher ────────────────────────────────────────────────
async function _npcRollerLaunch() {
  // 1. If a token is selected and is a starship — open directly
  const controlled = canvas.tokens?.controlled[0];
  if (controlled?.actor?.system?.systems !== undefined) {
    openNpcRoller(controlled.actor, controlled);
    return;
  }

  // 2. Show a picker of ALL starship actors in the world directory
  const shipActors = game.actors.filter(a => a.system?.systems !== undefined);

  if (!shipActors.length) {
    ui.notifications.warn(game.i18n.localize("STA2E.Notifications.NoShipActors"));
    return;
  }

  let pickedActorId = shipActors[0].id;

  const options = shipActors
    .map(a => `<option value="${a.id}">${a.name}</option>`)
    .join("");

  const content = `
    <div style='padding:8px 0'>
      <label style='display:block;margin-bottom:6px;font-weight:bold;'>Select NPC Ship</label>
      <select id='sta2e-npc-actor-pick' style='width:100%;padding:4px;'>
        ${options}
      </select>
    </div>`;

  setTimeout(() => {
    const sel = document.getElementById("sta2e-npc-actor-pick");
    if (sel) {
      pickedActorId = sel.value;
      sel.addEventListener("change", e => { pickedActorId = e.target.value; });
    }
  }, 50);

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "NPC Ship Dice Roller" },
    content,
    buttons: [
      { action: "open", label: "Open Roller", icon: "fas fa-dice-d20", default: true },
      { action: "cancel", label: "Cancel", icon: "fas fa-times" },
    ],
  });

  if (result !== "open") return;

  const actor = game.actors.get(pickedActorId);
  if (!actor) return;

  const sceneToken = canvas.tokens?.placeables.find(t => t.actor?.id === actor.id) ?? null;
  openNpcRoller(actor, sceneToken);
}

let _vfxTestPanel = null;

function _openVfxTestPanel() {
  if (!game.user?.isGM) {
    ui.notifications.warn("STA2e Toolkit: Only the GM can open the VFX test panel.");
    return;
  }
  if (!_vfxTestPanel) _vfxTestPanel = new VFXTestPanel();
  _vfxTestPanel.render({ force: true });
}

// ── Scene Controls — single toggle button for the floating toolkit widget ─────
// One button in the token controls toggles the floating ToolkitWidget.
// v13: icon must be a FontAwesome class string.

Hooks.on("renderActorDirectory", _addCharacterCreatorActorDirectoryButton);
Hooks.on("getFolderContextOptions", _characterCreatorFolderContextHook);
Hooks.on("getActorDirectoryFolderContext", _characterCreatorFolderContextHook);
Hooks.on("getDocumentDirectoryFolderContext", _characterCreatorFolderContextHook);

Hooks.on("getSceneControlButtons", (controls) => {
  const tokenGroup = controls.tokens;
  if (!tokenGroup?.tools) return;

  tokenGroup.tools.sta2eWidget = {
    name:    "sta2eWidget",
    title:   game.i18n.localize("STA2E.SceneControl.Sta2eWidget.Title"),
    icon:    "fas fa-star-of-life",   // FA fallback — hidden via CSS, SVG shown via ::after
    button:  true,
    visible: true,
    order:   Object.keys(tokenGroup.tools).length,
    onChange: () => game.sta2eToolkit?.toolkitWidget?.toggle(),
  };

  // The SFX Board's own tab sits beside the hotbar, where other modules' UI
  // can cover it. This is a second way in that nothing can sit on top of.
  if (game.settings.get("sta2e-toolkit", "sfxWidgetEnabled") !== false) {
    tokenGroup.tools.sta2eSfxBoard = {
      name:    "sta2eSfxBoard",
      title:   game.i18n.localize("STA2E.SceneControl.SfxBoard.Title"),
      icon:    "fas fa-volume-high",
      button:  true,
      visible: true,
      order:   Object.keys(tokenGroup.tools).length,
      onChange: () => game.sta2eToolkit?.sfxWidget?.toggleFromControls(),
    };
  }

});

// Swap the FA placeholder for our SVG after the toolbar renders.
// Also logs all [data-tool] elements so we can confirm the selector in v13.
Hooks.on("renderSceneControls", () => {
  // ── Toolkit widget button — swap FA icon for SVG ───────────────────────
  const btn = document.querySelector('[data-tool="sta2eWidget"]');
  if (!btn) { console.warn("STA2e | sta2eWidget button not found in DOM"); return; }

  btn.classList.remove("fas", "fa-star-of-life");
  btn.style.backgroundImage    = 'url("modules/sta2e-toolkit/assets/toolkit-icon.svg")';
  btn.style.backgroundSize     = "contain";
  btn.style.backgroundRepeat   = "no-repeat";
  btn.style.backgroundPosition = "center";
  btn.style.filter             = "drop-shadow(0 0 2px rgba(0,0,0,0.5))";

});

Hooks.on("updateChatMessage", (message, changed) => {
  const toolkitFlags = changed?.flags?.["sta2e-toolkit"];
  if (!toolkitFlags) return;
  applyShipCardAccessToDom(message.id, message.flags?.["sta2e-toolkit"] ?? {});
  applyShipCardLockToDom(message.id, message.flags?.["sta2e-toolkit"] ?? {});
});

Hooks.on("renderChatMessageHTML", (message, html) => {
  const flags = message.flags?.["sta2e-toolkit"] ?? {};
  applyShipCardAccessToHtml(html, flags);
  applyShipCardLockToHtml(html, flags);
  applyShipCardAccessToDom(message.id, flags);
  applyShipCardLockToDom(message.id, flags);
  // Wire hazard avoidance card buttons (Avoided / Take Damage)
  ZoneHazard.wireAvoidanceCard(message, html);
  // Wire terrain hazard card buttons (Spend / Add Threat / Skip)
  ZoneHazard.wireTerrainCard(message, html);
  // Wire the GM-only HAZARD ENTRY card (zone and Region hazards)
  ZoneHazard.wireHazardEntryCard(message, html);
  // Wire opposed-task card buttons (Defender / Attacker)
  wireOpposedTaskCard(message, html);
  // Wire GM task-maker request cards
  wireTaskRequestCard(message, html);
});

// ---------------------------------------------------------------------------
// ready — build systems, expose API, render HUD
// ---------------------------------------------------------------------------

// Set on the last line of the `ready` hook below. The watchdog started there
// reports a startup that threw or hung partway: Foundry logs the throw itself,
// but nothing connects that to "the toolkit is now half-built", which is the
// part a GM needs to know. Inbound VFX no longer depend on reaching the end of
// that hook (see `_dispatchToolkitSocket`), but plenty else still does.
let _toolkitReadyCompleted = false;

Hooks.once("ready", async () => {
  console.log("STA 2e Toolkit | Ready");

  setTimeout(() => {
    if (_toolkitReadyCompleted) return;
    console.error("STA2e Toolkit | startup did not complete — the module is only partly initialized. Look for an earlier error in this console.");
    if (game.user?.isGM) {
      ui.notifications?.error("STA 2e Toolkit failed to finish starting up. Check the browser console (F12) for the error.");
    }
  }, 20000);

  // Scan for bundled per-type torpedo sprites ("<Type>-Torpedo.webm") so each
  // torpedo type uses its own animation when present, else the photon sprite.
  refreshToolkitSpriteCache();

  const campaignStore   = new CampaignStore();
  const hud             = new StardateHUD();
  const dateEditor      = new DateEditor();
  const campaignManager = new CampaignManager();
  const alertHud        = new AlertHUD();
  const combatHud       = new CombatHUD();
  const toolkitWidget   = new ToolkitWidget();
  const warpViewscreenPanel = new WarpViewscreenPanel();
  const sceneWarpPanel  = new SceneWarpPanel();
  const sceneEffectsPanel = new SceneEffectsPanel();
  const sfxWidget       = new SfxWidget();
  const poolTracker     = new ToolkitPoolTracker();
  const traitManager    = new TraitManager();
  const lcarsRing       = new LcarsActionRing();

  game.sta2eToolkit = new ToolkitAPI({ campaignStore, hud, dateEditor, campaignManager });
  game.sta2eToolkit.openWarpCalc    = openWarpCalc;
  game.sta2eToolkit.diagnoseVfx     = diagnoseVfx;
  game.sta2eToolkit.alertHud        = alertHud;
  game.sta2eToolkit.combatHud       = combatHud;
  registerConsoleHudHooks();

  // Move the world off retired theme ids (lcars-tng-blue → lcars-fc). Several
  // readers take the stored id raw, so the stored values must change. Not
  // awaited, and it cannot throw out of here: nothing after it may be skipped.
  if (isActiveGM()) {
    migrateRetiredThemes()
      .then(changed => { if (changed) console.log("STA2e Toolkit | moved retired HUD theme to LCARS First Contact"); })
      .catch(err => console.error("STA2e Toolkit | theme migration failed:", err));
  }

  // Exposed so the GM-as-defender path in combat-hud.js can call this directly.
  // game.socket.emit does not loop back to the sender, so when the GM confirms
  // a defense roll we call this function directly instead of going via socket.
  game.sta2eToolkit.resolveDefenderRoll = async (successes) => {
    let pending;
    try { pending = game.settings.get("sta2e-toolkit", "pendingOpposedTask"); } catch(e) { return; }
    if (!pending) {
      console.warn("STA2e Toolkit | resolveDefenderRoll: no pending opposed task");
      return;
    }
    try { await game.settings.set("sta2e-toolkit", "pendingOpposedTask", null); } catch(e) {}

    const resultPayload = typeof successes === "object" && successes !== null
      ? successes
      : { successes };
    const clampedSuccesses = Math.max(0, Number(resultPayload.successes) || 0);
    const defenderBonusMomentum = Math.max(0, Number(resultPayload.bonusMomentum) || 0);

    // Determine the defense type — ground uses defenseType, ship uses defMode
    const defType = pending.defenseType ?? pending.defMode ?? null;

    // Ground combat adds guard and prone penalties on top of the defender's successes.
    // Ship combat uses overridePenalty (+1 for Override actions). Neither applies to the other.
    const guardPenalty = pending.guardPenalty ?? 0;
    const chiefSecurityPenalty = pending.chiefSecurityPenalty ?? 0;
    // Defender's Defensive Training, and a Close Protection spent on them.
    // Both were resolved and consumed when the attack was declared.
    const defensiveTrainingPenalty = pending.defensiveTrainingPenalty ?? 0;
    const closeProtectionPenalty = pending.closeProtectionPenalty ?? 0;
    const pronePenalty = pending.pronePenalty ?? 0;
    const cumbersomePenalty = pending.rollerOpts?.cumbersomePenalty ?? pending.cumbersomePenalty ?? 0;
    const pointDefensePenalty = pending.pointDefensePenalty ?? pending.rollerOpts?.pointDefensePenalty ?? 0;
    const attackPatternPenalty = pending.attackPatternPenalty ?? pending.rollerOpts?.attackPatternPenalty ?? 0;
    // +1 for a larger vessel shooting at small craft. Resolved when the attack was
    // declared (combat-hud-core.js) so it survives the round-trip through settings.
    const smallCraftPenalty = pending.smallCraftPenalty ?? pending.rollerOpts?.smallCraftPenalty ?? 0;
    // Revealed hidden vessel (+2) or a target inside a Sensor Shroud (+potency) —
    // resolved when the attack was declared, like Small Craft.
    const concealmentPenalty = pending.concealmentPenalty ?? 0;
    // +1 owed by a Major Action the attacker bought with Momentum this turn. In
    // ship combat the tracker activates the officer, not the ship, so check the
    // officer first and fall back to the ship actor for ground/solo attackers.
    //
    // NOTE: this is a second, hand-rolled copy of opposed-task.js's
    // `_calculateOpposedDifficulty`. The two must be kept in step — this one
    // still omits the trait deltas that the other applies.
    const _atkOfficer = pending.rollerOpts?.officer?.id
      ? game.actors.get(pending.rollerOpts.officer.id)
      : null;
    const _atkActor = game.actors?.get(pending.attackerActorId)
      ?? canvas.tokens?.get(pending.attackerTokenId)?.actor
      ?? null;
    const extraActionPenalty = getExtraActionDifficulty(_atkOfficer)
      || getExtraActionDifficulty(_atkActor);
    const rawDifficulty = pending.overridePenalty
      ? clampedSuccesses + 1 + cumbersomePenalty + pointDefensePenalty + smallCraftPenalty
        + concealmentPenalty + extraActionPenalty
      : clampedSuccesses + guardPenalty + chiefSecurityPenalty + defensiveTrainingPenalty
        + closeProtectionPenalty + pronePenalty + cumbersomePenalty + pointDefensePenalty
        + smallCraftPenalty + concealmentPenalty + extraActionPenalty;
    const difficulty = Math.max(0, rawDifficulty - attackPatternPenalty);

    // Build the taskContext string now that defender's actual successes are known
    let taskContext;
    const defTrain = defensiveTrainingPenalty ? " +1 Defensive Training" : "";
    const closeProt = closeProtectionPenalty
      ? ` +1 Close Protection${pending.closeProtectionSource ? ` (${pending.closeProtectionSource})` : ""}`
      : "";
    if (defType === "melee") {
      const prone  = pending.targetIsProne ? " · Prone +2 Momentum" : "";
      const guard  = guardPenalty ? " +1 Guard" : "";
      const chiefSecurity = chiefSecurityPenalty ? " +1 Chief of Security" : "";
      taskContext = `Melee — Opposed Task (defender: ${clampedSuccesses} success${clampedSuccesses !== 1 ? "es" : ""}${guard}${chiefSecurity}${defTrain}${closeProt}${prone})`;
    } else if (defType === "cover") {
      const guard  = guardPenalty ? " +1 Guard" : "";
      const chiefSecurity = chiefSecurityPenalty ? " +1 Chief of Security" : "";
      const prone  = pronePenalty ? ` +${pronePenalty} Prone Difficulty` : "";
      const proInC = pending.targetIsProneInCover ? " · +1 Protection" : "";
      taskContext = `Ranged vs Cover — Opposed Task (defender: ${clampedSuccesses} success${clampedSuccesses !== 1 ? "es" : ""}${guard}${chiefSecurity}${defTrain}${closeProt}${prone}${proInC})`;
    } else {
      // Ship combat — use whatever context was stored in rollerOpts
      taskContext = pending.rollerOpts?.taskContext ?? null;
      if (taskContext && smallCraftPenalty) taskContext += ` · +${smallCraftPenalty} Small Craft`;
    }
    if (taskContext && concealmentPenalty) taskContext += ` · +${concealmentPenalty} Concealment`;

    const finalRollerOpts = {
      ...pending.rollerOpts,
      opposedDifficulty:  difficulty,
      opposedDefenseType: defType,
      pointDefenseActive: !!pending.pointDefenseActive,
      pointDefensePenalty: Number(pointDefensePenalty) || 0,
      defenderSuccesses:  clampedSuccesses,
      opposedDefenderBonus: defenderBonusMomentum,
      difficulty:         null,   // opposed tasks always use opposedDifficulty
      taskContext,
    };

    if (pending.attackerUserId === game.userId) {
      const attackerToken = canvas.tokens?.get(pending.attackerTokenId);
      const attackerActor = game.actors?.get(pending.attackerActorId) ?? attackerToken?.actor;
      if (!attackerActor) return;
      // Ground NPCs use openPlayerRoller (groundIsNpc flag controls Threat/Momentum).
      // Ship NPCs use openNpcRoller. isNpcAttacker is only true for ship NPCs.
      if (pending.isNpcAttacker) openNpcRoller(attackerActor, attackerToken ?? null, finalRollerOpts);
      else                       openPlayerRoller(attackerActor, attackerToken ?? null, finalRollerOpts);
    } else {
      game.socket.emit("module.sta2e-toolkit", {
        action:          "openAttackerRoller",
        targetUserId:    pending.attackerUserId,
        attackerTokenId: pending.attackerTokenId,
        attackerActorId: pending.attackerActorId,
        isNpcAttacker:   pending.isNpcAttacker,
        rollerOpts:      finalRollerOpts,
      });
    }
  };
  game.sta2eToolkit.CombatHUD                = CombatHUD;                 // class ref for static methods
  game.sta2eToolkit.resolveReactorAction     = payload => CombatHUD.resolveReactorAction(payload);
  game.sta2eToolkit.checkOpposedTaskForTokens = checkOpposedTaskForTokens; // standalone opposed-task check (used by npc-roller side-panel path)
  game.sta2eToolkit.EffectConfigMenu = EffectConfigMenu; // class ref for external access
  game.sta2eToolkit.flareForcefield = flareForcefield; // local flare on a forcefield door (wallId, {x, y}, strength)
  game.sta2eToolkit.openTransporter = openTransporter;   // spawn window, Transporter tab
  game.sta2eToolkit.openShipSpawner = openShipSpawner;   // spawn window, Ships tab
  game.sta2eToolkit.openQSpawner    = openQSpawner;      // spawn window, Q tab
  game.sta2eToolkit.openSpawnWindow = openSpawnWindow;   // last-used tab
  game.sta2eToolkit.toolkitWidget   = toolkitWidget;
  game.sta2eToolkit.warpViewscreenPanel     = warpViewscreenPanel;
  game.sta2eToolkit.openWarpViewscreenPanel = () => warpViewscreenPanel.toggle();
  game.sta2eToolkit.sceneWarpPanel     = sceneWarpPanel;
  game.sta2eToolkit.openSceneWarpPanel = () => sceneWarpPanel.toggle();
  // Visual Novel Stage (scene flags vnMode / vnStage; poses from the Appearance Manager's Stage tab)
  game.sta2eToolkit.openVnStage = () => toggleVnStagePanel();
  game.sta2eToolkit.stageCharacter = async (actorOrToken, { x = null, pose = "" } = {}) => {
    const doc = actorOrToken?.document ?? actorOrToken;
    const scene = canvas?.scene;
    if (!scene) return;
    // A token on this scene stands through its override; anything else is added by hand.
    if (doc?.documentName === "Token" && doc.parent?.id === scene.id) {
      return patchStageEntry(scene, `t:${doc.id}`, { x, pose, hidden: false });
    }
    const actor = doc?.documentName === "Token" ? (doc.baseActor ?? game.actors.get(doc.actorId)) : doc;
    return addStageActor(scene, actor?.id, { x, pose });
  };
  game.sta2eToolkit.setStagePose = (key, pose) => patchStageEntry(canvas?.scene, key, { pose });
  game.sta2eToolkit.clearStage = () => clearStage(canvas?.scene);
  game.sta2eToolkit.getStageCast = () => describeVnCast().map(({ figure, ...e }) => ({ ...e, name: figure.name, poseName: figure.pose?.name ?? null }));
  game.sta2eToolkit.sceneEffectsPanel = sceneEffectsPanel;
  game.sta2eToolkit.openSceneEffectsPanel = () => sceneEffectsPanel.toggle();
  game.sta2eToolkit.shakeCanvas = broadcastCanvasShake;
  game.sta2eToolkit.stopCanvasShake = broadcastStopCanvasShake;
  game.sta2eToolkit.playConsoleEffects = triggerConsoleEffects;
  game.sta2eToolkit.stopConsoleEffects = stopConsoleEffects;
  game.sta2eToolkit.startCoolantLeak = startCoolantLeak;
  game.sta2eToolkit.stopCoolantLeak = stopCoolantLeak;
  game.sta2eToolkit.setCoolantLeakConfig = setCoolantLeakConfig;
  syncCoolantLeak();
  game.sta2eToolkit.sfxWidget       = sfxWidget;
  game.sta2eToolkit.poolTracker     = poolTracker;
  // Bonus Momentum the roller does not add: the prompt (pool widget key, or a
  // macro on tables using the system tracker) and the direct call.
  game.sta2eToolkit.promptAddBonusMomentum = promptAddBonusMomentum;
  game.sta2eToolkit.addBonusMomentum = addBonusMomentum;
  game.sta2eToolkit.openOverflowTracker = openOverflowTracker;
  game.sta2eToolkit.traitManager    = traitManager;
  game.sta2eToolkit.lcarsRing       = lcarsRing;
  game.sta2eToolkit.openCharacterCreator = openCharacterCreator;
  game.sta2eToolkit.openTextFormatter = openTextFormatter;
  game.sta2eToolkit.openVfxTestPanel = _openVfxTestPanel;
  game.sta2eToolkit.previewShipExplosion = previewShipExplosion;
  game.sta2eToolkit.previewShipMeltdown = previewShipMeltdown;
  game.sta2eToolkit.playShipMeltdown = playShipMeltdown;
  game.sta2eToolkit.testTractorBeamVFX = options => NativeTractorBeamVFX.testSelectedToTargeted(options);
  game.sta2eToolkit.stopTractorBeamVFX = () => NativeTractorBeamVFX.stopActive();
  game.sta2eToolkit.testShieldBubbleVFX = options => testShieldBubble(options);
  game.sta2eToolkit.testShieldIdleVFX = level => testShieldIdle(level);
  game.sta2eToolkit.openShipVfxAnchorEditor = openShipVfxAnchorEditor;
  game.sta2eToolkit.openObjectVfxEditor = openShipVfxAnchorEditor;
  // Planet Studio: openPlanetStudio({actor}) for a star system, or no actor for a free planet pack.
  game.sta2eToolkit.openPlanetStudio = options => import("./planet-studio-app.js").then(m => m.openPlanetStudio(options));
  game.sta2eToolkit.applyLook = applyLook;
  game.sta2eToolkit.setWorn = setWorn;
  game.sta2eToolkit.applyMimic = applyMimic;
  game.sta2eToolkit.endMimic = endMimic;
  game.sta2eToolkit.storeMimicForm = storeMimicForm;
  game.sta2eToolkit.openAppearanceManager = openAppearanceManager;
  game.sta2eToolkit.pickArt = pickArt;
  game.sta2eToolkit.openTokenMaker = openTokenMaker;
  game.sta2eToolkit.isDestructible = isDestructible;
  game.sta2eToolkit.applyObjectDamage = requestObjectOperation;
  game.sta2eToolkit.cleanHardWrappedParagraphs = cleanHardWrappedParagraphs;
  game.sta2eToolkit.createStarSystemActor = createStarSystemActor;
  game.sta2eToolkit.openStarSystemSheet = openStarSystemSheet;
  game.sta2eToolkit.repairStarSystemSheetBindings = repairStarSystemSheetBindings;
  // Move any star system actors off old content-hashed composite files onto
  // the per-actor overwritten scheme (no-op once migrated).
  migrateStarSystemCompositeImages().catch(err => console.warn("STA2e Toolkit | Composite migration error:", err));
  // Release ordinary actors that a world default or a pre-1.16.7 conversion
  // left pointing at the Star System sheet (no-op on a healthy world).
  repairStarSystemSheetBindings().catch(err => console.warn("STA2e Toolkit | Star System sheet repair error:", err));
  // Expose NPC roller launcher so the widget button can call it
  game.sta2eToolkit.launchNpcRoller = _npcRollerLaunch;

  // Expose Opposed Task entry points
  game.sta2eToolkit.openOpposedTaskSetup = openOpposedTaskSetup;
  game.sta2eToolkit.openTaskMakerSetup = openTaskMakerSetup;
  game.sta2eToolkit.startOpposedTask     = startOpposedTask;
  game.sta2eToolkit.applyOpposedRollResult = applyOpposedRollResult;
  game.sta2eToolkit.startGroundCombatOpposedTask = startGroundCombatOpposedTask;
  game.sta2eToolkit.startStarshipCombatOpposedTask = startStarshipCombatOpposedTask;

  // Expose zone system helpers for macros
  game.sta2eToolkit.ZoneHazard = ZoneHazard;
  try {
    poolTracker.init();
  } catch (err) {
    console.error("STA2e Toolkit | Pool tracker init failed:", err);
  }
  try {
    lcarsRing.init();
  } catch (err) {
    console.error("STA2e Toolkit | LCARS action ring init failed:", err);
  }
  try {
    sfxWidget.init();
  } catch (err) {
    console.error("STA2e Toolkit | SFX widget init failed:", err);
  }

  // Zone toolbar has no canvas dependency — create it now so it is always available.
  // (canvasReady can fire before game.sta2eToolkit is set, so we cannot rely on it.)
  if (game.user.isGM) {
    game.sta2eToolkit.zoneToolbar = new ZoneToolbar();
    game.sta2eToolkit.zoneMonitor = new ZoneMonitor();
  }

  // Zone overlay + editor depend on the canvas, but canvasReady can fire before
  // game.sta2eToolkit is assigned. If the canvas is already ready when this hook
  // runs (the normal case on first load), initialize them now. canvasReady will
  // reinitialize them on scene changes.
  if (canvas?.ready) {
    try {
      console.log("STA2e | ready: canvas is ready, initializing zone system...");
      const overlay = new ZoneOverlay();
      console.log("STA2e | ready: ZoneOverlay created:", overlay);
      game.sta2eToolkit.zoneOverlay = overlay;
      overlay.draw();
      console.log("STA2e | ready: overlay.draw() done, creating ZoneEditState...");
      game.sta2eToolkit.zoneEditor = new ZoneEditState(overlay);
      console.log("STA2e | ready: ZoneEditState created:", game.sta2eToolkit.zoneEditor);
      game.sta2eToolkit.zoneDragRuler   = new ZoneDragRuler();
      game.sta2eToolkit.zoneMovementLog = new ZoneMovementLog();
    } catch (err) {
      console.error("STA2e | Zone system init in ready hook FAILED:", err);
    }
  } else {
    console.log("STA2e | ready: canvas not ready, zone system will init on canvasReady");
  }

  // Apply character sheet theme + expose refresh handle for settings onChange
  _applySheetTheme();
  game.sta2eToolkit.refreshSheetTheme = _applySheetTheme;

  // Re-apply sheet theme whenever the GM switches HUD theme
  Hooks.on("updateSetting", (setting) => {
    if (setting.key === "sta2e-toolkit.hudTheme") _applySheetTheme();

    // Auto-save pool values to the active campaign whenever the STA tracker changes.
    // This keeps savedMomentum/savedThreat current so that switching campaigns
    // (via scene pin or switchCampaign) restores the right values.
    // Gated on the responsible GM, not merely "can write settings" — otherwise a
    // second connected GM doubles every campaigns write and the two race.
    if (
      (setting.key === "sta.momentum"
        || setting.key === "sta.threat"
        || setting.key === "sta2e-toolkit.alliedNpcMomentum")
      && _isResponsibleGM()
    ) {
      game.sta2eToolkit?.campaignStore?._debouncedSync?.();
    }
  });

  // Register condition auto-clear hooks
  registerConditionHooks();

  // Register elevation ruler — hover distance label
  registerElevationRuler();

  if (!window.__sta2eStarSystemTypeInfoDelegates) {
    window.__sta2eStarSystemTypeInfoDelegates = true;
    document.addEventListener("click", async event => {
      const button = event.target.closest?.("[data-ss-type-info]");
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      await openStarSystemTypeInfoPrompt(button.dataset.ssTypeInfo, button.dataset.ssTypeKey);
    });
  }

  if (!window.__sta2ePlayerShipCardDelegates) {
    window.__sta2ePlayerShipCardDelegates = true;
    document.addEventListener("click", async (event) => {
      if (game.user.isGM) return;

      const impulseBtn = event.target.closest?.(".sta2e-impulse-engage");
      if (impulseBtn && !impulseBtn.disabled) {
        event.preventDefault();
        event.stopPropagation();
        let payload;
        try { payload = JSON.parse(decodeURIComponent(impulseBtn.dataset.payload ?? "{}")); }
        catch { payload = {}; }
        const impulseMessageId = impulseBtn.closest("[data-message-id]")?.dataset.messageId ?? null;
        const impulseMessage = impulseMessageId ? game.messages.get(impulseMessageId) : null;
        if (impulseMessage?.flags?.["sta2e-toolkit"]?.impulseEngageConsumed) {
          applyShipCardLockToDom(impulseMessageId, impulseMessage.flags["sta2e-toolkit"]);
          return;
        }
        if (!getShipCardUserAccess(impulseMessage, payload).canUse) return;

        impulseBtn.disabled = true;
        impulseBtn.textContent = "🔴 ENGAGING...";
        impulseBtn.style.opacity = "0.7";

        const destination = await promptShipCardDestination({
          overlayId: "sta2e-impulse-overlay",
          title: "IMPULSE DESTINATION",
          color: "#ff3300",
          tokenId: payload.tokenId,
          actorId: payload.actorId,
          maxZones: 2,
        });

        if (!destination) {
          impulseBtn.disabled = false;
          impulseBtn.textContent = "🔴 ENGAGE IMPULSE";
          impulseBtn.style.opacity = "1";
          ui.notifications.info("STA2e Toolkit: Impulse aborted.");
          return;
        }

        emitToolkitSocket({
          action: "runImpulseEngageCard",
          messageId: impulseMessageId,
          requesterUserId: game.user.id,
          payload,
          destination,
        });
        if (impulseMessageId) {
          emitToolkitSocket({
            action: "updateShipCardLock",
            messageId: impulseMessageId,
            requesterUserId: game.user.id,
            updates: { impulseEngageConsumed: true },
          });
        }
        impulseBtn.textContent = "✓ ENGAGED";
        impulseBtn.style.opacity = "0.5";
        return;
      }

      const warpBtn = event.target.closest?.(".sta2e-warp-engage");
      if (warpBtn && !warpBtn.disabled) {
        event.preventDefault();
        event.stopPropagation();
        let payload;
        try { payload = JSON.parse(decodeURIComponent(warpBtn.dataset.payload ?? "{}")); }
        catch { payload = {}; }
        const warpMessageId = warpBtn.closest("[data-message-id]")?.dataset.messageId ?? null;
        const warpMessage = warpMessageId ? game.messages.get(warpMessageId) : null;
        if (warpMessage?.flags?.["sta2e-toolkit"]?.warpEngageConsumedAction) {
          applyShipCardLockToDom(warpMessageId, warpMessage.flags["sta2e-toolkit"]);
          return;
        }
        if (!getShipCardUserAccess(warpMessage, payload).canUse) return;

        warpBtn.disabled = true;
        warpBtn.textContent = "⚡ ENGAGING...";
        warpBtn.style.opacity = "0.7";

        const warpActor = game.actors.get(payload.actorId);
        const warpMaxZones = warpActor?.system?.systems?.engines?.value ?? null;
        const destination = await promptShipCardDestination({
          overlayId: "sta2e-warp-overlay",
          title: "WARP DESTINATION",
          color: "#00a6fb",
          tokenId: payload.tokenId,
          actorId: payload.actorId,
          maxZones: warpMaxZones,
        });

        if (!destination) {
          warpBtn.disabled = false;
          warpBtn.textContent = "⚡ ENGAGE";
          warpBtn.style.opacity = "1";
          ui.notifications.info("STA2e Toolkit: Warp sequence aborted.");
          return;
        }

        emitToolkitSocket({
          action: "runWarpEngageCard",
          messageId: warpMessageId,
          requesterUserId: game.user.id,
          payload,
          destination,
        });
        if (warpMessageId) {
          emitToolkitSocket({
            action: "updateShipCardLock",
            messageId: warpMessageId,
            requesterUserId: game.user.id,
            updates: { warpEngageConsumedAction: "engage" },
          });
        }
        warpBtn.textContent = "✓ ENGAGED";
        warpBtn.style.opacity = "0.5";
        return;
      }

      const fleeBtn = event.target.closest?.(".sta2e-warp-flee");
      if (fleeBtn && !fleeBtn.disabled) {
        event.preventDefault();
        event.stopPropagation();
        // Claim the button synchronously — the per-button listener in
        // combat-hud-core.js watches the same element on this client, and both
        // now await a dialog before disabling it.
        if (fleeBtn.dataset.sta2eFleeBusy) return;
        fleeBtn.dataset.sta2eFleeBusy = "1";
        let payload;
        try { payload = JSON.parse(decodeURIComponent(fleeBtn.dataset.payload ?? "{}")); }
        catch { payload = {}; }
        const fleeMessageId = fleeBtn.closest("[data-message-id]")?.dataset.messageId ?? null;
        const fleeMessage = fleeMessageId ? game.messages.get(fleeMessageId) : null;
        if (fleeMessage?.flags?.["sta2e-toolkit"]?.warpEngageConsumedAction) {
          applyShipCardLockToDom(fleeMessageId, fleeMessage.flags["sta2e-toolkit"]);
          delete fleeBtn.dataset.sta2eFleeBusy;
          return;
        }
        if (!getShipCardUserAccess(fleeMessage, payload).canUse) {
          delete fleeBtn.dataset.sta2eFleeBusy;
          return;
        }

        // Ships with a choice of warp effect are asked first; nothing is
        // committed until they answer, so cancelling costs no action.
        const fleeTok = canvas.tokens?.get(payload.tokenId);
        let fleeStyleId = null;
        if (shipHasWarpEffectChoice(fleeTok?.actor)) {
          fleeStyleId = await promptWarpFleeStyle(fleeTok.actor);
          if (!fleeStyleId) { delete fleeBtn.dataset.sta2eFleeBusy; return; }
        }

        fleeBtn.closest(".message-content")
          ?.querySelectorAll(".sta2e-warp-engage, .sta2e-warp-flee")
          .forEach(btn => { btn.disabled = true; btn.style.opacity = "0.5"; });
        fleeBtn.textContent = "🚀 FLEEING...";

        emitToolkitSocket({
          action: "runWarpFleeCard",
          messageId: fleeMessageId,
          requesterUserId: game.user.id,
          payload,
          warpStyleId: fleeStyleId,
        });
        if (fleeMessageId) {
          emitToolkitSocket({
            action: "updateShipCardLock",
            messageId: fleeMessageId,
            requesterUserId: game.user.id,
            updates: { warpEngageConsumedAction: "flee" },
          });
        }
      }
    });
  }

  // Remote engine trails spawned via the spawnEngineTrailVfx socket action,
  // keyed by token id so stopEngineTrailVfx can end them early. Trails also
  // self-clean on their internal safety timeout if the stop message is lost.
  const _remoteEngineTrails = new Map();

  // Socket — listen for GM broadcast requesting all clients to re-render the HUD.
  // "world" scope settings onChange only fires on the GM's client, so whenever
  // the GM changes time, campaign data, or theme we emit this to sync players.
  _toolkitSocketHandler = async (msg) => {
    if (!msg?.action) return;
    // Gated on SETTINGS_MODIFY inside, not on the active GM: the requester may
    // be the one GM who can't write the setting.
    if (msg.action === SET_ACTIVE_GM_ACTION) {
      await handleSetActiveGmRequest(msg);
      return;
    }
    if (msg.action === HAZARD_VFX_ACTION) {
      handleHazardVfxSocket(msg);
      return;
    }
    if (msg.action === CONSOLE_EFFECT_ACTION || msg.action === CONSOLE_EFFECT_STOP_ACTION) {
      handleConsoleEffectSocket(msg);
      return;
    }
    if (msg.action === SCENE_SHAKE_ACTION || msg.action === SCENE_SHAKE_STOP_ACTION) {
      handleSceneEffectSocket(msg);
      return;
    }
    if (msg.action === SHIP_EXPLOSION_ACTION) {
      playShipExplosionFromSocket(msg);
      return;
    }
    if (msg.action === SHIP_MELTDOWN_ACTION) { playShipMeltdownFromSocket(msg); return; }
    if (msg.action === SHIP_MELTDOWN_STOP_ACTION) { stopShipMeltdownFromSocket(msg); return; }

    // Engine trail VFX broadcast — the impulse/warp runners execute on the
    // responsible GM only; these mirror the client-local PIXI trail on every
    // other client so all players see it. Runs on ALL receivers (no GM gate —
    // it's cosmetic and touches no documents).
    if (msg.action === "spawnEngineTrailVfx") {
      const trailTok = _vfxToken(msg);
      if (trailTok) {
        noteVfxReceived(msg.action);
        // Stop any prior remote trail for this token before starting a new one.
        _remoteEngineTrails.get(msg.tokenId)?.stop?.();
        const remoteTrail = spawnEngineTrail(trailTok, msg.kind, { ...(msg.opts ?? {}) });
        if (remoteTrail) _remoteEngineTrails.set(msg.tokenId, remoteTrail);
      }
      return;
    }
    if (msg.action === "stopEngineTrailVfx") {
      _remoteEngineTrails.get(msg.tokenId)?.stop?.();
      _remoteEngineTrails.delete(msg.tokenId);
      return;
    }

    // Cosmetic playback only; the initiating GM owns transporter documents.
    if (msg.action === TRANSPORTER_SHADER_ACTION) {
      if (_vfxSceneOk(msg)) await receiveTransporterShader(msg);
      return;
    }

    // Region Logic's Transport node on the native engine — cosmetic only; the
    // GM that sent it owns the token's alpha.
    if (msg.action === "transporterNativeFx") {
      if (!_vfxSceneOk(msg)) return;
      const tk = canvas.tokens?.get(msg.tokenId);
      if (!tk) { vfxDrop(msg.action, "no-token", { tokenId: msg.tokenId }); return; }
      if (msg.phase === "in") TransporterVFX.beamIn(tk, msg.type);
      else TransporterVFX.beamOut(tk, msg.type);
      return;
    }

    // Warp flash / corridor — same deal as the engine trail, and only sent when
    // the native PIXI path is in use (Sequencer routes its own effects).
    // Coordinates are explicit because the arrival flash fires right after a
    // teleport, when a remote client could still resolve the token's pre-jump
    // position. x2/y2 carry the far end of the corridor.
    if (msg.action === "warpFlashVfx") {
      noteVfxReceived(msg.action);
      playNativeWarpFlash({
        x: msg.x, y: msg.y, x2: msg.x2, y2: msg.y2,
        radius: msg.radius, heading: msg.heading, phase: msg.phase,
        // Absent from an older client's payload; playNativeWarpFlash's own
        // default then resolves it to the standard flash.
        styleId: msg.styleId,
      });
      return;
    }

    // Q's white wash. Client-local PIXI like the warp flash, and the spawner
    // runs only on the GM, so everyone else needs telling. Scene-guarded: a
    // client looking at somewhere else should not be flashed.
    if (msg.action === "qSceneFlashVfx") {
      if (_vfxSceneOk(msg)) {
        noteVfxReceived(msg.action);
        playNativeQSceneFlash();
      }
      return;
    }

    // Pre-warp nacelle glow — each client samples the ship's warp splines
    // locally, so the payload is just the token and timing. The stop message
    // lands the pop-fade on the depart flash; the glow also self-expires in
    // case that message is lost.
    if (msg.action === "warpChargeVfx") {
      if (_vfxSceneOk(msg)) {
        const chargeTok = _vfxToken(msg);
        if (chargeTok) {
          noteVfxReceived(msg.action);
          playWarpChargeGlow(chargeTok, {
            sweepMs: msg.sweepMs, peakHoldMs: msg.peakHoldMs, fadeMs: msg.fadeMs,
          });
        }
      }
      return;
    }
    if (msg.action === "stopWarpChargeVfx") {
      stopWarpChargeGlow(msg.tokenId);
      return;
    }

    // The hull smear at either end of a jump. Deforming a token's sprite is not
    // a document change, so unlike position/rotation/alpha Foundry replicates
    // nothing here — same broadcast as the charge glow above, scene-guarded and
    // ungated because it is purely cosmetic. Each client runs its own tween off
    // the same parameters.
    if (msg.action === "warpStretchVfx") {
      if (_vfxSceneOk(msg)) {
        const stretchTok = _vfxToken(msg);
        if (stretchTok) {
          noteVfxReceived(msg.action);
          playWarpStretch(stretchTok, {
            from: msg.from, to: msg.to,
            holdMs: msg.holdMs, durationMs: msg.durationMs,
            easing: msg.easing, squeeze: msg.squeeze,
            // Which end of the hull holds still, and the canvas-space direction
            // of travel it is measured against. Absent from an older client's
            // payload, which degrades to the symmetric smear.
            anchor: msg.anchor, dirX: msg.dirX, dirY: msg.dirY,
          });
        }
      }
      return;
    }
    if (msg.action === "stopWarpStretchVfx") {
      stopWarpStretch(msg.tokenId);
      return;
    }

    // A cloaked ship taking a hit shimmers into view for a moment. Cosmetic,
    // ungated; the token stays hidden (cloak-hit-vfx.js).
    if (msg.action === CLOAK_HIT_SHIMMER_ACTION) {
      if (_vfxSceneOk(msg)) {
        const cloakedTok = _vfxToken(msg);
        if (cloakedTok) {
          noteVfxReceived(msg.action);
          playCloakHitShimmer(cloakedTok);
        }
      }
      return;
    }

    // Deflector dish effects. Cosmetic, so ungated by GM — every client runs its
    // own copy off the same parameters, reading the look from the actor flag
    // rather than from the payload, and plays its own sound locally.
    if (msg.action === DEFLECTOR_VFX_ACTION) {
      if (_vfxSceneOk(msg)) {
        const deflectorTok = _vfxToken(msg);
        if (deflectorTok) {
          noteVfxReceived(msg.action);
          playDeflectorEffect(deflectorTok, msg.type, {
            target: (Number.isFinite(msg.targetX) && Number.isFinite(msg.targetY))
              ? { x: msg.targetX, y: msg.targetY }
              : null,
            durationMs: Number.isFinite(msg.durationMs) ? msg.durationMs : undefined,
            // A latched stream: without this the column here would go dark at
            // durationMs while it is still held up on the firing client.
            hold: msg.hold === true,
          });
        }
      }
      return;
    }
    // Deliberately NOT scene-guarded, matching stopWarpChargeVfx above: a stop
    // discarded on a guard leaves a sustained effect lit for good on that client.
    if (msg.action === STOP_DEFLECTOR_VFX_ACTION) {
      stopDeflectorEffect(msg.tokenId);
      return;
    }

    // Point Defense tracers are native PIXI, while the intercepted torpedo and
    // its destruction effect remain Sequencer-synchronized. The firing client
    // draws locally before emitting because Foundry sockets do not loop back.
    if (msg.action === "pointDefenseTracerVfx") {
      if (_vfxSceneOk(msg)) {
        noteVfxReceived(msg.action);
        playNativeTracerBetweenPoints(msg.sourcePoint, msg.targetPoint, {
          color: msg.color,
          layer: msg.layer,
          hit: true,
        });
      }
      return;
    }

    // Ship banks, arrays, lances and cannons drawn natively, for the same
    // reason ground phasers are below: fireNativeWeaponVFX runs on the firing
    // client alone, so without this nobody else sees an experimental or shader
    // beam at all. Visuals only — sounds broadcast themselves through
    // AudioHelper, and shield/hull impacts route themselves. The appearance
    // groups are re-read from the world setting on this side rather than sent.
    // See native-weapon-vfx.js.
    if (msg.action === SHIP_BEAM_VFX_ACTION) {
      if (_vfxSceneOk(msg)) {
        noteVfxReceived(msg.action);
        playShipBeamVfxFromSocket(msg);
      }
      return;
    }

    // Ground phaser beams and Area cones are native PIXI, so unlike the JB2A
    // path they do not route themselves to every client — the firing client
    // draws locally and broadcasts the geometry here. Visuals only: the sound
    // was played through AudioHelper, which broadcasts itself, so replaying it
    // here would double it. See ground-phaser-vfx.js.
    if (msg.action === GROUND_PHASER_VFX_ACTION) {
      // Scene-guarded inside the function rather than here, unlike its
      // neighbours — see playGroundPhaserVfxFromSocket.
      noteVfxReceived(msg.action);
      playGroundPhaserVfxFromSocket(msg);
      return;
    }
    if (msg.action === GROUND_ENERGY_VFX_ACTION) {
      noteVfxReceived(msg.action);
      playGroundEnergyVfxFromSocket(msg);
      return;
    }
    if (msg.action === GROUND_MELEE_VFX_ACTION) {
      noteVfxReceived(msg.action);
      playGroundMeleeVfxFromSocket(msg);
      return;
    }
    if (msg.action === GROUND_GOO_VFX_ACTION) {
      noteVfxReceived(msg.action);
      playGroundGooVfxFromSocket(msg);
      return;
    }
    if (msg.action === CHANGELING_WHIP_VFX_ACTION) {
      noteVfxReceived(msg.action);
      playChangelingWhipVfxFromSocket(msg);
      return;
    }

    // Torpedo flight paths are replayed per-client instead of being pushed by
    // Sequencer. Sequencer fast-forwards custom property animations by the
    // wall-clock delta between the firing client and this one, which teleports
    // the torpedo onto the target hull on hosted games. Each client building
    // its own sequence from the plan keeps that delta at ~0. See
    // torpedo-travel-vfx.js.
    if (msg.action === "torpedoTravelVfx") {
      if (_vfxSceneOk(msg)) {
        noteVfxReceived(msg.action);
        playTorpedoTravelLocal(msg.plan);
      }
      return;
    }

    // Energy bolts are replayed per-client for the same reason torpedoes are —
    // see bolt-travel-vfx.js. The firing client resolved the flight to plain
    // numbers; each client builds its own sequence from them.
    if (msg.action === BOLT_TRAVEL_VFX_ACTION) {
      if (_vfxSceneOk(msg)) {
        noteVfxReceived(msg.action);
        playBoltTravelLocal(msg.plan);
      }
      return;
    }

    // Shield bubbles are native PIXI, drawn by the GM applying the damage and
    // broadcast from there. The colour and intensity are resolved once on the
    // sender; each client recomputes only the geometry, which is local to its
    // own canvas. See shield-bubble-vfx.js.
    if (msg.action === "shieldBubbleVfx") {
      if (_vfxSceneOk(msg)) {
        noteVfxReceived(msg.action);
        playShieldBubbleLocal({
          tokenId: msg.tokenId,
          x: msg.x, y: msg.y,
          sx: msg.sx, sy: msg.sy,
          color: msg.color,
          intensity: msg.intensity,
          standoff: msg.standoff,
          capT: msg.capT,
          broke: msg.broke,
        });
      }
      return;
    }

    // ── VFX self-test ────────────────────────────────────────────────────────
    // Answers "why did that player not see the animation?" — the question this
    // whole diagnostics path exists for. UNGATED and deliberately trivial: the
    // single most useful result is a client that does not answer AT ALL, which
    // means its socket subscription is missing and it has been receiving no
    // broadcast effects all session.
    if (msg.action === "vfxPing") {
      game.socket.emit("module.sta2e-toolkit", {
        action: "vfxPong",
        targetUserId: msg.fromUserId,
        userId: game.userId,
        userName: game.user?.name ?? "?",
        isGM: !!game.user?.isGM,
        viewedSceneId: canvas?.scene?.id ?? null,
        viewedSceneName: canvas?.scene?.name ?? null,
        canvasReady: !!canvas?.ready,
        hasPIXI: !!globalThis.PIXI,
        hasSequencer: !!window.Sequence,
        shaderAvailable: (() => { try { return beamShaderAvailable(); } catch { return null; } })(),
        moduleVersion: game.modules?.get("sta2e-toolkit")?.version ?? null,
        ...vfxCounters(),
      });
      return;
    }
    if (msg.action === "vfxPong") {
      if (msg.targetUserId === game.userId) _vfxPongs.set(msg.userId, msg);
      return;
    }

    // GM saved the SFX board — rebuild every client's button grid. Cosmetic and
    // touches no documents, so it runs on ALL receivers with no GM gate.
    if (msg.action === "sfxBoardUpdated") {
      game.sta2eToolkit?.sfxWidget?.refresh?.();
      return;
    }

    if (msg.action === "renderHUD") {
      game.sta2eToolkit?.hud?.render();
      game.sta2eToolkit?.alertHud?._refreshTheme();
      game.sta2eToolkit?.combatHud?._refresh?.();
      game.sta2eToolkit?.lcarsRing?.refresh?.();
      game.sta2eToolkit?.sfxWidget?.refresh?.();
      _applySheetTheme();   // re-inject sheet CSS on every client when theme changes
      try { ui.combat?.render(); } catch {}   // turn-order strip re-reads LC tokens
    }

    else if (msg.action === "refreshPoolTracker") {
      game.sta2eToolkit?.poolTracker?.applyMode?.();
      game.sta2eToolkit?.poolTracker?.refresh?.();
    }

    // The active campaign changed and its pools have just been restored.
    // Abandon any half-typed pool edit so it can't be committed back over the
    // restored values on blur.
    else if (msg.action === "campaignSwitched") {
      game.sta2eToolkit?.poolTracker?.refresh?.({ discardEdits: true });
    }

    else if (msg.action === "starSystemPrompt") {
      if (game.user.isGM) return;
      const targetUserIds = Array.isArray(msg.targetUserIds) ? msg.targetUserIds : [];
      if (!targetUserIds.includes(game.user.id)) return;
      const sender = game.users.get(msg.senderUserId);
      if (!sender?.isGM) return;
      const content = String(msg.content ?? "");
      if (!content) return;
      await foundry.applications.api.DialogV2.wait({
        window: { title: String(msg.title || "Star System Report").slice(0, 120) },
        content: `<div class="sta2e-ss-prompt-dialog">${content}</div>`,
        buttons: [
          { action: "ok", label: "OK", icon: "fas fa-check", default: true },
        ],
      });
    }

    else if (msg.action === "setToolkitPool" && _isResponsibleGM()) {
      if (msg.pool !== "alliedNpcMomentum") return;
      const value = Math.max(0, Math.min(6, Number(msg.value) || 0));
      await setPool(msg.pool, value, {
        source: msg.source ?? "toolkit",
        userId: msg.requesterUserId ?? null,
      });
      game.socket.emit("module.sta2e-toolkit", { action: "refreshPoolTracker" });
    }

    else if (msg.action === "setAlert" && msg.condition) {
      // Broadcast from a GM — update UI on all receiving clients.
      // Only GMs can write world-scoped settings; players just update their local UI.
      const prev = game.sta2eToolkit?.alertHud?.condition ?? "green";
      if (game.user.isGM) {
        await game.settings.set("sta2e-toolkit", "alertCondition", msg.condition);
      }
      game.sta2eToolkit?.alertHud?._onConditionChanged(prev, msg.condition);
    }

    else if (msg.action === "requestSetAlert" && msg.condition && _isResponsibleGM()) {
      // Player requested an alert change — GM validates permission, writes, rebroadcasts.
      const allowed = game.settings.get("sta2e-toolkit", "playersCanSetAlert") ?? false;
      if (!allowed) return;
      const prev = game.sta2eToolkit?.alertHud?.condition ?? "green";
      await game.settings.set("sta2e-toolkit", "alertCondition", msg.condition);
      game.socket.emit("module.sta2e-toolkit", { action: "setAlert", condition: msg.condition });
      game.sta2eToolkit?.alertHud?._onConditionChanged(prev, msg.condition);
    }

    else if (msg.action === "characterCreatorActorCreated") {
      resolveCharacterCreatorActorCreationResponse(msg);
    }

    else if (msg.action === "createCharacterCreatorActor" && _isResponsibleGM()) {
      const response = {
        action: "characterCreatorActorCreated",
        requestId: msg.requestId,
        targetUserId: msg.requesterUserId,
      };

      try {
        const result = await createCharacterCreatorActorAsGM({
          actorData: msg.actorData,
          requesterUserId: msg.requesterUserId,
          characterKind: msg.characterKind,
          ownershipMode: msg.ownershipMode,
        });
        game.socket.emit("module.sta2e-toolkit", {
          ...response,
          ok: true,
          actorId: result.actorId,
          actorName: result.actorName,
        });
      } catch (err) {
        console.error("STA2e Toolkit | createCharacterCreatorActor error:", err);
        game.socket.emit("module.sta2e-toolkit", {
          ...response,
          ok: false,
          error: err.message ?? "Could not create the character.",
        });
      }
    }

    else if (msg.action === "createOverflowTracker" && _isResponsibleGM()) {
      // Player-side createTracker routes the chat-message creation through here.
      try {
        const speakerToken = msg.speakerTokenId ? (canvas.tokens?.get(msg.speakerTokenId) ?? null) : null;
        await _gmCreateTracker(msg.trackerData, speakerToken);
      } catch (err) { console.error("STA2e Toolkit | createOverflowTracker error:", err); }
    }

    else if (msg.action === "decrementOverflowTracker" && _isResponsibleGM()) {
      const float = Math.max(0, Number(msg.float) || 0);
      const bonus = Math.max(0, Number(msg.bonus) || 0);
      const versatile = Math.max(0, Number(msg.versatile) || 0);
      if (!msg.messageId || (float === 0 && bonus === 0 && versatile === 0)) return;
      await decrementTracker(msg.messageId, { float, bonus, versatile });
    }

    else if (msg.action === "endOverflowTracker" && _isResponsibleGM()) {
      if (!msg.messageId) return;
      await endTracker(msg.messageId);
    }

    else if (msg.action === "setOverflowTrackerBucket" && _isResponsibleGM()) {
      if (!msg.messageId) return;
      await setTrackerBucket(msg.messageId, {
        float: msg.float, bonus: msg.bonus, versatile: msg.versatile,
      });
    }

    else if (msg.action === "applyGroundInjury" && _isResponsibleGM()) {
      const { actorId, tokenId, injuryName, quantity, stressUpdate } = msg;
      const actor = canvas.tokens.get(tokenId)?.actor ?? game.actors.get(actorId);
      if (!actor) return;
      if (stressUpdate !== undefined) {
        await actor.update({ "system.stress.value": stressUpdate });
      }
      if (injuryName) {
        await actor.createEmbeddedDocuments("Item", [{
          name:   injuryName,
          type:   "injury",
          system: { description: "", quantity: quantity ?? 1 },
        }]);
      }
    }

    else if (msg.action === "setChiefSecurityAttackPenalty" && _isResponsibleGM()) {
      try {
        const token = msg.targetTokenId ? canvas.tokens?.get(msg.targetTokenId) : null;
        if (!token) return;
        await CombatHUD.setChiefSecurityAttackPenalty(token, msg.source ?? {}, { broadcast: false });
        game.socket.emit("module.sta2e-toolkit", { action: "renderHUD" });
      } catch (e) {
        console.error("STA2e Toolkit | setChiefSecurityAttackPenalty via socket failed:", e);
      }
    }

    else if (msg.action === "clearChiefSecurityAttackPenalty" && _isResponsibleGM()) {
      try {
        const token = msg.targetTokenId ? canvas.tokens?.get(msg.targetTokenId) : null;
        if (!token) return;
        await CombatHUD.clearChiefSecurityAttackPenalty(token, { broadcast: false });
        game.socket.emit("module.sta2e-toolkit", { action: "renderHUD" });
      } catch (e) {
        console.error("STA2e Toolkit | clearChiefSecurityAttackPenalty via socket failed:", e);
      }
    }

    else if (msg.action === "setCloseProtection" && _isResponsibleGM()) {
      try {
        const token = msg.targetTokenId ? canvas.tokens?.get(msg.targetTokenId) : null;
        if (!token) return;
        await CombatHUD.setCloseProtection(token, msg.source ?? {}, { broadcast: false });
        game.socket.emit("module.sta2e-toolkit", { action: "renderHUD" });
      } catch (e) {
        console.error("STA2e Toolkit | setCloseProtection via socket failed:", e);
      }
    }

    else if (msg.action === "clearCloseProtection" && _isResponsibleGM()) {
      try {
        const token = msg.targetTokenId ? canvas.tokens?.get(msg.targetTokenId) : null;
        if (!token) return;
        await CombatHUD.clearCloseProtection(token, { broadcast: false });
        game.socket.emit("module.sta2e-toolkit", { action: "renderHUD" });
      } catch (e) {
        console.error("STA2e Toolkit | clearCloseProtection via socket failed:", e);
      }
    }

    else if (msg.action === "applyPiercingSalvo" && _isResponsibleGM()) {
      // The player already paid; only the message rewrite needs GM ownership.
      try {
        await CombatHUD.applyPiercingSalvoToDamageCard(msg.damageMessageId, msg.salvoMessageId ?? null);
      } catch (e) {
        console.error("STA2e Toolkit | applyPiercingSalvo via socket failed:", e);
      }
    }

    else if (msg.action === "resolveInjuryDecision" && _isResponsibleGM()) {
      await CombatHUD._executeInjuryResolution(msg.choice, msg.payload, msg.messageId);
    }

    else if (msg.action === "applyAssistToTaskCard" && _isResponsibleGM()) {
      // A non-author player asked the GM to update a chat message they don't own.
      const { messageId, newContent, newRollData, newFlag } = msg;
      if (!messageId || !newContent) return;
      const m = game.messages.get(messageId);
      if (!m) {
        console.warn(`STA2e Toolkit | applyAssistToTaskCard: message ${messageId} not found`);
        return;
      }
      const upd = { content: newContent };
      if (newRollData) upd["flags.sta2e-toolkit.rollData"] = newRollData;
      if (newFlag)     upd[`flags.sta2e-toolkit.${newFlag.key}`] = newFlag.value;
      await m.update(upd).catch(e =>
        console.error("STA2e Toolkit | applyAssistToTaskCard update failed:", e));
    }

    else if (msg.action === SHIP_CREW_ACTION && _isResponsibleGM()) {
      // A ship's owner added or removed a character they cannot update
      // (crew-manifest.js addShipCrew / removeShipCrew).
      const ship  = game.actors.get(msg.shipId);
      const actor = game.actors.get(msg.actorId);
      if (ship && actor) await applyShipCrewRequest(msg.op, ship, actor);
    }

    else if (msg.action === APPEARANCE_SOCKET_ACTION && _isResponsibleGM()) {
      // A user picked a look on a figure they own but cannot update — see
      // appearance.js; ownership is re-checked on this side.
      await handleAppearanceRequest(msg);
    }

    else if (msg.action === "assistPendingUpdate" && _isResponsibleGM()) {
      // A player declared (or resolved) an Assist / Direct on a token they cannot
      // update — their own ship token, or another character's token in ground combat.
      const { op, sceneId, tokenId, key, entry } = msg;
      if (!tokenId || !key) return;
      const scene = sceneId ? game.scenes.get(sceneId) : null;
      const td = scene?.tokens?.get(tokenId)
        ?? canvas.tokens?.get(tokenId)?.document
        ?? null;
      if (!td) {
        console.warn(`STA2e Toolkit | assistPendingUpdate: token ${tokenId} not found`);
        return;
      }
      await applyAssistPendingRequest(td, op, key, entry);
    }

    else if (msg.action === "initiativeSpend" && _isResponsibleGM()) {
      // A player bought a turn-order spend for a combatant they own. Which pool
      // moves, and in which direction, is derived from the combatant's side
      // inside applyTurnOrderSpend — not from whoever is executing this — so the
      // relay through the GM cannot flip a player's Threat payment into a spend.
      const { kind, combatantId, payment, userName } = msg;
      if (!kind) return;
      await applyTurnOrderSpend({ kind, combatantId, payment, userName });
    }

    else if (msg.action === "initiativeSetActions" && _isResponsibleGM()) {
      const { combatantId, kind, value } = msg;
      const combatant = game.combat?.combatants?.get(combatantId);
      if (!combatant) {
        console.warn(`STA2e Toolkit | initiativeSetActions: combatant ${combatantId} not found`);
        return;
      }
      await setActionUsed(combatant, kind, value);
      try { ui.combat?.render(); } catch {}
    }

    else if (msg.action === "applyMakeYourOwnLuckTaskRoll" && _isResponsibleGM()) {
      const { messageId, requesterUserId, stressAlreadyApplied } = msg;
      let newRollData = msg.newRollData;
      if (!messageId || !newRollData?.makeYourOwnLuckUsed) return;
      const m = game.messages.get(messageId);
      if (!m) {
        console.warn(`STA2e Toolkit | applyMakeYourOwnLuckTaskRoll: message ${messageId} not found`);
        return;
      }
      if (!getShipCardUserAccess(m, newRollData, requesterUserId).canUse) {
        whisperTalentRefusal(requesterUserId, "you do not have permission to use this talent on that task.");
        return;
      }
      if (m.getFlag("sta2e-toolkit", "confirmed")) {
        whisperTalentRefusal(requesterUserId, "the results of that task were already confirmed.");
        return;
      }

      const currentRollData = m.getFlag("sta2e-toolkit", "rollData") ?? {};
      if (currentRollData.makeYourOwnLuckUsed) {
        whisperTalentRefusal(requesterUserId, "the talent has already been used on that task.");
        return;
      }
      if (rollDataHasAnyRerollUsed(currentRollData)) {
        whisperTalentRefusal(requesterUserId, "it cannot be used after rerolling on that task.");
        return;
      }

      if (!stressAlreadyApplied) {
        const stressActor = resolveTalentStressActor(newRollData);
        const stressResult = stressActor ? await applyTalentStressCost(stressActor) : null;
        if (!stressResult) {
          whisperTalentRefusal(
            requesterUserId,
            `${stressActor?.name ?? "the character"} cannot pay the 1 Stress cost, so nothing was changed.`,
          );
          return;
        }
        newRollData = { ...newRollData, makeYourOwnLuckStress: stressResult };
      }

      await m.update({
        content: buildPlayerRollCardHtml(newRollData),
        "flags.sta2e-toolkit.rollData": newRollData,
      }).catch(e =>
        console.error("STA2e Toolkit | applyMakeYourOwnLuckTaskRoll update failed:", e));
    }

    else if (msg.action === "applyExtendedTaskResult" && _isResponsibleGM()) {
      try {
        await applyExtendedTaskResult({
          taskData: msg.taskData,
          result: msg.result,
          momentumWork: msg.momentumWork,
          requesterUserId: msg.requesterUserId,
        });
      } catch (e) {
        console.error("STA2e Toolkit | applyExtendedTaskResult via socket failed:", e);
      }
    }

    else if (msg.action === "applyExtendedTaskExtraWork" && _isResponsibleGM()) {
      try {
        await applyExtendedTaskExtraWork({
          messageId: msg.messageId,
          extendedTaskActorId: msg.extendedTaskActorId,
          requesterUserId: msg.requesterUserId,
        });
      } catch (e) {
        console.error("STA2e Toolkit | applyExtendedTaskExtraWork via socket failed:", e);
      }
    }

    else if (msg.action === "applyExtendedTaskIntervalSpend" && _isResponsibleGM()) {
      try {
        await applyExtendedTaskIntervalSpend({
          messageId: msg.messageId,
          extendedTaskActorId: msg.extendedTaskActorId,
          requesterUserId: msg.requesterUserId,
        });
      } catch (e) {
        console.error("STA2e Toolkit | applyExtendedTaskIntervalSpend via socket failed:", e);
      }
    }

    else if (msg.action === "applyExtendedTaskIntervalExhaust" && _isResponsibleGM()) {
      try {
        await applyExtendedTaskIntervalExhaust({
          messageId: msg.messageId,
          extendedTaskActorId: msg.extendedTaskActorId,
          requesterUserId: msg.requesterUserId,
        });
      } catch (e) {
        console.error("STA2e Toolkit | applyExtendedTaskIntervalExhaust via socket failed:", e);
      }
    }

    else if (msg.action === "resolveReactorAction" && _isResponsibleGM()) {
      try {
        await CombatHUD.resolveReactorAction({
          reactorAction: msg.reactorAction,
          taskData: msg.taskData,
          result: msg.result,
          resolution: msg.resolution,
          requesterUserId: msg.requesterUserId,
        });
      } catch (e) {
        console.error("STA2e Toolkit | resolveReactorAction via socket failed:", e);
      }
    }

    else if (msg.action === "applyScanForWeakness" && _isResponsibleGM()) {
      // Player confirmed a Scan for Weakness roll — apply conditions/flags to the target token.
      const { sourceTokenId, targetTokenId, sourceName, rollOwnerUserId } = msg;
      const sourceToken = canvas.tokens.get(sourceTokenId);
      const targetToken = canvas.tokens.get(targetTokenId);
      if (!targetToken) return;
      // Runs the GM branch of applyScanForWeakness; returned card HTML is discarded
      // (the player already created the ChatMessage on their client)
      await applyScanForWeakness(sourceToken, targetToken, sourceName, { rollOwnerUserId });
    }

    else if (msg.action === "updateScanForWeaknessCard" && _isResponsibleGM()) {
      const message = msg.messageId ? game.messages.get(msg.messageId) : null;
      if (!message) return;
      await updateScanForWeaknessCard(message, msg.updates ?? {}, msg.requesterUserId);
    }

    else if (msg.action === "runImpulseEngageCard" && _isResponsibleGM()) {
      const message = msg.messageId ? game.messages.get(msg.messageId) : null;
      if (!getShipCardUserAccess(message, msg.payload, msg.requesterUserId).canUse) return;
      const _impTok = canvas?.tokens?.get(msg.payload?.tokenId)
        ?? (msg.payload?.actorId ? canvas?.tokens?.placeables?.find(t => t.actor?.id === msg.payload.actorId) : null);
      if (_impTok) _impTok.document.setFlag("sta2e-toolkit", "_impulseActive", true).catch(() => {});
      await runImpulseEngageCard(msg.payload, msg.destination);
    }

    else if (msg.action === "runWarpEngageCard" && _isResponsibleGM()) {
      const message = msg.messageId ? game.messages.get(msg.messageId) : null;
      if (!getShipCardUserAccess(message, msg.payload, msg.requesterUserId).canUse) return;
      const _warpTok = canvas?.tokens?.get(msg.payload?.tokenId)
        ?? (msg.payload?.actorId ? canvas?.tokens?.placeables?.find(t => t.actor?.id === msg.payload.actorId) : null);
      if (_warpTok) _warpTok.document.setFlag("sta2e-toolkit", "_warpActive", true).catch(() => {});
      await runWarpEngageCard(msg.payload, msg.destination);
    }

    else if (msg.action === "runWarpFleeCard" && _isResponsibleGM()) {
      const message = msg.messageId ? game.messages.get(msg.messageId) : null;
      if (!getShipCardUserAccess(message, msg.payload, msg.requesterUserId).canUse) return;
      // The requested style is re-validated against the actor's traits inside
      // runWarpFleeCard — a client cannot talk its way into a gated effect.
      await runWarpFleeCard(msg.payload, { styleId: msg.warpStyleId });
    }

    else if (msg.action === "updateShipCardLock" && _isResponsibleGM()) {
      const { messageId, updates } = msg;
      if (!messageId || !updates) return;
      const m = game.messages.get(messageId);
      if (!m) return;
      if (!getShipCardUserAccess(m, {}, msg.requesterUserId).canUse) return;

      const payload = {};
      for (const [key, value] of Object.entries(updates)) {
        payload[`flags.sta2e-toolkit.${key}`] = value;
      }
      await m.update(payload).catch(err =>
        console.error("STA2e Toolkit | updateShipCardLock failed:", err));
    }

    else if (msg.action === "zonesUpdated") {
      game.sta2eToolkit?.zoneOverlay?.refresh();
      game.sta2eToolkit?.zoneVisibility?.refresh();
      game.sta2eToolkit?.zoneMonitor?._debouncedRefresh();
    }

    // Sensors: Reveal / Sensor Sweep resolve on the active GM so no hidden
    // vessel's identity reaches the rolling player's client (sensor-contacts.js).
    else if (msg.action === "sensorReveal" && _isResponsibleGM()) {
      resolveSensorReveal(msg).catch(err => console.error("STA2e Toolkit | Reveal failed:", err));
    }
    else if (msg.action === "sensorSweep" && _isResponsibleGM()) {
      resolveSensorSweep(msg).catch(err => console.error("STA2e Toolkit | Sensor Sweep failed:", err));
    }

    else if (msg.action === "zoneMovementPayment" && _isResponsibleGM()) {
      game.sta2eToolkit?.zoneMovementLog?.processPayment(msg.messageId, msg.payment, msg.isNpc, msg.cost, {
        userId: msg.requesterUserId,
        actorId: msg.actorId,
        tokenId: msg.tokenId,
      });
    }

    // Player-started ground opposed tasks are created by the GM client so
    // hosted permission models cannot block the initial opposed chat card.
    else if (msg.action === "startGroundCombatOpposedTask" && _isResponsibleGM()) {
      try {
        const opts = msg.opts ?? {};
        if (!canUserStartGroundOpposedTask(opts, msg.requesterUserId)) {
          console.warn("STA2e Toolkit | startGroundCombatOpposedTask denied:", msg.requesterUserId, opts);
          return;
        }
        await startGroundCombatOpposedTask(opts);
      } catch (e) {
        console.error("STA2e Toolkit | startGroundCombatOpposedTask via socket failed:", e);
      }
    }

    else if (msg.action === "startStarshipCombatOpposedTask" && _isResponsibleGM()) {
      try {
        await startStarshipCombatOpposedTask(msg.opts ?? {});
      } catch (e) {
        console.error("STA2e Toolkit | startStarshipCombatOpposedTask via socket failed:", e);
      }
    }

    // ── Opposed Task (social/skill) — a non-GM player finished their roll ───
    // Only the GM can update the chat card's flags, so players forward results
    // over the socket and we apply them here.
    else if (msg.action === "opposedTaskRollComplete" && _isResponsibleGM()) {
      try {
        await applyOpposedRollResult({
          messageId:     msg.messageId,
          taskId:        msg.taskId,
          side:          msg.side,
          successes:     msg.successes,
          complications: msg.complications,
          dice:          msg.dice,
          rollData:      msg.rollData,
          traitDifficultyDelta: msg.traitDifficultyDelta,
          appliedTraitEffects: msg.appliedTraitEffects,
          trackerMessageId: msg.trackerMessageId,
          trackerFloat:  msg.trackerFloat,
          trackerBanked: msg.trackerBanked,
        });
      } catch (e) {
        console.error("STA2e Toolkit | applyOpposedRollResult via socket failed:", e);
      }
    }

    // ── Defender (player) confirmed their roll — relay to resolveDefenderRoll ──
    // Only fires on the GM's client when a player is the defender.
    // (When the GM is the defender, combat-hud.js calls resolveDefenderRoll directly.)
    else if (msg.action === "defenderRollComplete" && _isResponsibleGM()) {
      const { successes, bonusMomentum } = msg;
      if (typeof successes !== "number") return;
      await game.sta2eToolkit?.resolveDefenderRoll?.({
        successes,
        bonusMomentum: Math.max(0, Number(bonusMomentum) || 0),
      });
    }

    // ── Open the attacker's roller on their specific client ──────────────────
    // Handles the case where the attacker is a player (not the GM).
    // Not GM-gated — every client checks whether they are the intended target.
    else if (msg.action === "openAttackerRoller") {
      if (msg.targetUserId !== game.userId) return;

      const attackerToken = canvas.tokens?.get(msg.attackerTokenId);
      const attackerActor = game.actors?.get(msg.attackerActorId) ?? attackerToken?.actor;
      if (!attackerActor) {
        console.warn("STA2e Toolkit | openAttackerRoller: attacker actor not found", msg.attackerActorId);
        return;
      }

      if (msg.isNpcAttacker) {
        openNpcRoller(attackerActor, attackerToken ?? null, msg.rollerOpts);
      } else {
        openPlayerRoller(attackerActor, attackerToken ?? null, msg.rollerOpts);
      }
    }
  };
  // Normally NOT a second `game.socket.on` — the subscription was made back in
  // `init` and has been queueing for us. This call is idempotent and only
  // actually subscribes if that one somehow failed.
  _subscribeToolkitSocket();
  _drainPendingSocketMsgs();

  // Seed default campaign for new worlds
  if (game.user.isGM && campaignStore.getCampaigns().length === 0) {
    await campaignStore.addCampaign({
      name: "USS Navajo",
      era: "tng",
      stardate: 49523.7,
      calendarDate: "2372-03-14",
      time: { hours: 8, minutes: 0 }
    });
    ui.notifications.info("STA 2e Toolkit: Default campaign created. Open ⚙ to configure.");
  }

  await hud.render();
  alertHud.render();

  // Deferred so it also catches hooks other modules register late in ready.
  setTimeout(() => _shimTokenlessCombatantHookErrors(), 0);

  _toolkitReadyCompleted = true;
});

// ---------------------------------------------------------------------------
// Compatibility shim — tokenless crew combatants vs third-party combat hooks
// ---------------------------------------------------------------------------
// The toolkit adds ship crew officers to the combat tracker as actor-only
// combatants with no scene token. Some modules (observed: Monk's Combat
// Details, combat-turn.js `combatant.token.getFlag(...)`) assume every
// combatant has a token and throw on officer turns. Foundry catches SYNC hook
// errors itself, but ASYNC hooks that reject produce unhandled promise
// rejections and abort the rest of that module's turn handling. This shim
// wraps registered combat-hook functions so returned promise rejections are
// caught and logged as warnings instead. It changes no sync behavior and
// nothing about our own logic.
const _SHIMMED_COMBAT_HOOKS = ["updateCombat", "combatStart", "combatTurn", "combatRound", "combatTurnChange"];

// Each unique suppressed error is logged once per session, at debug level, so
// the console stays clean during play (enable the Verbose filter to see them).
const _shimSeenErrors = new Set();

function _logSuppressedHookError(hookName, err) {
  const key = `${hookName}:${err?.message ?? err}`;
  if (_shimSeenErrors.has(key)) return;
  _shimSeenErrors.add(key);
  console.debug(
    `STA2e Toolkit | Suppressed async "${hookName}" hook rejection `
    + "(a module likely assumed combatant.token exists on a tokenless crew combatant). "
    + "Logged once per session:", err);
}

function _shimTokenlessCombatantHookErrors() {
  if (!game.modules.get("monks-combat-details")?.active) return;
  try {
    const registry = Hooks.events;
    if (!registry) return;
    for (const hookName of _SHIMMED_COMBAT_HOOKS) {
      const entries = registry[hookName];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (typeof entry?.fn !== "function" || entry.fn._sta2eShimmed) continue;
        const original = entry.fn;
        const wrapped = function (...args) {
          const result = original.apply(this, args);
          if (typeof result?.catch === "function") {
            result.catch(err => _logSuppressedHookError(hookName, err));
          }
          return result;
        };
        wrapped._sta2eShimmed = true;
        entry.fn = wrapped;
      }
    }
  } catch (err) {
    console.warn("STA2e Toolkit | Combat hook shim could not be applied:", err);
  }
}

// ---------------------------------------------------------------------------
// Settings change hooks
// ---------------------------------------------------------------------------

function _refreshLcarsRing() {
  game.sta2eToolkit?.lcarsRing?.refresh?.();
}

[
  "canvasReady",
  "createToken",
  "updateToken",
  "deleteToken",
  "createActor",
  "updateActor",
  "deleteActor",
].forEach(hookName => Hooks.on(hookName, _refreshLcarsRing));

Hooks.on("controlToken", () => {
  game.sta2eToolkit?.lcarsRing?.handleTokenControl?.();
});

[
  "createCombat",
  "updateCombat",
  "deleteCombat",
  "createCombatant",
  "updateCombatant",
  "deleteCombatant",
].forEach(hookName => Hooks.on(hookName, () => {
  game.sta2eToolkit?.lcarsRing?.handleCombatStateChange?.();
}));

// Live-update alert sound volume when the user adjusts the slider
Hooks.on("settingChanged", (namespace, key, value) => {
  if (namespace === "sta2e-toolkit" && key === "alertVolume") {
    game.sta2eToolkit?.alertHud?.updateVolume();
  }
});

function _hasExplicitOwnerPermission(document, userId) {
  const ownerLevel = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const explicit = document?.ownership?.[userId];
  return Number(explicit) >= ownerLevel;
}

function _tokenMatchesPrimaryActor(token, primaryActor) {
  if (!token || !primaryActor) return false;
  const actor = token.actor ?? token.document?.actor ?? null;
  return actor?.id === primaryActor.id
    || actor?.uuid === primaryActor.uuid
    || token.document?.actorId === primaryActor.id;
}

function _findExplicitlyOwnedSceneToken() {
  const tokens = canvas.tokens?.placeables ?? [];
  const userId = game.user.id;
  const primaryActor = game.user.character ?? null;

  const explicitlyOwned = tokens.filter(token =>
    _hasExplicitOwnerPermission(token.document, userId)
    || _hasExplicitOwnerPermission(token.actor, userId)
  );

  return explicitlyOwned.find(token => _tokenMatchesPrimaryActor(token, primaryActor))
    ?? explicitlyOwned[0]
    ?? tokens.find(token => _tokenMatchesPrimaryActor(token, primaryActor))
    ?? null;
}

function _schedulePrimaryCharacterSelection() {
  if (game.user.isGM) return;
  if (!canvas?.ready) return;
  if (!game.settings.get("sta2e-toolkit", "forcePrimaryCharacterSelection")) return;

  setTimeout(() => {
    if (!canvas?.ready || game.user.isGM) return;
    if (!game.settings.get("sta2e-toolkit", "forcePrimaryCharacterSelection")) return;

    const token = _findExplicitlyOwnedSceneToken();
    if (!token) return;

    token.control({ releaseOthers: true });
  }, 250);
}

// ---------------------------------------------------------------------------
// canvasReady — fires for ALL users when the active scene changes.
// If the new scene has a pinned campaign, make it the world active campaign.
// Scenes without a pin leave the current active campaign unchanged —
// so the last-used campaign sticks until a pinned scene overrides it.
// Only the GM writes the setting; players just re-render.
// ---------------------------------------------------------------------------

Hooks.on("canvasReady", async () => {
  const toolkit = game.sta2eToolkit;
  console.log("STA2e | canvasReady fired — toolkit:", toolkit);
  if (!toolkit) return;

  // ── Zone toolbar — create once, persists across scene changes ───────────
  if (!toolkit.zoneToolbar && game.user.isGM) {
    toolkit.zoneToolbar = new ZoneToolbar();
  }
  // Close toolbar on scene change so the user starts fresh
  if (toolkit.zoneToolbar?.isOpen) toolkit.zoneToolbar.close();

  // ── Zone overlay — init / refresh on scene change ───────────────────────
  // Must run before any early returns so zones are always available.
  try {
    toolkit.zoneOverlay?.destroy();
    const overlay = new ZoneOverlay();
    toolkit.zoneOverlay = overlay;
    overlay.draw();
    // If there was an existing editor, reconnect it; otherwise create one
    if (toolkit.zoneEditor) {
      toolkit.zoneEditor.overlay = overlay;
      toolkit.zoneEditor.setTool(null);
      // New scene, possibly a new grid size — re-apply the zone size preset.
      toolkit.zoneEditor.resyncSizesFromGrid();
    } else {
      toolkit.zoneEditor = new ZoneEditState(overlay);
    }
    console.log("STA2e | canvasReady — zoneOverlay:", toolkit.zoneOverlay, "zoneEditor:", toolkit.zoneEditor);
  } catch (err) {
    console.warn("STA2e Toolkit | Zone overlay init error:", err);
  }

  // ── Zone drag ruler — recreate on scene change ──────────────────────────
  try {
    toolkit.zoneDragRuler?.destroy();
    toolkit.zoneDragRuler = new ZoneDragRuler();
  } catch (err) {
    console.warn("STA2e Toolkit | Zone drag ruler init error:", err);
  }

  // ── Zone movement log — recreate on scene change ────────────────────────
  try {
    toolkit.zoneMovementLog?.destroy();
    toolkit.zoneMovementLog = new ZoneMovementLog();
  } catch (err) {
    console.warn("STA2e Toolkit | Zone movement log init error:", err);
  }

  // ── Zone visibility — hide tokens in obscured zones for non-same-zone players ─
  try {
    toolkit.zoneVisibility?.destroy();
    toolkit.zoneVisibility = new ZoneVisibility();
    toolkit.zoneVisibility.refresh();
  } catch (err) {
    console.warn("STA2e Toolkit | Zone visibility init error:", err);
  }

  // Refresh zone monitor for new scene
  toolkit.zoneMonitor?._debouncedRefresh();

  _schedulePrimaryCharacterSelection();

  if (game.user.isGM) {
    const pinnedId = canvas?.scene?.getFlag("sta2e-toolkit", "campaignOverride") ?? null;
    if (pinnedId) {
      const campaign = toolkit.campaignStore.getCampaignById(pinnedId);
      if (campaign) {
        // Save + switch happen immediately; pool restore is deferred by one tick
        // so the STA system's own canvasReady hooks finish before we write to
        // sta.momentum / sta.threat (avoids the STA tracker overwriting us).
        await toolkit.campaignStore.setActiveCampaign(pinnedId, { deferRestore: true });
        // HUD re-render is triggered by setActiveCampaign → no extra call needed
        return;
      }
    }
  }

  // No pin on this scene (or player client) — re-render with current active.
  // On the GM client, also restore the active campaign's saved pools so the
  // tracker reflects wherever that campaign left off.
  // Re-assert, not a switch: a campaign with no saved pools is left alone here
  // rather than having 0 written through on every scene change.
  if (_isResponsibleGM()) {
    const activeId = toolkit.campaignStore.getActiveCampaignId();
    if (activeId) await toolkit.campaignStore.restoreActivePools(activeId);
  }
  toolkit.hud?.render();

  // Restore persistent breach FX for any breach-flagged ships on this scene.
  // State is stored on the token document (not the actor) so each wildcard
  // instance is independent.
  setTimeout(() => {
    for (const token of canvas.tokens?.placeables ?? []) {
      const breachFlag = token.document?.getFlag("sta2e-toolkit", "warpBreachImminent");
      if (breachFlag === true) {
        CombatHUD._startBreachTrailFX(token);
      }
    }
  }, 1500);
});

// ---------------------------------------------------------------------------
// isZonesEnabled — checks both the global master switch and per-scene flag.
// Zone overlay rendering and zone-aware ruler/drag use this gate.
// ---------------------------------------------------------------------------

export function isZonesEnabled(scene = canvas?.scene) {
  const globalOn = game.settings.get("sta2e-toolkit", "showZoneBorders");
  if (!globalOn) return false;
  // If the scene has an explicit per-scene flag, honour it; default = true
  const perScene = scene?.getFlag("sta2e-toolkit", "zonesEnabled");
  return perScene !== false; // undefined (not set) treated as enabled
}

// ---------------------------------------------------------------------------
// renderSceneConfig — inject "STA2e Zones" section into scene config.
// ---------------------------------------------------------------------------

Hooks.on("renderSceneConfig", (app, html) => {
  if (!game.user.isGM) return;

  // In v13 ApplicationV2 the hook receives (app, HTMLElement, data).
  // Normalise: if html is an array-like (jQuery / old API) unwrap it.
  const root = html instanceof HTMLElement ? html : (html[0] ?? html);

  // Guard: only inject once (hook can fire multiple times on re-render).
  if (root.querySelector(".sta2e-zones-fieldset")) return;

  const scene = app.document ?? app.object;
  if (!scene) return;

  const zonesEnabled  = scene.getFlag("sta2e-toolkit", "zonesEnabled")      ?? true;
  const showLabels    = scene.getFlag("sta2e-toolkit", "zoneShowLabels")    ?? true;
  const showFill      = scene.getFlag("sta2e-toolkit", "zonePlayShowFill")  ?? false;
  const hideBorders   = scene.getFlag("sta2e-toolkit", "zoneHideBorders")   ?? false;
  const defaultColor  = scene.getFlag("sta2e-toolkit", "zoneDefaultColor")  ?? scene.getFlag("sta2e-toolkit", "zonePlayBorderColor") ?? "";
  const movementLog   = scene.getFlag("sta2e-toolkit", "zoneMovementLog")   ?? false;
  const dynamicOn     = scene.getFlag("sta2e-toolkit", "dynamicZones")      === true;
  const dynamicRadius = scene.getFlag("sta2e-toolkit", "dynamicZoneRadius") ?? "";
  const dynamicDefault = getDefaultDynamicZoneRadius();
  const hasDrawnZones = getSceneZones(scene).length > 0;

  const section = document.createElement("fieldset");
  section.className = "sta2e-zones-fieldset";
  section.innerHTML = `
    <legend>STA2e Zones</legend>
    <div class="form-group">
      <label>Enable Zones on this Scene</label>
      <input type="checkbox" name="sta2e-zones-enabled" ${zonesEnabled ? "checked" : ""}/>
      <p class="notes">Show zone overlay and enable zone-aware ruler and drag ruler on this scene.</p>
    </div>
    <div class="form-group">
      <label>Default Zone Color</label>
      <div class="form-fields">
        <input type="color" name="sta2e-zones-default-color" value="${defaultColor || "#4488ff"}" style="width:50px;height:28px;padding:1px;cursor:pointer;"/>
        <input type="text"  name="sta2e-zones-default-color-text" value="${defaultColor}" placeholder="#4488ff" style="flex:1;" maxlength="9"/>
        <button type="button" id="sta2e-zones-default-clear" style="width:auto;padding:2px 8px;" title="Reset to built-in default (#4488ff)">↺ Reset</button>
      </div>
      <p class="notes">Color used for all zones that have no custom color set. Individual zones can override this in the Zone Editor.</p>
    </div>
    <div class="form-group">
      <label>Show Zone Fill During Play</label>
      <input type="checkbox" name="sta2e-zones-show-fill" ${showFill ? "checked" : ""}/>
      <p class="notes">When off (default), only border lines are visible during play. Enable to show each zone's fill color.</p>
    </div>
    <div class="form-group">
      <label>Hide Zone Borders During Play</label>
      <input type="checkbox" name="sta2e-zones-hide-borders" ${hideBorders ? "checked" : ""}/>
      <p class="notes">Hide all zone border lines during play on this scene. Zones remain active for mechanics.</p>
    </div>
    <div class="form-group">
      <label>Show Zone Labels</label>
      <input type="checkbox" name="sta2e-zones-show-labels" ${showLabels ? "checked" : ""}/>
      <p class="notes">Show zone name labels during play on this scene.</p>
    </div>
    <div class="form-group">
      <label>Zone Movement Log</label>
      <input type="checkbox" name="sta2e-zones-movement-log" ${movementLog ? "checked" : ""}/>
      <p class="notes">Post a chat message when a token moves between zones on this scene.</p>
    </div>
    <div class="form-group">
      <label>Dynamic Zones</label>
      <input type="checkbox" name="sta2e-zones-dynamic" ${dynamicOn ? "checked" : ""}/>
      <p class="notes">For scenes without a zone grid. Every token carries its own zone — a band of pixels around its footprint — so weapon range, Area attacks and "within Close range" work without drawing zones.${hasDrawnZones ? " <strong>This scene has drawn zones, which take priority while they exist.</strong>" : ""}</p>
    </div>
    <div class="form-group">
      <label>Dynamic Zone Radius (px)</label>
      <div class="form-fields">
        <input type="number" name="sta2e-zones-dynamic-radius" min="1" step="1" value="${dynamicRadius}" placeholder="${dynamicDefault}"/>
      </div>
      <p class="notes sta2e-dynamic-zone-bands"></p>
    </div>
    <div class="form-group">
      <label>Zone Editor</label>
      <button type="button" id="sta2e-open-zone-editor" style="width:auto;padding:2px 10px;">
        <i class="fas fa-vector-square"></i> Open Zone Editor
      </button>
      <p class="notes">Open the Zone Editor toolbar (Shift+Z).</p>
    </div>`;

  section.querySelector("#sta2e-open-zone-editor")?.addEventListener("click", () => {
    game.sta2eToolkit?.zoneToolbar?.toggle();
  });

  // ── Dynamic zone radius → live band readout ──────────────────────────────
  const radiusInput = section.querySelector("[name='sta2e-zones-dynamic-radius']");
  const bandsNote   = section.querySelector(".sta2e-dynamic-zone-bands");
  const renderBands = () => {
    const v = Number(radiusInput?.value);
    const r = radiusInput?.value !== "" && Number.isFinite(v) && v > 0 ? v : dynamicDefault;
    const grid = scene.grid?.size || 100;
    const sq = n => `${n}px (${Math.round((n / grid) * 10) / 10} sq)`;
    if (bandsNote) {
      bandsNote.innerHTML = `Measured hull edge to hull edge. Blank uses the world default (${dynamicDefault}px). ` +
        `Close ≤ ${sq(r)} · Medium ≤ ${sq(r * 3)} · Long ≤ ${sq(r * 5)} · Extreme beyond.`;
    }
  };
  radiusInput?.addEventListener("input", renderBands);
  renderBands();

  // ── Default color picker ↔ text sync ─────────────────────────────────────
  const colorPicker = section.querySelector("[name='sta2e-zones-default-color']");
  const colorText   = section.querySelector("[name='sta2e-zones-default-color-text']");
  const colorClear  = section.querySelector("#sta2e-zones-default-clear");
  if (colorPicker && colorText) {
    colorPicker.addEventListener("input", () => { colorText.value = colorPicker.value; });
    colorText.addEventListener("change", () => {
      const v = colorText.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) colorPicker.value = v;
    });
    colorClear?.addEventListener("click", () => {
      colorText.value = "";
      colorPicker.value = "#4488ff";
    });
  }

  // v13 SceneConfig: tab content has class "tab" AND data-tab="basics".
  // Use the same selector that other modules (terrainmapper) rely on.
  // Must check for .tab class first — plain [data-tab="basics"] also matches
  // the nav <a> link and would insert the fieldset into the navigation.
  const basicsTab = root.querySelector('.tab[data-tab="basics"]')
    ?? root.querySelector('section[data-tab="basics"]');

  if (basicsTab) {
    basicsTab.appendChild(section);
    app.setPosition?.({ height: "auto" });
  } else {
    // Last-resort: append to the form
    const form = root.querySelector("form") ?? root;
    form.appendChild(section);
    app.setPosition?.({ height: "auto" });
  }

  // Save flags on native form submit — avoids touching the frozen app.options object.
  const form = root.querySelector("form") ?? root;
  form.addEventListener("submit", async () => {
    const enabled        = form.querySelector("[name='sta2e-zones-enabled']")?.checked ?? true;
    const showLblChk     = form.querySelector("[name='sta2e-zones-show-labels']")?.checked ?? true;
    const showFillChk    = form.querySelector("[name='sta2e-zones-show-fill']")?.checked ?? false;
    const hideBordersChk = form.querySelector("[name='sta2e-zones-hide-borders']")?.checked ?? false;
    const log            = form.querySelector("[name='sta2e-zones-movement-log']")?.checked ?? false;
    const dynamicChk     = form.querySelector("[name='sta2e-zones-dynamic']")?.checked ?? false;
    const radiusRaw      = form.querySelector("[name='sta2e-zones-dynamic-radius']")?.value ?? "";
    const radiusNum      = Number(radiusRaw);
    const radiusVal      = radiusRaw !== "" && Number.isFinite(radiusNum) && radiusNum > 0 ? Math.round(radiusNum) : null;
    // Default color: use text field value if valid hex, else empty (use built-in default)
    const colorRaw       = (form.querySelector("[name='sta2e-zones-default-color-text']")?.value ?? "").trim();
    const colorVal       = /^#[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw : "";
    await scene.setFlag("sta2e-toolkit", "zonesEnabled",       enabled).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "zoneShowLabels",     showLblChk).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "zonePlayShowFill",   showFillChk).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "zoneHideBorders",    hideBordersChk).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "zoneDefaultColor",   colorVal).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "zoneMovementLog",    log).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "dynamicZones",       dynamicChk).catch(() => {});
    await scene.setFlag("sta2e-toolkit", "dynamicZoneRadius",  radiusVal).catch(() => {});
  }, { once: true });
});

// ---------------------------------------------------------------------------
// renderSceneConfig — inject "STA2e Display" section into scene config.
// Uses the native flag form path so Foundry persists it on submit.
// ---------------------------------------------------------------------------

Hooks.on("renderSceneConfig", (app, html) => {
  if (!game.user.isGM) return;

  const root = html instanceof HTMLElement ? html : (html[0] ?? html);
  if (root.querySelector(".sta2e-display-fieldset")) return;

  const scene = app.document ?? app.object;
  if (!scene) return;

  const hideElevation = scene.getFlag("sta2e-toolkit", "hideTokenElevation") === true;

  const section = document.createElement("fieldset");
  section.className = "sta2e-display-fieldset";
  section.innerHTML = `
    <legend>STA2e Display</legend>
    <div class="form-group">
      <label>Hide Token Elevation Text</label>
      <input type="checkbox" name="flags.sta2e-toolkit.hideTokenElevation" ${hideElevation ? "checked" : ""}/>
      <p class="notes">Hide the elevation text badge drawn beneath tokens on this scene. The module setting of the same name hides it on every scene.</p>
    </div>`;

  const basicsTab = root.querySelector('.tab[data-tab="basics"]')
    ?? root.querySelector('section[data-tab="basics"]');

  if (basicsTab) basicsTab.appendChild(section);
  else (root.querySelector("form") ?? root).appendChild(section);
  app.setPosition?.({ height: "auto" });
});

// ---------------------------------------------------------------------------
// renderSceneConfig — "Visual Novel Stage" section (flag vnMode, native form
// paths, so Foundry's own submit saves it). The live cast is vnStage, written
// by the stage panel; vn-stage.js draws it.
// ---------------------------------------------------------------------------

Hooks.on("renderSceneConfig", (app, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : (html[0] ?? html);
  if (root.querySelector(".sta2e-vn-fieldset")) return;
  const scene = app.document ?? app.object;
  if (!scene) return;
  const m = normalizeVnMode(scene.getFlag("sta2e-toolkit", "vnMode"));
  const esc = (s) => String(s ?? "").replace(/"/g, "&quot;");
  const p = "flags.sta2e-toolkit.vnMode";
  const section = document.createElement("fieldset");
  section.className = "sta2e-vn-fieldset";
  section.innerHTML = `
    <legend>Visual Novel Stage</legend>
    <div class="form-group">
      <label>Visual Novel Stage</label>
      <input type="checkbox" name="${p}.enabled" ${m.enabled ? "checked" : ""}/>
      <p class="notes">Show a full-screen backdrop with the characters' standing art (the Stage tab of each actor's Appearances) over the map. The GM directs it from the Visual Novel Stage panel.</p>
    </div>
    <div class="form-group">
      <label>Follow Tokens</label>
      <input type="checkbox" name="${p}.followTokens" ${m.followTokens ? "checked" : ""}/>
      <p class="notes">Characters whose tokens are on the viewed level stand on stage by themselves, ordered left to right as on the map. Hidden tokens stay off stage for players.</p>
    </div>
    <div class="form-group">
      <label>Backdrop</label>
      <select name="${p}.background">
        <option value="level" ${m.background === "level" ? "selected" : ""}>The viewed level's background</option>
        <option value="custom" ${m.background === "custom" ? "selected" : ""}>A different image</option>
      </select>
      <p class="notes">With the level's background, each level of the scene is its own location.</p>
    </div>
    <div class="form-group">
      <label>Backdrop Image</label>
      <div class="form-fields"><file-picker name="${p}.customBackground" type="imagevideo" value="${esc(m.customBackground)}"></file-picker></div>
    </div>
    <div class="form-group">
      <label>Backdrop Fit</label>
      <select name="${p}.fit">
        <option value="cover" ${m.fit === "cover" ? "selected" : ""}>Fill the screen</option>
        <option value="contain" ${m.fit === "contain" ? "selected" : ""}>Show it whole</option>
      </select>
    </div>
    <div class="form-group">
      <label>Show the Map</label>
      <input type="checkbox" name="${p}.showMap" ${m.showMap ? "checked" : ""}/>
      <p class="notes">No backdrop: the figures stand over the map itself.</p>
    </div>`;
  const basicsTab = root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector('section[data-tab="basics"]');
  if (basicsTab) basicsTab.appendChild(section);
  else (root.querySelector("form") ?? root).appendChild(section);
  app.setPosition?.({ height: "auto" });
});

// ---------------------------------------------------------------------------
// Token drag ruler — patch Token prototype once in "init" (before canvas loads)
// ---------------------------------------------------------------------------

Hooks.once("setup", () => {
  // Register obscured-zone token visibility via libWrapper (must run at setup time).
  registerZoneVisibilityWrap();

  // Patch Token._getTooltipText so the elevation badge can be hidden.
  registerTokenElevationDisplay();

  // Patch Token._refreshBorder and wire the silhouette selection glow.
  registerTokenSelectGlow();

  // Draw a towed ship off its host's animated pose, so it keeps station instead
  // of trailing a GM round trip behind. Before registerWarpStretch, so the
  // stretch wraps outermost and captures the pinned position as its base.
  registerTractorTowPin();

  // Patch Token._refreshSize/_refreshMesh so the warp hull smear survives core's
  // own rewrites of mesh.scale.
  registerWarpStretch();

  // Planetary ring dust wake — each client follows replicated moves itself.
  registerRingDustWake();
  // Water Surface wakes — the same local follower, feeding the water shader.
  registerWaterWake();

  // Patch Token._onDragLeftStart / _onDragLeftDrop / _onDragLeftCancel to feed
  // the ZoneDragRuler. Through libWrapper when it is present, so other modules
  // wrapping the same methods (Baileywiki Mass Edit wraps _onDragLeftDrop) chain
  // with ours instead of libWrapper flagging a raw prototype overwrite.
  const TokenClass = foundry.canvas?.placeables?.Token;
  if (!TokenClass?.prototype) return;

  const startDrag = (token) => {
    try { game.sta2eToolkit?.zoneDragRuler?.startDrag(token); } catch { /* ignore */ }
  };
  const endDrag = () => {
    try { game.sta2eToolkit?.zoneDragRuler?.endDrag(); } catch { /* ignore */ }
  };

  if (typeof libWrapper !== "undefined") {
    const path = "foundry.canvas.placeables.Token.prototype";
    libWrapper.register("sta2e-toolkit", `${path}._onDragLeftStart`, function (wrapped, ...args) {
      const result = wrapped(...args);
      startDrag(this);
      return result;
    }, "WRAPPER");
    libWrapper.register("sta2e-toolkit", `${path}._onDragLeftDrop`, function (wrapped, ...args) {
      endDrag();
      return wrapped(...args);
    }, "WRAPPER");
    libWrapper.register("sta2e-toolkit", `${path}._onDragLeftCancel`, function (wrapped, ...args) {
      endDrag();
      return wrapped(...args);
    }, "WRAPPER");
    return;
  }

  const origStart = TokenClass.prototype._onDragLeftStart;
  const origDrop  = TokenClass.prototype._onDragLeftDrop;
  const origCancel = TokenClass.prototype._onDragLeftCancel;

  TokenClass.prototype._onDragLeftStart = function (event) {
    const result = origStart?.call(this, event);
    startDrag(this);
    return result;
  };

  TokenClass.prototype._onDragLeftDrop = function (event) {
    endDrag();
    return origDrop?.call(this, event);
  };

  TokenClass.prototype._onDragLeftCancel = function (event) {
    endDrag();
    return origCancel?.call(this, event);
  };
});

// ---------------------------------------------------------------------------
// createToken — clear per-token state flags when a new token is placed.
// Wildcard tokens copy the base actor's data; any token-scoped flags from a
// previous instance must be cleared so the new token starts fresh.
// ---------------------------------------------------------------------------

Hooks.on("createToken", async (tokenDoc) => {
  if (!game.user.isGM) return;
  // Clear any state that should never carry over to a fresh token placement
  const flagsToClear = ["shipStatus", "warpBreachImminent"];
  for (const flag of flagsToClear) {
    try {
      const existing = tokenDoc.getFlag("sta2e-toolkit", flag);
      if (existing !== undefined && existing !== null) {
        await tokenDoc.unsetFlag("sta2e-toolkit", flag);
      }
    } catch { /* flag didn't exist — fine */ }
  }
  const isUnlinkedToken = tokenDoc.actorLink === false || tokenDoc.isLinked === false;
  if (isUnlinkedToken && tokenDoc.getFlag("sta2e-toolkit", "hullDecals")) {
    await clearTokenLocalHullDecals(tokenDoc);
  }
  // Apply a random name from a rollable table if the actor matches a configured trait rule
  await applyWildcardName(tokenDoc);
  game.sta2eToolkit?.zoneMonitor?._debouncedRefresh();
});

Hooks.on("deleteToken", () => {
  game.sta2eToolkit?.zoneMonitor?._debouncedRefresh();
});

// (pin toggled while scene is already loaded)
// ---------------------------------------------------------------------------

Hooks.on("updateScene", (scene) => {
  if (scene.id !== canvas?.scene?.id) return;
  game.sta2eToolkit?.hud?.render();
  game.sta2eToolkit?.zoneOverlay?.refresh();
  game.sta2eToolkit?.zoneVisibility?.refresh();
});

// ---------------------------------------------------------------------------
// Combat HUD — auto-open on token control during active combat
// ---------------------------------------------------------------------------

Hooks.on("controlToken", (token, controlled) => {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud) return;

  if (controlled && token?.actor) {
    // Open for any token during active combat, or if already open/pinned.
    // hudCombat, not game.combat: a player's game.combat follows their
    // tracker sidebar and is often null while the GM's combat runs.
    if (hudCombat(token.document?.parent) || combatHud._pinned) {
      combatHud.open(token);
    }
  } else if (!controlled) {
    combatHud.close();
  }
});

// Refresh HUD when the user targets or un-targets a token so that buttons
// that require a target (Scan for Weakness, Ram, Tractor Beam, etc.) enable
// or disable immediately without needing to re-select the active ship.
Hooks.on("targetToken", (user, token, targeted) => {
  if (user.id !== game.user.id) return;   // only react to this client's own targeting
  const combatHud = game.sta2eToolkit?.combatHud;
  if (combatHud?._token) combatHud.refresh();
});

// Auto-open HUD when combat starts (Begin Combat clicked)
Hooks.on("updateCombat", async (combat, changes) => {
  // Auto-apply established lingering hazards at the start of each new round
  if (game.user.isGM && "round" in changes) {
    await ZoneHazard.applyLingeringForRound().catch(err =>
      console.warn("STA2e Toolkit | Lingering hazard round-start failed:", err)
    );
    await CombatHUD.applyPersistentShipDamageForRound?.().catch(err =>
      console.warn("STA2e Toolkit | Persistent ship damage round-start failed:", err)
    );
  }

  // ── Round-robin turn order ────────────────────────────────────────────────
  // Deliberately ahead of the combatHud/guardActive blocks below: the guardActive
  // block early-returns when the active combatant has no token, and tokenless
  // crew officers are the norm in ship combat (see the createCombatant hook).
  //
  // `Combat2d20#setTurn` ends in `this.update({round, turn})`, so a row-click in
  // the system's popcorn tracker lands here just like next/previous turn does.
  if (_isResponsibleGM()) {
    try {
      // `else if` is load-bearing. Foundry's nextRound()/startCombat() send
      // `{round, turn}` in ONE update, so treating the two independently would
      // log whoever happens to sit at turns[0] as having already taken a turn in
      // the new round — burning their activation and firing a bogus
      // "acted out of turn" warning against the side that should be going first.
      if ("round" in changes) await onRoundChanged(combat);
      else if ("turn" in changes && combat.combatant) await onTurnChanged(combat, combat.combatant);
      // No turn change, but a turn may still have been spent: the sta tracker's
      // ✓ "take action" control only writes flags.sta.actionsRemaining on the
      // Combat document. Reconcile picks those up. It only ever adds entries the
      // log is missing, so it is a no-op after the two branches above.
      else await reconcileActivations(combat);
    } catch (err) {
      console.warn("STA2e Toolkit | Turn-order update failed:", err);
    }
    // Brace for Impact ends with the turn it was served on. The round-robin
    // order does that itself; without it, the turn that just ended is
    // Foundry's previous combatant.
    if (!turnOrderEnabled() && ("turn" in changes || "round" in changes)) {
      const ended = combat.combatants.get(combat.previous?.combatantId);
      if (ended) await endBraceForImpactTurn(combat, ended).catch(err =>
        console.warn("STA2e Toolkit | Brace for Impact turn end failed:", err));
    }
  }

  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud) return;
  // `active` is set when an encounter is activated; Begin Combat only sends
  // {round: 1, turn: 0}, so it needs its own test.
  const begun = changes.round === 1 && (changes.turn ?? 0) === 0;
  const onThisScene = !combat.scene || combat.scene.id === canvas?.scene?.id;
  if ((changes.active === true || begun) && onThisScene) {
    const token = canvas.tokens?.controlled[0]
      ?? canvas.tokens?.get(combat.combatant?.tokenId);
    if (token?.actor) {
      combatHud.open(token);
    } else {
      combatHud.openRoster();
    }
  }

  // ── Clear expiring defensive flags when their expiry token's turn comes up ──
  // guardActive lasts until the guarded token's next turn; closeProtection until
  // the protector's. Both store the token id to watch in `expiresForTokenId`.
  if (game.user.isGM && ("turn" in changes || "round" in changes)) {
    const currentTokenId = combat.combatant?.tokenId ?? null;
    if (!currentTokenId) return;
    // A squad's guard ends on the squad's turn, whichever member holds its place.
    const currentSquadId = squadIdOf(combat.combatant?.token)
      ?? combat.combatant?.getFlag?.("sta2e-toolkit", "squadId") ?? null;
    for (const placeable of (canvas.tokens?.placeables ?? [])) {
      const td = placeable.document;
      for (const key of ["guardActive", "closeProtection"]) {
        const flagged = td?.getFlag("sta2e-toolkit", key);
        if (flagged?.expiresForTokenId === currentTokenId
          || (currentSquadId && flagged?.expiresForSquadId === currentSquadId)) {
          try { await td.unsetFlag("sta2e-toolkit", key); } catch(e) {
            console.warn(`STA2e Toolkit | Could not clear ${key} flag:`, e);
          }
        }
      }
    }
  }
});

// Tractor beam towing — the active GM holds a towed ship at a rigid offset in
// the host's local frame (flag `tractorBeam.tow`, geometry in tractor-tow.js).
// The target's pose is computed from the host's NEW pose alone, so it is
// idempotent: the ~44 overlapping steps of an impulse arc cannot drift it, and
// it swings behind the host through every turn. Never reintroduce delta
// tracking (last-position maps) — that is what drifted.
//
// The follow copies the host update's animation options, so the target glides
// in step with scripted moves and carries `sta2eScriptedMove` (zone logic runs
// once, on the final step). `sta2eTractorFollow` marks the follow's own writes;
// any OTHER move of the target re-anchors the offset, so a GM can reposition a
// towed ship and it stays where it was put.
// Not `teleport`: v13+ deprecates it — reading it off the options logs a
// warning, and passing it on logs another. A teleporting host's update also
// carries `animate: false`, which is what keeps the target's jump instant.
const TOW_COPY_OPTIONS = ["animate", "animation", "sta2eScriptedMove"];


function _isTowMove(changes) {
  return "x" in changes || "y" in changes || "rotation" in changes || "elevation" in changes;
}

// Refresh HUD if the same token's flags change (condition applied/removed)
Hooks.on("updateToken", (tokenDoc, changes, options) => {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (combatHud?._token && tokenDoc.id === combatHud._token.id) {
    if (changes.flags?.["sta2e-toolkit"]) combatHud.refresh();
  }

  if (!isActiveGM() || !_isTowMove(changes)) return;
  const state = tokenDoc.getFlag("sta2e-toolkit", "tractorBeam");
  // Beam-only locks remain visual; legacy locks without a behavior keep towing.
  if (!state || state.behavior === "beamOnly") return;
  const scene    = tokenDoc.parent;
  const gridSize = scene?.grid?.size ?? canvas.grid?.size ?? 100;

  if (state.targetTokenId) {
    // Host moved — put the target at its offset from the host's new pose.
    const targetDoc = scene?.tokens?.get(state.targetTokenId);
    if (!targetDoc) return;
    // Final (_source) poses, never the document's own x/y: core has already run
    // the first animation frame, so those hold where the host STARTED.
    const hostBox = towBox(tokenDoc, { gridSize });
    const tgtBox  = towBox(targetDoc, { gridSize });
    const pose = towPose(hostBox, resolveTowOffset(state, hostBox, tgtBox, gridSize), tgtBox);
    const opts = { sta2eTractorFollow: true };
    for (const k of TOW_COPY_OPTIONS) if (options && k in options) opts[k] = options[k];
    // Fire and forget: updates from one client reach the server in order, so
    // the steps of a scripted move stay in sequence without blocking the hook.
    targetDoc.update({ x: pose.x, y: pose.y, rotation: pose.rotation, elevation: pose.elevation }, opts)
      .catch(() => {});
    return;
  }

  if (state.sourceTokenId && !options?.sta2eTractorFollow) {
    // Target moved by something other than the follow — re-anchor to where it now is.
    const hostDoc   = scene?.tokens?.get(state.sourceTokenId);
    const hostState = hostDoc?.getFlag("sta2e-toolkit", "tractorBeam");
    if (hostState?.targetTokenId !== tokenDoc.id || hostState.behavior === "beamOnly") return;
    hostDoc.setFlag("sta2e-toolkit", "tractorBeam", {
      ...hostState,
      tow: captureTowOffset(towBox(hostDoc, { gridSize }), towBox(tokenDoc, { gridSize })),
    }).catch(() => {});
  }
});

// One of a tractor pair was deleted — clear the survivor's half of the lock.
Hooks.on("deleteToken", (tokenDoc) => {
  if (!isActiveGM()) return;
  const state = tokenDoc.getFlag("sta2e-toolkit", "tractorBeam");
  if (!state) return;
  const isHost  = !!state.targetTokenId;
  const other   = tokenDoc.parent?.tokens?.get(isHost ? state.targetTokenId : state.sourceTokenId);
  const oState  = other?.getFlag("sta2e-toolkit", "tractorBeam");
  if (!oState || (isHost ? oState.sourceTokenId : oState.targetTokenId) !== tokenDoc.id) return;
  other.unsetFlag("sta2e-toolkit", "tractorBeam").catch(() => {});
  // The beam effect is keyed by the host's id; a stub carries it when the host is gone.
  const hostId = isHost ? tokenDoc.id : other.id;
  Promise.resolve(CombatHUD.stopTractorBeamEffect({ id: hostId })).catch(() => {});
});

// Locks made while Token Attacher handled towing carry `usesTA` and no offset.
// Move them to the native follow once, detaching TA first if it is still on so
// the two never both move the target.
Hooks.once("ready", async () => {
  if (!isActiveGM()) return;
  const ta  = game.modules.get("token-attacher")?.active ? window.tokenAttacher : null;
  const Del = foundry.data.operators?.ForcedDeletion;
  for (const scene of game.scenes ?? []) {
    for (const doc of scene.tokens ?? []) {
      const state = doc.getFlag("sta2e-toolkit", "tractorBeam");
      if (!state?.usesTA) continue;
      const targetDoc = state.targetTokenId ? scene.tokens.get(state.targetTokenId) : null;
      if (ta?.detachElementFromToken && targetDoc) {
        if (scene.id === canvas.scene?.id && targetDoc.object && doc.object) {
          try { await ta.detachElementFromToken(targetDoc.object, doc.object, true); } catch { /* best effort */ }
        } else {
          console.warn(`STA2e Toolkit | Tractor lock on "${doc.name}" (scene "${scene.name}") is still attached in Token Attacher; view that scene and release/re-engage it, or disable Token Attacher.`);
        }
      }
      const update = Del
        ? { "flags.sta2e-toolkit.tractorBeam.usesTA": new Del() }
        : { "flags.sta2e-toolkit.tractorBeam.-=usesTA": null };
      if (targetDoc) {
        update["flags.sta2e-toolkit.tractorBeam.tow"] = captureTowOffset(towBox(doc, { gridSize: scene.grid?.size ?? 100 }), towBox(targetDoc, { gridSize: scene.grid?.size ?? 100 }));
      }
      await doc.update(update).catch(e => console.warn("STA2e Toolkit | Tractor lock migration failed:", e));
    }
  }
});

// ---------------------------------------------------------------------------
// Zone movement — feed ZoneMovementLog and combat soft warnings
// ---------------------------------------------------------------------------

// Store pre-move positions for zone movement detection
const _zoneMoveOrigins = new Map();
// Tracks the last known center for each token so the GM can recover origin
// when the move was initiated by a remote client (e.g. player on The Forge).
const _lastKnownTokenPositions = new Map();

Hooks.on("preUpdateToken", (tokenDoc, changes, options) => {
  if (options?.sta2eDeathThroes) return;   // ship death-throes drift — skip zone logging
  if (options?.sta2eWeaponReposition) return;   // cinematic firing nudge (in-zone) — skip zone logging
  if (options?.sta2eScriptedMove) return;   // scripted impulse/warp waypoint — zone logic runs once on the final (unflagged) update
  if (!("x" in changes || "y" in changes)) return;
  // Store the pre-move canvas center for zone distance calculation
  const gs = canvas.grid?.size ?? 100;
  const tw = (tokenDoc.width  ?? 1) * gs;
  const th = (tokenDoc.height ?? 1) * gs;
  _zoneMoveOrigins.set(tokenDoc.id, {
    x: tokenDoc.x + tw / 2,
    y: tokenDoc.y + th / 2,
  });
});

// Pre-populate last-known positions whenever a scene becomes ready so the
// very first move of any token has a valid fallback on the GM client.
Hooks.on("canvasReady", () => {
  _lastKnownTokenPositions.clear();
  const gs = canvas.grid?.size ?? 100;
  for (const token of canvas.tokens?.placeables ?? []) {
    const tw = (token.document.width  ?? 1) * gs;
    const th = (token.document.height ?? 1) * gs;
    _lastKnownTokenPositions.set(token.id, {
      x: token.document.x + tw / 2,
      y: token.document.y + th / 2,
    });
  }
});

// ── Scene Warp ───────────────────────────────────────────────────────────────
// The whole scene at warp: the streak field, the formation heading lock, and the
// nacelle glow held lit while it runs. State is a scene flag (scene-warp.js), so
// **nothing here broadcasts** — every client receives the Scene update from
// Foundry and reacts locally, which is also what gives a player who joins
// mid-warp the right picture.

/** tokenId → { glow, startedAt } for this client's own nacelle glows. */
const _sceneWarpGlows = new Map();
let _sceneWarpGlowTimer = null;

// The glow self-expires at `sweepMs + peakHoldMs` as a guard against a stuck
// effect. That guard was written for a *broadcast* glow, where a client could
// miss the stop; here the same client that starts one also owns stopping it, so
// the hold can be long. It is not infinite: a heartbeat re-arms an expired glow,
// and an interval well short of the hold means that re-arm — which visibly
// restarts the brightness ramp — effectively never fires during a session.
const SCENE_WARP_GLOW_HOLD_MS  = 600_000;
const SCENE_WARP_GLOW_CHECK_MS = 5_000;

function _stopSceneWarpGlow(tokenId) {
  const entry = _sceneWarpGlows.get(tokenId);
  if (!entry) return;
  _sceneWarpGlows.delete(tokenId);
  try { entry.glow?.stop?.(); } catch { /* already gone */ }
}

function _stopAllSceneWarpGlows() {
  for (const tokenId of [..._sceneWarpGlows.keys()]) _stopSceneWarpGlow(tokenId);
}

/**
 * Bring this client's nacelle glows in line with the scene.
 *
 * Reconciles rather than toggles, so a ship dropped onto the map mid-warp lights
 * up on its own and a deleted one is cleaned up. Local only — `playWarpChargeGlow`
 * rather than `broadcastWarpChargeGlow`, because every client runs this for
 * itself off the same flag.
 */
function _syncSceneWarpGlow() {
  if (!canvas?.ready || !isSceneAtFullWarp()) {
    _stopAllSceneWarpGlows();
    return;
  }
  const live = new Set();
  for (const token of sceneShipTokens()) {
    const id = token.document?.id;
    if (!id) continue;
    live.add(id);
    const entry = _sceneWarpGlows.get(id);
    if (entry && (performance.now() - entry.startedAt) < SCENE_WARP_GLOW_HOLD_MS) continue;
    if (entry) _stopSceneWarpGlow(id);
    // sweepMs of 1: the fore-to-aft sweep is the *jump's* power-up beat. A ship
    // already at warp has its nacelles lit, so it starts fully lit instead.
    const glow = playWarpChargeGlow(token, { sweepMs: 1, peakHoldMs: SCENE_WARP_GLOW_HOLD_MS });
    _sceneWarpGlows.set(id, { glow, startedAt: performance.now() });
  }
  for (const id of [..._sceneWarpGlows.keys()]) {
    if (!live.has(id)) _stopSceneWarpGlow(id);
  }
}

function _startSceneWarpGlowHeartbeat() {
  if (_sceneWarpGlowTimer) return;
  _sceneWarpGlowTimer = setInterval(_syncSceneWarpGlow, SCENE_WARP_GLOW_CHECK_MS);
}

Hooks.on("canvasReady", () => {
  _stopAllSceneWarpGlows();   // the previous scene's glows belong to its tokens
  syncSceneWarp();
  _syncSceneWarpGlow();
  _startSceneWarpGlowHeartbeat();
});

// The field's containers and the glows both hold PIXI objects parented into the
// token layer, which the teardown is about to destroy under them.
Hooks.on("canvasTearDown", () => {
  teardownTransporterShaderPlayback();
  detachSceneWarp();
  _stopAllSceneWarpGlows();
});

Hooks.on("updateScene", (scene, changes) => {
  if (scene.id !== canvas?.scene?.id) return;
  const warpChanged = foundry.utils.hasProperty(changes, "flags.sta2e-toolkit.sceneWarp");
  // Scene dimensions move the mask and the field span, so those need the full
  // rebuild rather than the cheap reconcile.
  const sizeChanged = ["width", "height", "padding", "grid"].some(k => k in changes);
  if (!warpChanged && !sizeChanged) return;
  if (sizeChanged) rebuildSceneWarpFrame();
  else syncSceneWarp();
  _syncSceneWarpGlow();
});

/**
 * The formation heading lock.
 *
 * Absolute, as the panel's tooltip says: ships translate bow-forward and never
 * turn. The GM keeps a per-token override — turning one ship by hand is honoured
 * and simply becomes that ship's heading; it deliberately does NOT re-aim the
 * fleet, which would let one nudge cascade into every ship on the map.
 *
 * The module's own scripted movement is let through untouched: those runners
 * already drop the rotation themselves under a lock (`_moveUpdate` in
 * ship-card-movement.js), and stripping it a second time here would differ
 * between a GM and a player running the same action.
 */
Hooks.on("preUpdateToken", (tokenDoc, changes, options) => {
  if (!("rotation" in changes)) return;
  if (game.user.isGM) return;                    // per-token GM override
  if (options?.sta2eSceneWarpAlign) return;      // the lock's own align pass
  if (options?.sta2eScriptedMove) return;        // scripted impulse/warp waypoint
  if (options?.sta2eWeaponReposition) return;    // cinematic firing nudge
  if (!isSceneHeadingLocked(tokenDoc.parent)) return;
  if (!isShipToken(tokenDoc)) return;
  delete changes.rotation;
});

// Sensor reveals (region-terrain.js): a vessel that cloaks or decloaks is no
// longer the contact the Reveal found, and any reveal change must re-run the
// visibility test — Foundry does not re-test vision on a flag write.
Hooks.on("updateToken", async (tokenDoc, changes) => {
  const revealChanged = foundry.utils.hasProperty(changes, `flags.sta2e-toolkit.${REVEAL_FLAG}`)
    || foundry.utils.hasProperty(changes, `flags.sta2e-toolkit.-=${REVEAL_FLAG}`);
  if ("hidden" in changes && _isResponsibleGM() && tokenDoc.getFlag("sta2e-toolkit", REVEAL_FLAG)) {
    await tokenDoc.unsetFlag("sta2e-toolkit", REVEAL_FLAG);
    return;
  }
  if (revealChanged || "hidden" in changes) {
    game.sta2eToolkit?.zoneVisibility?.refresh?.();
    syncSensorContactMarkers();
  }
});

Hooks.on("updateToken", async (tokenDoc, changes, _options, userId) => {
  if (_options?.sta2eDeathThroes) return;   // ship death-throes drift — skip zone logic
  if (_options?.sta2eWeaponReposition) return;   // cinematic firing nudge (in-zone) — skip zone logic
  if (_options?.sta2eScriptedMove) return;   // scripted impulse/warp waypoint — zone logic runs once on the final (unflagged) update
  if (!("x" in changes || "y" in changes)) return;

  game.sta2eToolkit?.zoneMonitor?._debouncedRefresh();

  const gs = canvas.grid?.size ?? 100;
  const tw = (tokenDoc.width  ?? 1) * gs;
  const th = (tokenDoc.height ?? 1) * gs;
  const newCenter = {
    x: (changes.x ?? tokenDoc.x) + tw / 2,
    y: (changes.y ?? tokenDoc.y) + th / 2,
  };

  // preHookOrigin: only present on the client that initiated the move.
  // Used exclusively for the movement-log card to avoid duplicates.
  const preHookOrigin = _zoneMoveOrigins.get(tokenDoc.id);
  _zoneMoveOrigins.delete(tokenDoc.id);

  // For GM-side zone logic (cover, combat warnings) fall back to the last
  // known position when the move was initiated by a remote client.
  // Read BEFORE updating so we have the pre-move position.
  const gmOrigin = preHookOrigin ?? (game.user.isGM ? _lastKnownTokenPositions.get(tokenDoc.id) : undefined);

  // Always keep last-known position up to date for future moves.
  _lastKnownTokenPositions.set(tokenDoc.id, newCenter);

  // Only the active GM authors hazard prompts, so the mover is not a recipient.
  if (isActiveGM() && gmOrigin && !game.sta2eToolkit?.zoneMovementLog?._suppressIds.has(tokenDoc.id)) {
    ZoneHazard.onTokenMove(tokenDoc, gmOrigin, newCenter).catch(err =>
      console.warn("STA2e Toolkit | Hazard entry prompt failed:", err));
  }

  // Movement log — only the initiating client creates the card.
  if (preHookOrigin && userId === game.user.id) {
    game.sta2eToolkit?.zoneMovementLog?.onTokenMove(tokenDoc, preHookOrigin, changes);
  }

  // All zone-based logic below is GM-only.
  if (!game.user.isGM) return;

  // A Reveal holds only "until that vessel moves" (Reveal, core rules).
  if (_isResponsibleGM() && tokenDoc.getFlag("sta2e-toolkit", REVEAL_FLAG)) {
    await tokenDoc.unsetFlag("sta2e-toolkit", REVEAL_FLAG);
  }

  const origin = gmOrigin;
  if (!origin) return;

  const perScene = canvas?.scene?.getFlag("sta2e-toolkit", "zonesEnabled");
  if (perScene === false) return;

  const dest = newCenter;
  const zones = getSceneZones();

  // ── Zone cover auto-apply (runs outside combat too) ───────────────────────
  if (zones.length > 0) {
    const destZone     = getZoneAtPoint(dest.x, dest.y, zones);
    const destHasCover = (destZone?.tags ?? []).includes("cover");
    const hasCoverNow  = !!(tokenDoc.getFlag("sta2e-toolkit", "coverActive"));
    if (destHasCover && !hasCoverNow) {
      await tokenDoc.setFlag("sta2e-toolkit", "coverActive", true);
      ui.notifications.info(`${tokenDoc.name} moved into cover.`);
    } else if (!destHasCover && hasCoverNow) {
      await tokenDoc.unsetFlag("sta2e-toolkit", "coverActive");
      ui.notifications.info(`${tokenDoc.name} moved out of cover.`);
    }
  }

  // ── Combat movement warnings ──────────────────────────────────────────────
  if (!game.combat?.active) return;

  // Drawn zones, or Dynamic Zones on a scene with no zone grid (a straight-line
  // move measured in zone-widths from where the token started).
  const info = measureMovement(origin, dest, getRangeContext());
  if (!isMovementMeasured(info)) return;
  if (info.zoneCount === 0) return; // moved within the same zone (Close/Contact) — no log

  const actor  = canvas.tokens?.get(tokenDoc.id)?.actor ?? null;
  if (!actor) return;
  const isShip = actor.system?.systems !== undefined;
  const zn     = info.zoneCount;

  // Check impulse active flag
  const impulseActive = tokenDoc.getFlag("sta2e-toolkit", "_impulseActive");
  const warpActive    = tokenDoc.getFlag("sta2e-toolkit", "_warpActive");

  if (impulseActive || (isShip && !warpActive)) {
    if (zn > 2) {
      ui.notifications.warn(
        `⚠ ${actor.name} moved ${zn} zones — exceeds Impulse limit of 2.`
      );
    }
    // Clear flag
    if (impulseActive) {
      tokenDoc.unsetFlag("sta2e-toolkit", "_impulseActive").catch(() => {});
    }
  }

  if (warpActive) {
    const enginesScore = actor.system?.systems?.engines?.value ?? null;
    if (enginesScore != null && zn > enginesScore) {
      ui.notifications.warn(
        `⚠ ${actor.name} moved ${zn} zones — exceeds Warp limit of ${enginesScore} (Engines).`
      );
    }
    tokenDoc.unsetFlag("sta2e-toolkit", "_warpActive").catch(() => {});
  }

  if (!isShip && zn > 2) {
    ui.notifications.warn(
      `⚠ ${actor.name} moved ${zn} zones — exceeds Sprint limit of 2.`
    );
  }
});

// Refresh HUD when the current token's actor data changes (shields, breaches,
// system values, shaken, etc. edited directly on the actor sheet)
Hooks.on("updateActor", (actor, changes) => {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud?._token) return;
  if (combatHud._token.actor?.id !== actor.id) return;
  combatHud.refresh();
});

// Refresh HUD when items on the current token's actor change (injuries added/removed)
Hooks.on("createItem", (item) => {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud?._token) return;
  if (combatHud._token.actor?.id !== item.parent?.id) return;
  combatHud.refresh();
});

Hooks.on("updateItem", (item) => {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud?._token) return;
  if (combatHud._token.actor?.id !== item.parent?.id) return;
  combatHud.refresh();
});

Hooks.on("deleteItem", (item) => {
  const combatHud = game.sta2eToolkit?.combatHud;
  if (!combatHud?._token) return;
  if (combatHud._token.actor?.id !== item.parent?.id) return;
  combatHud.refresh();
});

// ---------------------------------------------------------------------------
// Character sheet theme injection
// ---------------------------------------------------------------------------

// Classic TNG LCARS sheet colours — the show's multi-colour panels. Used for the
// TNG LCARS theme only; every other era spreads its own theme colours across the
// same parts (see _sheetThemePalette), so a TOS or Klingon sheet stays in era.
const _TNG_SHEET_PALETTE = {
  title:      "#FF9900",   // field titles
  bar:        "#9999CC",   // tab bar, section headers
  spine:      "#9999CC",   // the bar down the left of the right-hand column
  activeTab:  "#99CCFF",   // selected tab, systems header row
  button:     "#FFCC99",   // Perform Task / Assign Ships pill caps
  crewIdle:   "#CC99CC",   // Ship / Crew switch, unselected
  crewActive: "#FF9900",   // Ship / Crew switch, selected
};

function _sheetThemePalette(LC) {
  const themeKey = getActiveLcThemeKey();
  if (themeKey === "lcars-tng" || themeKey === "blue") return _TNG_SHEET_PALETTE;
  return {
    title:      LC.primary,
    bar:        LC.secondary,
    spine:      LC.secondary,
    activeTab:  LC.tertiary,
    button:     LC.primary,
    crewIdle:   LC.secondary,
    crewActive: LC.primary,
  };
}

/** Injects (or removes) a <style> tag that overrides the STA2e character sheet
 *  colors to match the currently active toolkit HUD theme.  Idempotent — safe
 *  to call any number of times. */
function _applySheetTheme() {
  return withBaseLcTheme(_applySheetThemeNow);
}

function _applySheetThemeNow() {
  // The era overlays (tos-sheet-theme.js) are tagged per sheet; re-tag open ones
  // first, since a theme or setting change is exactly what moves them in or out.
  refreshTosSheets();
  const STYLE_ID = "sta2e-sheet-theme";
  document.getElementById(STYLE_ID)?.remove();

  // A sheet wearing an overlay is skipped by every rule; so is one whose actor
  // picked its own palette (sta v2.8.0+, tagged by the renderActorSheetV2 hook
  // below), since these !important rules would otherwise fight either.
  const OVERLAYS = ":not(.sta2e-tos-sheet):not(.sta2e-tmp-sheet):not(.sta2e-ent-sheet):not(.sta2e-kli-sheet):not(.sta2e-rom-sheet)";
  const ROOTS = /\.(character-sheet|starship-sheet|extended-tasks)\b/g;
  const parts = [];
  // The campaign theme, for every sheet not wearing an LCARS skin of its own.
  if (game.settings.get("sta2e-toolkit", "themeCharacterSheet")) {
    parts.push(_sheetThemeCss()
      .replace(ROOTS, `.$1:not(.sta2e-own-palette *):not([data-sta2e-lcars])${OVERLAYS}`));
  }
  // An LCARS skin picked in the palette dialog wins over the theme, the switch
  // and the palette, as the era overlays do.
  for (const key of LCARS_SHEET_SKINS) {
    parts.push(withLcTheme(key, _sheetThemeCss)
      .replace(ROOTS, `.$1[data-sta2e-lcars="${key}"]`));
  }
  const el = document.createElement("style");
  el.id          = STYLE_ID;
  el.textContent = parts.join("\n");
  document.head.appendChild(el);
}

/** The sheet recolour for the theme in scope, written against `.character-sheet`,
 *  `.starship-sheet` and `.extended-tasks`; the caller scopes the roots. */
function _sheetThemeCss() {
  const LC  = getLcTokens();
  const P   = _sheetThemePalette(LC);
  const css = `
/* ── STA2e Toolkit — character sheet theme ── */
.character-sheet {
  /* Since sta v2.8.0 the system draws most sheet chrome through these five
     palette variables (titles, the spine, borders, tab bar, systems header).
     Setting them here, on the sheet root, outranks the values the system's
     palette picker writes on the window, so every var-based rule — including
     ones this block never names — follows the toolkit theme. */
  --sta-borderblue:     ${P.title};
  --sta-borderbluedark: ${P.spine};
  --sta-darkestblue:    ${LC.border};
  --sta-palestblue:     ${P.activeTab};
  --sta-palestbluedark: ${P.activeTab};
  /* The Crew tab's Ship / Crew switch (styles/ship-crew-tab.css). */
  --sta2e-crew-idle:    ${P.crewIdle};
  --sta2e-crew-active:  ${P.crewActive};
  --sta2e-crew-ink:     ${LC.bg};
  background: ${LC.bg} !important;
  color: ${LC.text} !important;
  scrollbar-color: ${LC.border} transparent !important;
}
.character-sheet .title {
  background-color: ${P.title} !important;
  border-color:     ${P.title} !important;
  color:            ${LC.bg} !important;
}
.character-sheet .text-entry,
.character-sheet .numeric-entry {
  border-color: ${LC.border} !important;
  color:        ${LC.text} !important;
  background:   transparent !important;
}
.character-sheet input,
.character-sheet textarea,
.character-sheet select {
  color: ${LC.text} !important;
}
/* Tab bar — a solid band in its own colour, as the system draws it, with the
   dark separators between tabs and the selected tab picked out. */
.character-sheet nav.sheet-tabs.tabs {
  background-color: ${P.bar} !important;
}
.character-sheet nav.sheet-tabs.tabs a.item {
  color:              ${LC.bg} !important;
  font-weight:        700;
  border-right-color: ${LC.bg} !important;
  text-shadow:        none !important;
}
.character-sheet nav.sheet-tabs.tabs a.item:first-child {
  border-left-color: ${LC.bg} !important;
}
.character-sheet nav.sheet-tabs.tabs a.item.active {
  background-color: ${P.activeTab} !important;
  color:            ${LC.bg} !important;
}
.character-sheet nav.sheet-tabs.tabs a.item:hover {
  color:       ${LC.textBright} !important;
  text-shadow: 0 0 6px ${LC.bg} !important;
}
.character-sheet .bottom-right-column {
  border-left-color: ${P.spine} !important;
}
.character-sheet .right-column::before {
  background-color: ${P.spine} !important;
}
.character-sheet .systems-block .stat.header.row {
  background-color: ${P.activeTab} !important;
  color:            ${LC.bg} !important;
}
.character-sheet .systems-block .field.breaches,
.character-sheet .row-right .numeric-entry {
  border-color: ${LC.border} !important;
}
.character-sheet .section .header {
  background-color: ${P.bar} !important;
  color:            ${LC.bg} !important;
}
.character-sheet .track .bar .box:hover {
  box-shadow: 0 0 8px ${P.title} !important;
}
.character-sheet .track .bar .box.stress.selected,
.character-sheet .track .bar .box.determination.selected,
.character-sheet .track .bar .box.rep.selected,
.character-sheet .track .bar .box.shields.selected,
.character-sheet .track .bar .box.power.selected,
.character-sheet .track .bar .box.crew.selected,
.character-sheet .track .bar .box.extendedtask.selected {
  background-color: ${P.title} !important;
  color:            ${LC.bg} !important;
  border-color:     ${P.title} !important;
}
.character-sheet .tracktitle {
  color: ${LC.textDim} !important;
}
.character-sheet .btn {
  border-color: ${P.button} !important;
  color:        ${LC.text} !important;
}
.character-sheet .btn:hover {
  background-color: ${P.button} !important;
  color:            ${LC.bg} !important;
}
.character-sheet .btn2 {
  border-color: ${LC.red} !important;
}
.character-sheet .btn2:hover {
  background-color: ${LC.red} !important;
  color:            ${LC.textBright} !important;
}
.character-sheet .btn3 {
  border-color: ${P.activeTab} !important;
}
.character-sheet .btn3:hover {
  background-color: ${P.activeTab} !important;
  color:            ${LC.bg} !important;
}
.app.window-app:has(.character-sheet) .window-header,
.application:has(.character-sheet) > .window-header {
  background:          ${LC.panel} !important;
  border-bottom-color: ${LC.border} !important;
  color:               ${LC.textBright} !important;
}
`;

  // Duplicate all selectors for .starship-sheet (starship + smallcraft)
  // and .extended-tasks (extended task actors) so they share the same theme.
  const shipCss         = css.replace(/\.character-sheet/g, ".starship-sheet");
  const extendedTaskCss = css.replace(/\.character-sheet/g, ".extended-tasks");
  return css + "\n" + shipCss + "\n" + extendedTaskCss;
}

/** Tags a sheet whose actor picked its own palette, or the System sheet skin in
 *  the palette dialog (tos-sheet-theme.js), so _applySheetTheme leaves it alone.
 *  Runs on every render, and the system re-renders the sheet itself when the
 *  palette or the skin flag changes. */
Hooks.on("renderActorSheetV2", (app) => {
  const palette = app.document?.system?.palette;
  const own = (!!palette && palette !== "default") || sheetSkinOf(app.document) === "system";
  app.element?.classList.toggle("sta2e-own-palette", own);
});

// ---------------------------------------------------------------------------
// Sheet-roller override — helpers
// ---------------------------------------------------------------------------

/** Returns true for any actor that is a starship or smallcraft. */
function _isShipActor(a) {
  return a.type === "starship" || a.type === "smallcraft";
}

/** Returns all world ship actors.
 *  Does not require ships to be placed on the canvas — characters can get
 *  ship assist from any ship actor in the world. */
function _allWorldShips() {
  return game.actors
    .filter(_isShipActor)
    .map(a => ({ label: a.name, actorId: a.id, shipActor: a, shipToken: null }));
}

function _orderedShipRefs(allShips, assignedShipIds) {
  const assigned = normalizeAssignedShips(assignedShipIds);
  const byId = new Map(allShips.map(s => [s.actorId, s]));
  const ordered = assigned.map(id => byId.get(id)).filter(Boolean);
  const used = new Set(ordered.map(s => s.actorId));
  return [
    ...ordered,
    ...allShips.filter(s => !used.has(s.actorId)),
  ];
}

function _assignedShipRefs(allShips, actor) {
  const assigned = normalizeAssignedShips(getAssignedShips(actor));
  const byId = new Map(allShips.map(s => [s.actorId, s]));
  return assigned.map(id => byId.get(id)).filter(Boolean);
}

function _serializeShipsForRoller(shipRefs) {
  return shipRefs.map(s => ({
    label:              s.label,
    actorId:            s.actorId,
    systems:            s.shipActor.system?.systems     ?? {},
    depts:              s.shipActor.system?.departments ?? {},
    hasAdvancedSensors: s.shipActor.items?.some(i =>
      i.name.toLowerCase().includes("advanced sensor suites") ||
      i.name.toLowerCase().includes("advanced sensors")
    ) ?? false,
    sensorsBreaches:    s.shipActor.system?.systems?.sensors?.breaches ?? 0,
  }));
}

function _escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[ch]);
}

/**
 * Find the active combat ship for a character actor.
 * Checks two paths in priority order:
 *   1. Character's assignedShips flag — any of those ships are active combatants.
 *   2. Character appears in a combat ship's crew manifest.
 * Returns { shipActor, combatant, stationIds: string[] } or null.
 */
function _getCombatShipContext(actor) {
  if (!game.combat?.active) return null;
  const assignedIds = normalizeAssignedShips(getAssignedShips(actor));
  const combatShips = game.combat.combatants.filter(c => c.actor && _isShipActor(c.actor));

  const contextForCombatant = (combatant) => {
    const shipActor = combatant.actor;
    const manifest   = getCrewManifest(shipActor);
    const stationIds = STATION_SLOTS
      .filter(s => (manifest[s.id] ?? []).includes(actor.id))
      .map(s => s.id);
    return { shipActor, combatant, stationIds };
  };

  for (const shipId of assignedIds) {
    const combatant = combatShips.find(c => c.actor?.id === shipId);
    if (combatant) return contextForCombatant(combatant);
  }

  for (const combatant of combatShips) {
    const shipActor = combatant.actor;
    const manifest   = getCrewManifest(shipActor);
    const stationIds = STATION_SLOTS
      .filter(s => (manifest[s.id] ?? []).includes(actor.id))
      .map(s => s.id);
    if (stationIds.length > 0)
      return { shipActor, combatant, stationIds };
  }
  return null;
}

/**
 * Returns all combat ship combatants that can be targeted, excluding the
 * character's own ship.  Used to populate the target-ship dropdown in the
 * combat task panel.
 */
function _getCombatTargetShips(excludeActorId) {
  if (!game.combat?.active) return [];
  return game.combat.combatants
    .filter(c => _isShipActor(c.actor) && c.actor?.id !== excludeActorId)
    .map(c => ({ label: c.name, actorId: c.actor.id, tokenId: c.tokenId }));
}

/** Open the "Assign Ships" management dialog for a character actor.
 *  Lists every ship actor in the world; currently assigned ones are pre-checked. */
async function _openAssignShipsDialog(actor) {
  const allShips = game.actors.filter(_isShipActor);
  if (!allShips.length) {
    ui.notifications.warn("STA2e Toolkit: No ship actors found in this world.");
    return;
  }

  const _readOrderedIdsFromElement = (root) => {
    const rows = [...root.querySelectorAll("[data-ship-row]")];
    const checkedIds = rows
      .filter(row => row.querySelector('input[name="ship"]')?.checked)
      .map(row => row.dataset.shipId);
    const defaultId = root.querySelector('input[name="default-ship"]:checked')?.value;
    const ordered = defaultId && checkedIds.includes(defaultId)
      ? [defaultId, ...checkedIds.filter(id => id !== defaultId)]
      : checkedIds;
    return normalizeAssignedShips(ordered);
  };

  function _buildContent() {
    const LC = getLcTokens();
    const presets     = game.settings.get("sta2e-toolkit", "shipPresets") ?? {};
    const currentIds  = normalizeAssignedShips(getAssignedShips(actor));
    const current     = new Set(currentIds);
    const presetNames = Object.keys(presets);
    const allRefs     = allShips.map(s => ({ label: s.name, actorId: s.id, shipActor: s, shipToken: null }));
    const orderedShips = _orderedShipRefs(allRefs, currentIds).map(s => s.shipActor);
    const defaultId   = currentIds.find(id => allShips.some(s => s.id === id)) ?? null;

    const inputStyle  = `background:${LC.panel};color:${LC.text};border:1px solid ${LC.border};border-radius:3px;padding:3px 6px;`;
    const btnStyle    = (color = LC.primary) =>
      `background:transparent;color:${color};border:2px solid ${color};border-radius:3px;` +
      `padding:3px 10px;cursor:pointer;font-weight:bold;font-size:0.8em;white-space:nowrap;` +
      `transition:background 0.15s,color 0.15s;`;

    const presetOptions = presetNames.length
      ? `<option value="" style="background:${LC.panel};">— Apply Preset —</option>` +
        presetNames.map(n => `<option value="${_escapeHtml(n)}" style="background:${LC.panel};color:${LC.text};">${_escapeHtml(n)}</option>`).join("")
      : `<option value="" disabled style="background:${LC.panel};">No saved presets</option>`;

    const rows = orderedShips.map(s => {
      const checked = current.has(s.id);
      const isDefault = checked && s.id === defaultId;
      const safeId = _escapeHtml(s.id);
      return `<div data-ship-row data-ship-id="${safeId}"
                style="display:grid;grid-template-columns:auto minmax(0,1fr) auto auto auto;align-items:center;gap:8px;padding:5px 8px;
                border-radius:4px;border-left:3px solid ${checked ? LC.primary : LC.border};
                background:${checked ? LC.panel : "transparent"};transition:background 0.1s;">
        <input type="checkbox" name="ship" value="${safeId}" ${checked ? "checked" : ""}
               title="Include this ship" style="accent-color:${LC.primary};width:14px;height:14px;">
        <span style="color:${LC.text};font-size:0.9em;letter-spacing:0.03em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${_escapeHtml(s.name)}</span>
        <label style="display:flex;align-items:center;gap:4px;color:${LC.textDim};font-size:0.72em;text-transform:uppercase;letter-spacing:0.06em;white-space:nowrap;">
          <input type="radio" name="default-ship" value="${safeId}" ${isDefault ? "checked" : ""} ${checked ? "" : "disabled"}
                 title="Use this ship by default" style="accent-color:${LC.secondary};width:13px;height:13px;">
          Default
        </label>
        <button type="button" data-ship-move="up" title="Move selected ship up"
                style="${btnStyle(LC.tertiary ?? LC.primary)};padding:2px 6px;font-size:0.7em;" ${checked ? "" : "disabled"}>Up</button>
        <button type="button" data-ship-move="down" title="Move selected ship down"
                style="${btnStyle(LC.tertiary ?? LC.primary)};padding:2px 6px;font-size:0.7em;" ${checked ? "" : "disabled"}>Down</button>
      </div>`;
    }).join("");

    return `
    <div style="background:${LC.bg};color:${LC.text};padding:8px;border-radius:4px;font-family:${LC.font ?? 'sans-serif'};">

      <!-- ── PRESETS section ───────────────────────────────────────── -->
      <div style="background:${LC.panel};border-radius:4px;padding:8px;margin-bottom:8px;">
        <div style="font-size:0.7em;font-weight:bold;letter-spacing:0.12em;text-transform:uppercase;
                    color:${LC.primary};margin-bottom:6px;border-bottom:1px solid ${LC.border};padding-bottom:3px;">
          ◈ Ship Crew Presets
        </div>
        <div style="display:flex;gap:4px;align-items:center;margin-bottom:6px;">
          <select id="sta2e-preset-select" style="flex:1;min-width:0;${inputStyle}">${presetOptions}</select>
          <button type="button" id="sta2e-preset-load"   style="${btnStyle(LC.primary)}" title="Apply preset to checkboxes">Apply</button>
          <button type="button" id="sta2e-preset-update" style="${btnStyle(LC.tertiary ?? LC.primary)}" title="Overwrite selected preset with current selection">Update</button>
          <button type="button" id="sta2e-preset-delete" style="${btnStyle(LC.red ?? '#ff4444')};padding:3px 8px;" title="Delete selected preset">✕</button>
        </div>
        <div style="display:flex;gap:4px;align-items:center;">
          <input id="sta2e-preset-name" type="text" placeholder="New preset name…"
                 style="flex:1;min-width:0;${inputStyle}">
          <button type="button" id="sta2e-preset-save" style="${btnStyle(LC.tertiary ?? LC.primary)}" title="Save current selection as preset">Save Preset</button>
        </div>
      </div>

      <!-- ── SHIP LIST ─────────────────────────────────────────────── -->
      <div style="font-size:0.7em;font-weight:bold;letter-spacing:0.12em;text-transform:uppercase;
                  color:${LC.primary};margin-bottom:4px;">◈ Ships</div>
      <div id="sta2e-ship-rows"
           style="max-height:250px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;
                  padding-right:4px;scrollbar-color:${LC.border} transparent;">
        ${rows}
      </div>
    </div>`;
  }

  // Tracks the last preset applied this session so Save can subscribe the actor to it
  let _presetApplied = null;

  // Wire preset controls + live styling after the dialog renders
  Hooks.once("renderDialogV2", (dlgApp, html) => {
    if (!html.querySelector("#sta2e-preset-select")) return; // wrong dialog
    const LC = getLcTokens();
    const shipRows = () => [...html.querySelectorAll("[data-ship-row]")];
    const checkedRows = () => shipRows().filter(row => row.querySelector('input[name="ship"]')?.checked);

    function _setDefaultIfNeeded(preferredId = null) {
      const checked = checkedRows();
      const defaultInputs = shipRows().map(row => row.querySelector('input[name="default-ship"]')).filter(Boolean);
      if (!checked.length) {
        defaultInputs.forEach(input => { input.checked = false; input.disabled = true; });
        return;
      }
      const preferredRow = preferredId
        ? checked.find(row => row.dataset.shipId === preferredId)
        : null;
      const existingRow = checked.find(row => row.querySelector('input[name="default-ship"]')?.checked);
      const targetRow = preferredRow ?? existingRow ?? checked[0];
      defaultInputs.forEach(input => {
        const row = input.closest("[data-ship-row]");
        input.disabled = !row?.querySelector('input[name="ship"]')?.checked;
        input.checked = row === targetRow;
      });
    }

    function _syncRows() {
      const checked = checkedRows();
      const defaultRow = checked.find(row => row.querySelector('input[name="default-ship"]')?.checked);
      shipRows().forEach(row => {
        const cb = row.querySelector('input[name="ship"]');
        const radio = row.querySelector('input[name="default-ship"]');
        const up = row.querySelector('[data-ship-move="up"]');
        const down = row.querySelector('[data-ship-move="down"]');
        const selected = !!cb?.checked;
        const idx = checked.indexOf(row);
        row.style.borderLeftColor = selected ? LC.primary : LC.border;
        row.style.background      = selected ? LC.panel   : "transparent";
        if (radio) radio.disabled = !selected;
        if (up) up.disabled = !selected || idx <= 1;
        if (down) down.disabled = !selected || row === defaultRow || idx < 0 || idx === checked.length - 1;
      });
    }

    function _moveUncheckedAfterChecked() {
      const container = html.querySelector("#sta2e-ship-rows");
      if (!container) return;
      const selected = checkedRows();
      const unselected = shipRows().filter(row => !row.querySelector('input[name="ship"]')?.checked);
      [...selected, ...unselected].forEach(row => container.appendChild(row));
    }

    function _applyShipIdOrder(ids) {
      const container = html.querySelector("#sta2e-ship-rows");
      if (!container) return;
      const orderedIds = normalizeAssignedShips(ids);
      const idSet = new Set(orderedIds);
      const rowById = new Map(shipRows().map(row => [row.dataset.shipId, row]));
      const orderedRows = orderedIds.map(id => rowById.get(id)).filter(Boolean);
      const remainingRows = shipRows().filter(row => !orderedRows.includes(row));
      [...orderedRows, ...remainingRows].forEach(row => {
        const cb = row.querySelector('input[name="ship"]');
        if (cb) cb.checked = idSet.has(row.dataset.shipId);
        container.appendChild(row);
      });
      _setDefaultIfNeeded(orderedIds[0]);
      _moveUncheckedAfterChecked();
      _syncRows();
    }

    html.querySelectorAll('input[name="ship"]').forEach(cb => {
      cb.addEventListener("change", () => {
        _setDefaultIfNeeded();
        _moveUncheckedAfterChecked();
        _syncRows();
      });
    });

    html.querySelectorAll('input[name="default-ship"]').forEach(input => {
      input.addEventListener("change", () => {
        const row = input.closest("[data-ship-row]");
        const firstChecked = checkedRows()[0];
        if (row && firstChecked && row !== firstChecked) {
          firstChecked.insertAdjacentElement("beforebegin", row);
        }
        _setDefaultIfNeeded(row?.dataset.shipId ?? null);
        _syncRows();
      });
    });

    html.querySelectorAll("[data-ship-move]").forEach(btn => {
      btn.addEventListener("click", () => {
        const row = btn.closest("[data-ship-row]");
        if (!row) return;
        const checked = checkedRows();
        const idx = checked.indexOf(row);
        if (btn.dataset.shipMove === "up" && idx > 1) {
          checked[idx - 1].insertAdjacentElement("beforebegin", row);
        } else if (btn.dataset.shipMove === "down" && idx >= 1 && idx < checked.length - 1) {
          checked[idx + 1].insertAdjacentElement("afterend", row);
        }
        _syncRows();
      });
    });

    // Hover effect on buttons
    html.querySelectorAll("button[type=button]").forEach(btn => {
      const origBg    = btn.style.background;
      const origColor = btn.style.color;
      const hoverBg   = btn.style.borderColor;
      btn.addEventListener("mouseenter", () => { btn.style.background = hoverBg; btn.style.color = LC.bg; });
      btn.addEventListener("mouseleave", () => { btn.style.background = origBg;  btn.style.color = origColor; });
    });

    function _refreshPresetDropdown() {
      const presets = game.settings.get("sta2e-toolkit", "shipPresets") ?? {};
      const sel = html.querySelector("#sta2e-preset-select");
      if (!sel) return;
      const names = Object.keys(presets);
      sel.innerHTML = names.length
        ? `<option value="" style="background:${LC.panel};">— Apply Preset —</option>` +
          names.map(n => `<option value="${_escapeHtml(n)}" style="background:${LC.panel};color:${LC.text};">${_escapeHtml(n)}</option>`).join("")
        : `<option value="" disabled style="background:${LC.panel};">No saved presets</option>`;
    }

    // Apply preset → tick matching checkboxes, track for Save subscription
    html.querySelector("#sta2e-preset-load")?.addEventListener("click", () => {
      const name = html.querySelector("#sta2e-preset-select")?.value;
      if (!name) return;
      _presetApplied = name;
      const presets = game.settings.get("sta2e-toolkit", "shipPresets") ?? {};
      _applyShipIdOrder(presets[name] ?? []);
    });

    // Update preset — overwrite with current selection and push to subscribed characters
    html.querySelector("#sta2e-preset-update")?.addEventListener("click", async () => {
      const name = html.querySelector("#sta2e-preset-select")?.value;
      if (!name) { ui.notifications.warn("Select a preset to update first."); return; }
      const ids = _readOrderedIdsFromElement(html);
      const presets = { ...(game.settings.get("sta2e-toolkit", "shipPresets") ?? {}), [name]: ids };
      await game.settings.set("sta2e-toolkit", "shipPresets", presets);

      // Push to every character actor subscribed to this preset
      const subscribers = game.actors.filter(a =>
        !_isShipActor(a) && a.getFlag("sta2e-toolkit", "activePreset") === name
      );
      if (subscribers.length) {
        await Promise.all(subscribers.map(a => setAssignedShips(a, ids)));
        ui.notifications.info(
          `STA2e Toolkit: Preset "${name}" updated and pushed to ` +
          `${subscribers.length} character${subscribers.length !== 1 ? "s" : ""}.`
        );
      } else {
        ui.notifications.info(`STA2e Toolkit: Preset "${name}" updated (${ids.length} ship${ids.length !== 1 ? "s" : ""}).`);
      }
    });

    // Delete preset
    html.querySelector("#sta2e-preset-delete")?.addEventListener("click", async () => {
      const name = html.querySelector("#sta2e-preset-select")?.value;
      if (!name) return;
      if (!confirm(`Delete preset "${name}"?`)) return;
      const presets = { ...(game.settings.get("sta2e-toolkit", "shipPresets") ?? {}) };
      delete presets[name];
      await game.settings.set("sta2e-toolkit", "shipPresets", presets);
      _refreshPresetDropdown();
      ui.notifications.info(`STA2e Toolkit: Preset "${name}" deleted.`);
    });

    // Save current selection as a named preset
    html.querySelector("#sta2e-preset-save")?.addEventListener("click", async () => {
      const name = html.querySelector("#sta2e-preset-name")?.value?.trim();
      if (!name) { ui.notifications.warn("Enter a preset name first."); return; }
      const ids = _readOrderedIdsFromElement(html);
      const presets = { ...(game.settings.get("sta2e-toolkit", "shipPresets") ?? {}), [name]: ids };
      await game.settings.set("sta2e-toolkit", "shipPresets", presets);
      html.querySelector("#sta2e-preset-name").value = "";
      _refreshPresetDropdown();
      ui.notifications.info(`STA2e Toolkit: Preset "${name}" saved (${ids.length} ship${ids.length !== 1 ? "s" : ""}).`);
    });

    _setDefaultIfNeeded();
    _moveUncheckedAfterChecked();
    _syncRows();
  });

  await foundry.applications.api.DialogV2.wait({
    window: { title: `Assign Ships — ${actor.name}` },
    content: _buildContent(),
    rejectClose: false,
    buttons: [
      {
        action: "save",
        label: "Save",
        icon: "fas fa-save",
        default: true,
        callback: async (_event, _button, dlg) => {
          const orderedShipIds = _readOrderedIdsFromElement(dlg.element);
          await setAssignedShips(actor, orderedShipIds);
          // Subscribe this actor to the applied preset so future Updates push here
          if (_presetApplied)
            await actor.setFlag("sta2e-toolkit", "activePreset", _presetApplied);
          ui.notifications.info(`STA2e Toolkit: Assigned ships updated for ${actor.name}.`);
        },
      },
      { action: "cancel", label: "Cancel", icon: "fas fa-times" },
    ],
  });
}

// _pickShipAssist removed — ship selection is now handled inline in the roller dialog

// ---------------------------------------------------------------------------
// Combat HUD — right-click context menu (available outside combat too)
// ---------------------------------------------------------------------------

Hooks.on("getTokenContextMenuEntries", (token, options) => {
  options.push({
    name:     "Quick Actions",
    icon:     '<i class="fas fa-crosshairs"></i>',
    condition: () => !!token?.actor,
    callback:  (li) => {
      // li is the token HTML element in the HUD — get the actual Token object
      const tokenObj = canvas.tokens.get(li.data("tokenId")) ?? canvas.tokens.controlled[0];
      game.sta2eToolkit?.combatHud?.open(tokenObj);
    }
  });

});

// ---------------------------------------------------------------------------
// Character sheet roller override — intercept onAttributeTest clicks
// ---------------------------------------------------------------------------

/**
 * Attach the capture-phase override listener to every onAttributeTest element
 * in the rendered sheet.  A data attribute guards against double-binding if
 * multiple hooks happen to fire for the same render (e.g. both a base-class
 * hook and a subclass hook).
 */
function _applySheetRollerOverride(app, html) {
  const overrideSheetRoller = game.settings.get("sta2e-toolkit", "overrideSheetRoller");

  // ── Inject "Assign Ships" button below Stress Modifier in the left panel ──
  const actor = app.document ?? app.actor;
  if (!actor) return;
  if (actor.getFlag?.("sta2e-toolkit", "starSystem")?.isStarSystem) return;

  html = html instanceof HTMLElement ? html : html?.[0] ?? html;
  if (!html?.querySelector) return;

  const alliedSource = actor.getFlag("sta2e-toolkit", "alliedMomentumSource") ?? "allied";
  const alliedUsesPlayerPool = alliedSource === "player";
  const alliedSourceHtml = `
    <div class="sta2e-allied-source" style="display:grid;grid-template-columns:auto minmax(118px,1fr);align-items:center;gap:5px;margin:1px 0 0;font-size:0.72em;line-height:1.05;">
      <span style="white-space:nowrap;">Momentum Source</span>
      <button type="button" class="sta2e-allied-source-toggle"
        data-source="${alliedUsesPlayerPool ? "player" : "allied"}"
        aria-pressed="${alliedUsesPlayerPool ? "true" : "false"}"
        title="Toggle between Allied NPC Momentum and Player Momentum"
        style="min-width:0;max-width:180px;height:20px;display:flex;align-items:center;justify-content:space-between;gap:5px;
          padding:1px 4px;border:1px solid var(--sta2e-primary,#c47f00);
          border-radius:999px;background:rgba(0,0,0,0.18);cursor:pointer;color:inherit;font-size:1em;line-height:1;">
        <span class="sta2e-allied-source-label">${alliedUsesPlayerPool ? "Player Pool" : "Allied NPC Pool"}</span>
        <span class="sta2e-allied-source-knob" aria-hidden="true"
          style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:14px;flex:0 0 28px;
            border-radius:999px;background:${alliedUsesPlayerPool ? "var(--sta2e-primary,#c47f00)" : "rgba(255,255,255,0.18)"};">
          <span style="width:10px;height:10px;border-radius:50%;background:#fff;
            transform:translateX(${alliedUsesPlayerPool ? "6px" : "-6px"});transition:transform 120ms ease;"></span>
        </span>
      </button>
    </div>`;
  const wireAlliedSourceToggle = block => {
    const toggle = block.querySelector(".sta2e-allied-source-toggle");
    if (!toggle) return;
    toggle.addEventListener("click", async (ev) => {
      ev.preventDefault();
      const next = toggle.dataset.source === "player" ? "allied" : "player";
      await actor.setFlag("sta2e-toolkit", "alliedMomentumSource", next);
      toggle.dataset.source = next;
      toggle.setAttribute("aria-pressed", next === "player" ? "true" : "false");
      const label = toggle.querySelector(".sta2e-allied-source-label");
      if (label) label.textContent = next === "player" ? "Player Pool" : "Allied NPC Pool";
      const knob = toggle.querySelector(".sta2e-allied-source-knob");
      if (knob) {
        knob.style.background = next === "player" ? "var(--sta2e-primary,#c47f00)" : "rgba(255,255,255,0.18)";
        const dot = knob.querySelector("span");
        if (dot) dot.style.transform = `translateX(${next === "player" ? "6px" : "-6px"})`;
      }
      game.socket?.emit("module.sta2e-toolkit", { action: "refreshPoolTracker" });
      game.sta2eToolkit?.poolTracker?.refresh?.();
    });
  };
  if (actor?.type === "character" && !html.querySelector(".sta2e-assign-ships-btn")) {
    const anchor = html.querySelector(".stressmod");
    if (anchor) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sta2e-assign-ships-btn check-button btn";
      btn.title = "Assign ships available for ship assist rolls";
      btn.innerHTML = 'Assign Ships';
      btn.style.cssText = "margin-top:8px;width:100%;cursor:pointer;";
      btn.addEventListener("click", (e) => { e.preventDefault(); _openAssignShipsDialog(actor); });
      anchor.insertAdjacentElement("afterend", btn);
    }
  }

  // ── Ship actors: inline NPC toggle + crew quality below the name field ─────
  if (_isShipActor(actor) && !html.querySelector(".sta2e-npc-ship-block")) {
    const nameField = html.querySelector(".name-field");
    if (nameField) {
      const isNpc   = actor.getFlag("sta2e-toolkit", "isNpcShip")   ?? false;
      const isAlliedNpc = actor.getFlag("sta2e-toolkit", "isAlliedNpc") ?? false;
      // Through CombatHUD so an unlinked token's own crew quality is read and
      // written where the Combat HUD's crew-quality row expects it.
      const quality = CombatHUD.getCrewQuality(actor);

      const CREW_QUALITIES = [
        { key: "poor",        label: "Poor"        },
        { key: "basic",       label: "Basic"       },
        { key: "proficient",  label: "Proficient"  },
        { key: "talented",    label: "Talented"    },
        { key: "exceptional", label: "Exceptional" },
      ];

      const radioHTML = CREW_QUALITIES.map(o => `
        <label class="sta2e-cq-option" style="display:inline-flex;align-items:center;gap:3px;margin:0;line-height:1;white-space:nowrap;font-size:0.78em;">
          <input type="radio" name="sta2e-crewQuality" value="${o.key}"
            ${quality === o.key ? "checked" : ""}
            style="margin:0;accent-color:var(--sta2e-primary,#c47f00);" />
          <span class="sta2e-cq-label">${o.label}</span>
        </label>`).join("");

      const block = document.createElement("div");
      block.className = "sta2e-npc-ship-block";
      block.style.cssText = "display:flex;flex-direction:column;gap:3px;margin:3px 0 2px;";
      block.innerHTML = `
        <label class="sta2e-npc-toggle" style="display:flex;align-items:center;gap:5px;margin:0;line-height:1.1;">
          <input type="checkbox" class="sta2e-npc-cb"
            ${isNpc ? "checked" : ""}
            style="margin:0;accent-color:var(--sta2e-primary,#c47f00);" />
          <span>NPC Ship</span>
        </label>
        <label class="sta2e-allied-npc-toggle" style="display:${isNpc ? "flex" : "none"};align-items:center;gap:5px;margin:0;line-height:1.1;">
          <input type="checkbox" class="sta2e-allied-npc-cb"
            ${isAlliedNpc ? "checked" : ""}
            style="margin:0;accent-color:var(--sta2e-primary,#c47f00);" />
          <span>Allied NPC</span>
        </label>
        <div class="sta2e-allied-npc-source-wrap" style="display:${isNpc && isAlliedNpc ? "block" : "none"};">
          ${alliedSourceHtml}
        </div>
        <div class="sta2e-crew-quality" style="display:${isNpc ? "flex" : "none"};align-items:center;gap:7px;flex-wrap:wrap;margin-top:1px;">
          <span class="sta2e-cq-title" style="font-size:0.72em;line-height:1;white-space:nowrap;">Crew Quality</span>
          ${radioHTML}
        </div>`;

      block.querySelector(".sta2e-npc-cb").addEventListener("change", async (ev) => {
        await actor.setFlag("sta2e-toolkit", "isNpcShip", ev.target.checked);
        block.querySelector(".sta2e-crew-quality").style.display =
          ev.target.checked ? "flex" : "none";
        block.querySelector(".sta2e-allied-npc-toggle").style.display =
          ev.target.checked ? "flex" : "none";
        block.querySelector(".sta2e-allied-npc-source-wrap").style.display =
          ev.target.checked && block.querySelector(".sta2e-allied-npc-cb")?.checked ? "block" : "none";
      });

      block.querySelector(".sta2e-allied-npc-cb").addEventListener("change", async (ev) => {
        await actor.setFlag("sta2e-toolkit", "isAlliedNpc", ev.target.checked);
        block.querySelector(".sta2e-allied-npc-source-wrap").style.display =
          ev.target.checked ? "block" : "none";
        game.socket?.emit("module.sta2e-toolkit", { action: "refreshPoolTracker" });
        game.sta2eToolkit?.poolTracker?.refresh?.();
      });

      wireAlliedSourceToggle(block);

      block.querySelectorAll('input[name="sta2e-crewQuality"]').forEach(radio => {
        radio.addEventListener("change", async (ev) => {
          if (ev.target.checked)
            await CombatHUD.setCrewQuality(actor, ev.target.value);
        });
      });

      nameField.insertAdjacentElement("afterend", block);
    }
  }

  const groundAlliedProfile = !_isShipActor(actor)
    ? CombatHUD.getGroundCombatProfile(actor)
    : null;
  if (
    groundAlliedProfile
    && !groundAlliedProfile.isPlayerOwned
    && !groundAlliedProfile.isShip
    && !html.querySelector(".sta2e-ground-allied-npc-block")
  ) {
    const anchor = html.querySelector("#bar-stress-renderer")?.closest(".track")
      ?? html.querySelector(".stressmod")
      ?? html.querySelector(".name-field");
    if (anchor) {
      const isAlliedNpc = actor.getFlag("sta2e-toolkit", "isAlliedNpc") ?? false;
      const block = document.createElement("div");
      block.className = "sta2e-ground-allied-npc-block";
      block.style.cssText = "display:flex;flex-direction:column;gap:3px;margin:3px 0 4px;";
      block.innerHTML = `
        <label style="display:flex;align-items:center;gap:5px;margin:0;cursor:pointer;font-size:0.78em;line-height:1.1;">
          <input type="checkbox" class="sta2e-allied-npc-cb"
            ${isAlliedNpc ? "checked" : ""}
            style="margin:0;accent-color:var(--sta2e-primary,#c47f00);">
          <span>Allied NPC</span>
        </label>
        <div class="sta2e-allied-npc-source-wrap" style="display:${isAlliedNpc ? "block" : "none"};">
          ${alliedSourceHtml}
        </div>`;
      block.querySelector(".sta2e-allied-npc-cb").addEventListener("change", async (ev) => {
        await actor.setFlag("sta2e-toolkit", "isAlliedNpc", ev.target.checked);
        block.querySelector(".sta2e-allied-npc-source-wrap").style.display =
          ev.target.checked ? "block" : "none";
        game.socket?.emit("module.sta2e-toolkit", { action: "refreshPoolTracker" });
        game.sta2eToolkit?.poolTracker?.refresh?.();
      });
      wireAlliedSourceToggle(block);
      anchor.insertAdjacentElement("afterend", block);
    }
  }

  // The class-level patch (_patchSheetRollerAction) is the normal route. These
  // per-render listeners are only the fallback for a system build whose sheets
  // no longer carry _onAttributeTest.
  if (!overrideSheetRoller || _sheetRollerPatched) return;

  html.querySelectorAll('[data-action="onAttributeTest"]:not([data-sta2e-roller-bound])').forEach(el => {
    el.dataset.sta2eRollerBound = "1";
    el.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      _openToolkitSheetRoller(app);
    }, true); // capture phase fires before ApplicationV2's delegated handler
  });
}

/** Open the toolkit roller for a sheet's Task button. `app` is the actor sheet. */
async function _openToolkitSheetRoller(app) {
  // ApplicationV2 exposes the document as app.document; legacy sheets use app.actor
  const actor = app.document ?? app.actor;
  if (!actor) return;

  // Best-available token for the actor on the current scene
  const pcToken = actor.getActiveTokens(true)[0]?.document
    ?? canvas.tokens?.placeables.find(t => t.actor?.id === actor.id)?.document
    ?? null;

  // ── Ship actors: assist roll or full NPC roller based on flag ────
  if (_isShipActor(actor)) {
    // Read currently selected system and department from the sheet checkboxes
    const sheetEl = app.element;
    let selectedSysKey  = null;
    let selectedDeptKey = null;
    sheetEl?.querySelectorAll('input.selector.system').forEach(cb => {
      if (cb.checked) selectedSysKey = cb.id.replace('.selector', '');
    });
    sheetEl?.querySelectorAll('input.selector.department').forEach(cb => {
      if (cb.checked) selectedDeptKey = cb.id.replace('.selector', '');
    });
    const shipOpts = {};
    if (selectedSysKey)  shipOpts.shipSystemKey = selectedSysKey;
    if (selectedDeptKey) shipOpts.shipDeptKey   = selectedDeptKey;
    if (CombatHUD.isNpcShip(actor)) {
      // The crew quality picked under the ship's name on this sheet; without
      // it the roller falls back to Proficient.
      openNpcRoller(actor, pcToken, { ...shipOpts, crewQuality: CombatHUD.getCrewQuality(actor) });
    } else {
      openNpcRoller(actor, pcToken, { ...shipOpts, isAssistRoll: true }); // ship assist card
    }
    return;
  }

  // ── Ground NPC characters (any actor type with NPC sheet + attributes) ──
  // getGroundCombatProfile distinguishes PCs/Supporting (isPlayerOwned:true) from
  // ground NPCs (minor/notable/major) — regardless of actor.type.
  // Ships were already handled above; only non-ship non-player actors reach here.
  const _npcProfile = CombatHUD.getGroundCombatProfile(actor);
  if (!_npcProfile.isPlayerOwned && !_npcProfile.isShip) {
    const _npcSheetEl = app.element;
    let _npcAttrKey = null;
    let _npcDiscKey = null;
    _npcSheetEl?.querySelectorAll('.attribute-block .selector.attribute').forEach(cb => {
      if (cb.checked) _npcAttrKey = cb.id.replace('.selector', '');
    });
    _npcSheetEl?.querySelectorAll('.discipline-block .selector.discipline').forEach(cb => {
      if (cb.checked) _npcDiscKey = cb.id.replace('.selector', '');
    });
    const _npcStats = readOfficerStats(actor);
    const _npcAllShips = _allWorldShips();
    const _npcSerializedShips = _npcAllShips.map(s => ({
      label:              s.label,
      actorId:            s.actorId,
      systems:            s.shipActor.system?.systems     ?? {},
      depts:              s.shipActor.system?.departments ?? {},
      hasAdvancedSensors: s.shipActor.items?.some(i =>
        i.name.toLowerCase().includes("advanced sensor suites") ||
        i.name.toLowerCase().includes("advanced sensors")
      ) ?? false,
      sensorsBreaches:    s.shipActor.system?.systems?.sensors?.breaches ?? 0,
    }));
    openNpcRoller(actor, pcToken, {
      groundMode:     true,
      groundIsNpc:    true,
      officer:        _npcStats || undefined,
      defaultAttr:    _npcAttrKey || undefined,
      defaultDisc:    _npcDiscKey || undefined,
      availableShips: _npcSerializedShips,
    });
    return;
  }

  // ── Player characters: check for ship assist ─────────────────────
  // Mirror the system's native _onAttributeTest logic: read which attribute
  // and discipline checkboxes are currently checked on the sheet.
  const sheetEl = app.element;
  let selectedAttrKey = null;
  let selectedDiscKey = null;
  sheetEl?.querySelectorAll('.attribute-block .selector.attribute').forEach(cb => {
    if (cb.checked) selectedAttrKey = cb.id.replace('.selector', '');
  });
  sheetEl?.querySelectorAll('.discipline-block .selector.discipline').forEach(cb => {
    if (cb.checked) selectedDiscKey = cb.id.replace('.selector', '');
  });

  // Read the PC's full stats so the roller can display the character's attr/disc values.
  const pcStats  = readOfficerStats(actor);
  const allShips = _allWorldShips();

  const assignedShips = _assignedShipRefs(allShips, actor);
  const orderedShips = assignedShips.length > 0 ? assignedShips : allShips;
  const serializedShips = _serializeShipsForRoller(orderedShips);
  if (assignedShips.length > 0 && serializedShips[0]) serializedShips[0]._defaultShip = true;

  // ── Combat task context (only when character is on a ship in active combat) ──
  const combatCtx = _getCombatShipContext(actor);
  const combatTaskContext = combatCtx ? (() => {
    // Serialize ship weapons for the Tactical station weapon sub-list
    const shipWeapons = (combatCtx.shipActor.items ?? [])
      .filter(i => i.type === "starshipweapon2e")
      .map(i => ({
        id:         i.id,
        name:       i.name,
        img:        i.img ?? "",
        damage:     i.system?.damage ?? 0,
        isTorpedo:  (i.system?.qualities?.torpedo ?? false) ||
                    i.name.toLowerCase().includes("torpedo") ||
                    i.name.toLowerCase().includes("missile"),
      }));
    // Resolve ship token for reading per-token flags (minor action states)
    const _shipToken = canvas.tokens?.placeables
      .find(t => t.actor?.id === combatCtx.shipActor.id) ?? null;
    const _isTactical = combatCtx.stationIds.includes("tactical");
    const _isHelm     = combatCtx.stationIds.includes("helm");
    const _isSensors  = combatCtx.stationIds.includes("sensors");
    return {
      bridgeStations: BRIDGE_STATIONS,
      taskParams:     TASK_PARAMS,
      myStations:     combatCtx.stationIds,
      combatShip: {
        label:   combatCtx.shipActor.name,
        actorId: combatCtx.shipActor.id,
        // Declared assists live on the ship TOKEN, but the roller is opened with
        // the character token — same bridge as targetingSolution below.
        tokenId: _shipToken?.id ?? null,
        sceneId: _shipToken?.scene?.id ?? null,
      },
      shipWeapons,
      targetShips:  _getCombatTargetShips(combatCtx.shipActor.id),
      preTargetId:  [...(game.user.targets ?? [])]
        .find(t => _isShipActor(t.actor))?.actor?.id ?? null,
      // Initial states for tactical minor action buttons (read once at roller open time)
      tacticalMinorStates: _isTactical ? {
        calibrateWeapons:  CombatHUD.hasCalibrateWeapons(_shipToken),
        targetingSolution: CombatHUD.hasTargetingSolution(_shipToken),
        weaponsArmed:      CombatHUD.getWeaponsArmed(combatCtx.shipActor),
        shieldsLowered:    CombatHUD.getShieldsLowered(combatCtx.shipActor),
      } : null,
      // Preserve the declared Targeting Solution benefit and system. The
      // dice roller is opened with the character token, while this state
      // lives on the combat ship token.
      targetingSolution: CombatHUD.getTargetingSolution(_shipToken),
      // Helm minor actions (Impulse + Thrusters are info-only, no persistent state)
      helmMinorStates: _isHelm ? {} : null,
      // Sensor minor actions (Calibrate Sensors is a toggle, Launch Probe is info-only)
      sensorMinorStates: _isSensors ? {
        calibrateSensors: CombatHUD.hasCalibratesensors(_shipToken),
      } : null,
      // Injected here to avoid circular import in npc-roller.js
      buildWeaponContext: (weapon) => buildWeaponContext(weapon),
      shipHasRapidFireTorpedo: hasRapidFireTorpedoLauncher(combatCtx.shipActor),
      openWeaponAttack: (shipActor, shipToken, weapon, officer) =>
        openWeaponAttackForOfficer(shipActor, shipToken, weapon, officer),
      applyDefenseMode: (shipActor, shipToken, conditionKey) =>
        applyDefenseModeForOfficer(shipActor, shipToken, conditionKey),
      applyModulateShields: (shipActor, shipToken) =>
        applyModulateShieldsForOfficer(shipActor, shipToken),
      applyCalibrateWeapons: (shipActor, shipToken) =>
        applyCalibrateWeaponsForOfficer(shipActor, shipToken),
      applyTargetingSolution: (shipActor, shipToken) =>
        applyTargetingSolutionForOfficer(shipActor, shipToken),
      consumeTargetingSolution: _isTactical ? (shipActor, shipToken, benefit, system) =>
        consumeTargetingSolutionForOfficer(shipActor, shipToken, benefit, system) : null,
      applyPrepare: (shipActor, shipToken) =>
        applyPrepareForOfficer(shipActor, shipToken),
      applyImpulse: _isHelm ? (shipActor, shipToken) =>
        applyImpulseForOfficer(shipActor, shipToken) : null,
      applyThrusters: _isHelm ? (shipActor, shipToken) =>
        applyThrustersForOfficer(shipActor, shipToken) : null,
      applyCalibrateSensors: _isSensors ? (shipActor, shipToken) =>
        applyCalibrateSensorsForOfficer(shipActor, shipToken) : null,
      consumeCalibrateSensors: _isSensors ? (shipActor, shipToken, benefit) =>
        consumeCalibrateSensorsForOfficer(shipActor, shipToken, benefit) : null,
      applyLaunchProbe: _isSensors ? (shipActor, shipToken) =>
        applyLaunchProbeForOfficer(shipActor, shipToken) : null,
      getMinorActionStates: () => _isTactical ? {
        weaponsArmed:  CombatHUD.getWeaponsArmed(combatCtx.shipActor),
        shieldsLowered: CombatHUD.getShieldsLowered(combatCtx.shipActor),
      } : null,
      applyDirect: (shipActor, shipToken) =>
        applyDirectForOfficer(shipActor, shipToken, actor),
      // False for NPC/allied NPC ships when the GM leaves them on the RAW
      // "NPC ships do not have Reserve Power" default — hides Regain Power.
      shipUsesReservePower: CombatHUD.shipUsesReservePower(combatCtx.shipActor),
      // Cloaking Device — Tactical station only, if the ship carries the talent
      shipHasCloakingDevice: _isTactical && hasCloakingDevice(combatCtx.shipActor),
      cloakingDeviceActive:  _isTactical
        ? ((combatCtx.shipActor?.statuses?.has("invisible") ?? false)
           || (_shipToken?.document?.hidden ?? false))
        : false,
      // applyCloakDeactivate: instant minor-action decloak (no roll)
      applyCloakDeactivate: _isTactical && hasCloakingDevice(combatCtx.shipActor)
        ? (sA, sT) => applyCloakDeactivateForOfficer(sA, sT)
        : null,
      applyReroutePower: async (shipActor, shipToken) => {
        const system = await showRerouteSystemDialog(shipActor);
        if (!system) return;
        await handleOfficerTaskResult("reroute-power", shipActor, shipToken, actor,
          { passed: true, successes: 0, momentum: 0, rerouteSystem: system });
      },
      transportConfigDialog: (shipActor) =>
        showTransportConfigDialog(shipActor),
    };
  })() : null;

  // Open the roller directly — ship selection is handled via the inline selector
  // inside the roller dialog. When no ships are on canvas, open in groundMode.
  openNpcRoller(actor, pcToken, {
    playerMode:          true,
    crewQuality:         null,
    officer:             pcStats,
    defaultAttr:         selectedAttrKey,
    defaultDisc:         selectedDiscKey,
    sheetMode:           true,
    groundMode:          serializedShips.length === 0,
    availableShips:      serializedShips,
    shipAssist:          false,
    selectedShipIdx:     -1,
    combatTaskContext,
    // Apply target-flagging task effects when roll passes (scan-for-weakness etc.)
    taskCallback: combatTaskContext ? async ({ passed, successes = 0, momentum = 0 }) => {
      const sel      = combatTaskContext._selected ?? {};
      const taskKey  = sel.taskKey;
      const targetId = sel.targetId;
      if (!taskKey) return;

      const targetToken = targetId
        ? canvas.tokens?.placeables.find(t => t.actor?.id === targetId) ?? null
        : null;
      const shipToken = canvas.tokens?.placeables
        .find(t => t.actor?.id === combatTaskContext.combatShip.actorId) ?? null;
      const shipActor = game.actors.get(combatTaskContext.combatShip.actorId);

      if (taskKey === "scan-for-weakness") {
        if (!passed) return;
        if (!targetToken) {
          ui.notifications.warn("STA2e Toolkit: Target ship not on canvas — scan not applied.");
          return;
        }
        const cardData = await applyScanForWeakness(
          shipToken, targetToken, combatTaskContext.combatShip.label
        );
        ChatMessage.create({
          ...cardData,
          speaker:  ChatMessage.getSpeaker({ token: shipToken }),
        });

      } else if (taskKey === "reveal") {
        // Resolved by the active GM — candidates never reach this client.
        if (!shipToken) return;
        const payload = {
          action: "sensorReveal", sceneId: shipToken.document.parent?.id ?? canvas.scene?.id,
          shipTokenId: shipToken.id, successes, passed, requesterUserId: game.user.id,
        };
        if (_isResponsibleGM()) await resolveSensorReveal(payload);
        else game.socket.emit("module.sta2e-toolkit", payload);

      } else if (taskKey === "tractor-beam") {
        if (!passed) return;
        if (!targetToken) {
          ui.notifications.warn("STA2e Toolkit: Target ship not on canvas — tractor beam not applied.");
          return;
        }
        if (!shipToken) {
          ui.notifications.warn("STA2e Toolkit: Ship token not found on canvas.");
          return;
        }
        await lockTractorBeam(shipToken, targetToken);

      } else if (taskKey === "warp") {
        // applyWarpForOfficer handles both pass and fail chat cards internally
        await applyWarpForOfficer(shipActor, shipToken, passed);

      } else if (taskKey === "ram") {
        if (!shipToken) {
          ui.notifications.warn("STA2e Toolkit: Ship token not found on canvas.");
          return;
        }
        // applyRamForOfficer handles both pass and fail chat cards internally
        await applyRamForOfficer(shipToken, targetToken, passed, momentum);

      } else if (["regen-shields","regain-power","damage-control","transport"].includes(taskKey)) {
        // handleOfficerTaskResult handles all Ops/Engineering task outcomes
        await handleOfficerTaskResult(taskKey, shipActor, shipToken, actor,
          { passed, successes, momentum,
            rerouteSystem:    combatTaskContext._selected?.rerouteSystem    ?? null,
            transportConfig:  combatTaskContext._selected?.transportConfig  ?? null });

      } else if (taskKey === "cloak-toggle") {
        // Cloaking Device activation — Reserve Power check + effects handled inside
        await handleCloakActivateResult(shipActor, shipToken, passed);
      }
    } : null,
    onAssignShips: async () => {
      await _openAssignShipsDialog(actor);
      const allShips2  = _allWorldShips();
      const assigned2  = _assignedShipRefs(allShips2, actor);
      const source     = assigned2.length > 0 ? assigned2 : allShips2;
      const ships      = _serializeShipsForRoller(source);
      if (assigned2.length > 0 && ships[0]) ships[0]._defaultShip = true;
      return ships;
    },
  });
}

// In Foundry v13, ApplicationV2-based sheets fire render{ClassName} hooks,
// NOT the legacy renderActorSheet.  Register for every known STA2e sheet class
// so the override works regardless of which concrete sheet is opened.
// The _applySheetRollerOverride guard attribute prevents double-binding if
// more than one of these happens to fire for the same render.
for (const hookName of [
  "renderSTACharacterSheet2e",   // player character
  "renderSTANPCSheet2e",         // NPC
  "renderSTASupportingSheet2e",  // supporting character
  "renderSTAStarshipSheet2e",    // starship
  "renderSTASmallCraftSheet2e",  // smallcraft
  "renderSTAExtendedTaskSheet",  // extended task actor
  "renderSTAActors",             // base class (future-proofing / any new subclass)
  "renderActorSheet",            // legacy fallback for any non-AppV2 sheets
]) {
  Hooks.on(hookName, _applySheetRollerOverride);
}

// The Task button's action calls `this._onAttributeTest(ev)` on the sheet, so
// wrapping that method on the system's base class takes over every sheet with
// nothing per render. Binding a listener to each button on render could miss:
// any throw earlier in _applySheetRollerOverride (Foundry swallows hook errors)
// skipped the binding, and that sheet then rolled with the system's dialog
// until the client reloaded.
let _sheetRollerPatched = false;

function _patchSheetRollerAction() {
  const owners = new Set();
  for (const byId of Object.values(CONFIG.Actor?.sheetClasses ?? {})) {
    for (const entry of Object.values(byId ?? {})) {
      let proto = entry?.cls?.prototype;
      while (proto && proto !== Object.prototype) {
        if (Object.hasOwn(proto, "_onAttributeTest")) { owners.add(proto); break; }
        proto = Object.getPrototypeOf(proto);
      }
    }
  }
  for (const proto of owners) {
    const original = proto._onAttributeTest;
    if (original.sta2eToolkitWrapped) continue;
    const wrapped = function (event, ...rest) {
      const actor = this.document ?? this.actor;
      if (game.settings.get("sta2e-toolkit", "overrideSheetRoller")
          && actor && !actor.getFlag?.("sta2e-toolkit", "starSystem")?.isStarSystem) {
        event?.preventDefault?.();
        return _openToolkitSheetRoller(this);
      }
      return original.call(this, event, ...rest);
    };
    wrapped.sta2eToolkitWrapped = true;
    proto._onAttributeTest = wrapped;
  }
  _sheetRollerPatched = owners.size > 0;
  if (!_sheetRollerPatched)
    console.warn("STA2e Toolkit | no sheet defines _onAttributeTest; using per-render Task button listeners");
}

Hooks.once("ready", () => {
  try { _patchSheetRollerAction(); }
  catch (err) { console.error("STA2e Toolkit | sheet roller patch failed", err); }
});

// ---------------------------------------------------------------------------
// Supporting Character — Supervisory toggle
// ---------------------------------------------------------------------------
// A Supporting Character's stress track is halved; a Supervisory Character's
// is not. Since sta v2.8.0 the system records this itself as
// `system.npcType` ("supporting" | "supervising"), with its own radio on the
// sheet. Older versions guessed from the number of Values instead, so the
// toolkit carried its own radio and the flag `supervisoryCharacter`.
//
// `system.npcType` is now the source of truth. The flag is only read for an
// actor that predates it (npcType still the CharacterData default "minor"),
// and the GM migrates such an actor the first time its sheet opens — the
// system's own calculation treats anything but "supporting" as unhalved.

const _SUPPORTING_RANKS = new Set(["supporting", "supervising"]);

function _isSupervisoryCharacter(actor) {
  const npcType = actor?.system?.npcType;
  if (_SUPPORTING_RANKS.has(npcType)) return npcType === "supervising";
  return actor?.getFlag("sta2e-toolkit", "supervisoryCharacter") ?? false;
}

Hooks.on("renderSTASupportingSheet2e", (app, html) => {
  const actor = app.document ?? app.actor;
  if (!actor) return;

  // The system's own Supporting/Supervisory radio (sta v2.8.0+).
  const hasNativeRank = !!html.querySelector('input[name="system.npcType"]');

  if (hasNativeRank && game.user.isGM && !_SUPPORTING_RANKS.has(actor.system?.npcType)
      && !app._sta2eRankMigrated) {
    app._sta2eRankMigrated = true;
    const rank = actor.getFlag("sta2e-toolkit", "supervisoryCharacter") ? "supervising" : "supporting";
    actor.update({ "system.npcType": rank }).catch(err =>
      console.warn("sta2e-toolkit | could not migrate supporting rank", err));
  }

  // ── Patch _StressTrackMax on the instance (once) ──────────────────────────
  // The system's _onRender calls _onStressTrackUpdate → _StressTrackMax on
  // every render.  By replacing it on the app instance we ensure the rank is
  // respected every time — including the re-render triggered by actor.update().
  // Mirrors sta v2.8.0: Mental Discipline replaces Fitness with Control, and
  // Tough and Resolute still apply on top.
  if (!app._sta2eStressPatched) {
    app._sta2eStressPatched = true;
    app._StressTrackMax = async function() {
      const isSup = _isSupervisoryCharacter(this.actor);
      const localizedTough  = game.i18n.localize("sta.actor.character.talents.tough");
      const localizedRes    = game.i18n.localize("sta.actor.character.talents.resolute");
      const localizedMD     = game.i18n.localize("sta.actor.character.talents.mentaldiscipline");
      const fitness  = parseInt(this.element.querySelector("#fitness")?.value  || 0, 10);
      const strmod   = parseInt(this.element.querySelector("#strmod")?.value   || 0, 10);
      const command  = parseInt(this.element.querySelector("#command")?.value  || 0, 10);
      const control  = parseInt(this.element.querySelector("#control")?.value  || 0, 10);
      const hasValue = this.actor.items.some(i => i.type === "value");
      if (!isSup && !hasValue) return 0;
      const hasMD = !!this.element.querySelector(`[data-talent-name*="${localizedMD}"]`);
      let max = (hasMD ? control : fitness) + strmod;
      if (this.element.querySelector(`[data-talent-name*="${localizedTough}"]`))  max += 2;
      if (this.element.querySelector(`[data-talent-name*="${localizedRes}"]`))    max += command;
      if (!isSup) max = Math.ceil(max / 2);
      return Number.isInteger(max) ? max : 0;
    };
    // Immediately re-render the stress track with the corrected max
    app._onStressTrackUpdate?.();
  }

  // ── Older systems: inject our own radio below the stress track ────────────
  if (hasNativeRank) return;
  if (html.querySelector(".sta2e-supervisory-toggle")) return;
  const stressTrack = html.querySelector("#bar-stress-renderer")?.closest(".track");
  if (!stressTrack) return;

  const isSupervisory = _isSupervisoryCharacter(actor);
  const wrapper = document.createElement("div");
  wrapper.className = "sta2e-supervisory-toggle";
  wrapper.style.cssText = "display:flex;gap:8px;margin:2px 0 4px;align-items:center;";
  wrapper.innerHTML = `
    <label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:0.78em;">
      <input type="radio" name="sta2e-char-rank" value="supporting"
        ${!isSupervisory ? "checked" : ""}
        style="accent-color:var(--sta2e-primary,#c47f00);">
      <span>Supporting</span>
    </label>
    <label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:0.78em;">
      <input type="radio" name="sta2e-char-rank" value="supervisory"
        ${isSupervisory ? "checked" : ""}
        style="accent-color:var(--sta2e-primary,#c47f00);">
      <span>Supervisory</span>
    </label>`;
  stressTrack.insertAdjacentElement("afterend", wrapper);

  wrapper.querySelectorAll("input[type=radio]").forEach(radio => {
    radio.addEventListener("change", async () => {
      const nowSupervisory = wrapper.querySelector("input[value=supervisory]").checked;
      await actor.setFlag("sta2e-toolkit", "supervisoryCharacter", nowSupervisory);
      // _StressTrackMax is already patched — just trigger the track update
      app._onStressTrackUpdate?.();
    });
  });
});

// ---------------------------------------------------------------------------
// Starship / Smallcraft sheet — GM Toolkit settings button
// Adds a small icon button to the sheet's window header. Clicking it opens
// the combined STA GM Toolkit Settings dialog: warp speed config (Normal
// Cruise, Maximum Cruise, Emergency Maximum) plus a shortcut to the ship's
// Crew Manifest assignment dialog.
// ---------------------------------------------------------------------------

const _TOOLKIT_SETTINGS_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"
  width="16" height="16" style="display:block;pointer-events:none;">
  <defs><style>.tsi{fill:#fff;fill-rule:evenodd;}</style></defs>
  <path class="tsi" d="M417.871,58.62q0-9.943-10.062-20.122T342.235,23.347q-55.517-4.971-85.578-4.971-30.538,0-86.17,4.853T104.794,38.379q-10.065,10.3-10.061,20.24V452.54q0,10.182,10.3,20.241T170.723,487.7q55.395,4.854,85.7,5.326,30.3,0,86.052-5.208t65.574-15.151q9.821-9.942,9.825-20.122V58.62ZM307,281c-22.691,4.366-27.689,5.866-52,9-3.562-6.87-8.252-12.973-18-29-2.346-3.663,2.812.907,10-1,19.319,16.465,42.088,14.557,50,9,16.939-17.478,6.53-47.2-3-56-21.688-20.022-51.882-10.379-56-9-31.679,10.2-31.659,30.777-32,40-1.174,31.758,47.729,66,38,58-5.81-4.772,33.8,23.552,42,29l12,10c-24.912-10.113-74.558-32.134-92-39-2.773-23.19-7.72-60.795-10-82,40.363-26.75,6.008-4.2,60-40,18.843,12.134,33.388,22.118,61,39"/>
</svg>`;

async function openShipToolkitSettings(actor) {
  const cruiser   = actor.getFlag("sta2e-toolkit", "cruiserSpeed")       ?? "";
  const maxWarp   = actor.getFlag("sta2e-toolkit", "maxWarpSpeed")       ?? "";
  const emergency = actor.getFlag("sta2e-toolkit", "emergencyWarpSpeed") ?? "";
  const shieldDiagram = actor.getFlag("sta2e-toolkit", "shieldDiagram")  ?? "";

  // Wire the Crew Manifest and Shield Diagram Browse buttons before the dialog renders
  Hooks.once("renderDialogV2", (_app, dialogHtml) => {
    dialogHtml.querySelector(".sta2e-open-manifest-btn")
      ?.addEventListener("click", (e) => {
        e.preventDefault();
        openCrewManifest(actor);
      });

    dialogHtml.querySelector(".sta2e-open-vfx-anchors-btn")
      ?.addEventListener("click", (e) => {
        e.preventDefault();
        openShipVfxAnchorEditor(actor);
      });

    dialogHtml.querySelector(".sta2e-browse-shield-diagram-btn")
      ?.addEventListener("click", (e) => {
        e.preventDefault();
        const input = dialogHtml.querySelector('input[name="shieldDiagram"]');
        if (input) {
          new foundry.applications.apps.FilePicker.implementation({
            type: "image",
            callback: (path) => {
              input.value = path;
            }
          }).browse();
        }
      });
  });

  const formData = await foundry.applications.api.DialogV2.prompt({
    window: { title: `STA GM Toolkit Settings — ${actor.name}` },
    position: { width: 340 },
    content: `
      <form style="padding:8px 4px;">
        <div style="font-size:0.75em;letter-spacing:0.07em;text-transform:uppercase;
                    opacity:0.55;margin-bottom:8px;">Warp Speeds</div>
        <div class="form-group" style="margin-bottom:8px;">
          <label>Normal Cruise</label>
          <input type="number" name="cruiserSpeed" value="${cruiser}"
            min="0.1" step="0.001" placeholder="e.g. 6" />
        </div>
        <div class="form-group" style="margin-bottom:8px;">
          <label>Maximum Cruise</label>
          <input type="number" name="maxWarpSpeed" value="${maxWarp}"
            min="0.1" step="0.001" placeholder="e.g. 9.6" />
        </div>
        <div class="form-group" style="margin-bottom:16px;">
          <label>Emergency Maximum (12hr)</label>
          <input type="number" name="emergencyWarpSpeed" value="${emergency}"
            min="0.1" step="0.001" placeholder="e.g. 9.975" />
        </div>
        <hr style="border:none;border-top:1px solid rgba(255,255,255,0.15);margin-bottom:12px;" />
        <div style="font-size:0.75em;letter-spacing:0.07em;text-transform:uppercase;
                    opacity:0.55;margin-bottom:12px;">Shield Diagram Portrait</div>
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:10px;">
          <input type="text" name="shieldDiagram" value="${shieldDiagram}"
            placeholder="Paste image URL or browse" style="flex:1;" />
          <button type="button" class="sta2e-browse-shield-diagram-btn"
            style="padding:8px 10px;min-width:auto;white-space:nowrap;cursor:pointer;font-size:1.2em;">
            📁
          </button>
        </div>
        <small style="display:block;opacity:0.6;font-size:0.8em;">
          Leave empty to use the standard actor portrait
        </small>
        <hr style="border:none;border-top:1px solid rgba(255,255,255,0.15);margin-bottom:12px;" />
        <div style="font-size:0.75em;letter-spacing:0.07em;text-transform:uppercase;
                    opacity:0.55;margin-bottom:8px;">Crew Assignment</div>
        <button type="button" class="sta2e-open-manifest-btn"
          style="width:100%;cursor:pointer;">
          Manage Crew Manifest
        </button>
        <hr style="border:none;border-top:1px solid rgba(255,255,255,0.15);margin-bottom:12px;" />
        <div style="font-size:0.75em;letter-spacing:0.07em;text-transform:uppercase;
                    opacity:0.55;margin-bottom:8px;">Ship VFX Anchors</div>
        <button type="button" class="sta2e-open-vfx-anchors-btn"
          style="width:100%;cursor:pointer;">
          Edit VFX Anchors
        </button>
      </form>`,
    ok: {
      label: "Save",
      callback: (_event, _button, dialog) => {
        const form = dialog.element.querySelector("form");
        return form ? new foundry.applications.ux.FormDataExtended(form).object : null;
      },
    },
  });

  if (!formData) return;

  const cs = parseFloat(formData.cruiserSpeed);
  const mw = parseFloat(formData.maxWarpSpeed);
  const em = parseFloat(formData.emergencyWarpSpeed);

  if (cs > 0) await actor.setFlag("sta2e-toolkit", "cruiserSpeed", cs);
  else        await actor.unsetFlag("sta2e-toolkit", "cruiserSpeed").catch(() => {});

  if (mw > 0) await actor.setFlag("sta2e-toolkit", "maxWarpSpeed", mw);
  else        await actor.unsetFlag("sta2e-toolkit", "maxWarpSpeed").catch(() => {});

  if (em > 0) await actor.setFlag("sta2e-toolkit", "emergencyWarpSpeed", em);
  else        await actor.unsetFlag("sta2e-toolkit", "emergencyWarpSpeed").catch(() => {});

  const shieldDiagramUrl = formData.shieldDiagram?.trim();
  if (shieldDiagramUrl) await actor.setFlag("sta2e-toolkit", "shieldDiagram", shieldDiagramUrl);
  else                  await actor.unsetFlag("sta2e-toolkit", "shieldDiagram").catch(() => {});
}

function _addShipToolkitSettingsButton(app, html) {
  const actor = app.document ?? app.actor;
  if (!actor) return;

  // Guard against double-injection on re-renders
  const root = html.closest?.(".app")
    ?? html.ownerDocument?.querySelector(`[data-appid="${app.appId}"]`)
    ?? html;
  if (root.querySelector(".sta2e-toolkit-settings-btn")) return;

  const header = root.querySelector(".window-header");
  if (!header) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sta2e-toolkit-settings-btn header-control";
  btn.title = "STA GM Toolkit Settings";
  btn.style.cssText = "display:inline-flex;align-items:center;justify-content:center;"
    + "padding:2px 4px;line-height:1;";
  btn.innerHTML = _TOOLKIT_SETTINGS_ICON;
  btn.addEventListener("click", () => openShipToolkitSettings(actor));

  const closeBtn = header.querySelector('[data-action="close"], .close');
  if (closeBtn) closeBtn.before(btn);
  else header.appendChild(btn);
}

Hooks.on("renderSTAStarshipSheet2e",  _addShipToolkitSettingsButton);
// Crew tab — registered after the sheet-roller hooks above so the NPC Ship
// block already exists when the tab strip is placed beneath it.
registerShipCrewTab();
// Squads take one place in the combat tracker (squad-initiative.js).
registerSquadInitiative();
// Tasks a squad takes together keep their state on every member (squad-tasks.js).
registerSquadTasks();
// Hovering a squad member outlines the rest of its squad (squad-hover.js).
registerSquadHover();
Hooks.on("renderSTASmallCraftSheet2e", _addShipToolkitSettingsButton);
// TOS sheet overlay — tags the 2e sheets' template roots (styles/tos-sheet.css).
registerTosSheetTheme();
// A skinned dice roller holds its actor's theme while open (npc-roller.js); the
// persistent HUDs render under the campaign theme so it does not repaint them.
for (const [cls, method] of [[CombatHUD, "_build"], [LcarsActionRing, "_render"], [ToolkitWidget, "_build"]]) {
  const original = cls?.prototype?.[method];
  if (typeof original !== "function") continue;
  cls.prototype[method] = function (...args) { return withBaseLcTheme(() => original.apply(this, args)); };
}

// Existing character/NPC sheets keep their normal sheet; VFX holds object configuration.
for (const hook of ["renderSTACharacterSheet2e", "renderSTANPCSheet2e", "renderSTASupportingSheet2e"]) {
  Hooks.on(hook, (app, html) => {
    if (!game.user.isGM) return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const header = root?.closest(".app")?.querySelector(".window-header") ?? app.element?.querySelector?.(".window-header");
    if (!header || header.querySelector(".sta2e-object-vfx-button")) return;
    const button = document.createElement("button"); button.type = "button";
    button.className = "header-control sta2e-object-vfx-button"; button.title = "VFX and Destructible Object";
    button.innerHTML = '<i class="fas fa-meteor"></i>';
    button.addEventListener("click", () => openShipVfxAnchorEditor(app.token ?? app.document ?? app.actor));
    header.insertBefore(button, header.querySelector('[data-action="close"]'));
  });
}
// The Token HUD's VFX button is now a row in the toolkit menu — see the
// VFX_SECTION leaf in token-toolkit-hud.js, which reaches the editor through
// game.sta2eToolkit.openObjectVfxEditor rather than importing it.

// ---------------------------------------------------------------------------
// createCombatant — when a ship token is added to the combat tracker,
// also add combatant entries for all assigned crew officers so the GM
// can see and act for each officer without needing tokens on the canvas.
// ---------------------------------------------------------------------------

// createCombatant fires on every client, and `userId` cannot tell apart two
// windows signed in as the same GM account — both passed the old userId check
// and each added the whole crew. preCreateCombatant runs only on the client
// that asked, so it marks the ship combatants this client is adding.
const _combatantsAddedHere = new Set();
const _combatantKey = (combatId, data) => `${combatId}|${data?.tokenId ?? ""}|${data?.actorId ?? ""}`;
Hooks.on("preCreateCombatant", (combatant, data) => {
  if (!game.user.isGM || !combatant.parent) return;
  const key = _combatantKey(combatant.parent.id, { tokenId: data?.tokenId ?? combatant.tokenId, actorId: data?.actorId ?? combatant.actorId });
  _combatantsAddedHere.add(key);
  setTimeout(() => _combatantsAddedHere.delete(key), 30000);
});

Hooks.on("createCombatant", async (combatant, _options, userId) => {
  // GM only — don't run on player clients
  if (!game.user.isGM) return;
  // Only react to combatants the current user just created
  if (userId !== game.user.id) return;
  // ...and only in the window that created it.
  const key = _combatantKey(combatant.parent?.id, combatant);
  if (!_combatantsAddedHere.delete(key)) return;

  // Resolve the actor — for wildcard tokens, get the synthetic actor via the
  // canvas token so getCrewManifest can correctly find the token-scoped manifest
  let actor = combatant.actor;
  if (!actor) return;

  // Try to get the synthetic actor from the canvas token if available
  // (gives us actor.token which _manifestStore needs for unlinked tokens)
  const tokenId      = combatant.tokenId;
  const canvasToken  = tokenId ? canvas.tokens?.get(tokenId) : null;
  if (canvasToken?.actor) actor = canvasToken.actor;

  // Only process ship actors
  if (isDestructible(canvasToken ?? actor)) return;
  const isShip = actor.type === "starship" || actor.type === "spacecraft2e"
    || actor.items?.some(i => i.type === "starshipweapon2e");
  if (!isShip) return;

  await addManifestOfficersToCombat(combatant.combat, actor, { hidden: combatant.hidden });
});

/**
 * Add a tokenless, actor-only combatant for every officer on this ship's crew
 * manifest who is not already in the combat, named "Officer (Station)". An
 * officer who is already a combatant but whose station changed is renamed.
 * Removed officers are deliberately LEFT in the tracker: they may already have
 * acted this round, and deleting a combatant mid-round would disturb the turn
 * sequence initiative-order.js keeps. The GM removes them by hand if wanted.
 * Shared by the createCombatant hook and the manifest-change hooks below.
 */
async function addManifestOfficersToCombat(combat, shipActor, { hidden = false, announce = true } = {}) {
  if (!combat || !shipActor) return;
  const manifest = getCrewManifest(shipActor);
  if (!manifest) return;

  const officers = [];
  const seen = new Set();
  for (const slot of STATION_SLOTS) {
    for (const actorId of manifest[slot.id] ?? []) {
      if (!actorId || seen.has(actorId)) continue;
      seen.add(actorId);
      const officerActor = game.actors.get(actorId);
      if (!officerActor) continue;
      const where = findOfficerStation(manifest, actorId);
      officers.push({ actor: officerActor, label: stationLabel(where?.stationId ?? slot.id, where?.seatIndex ?? null) });
    }
  }
  if (!officers.length) return;

  const toAdd = [];
  const toRename = [];
  for (const o of officers) {
    const existing = combat.combatants.find(c => c.actorId === o.actor.id);
    if (!existing) { toAdd.push(o); continue; }
    // Only rename the tokenless combatants this module created ("Name (Station)").
    const wanted = `${o.actor.name} (${o.label})`;
    if (!existing.tokenId && existing.name !== wanted && existing.name?.startsWith(`${o.actor.name} (`)) {
      toRename.push({ _id: existing.id, name: wanted });
    }
  }

  try {
    if (toRename.length) await combat.updateEmbeddedDocuments("Combatant", toRename);
    if (!toAdd.length) return;
    await combat.createEmbeddedDocuments("Combatant", toAdd.map(o => ({
      actorId:  o.actor.id,
      tokenId:  null,
      name:     `${o.actor.name} (${o.label})`,
      hidden,   // match the ship's hidden state
      initiative: null,
    })));
    if (announce) ui.notifications.info(
      `STA2e Toolkit: Added ${toAdd.length} crew officer${toAdd.length > 1 ? "s" : ""} to combat tracker for ${shipActor.name}.`
    );
  } catch (err) {
    console.warn("STA2e Toolkit | Could not add crew officers to combat tracker:", err);
  }
}

// A station change on a ship that is already in a combat — from the Crew tab,
// the Crew Manifest dialog or the LCARS ring, which all write the same flag —
// puts the newly assigned officer into that combat. The active GM does it, so
// a player editing the tab needs no socket action of its own. A linked ship
// keeps its manifest on the actor; an unlinked one on its token.
function _manifestChanged(changes) {
  return foundry.utils.hasProperty(changes, "flags.sta2e-toolkit.crewManifest");
}

Hooks.on("updateActor", async (actor, changes) => {
  if (!isActiveGM() || !_manifestChanged(changes)) return;
  if (actor.type !== "starship" && actor.type !== "smallcraft" && actor.type !== "spacecraft2e") return;
  for (const combat of game.combats ?? []) {
    const shipCombatant = combat.combatants.find(c => c.actorId === actor.id && c.token?.actorLink !== false);
    if (shipCombatant) await addManifestOfficersToCombat(combat, actor, { hidden: shipCombatant.hidden });
  }
});

Hooks.on("updateToken", async (tokenDoc, changes) => {
  if (!isActiveGM() || !_manifestChanged(changes) || tokenDoc.actorLink) return;
  const actor = tokenDoc.actor;
  if (!actor) return;
  for (const combat of game.combats ?? []) {
    const shipCombatant = combat.combatants.find(c => c.tokenId === tokenDoc.id);
    if (shipCombatant) await addManifestOfficersToCombat(combat, actor, { hidden: shipCombatant.hidden });
  }
});

// ---------------------------------------------------------------------------
// renderChatMessageHTML — v13 native (HTMLElement, not jQuery)
// ---------------------------------------------------------------------------

Hooks.on("renderChatMessageHTML", (_message, html) => {

  // Hide the confirm/cancel buttons entirely for non-GM users —
  // only the GM should see or interact with them.
  if (!game.user.isGM) {
    html.querySelectorAll(".sta2e-warp-buttons").forEach(el => el.remove());
    return;
  }

  // Confirm travel button
  html.querySelector(".sta2e-confirm-travel")
    ?.addEventListener("click", async (e) => {
      if (!game.user.isGM) {
        ui.notifications.warn("Only the GM can confirm travel.");
        return;
      }
      // Capture references and delta BEFORE the await — Foundry may re-render
      // the chat message DOM after advanceByDuration resolves, invalidating e.currentTarget
      const btn = e.currentTarget;
      const delta = JSON.parse(decodeURIComponent(btn.dataset.delta));
      // Disable immediately so double-clicks don't fire twice
      html.querySelectorAll(".sta2e-warp-buttons button").forEach(b => {
        b.disabled = true;
        b.style.opacity = "0.5";
      });
      try {
        await game.sta2eToolkit.advanceByDuration(delta);
        // Re-query after await in case DOM was replaced; fall back to captured ref
        const confirmBtn = html.querySelector(".sta2e-confirm-travel") ?? btn;
        if (confirmBtn) confirmBtn.textContent = "✓ Travel Confirmed";
        ui.notifications.info("STA 2e Toolkit: Stardate advanced.");
      } catch (err) {
        console.error("STA 2e Toolkit | Error confirming travel:", err);
        ui.notifications.error("STA 2e Toolkit: Failed to advance stardate.");
        // Re-enable buttons so the GM can retry
        html.querySelectorAll(".sta2e-warp-buttons button").forEach(b => {
          b.disabled = false;
          b.style.opacity = "1";
        });
      }
    });

  // Cancel button
  html.querySelector(".sta2e-cancel-travel")
    ?.addEventListener("click", (e) => {
      html.querySelectorAll(".sta2e-warp-buttons button").forEach(btn => {
        btn.disabled = true;
        btn.style.opacity = "0.5";
      });
      e.currentTarget.textContent = "✕ Cancelled";
    });
});

// ── Clear Rerouted Power flags when combat ends ──────────────────────────────
// Rerouted power is a per-combat benefit — clear any that weren't spent.
Hooks.on("deleteCombat", async (combat) => {
  const CombatHUD = game.sta2eToolkit?.CombatHUD;
  if (!CombatHUD || !game.user.isGM) return;
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    try { await CombatHUD.clearAllReroutedPower(actor); } catch {}
    // Clear treated-injury flags — treatment only lasts for the combat encounter
    const tokenDoc = canvas.tokens?.get(combatant.tokenId)?.document;
    if (tokenDoc) {
      try { await tokenDoc.unsetFlag("sta2e-toolkit", "treatedInjuries"); } catch {}
    }
  }
  // Close the HUD when the encounter ends
  game.sta2eToolkit?.combatHud?.forceClose();
});

// ── Clear Regain Power combat-use counters when combat ends ───────────────────
// Regain Power difficulty increases by 1 per use during combat — cleared when
// combat ends (not scene-based since scenes aren't reliably trackable).
Hooks.on("deleteCombat", async (combat) => {
  const CombatHUD = game.sta2eToolkit?.CombatHUD;
  if (!CombatHUD || !game.user.isGM) return;
  // Find all combatants that are ships and clear their regainPowerUses flag
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    try {
      const base = actor.isToken
        ? (game.actors.get(actor.id ?? actor._id) ?? actor)
        : actor;
      const tokenDoc = combatant.token;
      await base.unsetFlag("sta2e-toolkit", "regainPowerUses").catch(() => {});
      await tokenDoc?.unsetFlag("sta2e-toolkit", "regainPowerUses").catch(() => {});
    } catch {}
  }
  console.log("STA2e Toolkit | Combat ended — Regain Power use counters cleared.");
});

// ---------------------------------------------------------------------------
// Elevation-aware Ruler
// ---------------------------------------------------------------------------
// Foundry v13 removed the Elevation Ruler module's compatibility.
// This patch replaces it: when the ruler destination sits over a token whose
// elevation differs from the origin token (or ruler start), the final label
// appends the elevation difference and the true 3-D distance
// (√(horizontal² + Δh²)) so the GM/players can see actual range.
//
// Uses a one-time prototype patch (guarded by _sta2eElevPatch) applied on
// "ready" so Ruler is guaranteed to exist.  Falls back silently on any error.

Hooks.once("ready", () => {
  // In Foundry v13 the Ruler was refactored: labels are HTML elements rendered
  // via Handlebars from _getWaypointLabelContext (not _getSegmentLabel).
  // Each waypoint already carries its own elevation so we can compute the true
  // 3-D distance (√(horizontal² + Δelevation²)) and append it to the label.
  const RulerClass = foundry?.canvas?.interaction?.Ruler;
  if (!RulerClass) {
    console.warn("STA2e Toolkit | Elevation ruler: foundry.canvas.interaction.Ruler not found.");
    return;
  }
  if (RulerClass.prototype._sta2eElevPatch) return;
  RulerClass.prototype._sta2eElevPatch = true;

  const _origContext = RulerClass.prototype._getWaypointLabelContext;
  if (!_origContext) {
    console.warn("STA2e Toolkit | Elevation ruler: _getWaypointLabelContext not found on Ruler prototype.");
    return;
  }

  // Helper: return a token's elevation if one sits near canvas point (cx, cy).
  function _elevationAt(cx, cy, excludeToken) {
    const tok = canvas.tokens?.placeables?.find(tk => {
      if (tk === excludeToken) return false;
      return Math.hypot(tk.center.x - cx, tk.center.y - cy) < Math.min(tk.w, tk.h) * 0.6;
    });
    return tok !== undefined ? Number(tok.document.elevation) || 0 : null;
  }

  RulerClass.prototype._getWaypointLabelContext = function (waypoint, state) {
    const context = _origContext.call(this, waypoint, state);
    if (!context) return context;

    const { elevation, previous } = waypoint;

    // On the first segment record origin elevation and position for later use.
    if (previous && state._sta2eOriginElev === undefined) {
      const tokElev = _elevationAt(previous.x, previous.y, null);
      state._sta2eOriginElev = tokElev !== null ? tokElev : (previous.elevation ?? 0);
      state._sta2eOriginPos = { x: previous.x, y: previous.y };
    }

    // Only annotate the LAST waypoint.
    if (!previous || waypoint.next) return context;

    // ── Elevation annotation ──────────────────────────────────────────────
    try {
      const totalDist2D = waypoint.measurement?.distance ?? 0;
      if (totalDist2D > 0) {
        const destTokElev = _elevationAt(waypoint.x, waypoint.y, this.token ?? null);
        const destElev = destTokElev !== null ? destTokElev : (elevation ?? 0);
        const totalElevDiff = Math.abs(destElev - state._sta2eOriginElev);
        if (totalElevDiff > 0) {
          const dist3D = Math.sqrt(totalDist2D ** 2 + totalElevDiff ** 2);
          const fmt = v => (Math.round(v * 100) / 100).toLocaleString(game.i18n.lang);
          context.distance.total = `${context.distance.total} ⊿${fmt(dist3D)}`;
        }
      }
    } catch (err) {
      console.warn("STA2e Toolkit | Elevation ruler error:", err);
    }

    // ── Zone-based distance annotation ────────────────────────────────────
    try {
      const zoneOrigin = state._sta2eOriginPos;
      const perScene   = canvas?.scene?.getFlag("sta2e-toolkit", "zonesEnabled");
      const sceneOn    = perScene !== false;
      if (game.settings.get("sta2e-toolkit", "zoneRulerOverride") && sceneOn && zoneOrigin) {
        const zones = getSceneZones();
        let zoneInfo = null;
        if (zones.length > 0) {
          // Plain ruler measurements are multi-zone aware: an endpoint on a
          // token flagged multiZone measures to its nearest occupied zone.
          // When a token is being dragged (this.token), its own movement
          // stays center-based, but other multi-zone tokens under the
          // endpoints are still respected.
          const drawn = getZoneMeasurement(
            zoneOrigin,
            { x: waypoint.x, y: waypoint.y },
            zones,
            { exclude: this.token ?? null }
          );
          if (drawn.fromZone && drawn.toZone) zoneInfo = drawn;
        } else if (isDynamicZonesEnabled()) {
          // Dynamic Zones: straight-line pixels against the scene's radius.
          zoneInfo = getDynamicZoneDistanceBetweenPoints(zoneOrigin, { x: waypoint.x, y: waypoint.y });
        }
        if (zoneInfo) {
          if (zoneInfo.zoneCount >= 0) {
            const parts = [];
            parts.push(`${zoneInfo.zoneCount} zone${zoneInfo.zoneCount !== 1 ? "s" : ""}`);
            parts.push(zoneInfo.rangeBand);
            if (zoneInfo.momentumCost > 0) parts.push(`+${zoneInfo.momentumCost} Momentum`);
            context.distance.total += ` [${parts.join(" · ")}]`;

            // ── Combat movement limit indicators ─────────────────────────
            if (game.combat?.active) {
              const rulerToken = this.token;
              const actor = rulerToken?.actor ?? null;
              const isShip = actor?.system?.systems !== undefined;
              const zn = zoneInfo.zoneCount;

              if (isShip) {
                // Impulse: max 2 zones
                const impulseOk = zn <= 2;
                context.distance.total += impulseOk
                  ? ` 🟢 Impulse OK`
                  : ` 🔴 Impulse: ${zn}/2`;

                // Warp: max = Engines score
                const enginesScore = actor.system?.systems?.engines?.value ?? null;
                if (enginesScore != null) {
                  const warpOk = zn <= enginesScore;
                  context.distance.total += warpOk
                    ? ` 🟢 Warp OK (Eng ${enginesScore})`
                    : ` 🔴 Warp: ${zn}/${enginesScore}`;
                }
              } else if (actor) {
                // Ground character: default move 1 zone, sprint up to 2 zones
                const sprintOk = zn <= 2;
                const moveOk   = zn <= 1;
                context.distance.total += moveOk
                  ? ` 🟢 Move OK`
                  : sprintOk
                    ? ` 🟡 Sprint (${zn}/2)`
                    : ` 🔴 Over range (${zn}/2)`;
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn("STA2e Toolkit | Zone ruler error:", err);
    }

    return context;
  };
});
