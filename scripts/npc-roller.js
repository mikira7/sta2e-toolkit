/**
 * sta2e-toolkit | npc-roller.js
 * NPC Starship Dice Roller — LCARS-styled task roll dialog.
 *
 * Replicates the original NPC Ship Dice Roller macro logic inside the module.
 * Opens as a DialogV2 application with two pools:
 *   • NPC Crew pool  — Attribute + Discipline target numbers, configurable dice count
 *   • NPC Ship pool  — Systems + Department target numbers, configurable dice count
 *
 * Each rolled die is displayed as a clickable pip. Clicking any die rerolls it.
 * Targeting Solution condition grants a bonus die on the initial roll
 * (first click is free; subsequent clicks cost 1 Threat each, shown as a prompt).
 *
 * Task result is evaluated against Difficulty and posted to chat as an LCARS card.
 */

import { getLcTokens, getLcCssVars, getActiveLcThemeKey, isBracketTheme, isEntTheme, isKlingonTheme, isRomulanTheme, pushLcThemeOverride, withLcTheme } from "./lcars-theme.js";
import { actorSkinTheme } from "./tos-sheet-theme.js";
import { getCrewManifest, readOfficerStats } from "./crew-manifest.js";
import { disguisedNameFor } from "./appearance.js";
import { speciesExtraDieBonusMomentum } from "./momentum-spend.js";
import { createTracker } from "./momentum-tracker.js";
import { adjustPool, readPool } from "./pool-service.js";
import { isDestructible, getDestructibleConfig } from "./destructible-objects.js";
import { concealmentAttackDifficulty } from "./region-terrain.js";
import {
  applyTraitSelectionsToState,
  consumeSingleTaskTraits,
  methodicalPlanningAssistActors,
  planOfActionBonusMomentum,
  renderTraitSuggestionPanel,
  rollTraitSuggestions,
  traitSummaryHtml,
} from "./trait-service.js";
import {
  findChiefEngineerTalent,
  findChiefMedicalOfficerTalent,
  findChiefOfSecurityTalent,
  findFlightControllerTalent,
  findNavigatorTalent,
  hasChiefTacticalOfficer,
  hasPointDefenseSystem,
  smallCraftDifficultyPenalty,
} from "./combat/combat-definitions.js";
import {
  defensiveTrainingPenalty,
  hasGroundTalent,
  nervePinchDisciplines,
  chooseNervePinchDiscipline,
} from "./combat/ground-talents.js";
import { renderSlimTaskCard } from "./task-card-slim.js";
import { renderTosTaskCard } from "./task-card-tos.js";
import { renderTmpTaskCard } from "./task-card-tmp.js";
import { renderTngTaskCard } from "./task-card-tng.js";
import { renderEntTaskCard } from "./task-card-ent.js";
import { renderKlingonTaskCard } from "./task-card-klingon.js";
import { renderRomulanTaskCard } from "./task-card-romulan.js";
import { lcarsChatCard } from "./chat-card-frame.js";
import { isSkinnedRoller, skinRollerHtml, seatRollerFooter } from "./roller-skin.js";
import { clearAssistPending } from "./assist-pending.js";
import { getSquadAttack } from "./squad.js";
import { purchaseLimits } from "./squad-data.js";
import {
  getExtraActionDifficulty, clearExtraActionDifficulty, markTaskRollMajor,
} from "./combat/initiative-order.js";

const MODULE = "sta2e-toolkit";

// ── LCARS Design Tokens — resolved from active campaign theme at render time ──
const LC = new Proxy({}, {
  get(_, prop) { return getLcTokens()[prop]; },
});

// ── Roll logic ────────────────────────────────────────────────────────────────

/**
 * Roll N d20s, each returning { value, success, crit, complication }.
 * success   = value ≤ target
 * crit      = value ≤ critThreshold  (NPC/ship always have focus: 1 to dept score)
 *             A crit counts as 2 successes
 * complication = value ≥ complicationThreshold
 */
export function rollPool(n, target, complicationThreshold = 20, critThreshold = 1) {
  return Array.from({ length: n }, () => {
    const value = Math.ceil(Math.random() * 20);
    const success = value <= target;
    const crit = success && value <= critThreshold;
    const complication = value >= complicationThreshold;
    return { value, success, crit, complication, critThreshold };
  });
}

export function countSuccesses(dice) {
  return dice.reduce((sum, d) => sum + (d.success ? (d.crit ? 2 : 1) : 0), 0);
}

function countComplications(dice) {
  return dice.filter(d => d.complication).length;
}

function autoSuccesses(source) {
  return Math.max(0, Number(source?.persistentAutoSuccesses ?? 0) || 0);
}

function autoComplications(source) {
  return Math.max(0, Number(source?.persistentAutoComplications ?? 0) || 0);
}

export function taskDifficulty(source) {
  const base = Math.max(0, Number(source?.difficulty ?? 0) || 0);
  const traitDelta = Number(source?.traitDifficultyDelta ?? 0) || 0;
  // A Major Action bought with Momentum costs +1 Difficulty on its Task
  // (combat/initiative-order.js seeds this from the combatant's turn budget).
  const extraAction = Math.max(0, Number(source?.extraActionDifficulty ?? 0) || 0);
  return Math.max(0, base + traitDelta + extraAction + (source?.showOffSelected ? 1 : 0));
}

export function showOffBonusMomentum(source, passed) {
  return passed && source?.showOffSelected ? 2 : 0;
}

/**
 * Theory into Practice: +2 bonus Momentum on a successful task that used
 * Testing a Theory. Summed beside showOffBonusMomentum at every site that
 * totals bonus Momentum, so the two cannot drift.
 */
export function theoryIntoPracticeBonusMomentum(source, passed) {
  // Testing a Theory belongs to the main task roller, never an assist.
  return passed && !source?.isAssistRoll
    && source?.testingTheorySelected && source?.hasTheoryIntoPractice ? 2 : 0;
}

function normalizeTalentName(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

export function actorHasCallOutTargetsTalent(actor) {
  if (!actor?.items) return false;
  return actor.items.some(i => normalizeTalentName(i.name) === "call out targets");
}

export function callOutTargetsSourceForActor(actor, name = null) {
  if (!actor?.items) return null;
  const found = actor.items.find(i => normalizeTalentName(i.name) === "call out targets");
  if (!found) return null;
  return {
    actorId: actor.id ?? null,
    name: name ?? actor.name ?? "Assist",
    source: found.name,
  };
}

export function callOutTargetsBonusMomentum(source, passed) {
  // The assist die that carried Call Out Targets does not count when the main
  // pool scored 0 successes, so neither does its bonus Momentum.
  if (source?.crewFailed) return 0;
  if (!passed || (!source?.weaponContext && !source?.callOutTargetsEligible)) return 0;
  const sources = Array.isArray(source?.callOutTargetsSources) ? source.callOutTargetsSources : [];
  return sources.length * 2;
}

// When Reserve Power is active, each ship die complication counts as 2.
function countComplicationsTotal(crewDice, crewAssistDice, shipDice, reservePower) {
  const crewCompls = countComplications([...crewDice, ...crewAssistDice]);
  const shipCompls = shipDice.filter(d => d.complication).length;
  return crewCompls + (reservePower ? shipCompls * 2 : shipCompls);
}

// ── Assist scoring ────────────────────────────────────────────────────────────
// Assist dice ALWAYS roll — named officers, the generic crew assist die, the
// Attack Pattern helm die and the ship assist die, even when the main pool
// scores nothing. Their SUCCESSES only count if the main pool scored at least
// one success (`crewFailed` is false); their COMPLICATIONS always count.

/** Shown on every card flavour when the assist gate is closed. */
export const ASSIST_GATE_NOTE =
  "Main pool scored 0 successes — assist and ship successes do not count. Complications still apply.";

/**
 * sta v2.7.0 squads: an actor carrying the "Squad" trait (a character) or the
 * "Squadron" trait (a small craft) acts as that many members, and every member
 * after the first rolls an assist die — the system's `squadDice - 1`. The
 * trait's quantity is the size. Those dice roll at the actor's own target and
 * focus, so they ride in `crewAssistDice` and take the same assist gate.
 * Returns the number of extra dice (0 when there is no squad).
 */
export function squadAssistDiceCount(actor) {
  if (!actor?.items) return 0;
  // Optional rule (world setting "squadRules"), off by default.
  if (!game.settings.get("sta2e-toolkit", "squadRules")) return 0;
  const names = [
    game.i18n.localize("sta.actor.character.squad"),
    game.i18n.localize("sta.actor.starship.squadron"),
  ];
  const trait = actor.items.find(i => i.type === "trait" && names.includes(i.name));
  const size = Number(trait?.system?.quantity) || 0;
  return Math.max(0, size - 1);
}

/** Every assist pool that rides alongside the main crew pool. */
export function assistDicePools(source) {
  return [
    ...(source?.crewAssistDice ?? []),
    ...(source?.namedAssistDice ?? []),
    ...(source?.apAssistDice ?? []),
  ];
}

/** Dice whose successes count toward the task total. */
export function scoringDice(source) {
  const crew = source?.crewDice ?? [];
  if (source?.crewFailed) return [...crew];
  return [...crew, ...assistDicePools(source), ...(source?.shipDice ?? [])];
}

/** Every die that was actually rolled — used for complications and display. */
export function allRolledDice(source) {
  return [
    ...(source?.crewDice ?? []),
    ...assistDicePools(source),
    ...(source?.shipDice ?? []),
  ];
}

/** Task success total, with the assist gate applied. */
export function rollSuccessTotal(source) {
  return countSuccesses(scoringDice(source)) + autoSuccesses(source);
}

/**
 * Complications bought off after the roll — currently only the Navigator role
 * ability, which spends 1 Momentum per complication ignored (Repeatable).
 *
 * Sole owner of that subtraction. Four sites total complications independently
 * (rollComplicationTotal here, plus three inline recomputations in this file and
 * one in combat-hud-core.js), so any future complication-cancelling effect must
 * feed THIS helper rather than adding a fifth subtraction of its own.
 */
export function complicationsIgnored(source) {
  return Math.max(0, Number(source?.navigatorComplicationsIgnored ?? 0) || 0);
}

/** Task complication total — every pool, always, Reserve Power doubling included. */
export function rollComplicationTotal(source) {
  const raw = countComplicationsTotal(
    source?.crewDice ?? [],
    assistDicePools(source),
    source?.shipDice ?? [],
    source?.reservePower,
  ) + autoComplications(source) + succeedAtCostComplications(source);
  return Math.max(0, raw - complicationsIgnored(source));
}

// ── Succeed at Cost ───────────────────────────────────────────────────────────
// A failed task can instead be resolved as a success that costs one extra
// complication. No trait is created — the GM narrates the cost. Never offered
// on opposed tasks (either side) or on the Rally task, which posts its own card.

/** Shown on a card that was resolved by succeeding at cost. */
export const SUCCEED_AT_COST_NOTE =
  "Succeeded at Cost — the task succeeds and gains 1 extra complication. The GM narrates the cost.";

/** Succeed at Cost adds one complication on top of anything rolled. */
export function succeedAtCostComplications(source) {
  return source?.succeedAtCost ? 1 : 0;
}

/** Did the task succeed? Succeed at Cost forces a pass. */
export function rollPassed(source) {
  return !!source?.succeedAtCost || rollSuccessTotal(source) >= taskDifficulty(source);
}

/** Whether the Succeed at Cost button should be offered on this card. */
export function canSucceedAtCost(source) {
  if (!source || source.confirmed || source.isAssistRoll || source.succeedAtCost) return false;
  if (source.rallyContext) return false;
  // Opposed tasks — all four ways a roll gets marked opposed.
  if (source.opposedTaskRef?.taskId) return false;
  if (source.opposedDefenseType) return false;
  if (source.defenderSuccesses != null) return false;
  if (source.noPoolButton && String(source.taskLabel ?? "").includes("Defense")) return false;
  return !rollPassed(source);
}

// ── Player-roll session callbacks ─────────────────────────────────────────────
// Stores taskCallback closures for player-ship rolls that confirm via chat card.
// Key: callbackId (random string), Value: { taskCallback, actor, token }
export const PlayerRollCallbacks = new Map();

// ── Pending assist resolution ─────────────────────────────────────────────────
// Shared by the two places a roller learns about declared Assists / Directs:
//   • roller open time, when the caller supplied a stationId (combat HUD path)
//   • combat-task selection time, when a character-sheet roll picks a station and
//     the entries have to be read from the SHIP token instead of the PC token
//
// Storage is documented in assist-pending.js; legacy string / single-object shapes
// are still accepted on read.

/**
 * Resolve the raw assistPending entries for one key into display-ready records.
 *
 * An assist from the ship itself (actorId === ownerActorId) or with no actorId is
 * NPC crew assisting at crew quality — it must NOT be treated as a named officer
 * (that would run readOfficerStats on the ship actor and show ship stats in the
 * attr/disc selects).
 *
 * @param {TokenDocument} tokenDoc      Token carrying the flag.
 * @param {string}        key           Station id, or "ground".
 * @param {string|null}   ownerActorId  Actor that owns the token (the ship, in ship mode).
 * @returns {Array<{name, actorId, stats, isNpcCrew, type}>}
 */
export function resolveAssistEntries(tokenDoc, key, ownerActorId = null) {
  if (!tokenDoc || !key) return [];
  const raw = (tokenDoc.getFlag(MODULE, "assistPending") ?? {})[key] ?? null;
  const arr = !raw ? []
    : Array.isArray(raw) ? raw
      : typeof raw === "string" ? [{ name: raw, actorId: null }]
        : [raw]; // legacy single-object

  return arr.map(a => {
    const isNpcCrew = !a.actorId || a.actorId === ownerActorId;
    const resolvedActor = isNpcCrew ? null : game.actors.get(a.actorId);
    const stats = resolvedActor ? readOfficerStats(resolvedActor) : null;
    return { name: a.name ?? "Unknown", actorId: a.actorId ?? null, stats, isNpcCrew, type: a.type ?? null };
  });
}

/**
 * Turn resolved assist records into roller state entries, one die each.
 * Direct always rolls Control + Command regardless of station; standard assists
 * pick the best matching attr/disc for the station they are assisting.
 *
 * @param {Array}  resolved   Output of resolveAssistEntries (named officers only).
 * @param {object} defaults   { attr, disc } — the station's canonical pair.
 */
export function buildAssistOfficerStates(resolved, defaults) {
  return (resolved ?? []).map(a => {
    const isDirect = a.type === "direct";
    const aoDefaultAttr = isDirect ? "control"
      : a.stats
        ? (a.stats.attributes[defaults.attr] !== null ? defaults.attr
          : Object.keys(a.stats.attributes).find(k => a.stats.attributes[k] !== null) ?? defaults.attr)
        : defaults.attr;
    const aoDefaultDisc = isDirect ? "command"
      : a.stats
        ? (a.stats.disciplines[defaults.disc] !== null ? defaults.disc
          : Object.keys(a.stats.disciplines).find(k => a.stats.disciplines[k] !== null) ?? defaults.disc)
        : defaults.disc;
    return {
      name: a.name,
      actorId: a.actorId,
      stats: a.stats,   // null if actor not found / lacks STA2e data
      attrKey: aoDefaultAttr,
      discKey: aoDefaultDisc,
      type: a.type ?? null,   // "direct" | null — preserved for label display
      hasFocus: false,
      hasDedicatedFocus: false,
    };
  });
}

// Station-aware default Attribute + Discipline for officer mode.
// Each station has a canonical pair used for the most common tasks.
const STATION_OFFICER_DEFAULTS = {
  command: { attr: "presence", disc: "command" },
  comms: { attr: "presence", disc: "command" },
  helm: { attr: "control", disc: "conn" },
  navigator: { attr: "reason", disc: "conn" },
  operations: { attr: "control", disc: "engineering" },
  sensors: { attr: "control", disc: "science" },
  tactical: { attr: "control", disc: "security" },
  medical: { attr: "control", disc: "medicine" },
};

/** The canonical attr/disc pair for a station, with a Command fallback. */
export function stationOfficerDefaults(stationId) {
  return STATION_OFFICER_DEFAULTS[stationId] ?? { attr: "presence", disc: "command" };
}

/** Locate the combat ship's token document from a roller's combatTaskContext. */
function _combatShipTokenDoc(state) {
  const ship = state?.combatTaskContext?.combatShip ?? null;
  if (!ship) return null;
  return (ship.sceneId ? game.scenes.get(ship.sceneId)?.tokens?.get(ship.tokenId) : null)
    ?? canvas.tokens?.get(ship.tokenId)?.document
    ?? canvas.tokens?.placeables.find(t => t.actor?.id === ship.actorId)?.document
    ?? null;
}

/**
 * Load a station's declared assists onto roller state for a character-sheet roll.
 *
 * Sheet rolls open with the PC token and no stationId — the station is only chosen
 * when the player picks a task in the combat panel, and the flag lives on the ship
 * token. Without this the roller never sees a Direct declared from the combat HUD.
 *
 * Records the token + station it read from so _clearAssistFlag can clean up the
 * right key after the task resolves.
 *
 * @param {object} state      Live roller state.
 * @param {string} stationId  Station whose task was just selected.
 */
export function loadStationAssistsForSheetRoll(state, stationId) {
  if (!state?.combatTaskContext || !stationId) return [];
  const shipTd = _combatShipTokenDoc(state);
  const shipActorId = state.combatTaskContext.combatShip?.actorId ?? null;

  // Named officers only — an entry with no actorId (or the ship's own) is NPC crew,
  // which a player ship never uses.
  const resolved = shipTd
    ? resolveAssistEntries(shipTd, stationId, shipActorId).filter(a => !a.isNpcCrew)
    : [];

  // Methodical Planning assists come from trait selection, not from the station flag —
  // keep them across a task change (syncMethodicalPlanningAssists preserves ours in turn).
  const preserved = (state.assistOfficers ?? []).filter(ao => ao?.type === "methodical-planning");

  state.assistOfficers = [
    ...buildAssistOfficerStates(resolved, stationOfficerDefaults(stationId)),
    ...preserved,
  ];
  state._assistTokenDoc  = shipTd;
  state._assistStationId = shipTd && resolved.length > 0 ? stationId : null;
  // Keep the banner's source of truth in sync so a dialog re-render agrees with
  // the live DOM update in _syncPendingAssistBanner.
  state.pendingAssistName = state.assistOfficers.length > 0
    ? state.assistOfficers.map(ao => ao.name).join(", ")
    : null;
  return state.assistOfficers;
}

/**
 * Refresh the setup dialog's "assist declared by…" banner after a station change.
 * Player-mode rollers defer every assist die to the Working Results card, so this
 * is the only place the player is told an assist is waiting before they roll.
 */
function _syncPendingAssistBanner(el, state) {
  const banner = el?.querySelector?.("#pending-assist-banner");
  if (!banner) return;
  const name  = state.pendingAssistName;
  const count = (state.assistOfficers ?? []).length;
  if (!name) {
    banner.style.display = "none";
    banner.textContent = "";
    return;
  }
  banner.style.display = "block";
  banner.textContent = state.playerMode
    ? `🤝 ${name} will roll their own assist ${count > 1 ? "dice" : "die"} via the Working Results card`
    : `✋ Assist declared by ${name} — will clear after task is posted`;
}

export async function clearCompletedBridgeTaskMinors(rollData = {}, fallbackToken = null) {
  const completedStationId = rollData?.selectedTaskStationId
    ?? rollData?.stationId
    ?? (rollData?.weaponContext ? "tactical" : null);
  if (rollData?.groundMode || !completedStationId) return;
  const combatHud = game.sta2eToolkit?.CombatHUD;
  if (!combatHud) return;

  const selectedShip = Array.isArray(rollData.availableShips) && rollData.selectedShipIdx >= 0
    ? rollData.availableShips[rollData.selectedShipIdx]
    : null;
  const shipActorId = rollData.combatShipActorId
    ?? rollData.combatTaskContext?.combatShip?.actorId
    ?? rollData.weaponContext?.shipActorId
    ?? selectedShip?.actorId
    ?? fallbackToken?.actor?.id
    ?? rollData.actorId
    ?? null;
  const shipToken = shipActorId
    ? canvas.tokens?.placeables?.find(candidate => candidate.actor?.id === shipActorId) ?? fallbackToken
    : fallbackToken;

  if (!shipToken || !combatHud.hasCalibratesensors(shipToken)) return;
  try {
    await combatHud.setCalibratesensors(shipToken, false);
  } catch (err) {
    console.warn("STA2e Toolkit | Could not clear Calibrate Sensors:", err);
  }
}

// ── Reroll Talent Detection ───────────────────────────────────────────────────
// STA2e stores talents as actor.items — detected by name (case-insensitive).

const _REROLL_DISC_LABELS = {
  command: "Command", conn: "Conn", engineering: "Engineering",
  medicine: "Medicine", science: "Science", security: "Security",
};

/**
 * Detect discipline-based reroll talents on the rolling officer matching the selected discipline.
 * Covers: Bold (Disc) and Cautious (Disc). Add further patterns here as new talents are confirmed.
 * Returns { hasReroll:bool, source:string|null } — first match wins.
 */
function detectTalentReroll(actor, discKey) {
  if (!actor?.items) return { hasReroll: false, source: null };
  const disc = (_REROLL_DISC_LABELS[discKey] ?? discKey).toLowerCase();
  const patterns = [
    `bold (${disc})`, `bold [${disc}]`,
    `cautious (${disc})`, `cautious [${disc}]`,
  ];
  const found = actor.items.find(i => patterns.includes(i.name.toLowerCase()));
  return found ? { hasReroll: true, source: found.name } : { hasReroll: false, source: null };
}

/**
 * Detect "Advisor" talent on any assisting officer who is assisting using Command.
 * "Whenever you Assist another character using Command, the assisted character may re-roll one d20."
 * assistOfficerStates: array of { actorId, name, discKey } from _assistOfficerStates.
 * Returns { hasReroll:bool, source:string|null }.
 */
function detectAdvisorReroll(assistOfficerStates) {
  for (const ao of (assistOfficerStates ?? [])) {
    if (!ao.actorId || ao.discKey !== "command") continue;
    const aoActor = game.actors.get(ao.actorId);
    if (!aoActor) continue;
    if (aoActor.items.some(i => i.name.toLowerCase() === "advisor")) {
      return { hasReroll: true, source: `Advisor (${ao.name})` };
    }
  }
  return { hasReroll: false, source: null };
}

/**
 * Detect system-specific reroll talent matched against the selected ship system key.
 * SYSTEM_REROLL_MAP is currently empty — populate when specific talent names are confirmed.
 * Returns { hasReroll:bool, source:string|null }.
 */
function detectSystemRerollTalent(actor, systemKey) {
  if (!actor?.items) return { hasReroll: false, source: null };
  const SYSTEM_REROLL_MAP = {
    // Example: "sensors": ["expert sensor suites"],
    // Add entries as system-specific reroll talents are confirmed.
  };
  const patterns = SYSTEM_REROLL_MAP[systemKey] ?? [];
  const found = actor.items.find(i => patterns.some(p => i.name.toLowerCase().includes(p)));
  return found ? { hasReroll: true, source: found.name } : { hasReroll: false, source: null };
}

function syncMethodicalPlanningAssists(state, rollingActor = null) {
  const baseAssists = (state.assistOfficers ?? [])
    .filter(ao => ao?.type !== "methodical-planning");
  const existing = new Set(baseAssists.map(ao => ao?.actorId).filter(Boolean));
  const rolling = state.officer?.id ? game.actors.get(state.officer.id) : rollingActor;
  const methodicalActors = methodicalPlanningAssistActors(state.appliedTraitEffects ?? [], rolling);
  const methodicalAssists = [];
  for (const actor of methodicalActors) {
    if (!actor?.id || existing.has(actor.id)) continue;
    existing.add(actor.id);
    methodicalAssists.push({
      name: actor.name ?? "Methodical Planner",
      actorId: actor.id,
      stats: readOfficerStats(actor),
      attrKey: "control",
      discKey: "command",
      type: "methodical-planning",
      hasFocus: false,
      hasDedicatedFocus: false,
    });
  }
  state.assistOfficers = [...baseAssists, ...methodicalAssists];
}

// ── Batch-2 Talent Detection ─────────────────────────────────────────────────

/**
 * Technical Expertise: reroll one crew OR ship die when the ship rolls with Computers/Sensors.
 * Detection only checks if the actor has the talent; the system-key eligibility check
 * (shipSystemKey === "computers" | "sensors") is done at render time using the live
 * state.shipSystemKey so the GM's system dropdown is respected.
 */
function detectTechExpertise(actor) {
  if (!actor?.items) return { hasReroll: false, source: null };
  const found = actor.items.find(i => i.name.toLowerCase().includes("technical expertise"));
  return found ? { hasReroll: true, source: found.name } : { hasReroll: false, source: null };
}

/**
 * Procedural Compliance: Engineering task — remove 1 die from pool, gain 1 auto-success.
 * Active when stationId === "operations" OR selected discipline is Engineering.
 */
function detectProceduralCompliance(actor, stationId, discKey) {
  if (!actor?.items) return false;
  if (stationId !== "operations" && discKey !== "engineering") return false;
  return actor.items.some(i => i.name.toLowerCase().includes("procedural compliance"));
}

/**
 * Piercing Salvo: torpedo attack — spend 2 Momentum for Piercing quality (note only).
 */
function detectPiercingSalvo(actor, weaponContext) {
  if (!actor?.items || !weaponContext?.isTorpedo) return false;
  return actor.items.some(i => i.name.toLowerCase().includes("piercing salvo"));
}

/**
 * Chief of Staff: when assisting a Medicine task (stationId === "medical"),
 * each assisting character may re-roll their assistance die.
 * Detected on any assisting officer — returns first match.
 */
function detectChiefOfStaff(assistOfficerStates, stationId, discKey = null) {
  if (stationId !== "medical" && discKey !== "medicine") return { hasReroll: false, source: null };
  for (const ao of (assistOfficerStates ?? [])) {
    if (!ao.actorId) continue;
    const aoActor = game.actors.get(ao.actorId);
    if (!aoActor) continue;
    const found = aoActor.items.find(i => i.name.toLowerCase().includes("chief of staff"));
    if (found) return { hasReroll: true, source: `Chief of Staff (${ao.name})` };
  }
  return { hasReroll: false, source: null };
}

/**
 * Fast Targeting Systems (ship talent): when Targeting Solution is used,
 * also choose the system hit. Note-only enhancement — detected on ship actor.
 */
function detectFastTargetingSystems(shipActor) {
  if (!shipActor?.items) return false;
  return shipActor.items.some(i => i.name.toLowerCase().includes("fast targeting systems"));
}

/**
 * Ship talent crew die reroll — covers Improved Damage Control and Rugged Design.
 * Both grant a single free crew die reroll; combined into one manual checkbox.
 * Only applies to Damage Control tasks (stationId === "damage-control").
 */
function detectShipTalentCrewReroll(shipActor, stationId) {
  if (!shipActor?.items) return { hasReroll: false, source: null };
  if (stationId !== "damage-control") return { hasReroll: false, source: null };
  const matches = shipActor.items.filter(i => {
    const n = i.name.toLowerCase();
    return n.includes("improved damage control") || n.includes("rugged design");
  });
  if (!matches.length) return { hasReroll: false, source: null };
  return { hasReroll: true, source: matches.map(i => i.name).join(" / ") };
}

/**
 * Multi-Tasking: when performing an Override task at a bridge station that includes
 * both helm or navigator positions, the officer may use Conn instead of the task's
 * usual discipline/department. Requires Conn 3+ (enforced by talent prerequisites,
 * not checked here — if the talent is present, it's valid).
 */
function detectMultiTasking(actor) {
  if (!actor?.items) return false;
  return actor.items.some(i => i.name.toLowerCase().includes("multi-tasking"));
}

/**
 * Communications Officer: when this character attempts a task assisted by the
 * ship's Computers or Communications systems, the ship assist die counts as 1.
 */
function detectCommunicationsOfficer(actor) {
  if (!actor?.items) return { hasTalent: false, source: null };
  const found = actor.items.find(i => i.name.toLowerCase().includes("communications officer"));
  return found ? { hasTalent: true, source: found.name } : { hasTalent: false, source: null };
}

function detectMakeYourOwnLuck(actor) {
  if (!actor?.items) return { hasTalent: false, source: null };
  const found = actor.items.find(i => normalizeTalentName(i.name).includes("make your own luck"));
  return found ? { hasTalent: true, source: found.name } : { hasTalent: false, source: null };
}

function detectPersistentTalent(actor) {
  if (!actor?.items) return { hasTalent: false, source: null };
  const found = actor.items.find(i => i.name.toLowerCase() === "persistent");
  return found ? { hasTalent: true, source: found.name } : { hasTalent: false, source: null };
}

function detectShowOffTalent(actor) {
  if (!actor?.items) return { hasTalent: false, source: null };
  const normalize = value => String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
  const found = actor.items.find(i => normalize(i.name) === "show off");
  return found ? { hasTalent: true, source: found.name } : { hasTalent: false, source: null };
}

function detectNamedTalent(actor, talentName) {
  if (!actor?.items) return { hasTalent: false, source: null };
  const target = normalizeTalentName(talentName);
  const found = actor.items.find(i => normalizeTalentName(i.name) === target);
  return found ? { hasTalent: true, source: found.name } : { hasTalent: false, source: null };
}

function detectAdaptAndExcel(actor) {
  if (!actor?.items) return { hasTalent: false, source: null, attribute: null };
  const attrNames = Object.fromEntries(Object.entries({
    control: "Control",
    daring: "Daring",
    fitness: "Fitness",
    insight: "Insight",
    presence: "Presence",
    reason: "Reason",
  }).map(([key, label]) => [normalizeTalentName(label), key]));
  for (const item of actor.items) {
    const name = String(item?.name ?? "");
    const normalized = normalizeTalentName(name);
    if (normalized === "adapt and excel" || normalized.startsWith("adapt and excel ")) {
      const parentheticalAttrs = Array.from(name.matchAll(/\(([^)]+)\)/g))
        .map(match => attrNames[normalizeTalentName(match[1])] ?? null)
        .filter(Boolean);
      const attrKey = parentheticalAttrs[0] ?? null;
      return { hasTalent: !!attrKey, source: item.name, attribute: attrKey };
    }
  }
  return { hasTalent: false, source: null, attribute: null };
}

function isChiefEngineerTask(source = {}) {
  if (source.groundMode || source.isAssistRoll) return false;
  const taskKey = normalizeTalentName(source.selectedTaskKey ?? source.taskKey ?? "");
  const engineeringTasks = new Set([
    "damage control",
    "regain power",
    "reroute power",
    "regen shields",
    "repair",
    "repair hull",
    "reactor stabilize",
    "reactor eject",
    "stabilize reactor",
    "eject reactor",
    "cloak toggle",
  ]);
  if (engineeringTasks.has(taskKey)) return true;
  const text = `${source.taskLabel ?? ""} ${source.taskContext ?? ""}`.toLowerCase();
  return /\b(repair|damage control|regain power|reroute power|reactor|warp core|push|overload|capabilities)\b/.test(text);
}

function isFlightControllerPilotTask(source = {}) {
  if (source.groundMode || source.isAssistRoll) return false;
  const taskKey = normalizeTalentName(source.selectedTaskKey ?? source.taskKey ?? "");
  const pilotTasks = new Set(["impulse", "thrusters", "warp", "ram", "evasive action"]);
  if (pilotTasks.has(taskKey)) return true;
  const text = `${source.taskLabel ?? ""} ${source.taskContext ?? ""}`.toLowerCase();
  return /\b(pilot|piloting|helm|flight|propulsion|impulse|thrusters|evasive|warp|ram)\b/.test(text);
}

/**
 * Flight Controller: +1 bonus Momentum on a successful Conn Task to pilot a
 * starship.
 *
 * The roller carries an explicit toggle (`flightControllerBonusSelected`) and it
 * is authoritative — isFlightControllerPilotTask() only SEEDS the checkbox's
 * default. It used to be the gate, which silently dropped the bonus on every
 * task it did not recognise: "Maneuver", bare character-sheet Conn rolls with no
 * task label at all, and the impulse/thrusters keys that never reach
 * selectedTaskKey.
 */
export function flightControllerBonusMomentum(source = {}, passed = false) {
  if (!passed || !source?.hasFlightController) return 0;
  if ((source.officerDiscKey ?? source.discKey) !== "conn") return 0;
  const marked = source.flightControllerBonusSelected;
  return (marked ?? isFlightControllerPilotTask(source)) ? 1 : 0;
}

function hasActualAssistanceDice(source = {}) {
  // Assist dice that scored nothing (main pool failed) never counted as help.
  if (source.crewFailed) return false;
  return assistDicePools(source).length > 0;
}

export function chiefMedicalOfficerBonusMomentum(source = {}, passed = false) {
  if (!passed || !source?.hasChiefMedicalOfficer || source?.isAssistRoll) return 0;
  if ((source.officerDiscKey ?? source.discKey) !== "medicine") return 0;
  return hasActualAssistanceDice(source) ? 1 : 0;
}

/**
 * Pack Tactics: "Whenever you Assist another character during combat, the
 * character you assisted gains 1 bonus Momentum if they succeed."
 *
 * Credited to the assisted character's roll, not the assistant's — so this
 * reads the assisting officers off the roll being resolved. One bonus per
 * qualifying assistant, matching the talent's per-assist wording.
 *
 * Requires the assist to have actually contributed dice: an assist swallowed by
 * a failed main pool never counted as help (see hasActualAssistanceDice).
 */
export function packTacticsBonusMomentum(source = {}, passed = false) {
  if (!passed || source?.isAssistRoll) return 0;
  if (!hasActualAssistanceDice(source)) return 0;

  let bonus = 0;
  for (const ao of (source.assistOfficers ?? [])) {
    if (!ao?.actorId) continue;
    const aoActor = game.actors.get(ao.actorId);
    if (hasGroundTalent(aoActor, "packTactics")) bonus += 1;
  }
  return bonus;
}

/** Names of the assistants supplying Pack Tactics, for the card's reasons line. */
export function packTacticsSources(source = {}) {
  return (source.assistOfficers ?? [])
    .filter(ao => ao?.actorId && hasGroundTalent(game.actors.get(ao.actorId), "packTactics"))
    .map(ao => ao.name)
    .filter(Boolean);
}

export function isCommunicationsOfficerShipAssistActive(rollState) {
  return !!rollState?.hasCommunicationsOfficer
    && (rollState.shipSystemKey === "computers" || rollState.shipSystemKey === "communications");
}

export function communicationsOfficerShipDie(critThreshold = 1) {
  return {
    value: 1,
    success: true,
    crit: true,
    complication: false,
    critThreshold,
    communicationsOfficerForced: true,
  };
}

// ── Dice So Nice integration ──────────────────────────────────────────────────

/**
 * Show a pool of pre-rolled d20s via Dice So Nice.
 * Builds a synthetic Roll with the already-computed values so DSN can animate
 * them without re-rolling. Silently no-ops if DSN is unavailable or disabled.
 *
 * IMPORTANT — this deliberately does NOT wait for the animation to finish, and
 * never throws. Callers post the task chat card immediately after awaiting this,
 * so any DSN failure used to take the card with it: on macOS/WebKit a lost WebGL
 * context leaves showForRoll() pending forever, and the card silently never
 * posted for anyone. The animation is purely cosmetic — die values come from
 * rollPool()'s Math.random(), and the Roll built here is only a puppet to feed
 * DSN — so nothing downstream depends on it. Do not re-add the await.
 *
 * @param {Array<{value:number}>} dice  - Pre-rolled die objects
 * @param {object|null}           speaker - ChatMessage speaker (for DSN sync)
 */
export async function dsnShowPool(dice, speaker = null) {
  try {
    if (!dice?.length) return;                                       // nothing to animate
    if (!game.dice3d) return;                                        // DSN not installed
    if (!game.settings.get("sta2e-toolkit", "useDiceSoNice")) return; // user disabled

    // Build a Roll whose terms contain the pre-rolled values
    const roll = new Roll(`${dice.length}d20`);
    await roll.evaluate({ minimize: true });   // evaluate to initialise term structure

    // Overwrite minimized values with our actual results
    const term = roll.terms[0];               // DiceTerm
    term.results.forEach((r, i) => {
      r.result = dice[i]?.value ?? r.result;
      r.active = true;
    });
    roll._total = dice.reduce((s, d) => s + d.value, 0);

    // Fire and forget — see the note above. The dice tumble while the card posts.
    Promise.resolve(game.dice3d.showForRoll(roll, game.user, true, null, false, null, speaker))
      .catch(err => console.warn("STA2e Toolkit | Dice So Nice animation failed:", err));
  } catch (err) {
    console.warn("STA2e Toolkit | Dice So Nice setup failed:", err);
  }
}

// ── Die pip rendering — uses Foundry's icons/svg/d20-grey.svg + CSS filters ──
//
// Foundry's DialogV2 sanitises inline SVG, so we use <img> pointing at the
// engine-supplied d20-grey.svg at low opacity so it reads as a subtle backdrop.
// outcome is communicated entirely through the overlaid number text color.
// The label (die value + optional ★★ for crits) is overlaid as absolute text
// inside a position:relative wrapper so it sits centred on the die image.

/**
 * The colour a crit die's number is drawn in: the theme's primary, except under
 * ENT, whose primary is the panel grey (#c7c7c7) — beside a miss's #aaa it read
 * as a miss, so a crit there is the ENT gold (ENT.amber in task-card-ent.js) —
 * and under Klingon, whose primary is the same red as a complication, so a
 * crit there is the scope's gold (KLI.gold in task-card-klingon.js) — and
 * under Romulan, whose primary is the same green as a success, so a crit there
 * is the Raptor Wing's gold (ROM.gold in task-card-romulan.js).
 * Every die renderer in this file uses it: the dialog's pips and pickers, the
 * chat summary, and the shared diceRow of the Working Results card.
 */
const ENT_CRIT_GOLD = "#f0b400";
const KLINGON_CRIT_GOLD = "#ffd84a";
const ROMULAN_CRIT_GOLD = "#d8c050";
const critDieColour = () => {
  const key = getActiveLcThemeKey();
  return isEntTheme(key) ? ENT_CRIT_GOLD : isKlingonTheme(key) ? KLINGON_CRIT_GOLD
    : isRomulanTheme(key) ? ROMULAN_CRIT_GOLD : LC.primary;
};

/**
 * The colour a successful die's number is drawn in: the theme's green, except
 * under Klingon, whose green is an olive (#886600) that reads dimmer than a
 * miss's #aaa on the Targeting Scope — so it takes the scope's phosphor
 * (KLI.phosphor in task-card-klingon.js) — and under Romulan, whose green
 * (#44dd88) reads dim beside the gold crit on black, so it takes the brighter
 * ROM.lit (task-card-romulan.js). Every die renderer in this file uses it, as
 * with critDieColour; other green text keeps the token.
 */
const KLINGON_SUCCESS_GREEN = "#6fd24a";
const ROMULAN_SUCCESS_GREEN = "#5cf09a";
const successDieColour = () => {
  const key = getActiveLcThemeKey();
  return isKlingonTheme(key) ? KLINGON_SUCCESS_GREEN : isRomulanTheme(key) ? ROMULAN_SUCCESS_GREEN : LC.green;
};


export function diePipHtml(die, index, poolKey, rerollHint = null) {
  // Procedural Compliance auto-success die — special label and tooltip
  if (die.proceduralForced) {
    const txtColor = successDieColour();
    const wrapStyle = `position:relative;display:inline-flex;align-items:center;justify-content:center;
      width:38px;height:38px;`;
    const imgStyle = `position:absolute;top:0;left:0;width:38px;height:38px;
      opacity:0.2;pointer-events:none;filter:drop-shadow(0 0 3px ${successDieColour()});`;
    const textStyle = `position:relative;z-index:1;color:${txtColor};font-size:13px;font-weight:700;
      font-family:${LC.font};text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;`;
    return `<div title="Auto-success (Procedural Compliance)" style="${wrapStyle}">
      <img src="icons/svg/d20-grey.svg" style="${imgStyle}" alt="" />
      <span style="${textStyle}">✓</span>
    </div>`;
  }

  // Auto-Success Trade die — 1 guaranteed success, traded for 1 die
  if (die.autoSuccessTradeForced) {
    const txtColor = successDieColour();
    const wrapStyle = `position:relative;display:inline-flex;align-items:center;justify-content:center;
      width:38px;height:38px;`;
    const imgStyle = `position:absolute;top:0;left:0;width:38px;height:38px;
      opacity:0.2;pointer-events:none;filter:drop-shadow(0 0 3px ${successDieColour()});`;
    const textStyle = `position:relative;z-index:1;color:${txtColor};font-size:13px;font-weight:700;
      font-family:${LC.font};text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;`;
    return `<div title="Auto-success (traded 1 die for 1 guaranteed success)" style="${wrapStyle}">
      <img src="icons/svg/d20-grey.svg" style="${imgStyle}" alt="" />
      <span style="${textStyle}">✓</span>
    </div>`;
  }

  let tooltip = `Die ${index + 1}: ${die.value}`;
  if (die.crit) {
    if (die.determinationForced) {
      tooltip += " (CRITICAL — Determination, auto-1, 2 successes)";
    } else if (die.reservePowerForced) {
      tooltip += " (CRITICAL — Reserve Power, auto-1, 2 successes)";
    } else if (die.communicationsOfficerForced) {
      tooltip += " (CRITICAL - Communications Officer, ship assist counts as 1, 2 successes)";
    } else if (die.makeYourOwnLuckForced) {
      tooltip += " (CRITICAL - Make Your Own Luck, changed to target number)";
    } else {
      tooltip += ` (CRITICAL — 2 successes, focus 1–${die.critThreshold})`;
    }
  }
  else if (die.makeYourOwnLuckForced) tooltip += " (success - Make Your Own Luck, changed to target number)";
  else if (die.success) tooltip += " (success)";
  if (die.complication) tooltip += " (COMPLICATION)";
  if (rerollHint !== null) tooltip += `\n${rerollHint}`;

  const SIZE = 38;
  const txtColor = die.crit ? critDieColour()
    : die.success ? successDieColour()
      : die.complication ? LC.red
        : "#aaaaaa";
  const fontSize = die.value >= 10 ? "9px" : "11px";

  const labelHtml = die.crit
    ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0px;">
        <span style="font-size:7px;letter-spacing:-1px;color:${txtColor};">★★</span>
        <span style="font-size:${fontSize};">${die.value}</span>
       </span>`
    : `<span style="font-size:${fontSize};">${die.value}</span>`;

  const glowFilter = rerollHint !== null
    ? `drop-shadow(0 0 4px ${LC.secondary}) drop-shadow(0 0 2px ${LC.secondary})`
    : "none";

  const imgStyle = `
    position:absolute;top:0;left:0;
    width:${SIZE}px;height:${SIZE}px;
    opacity:0.2;
    filter:${glowFilter};
    pointer-events:none;
    transition:filter 0.12s;
  `;

  const wrapStyle = `
    position:relative;
    display:inline-flex;align-items:center;justify-content:center;
    width:${SIZE}px;height:${SIZE}px;
    cursor:${rerollHint !== null ? "pointer" : "default"};
  `;

  const textStyle = `
    position:relative;z-index:1;
    color:${txtColor};
    font-weight:700;font-family:${LC.font};
    text-shadow:0 1px 2px rgba(0,0,0,0.9);
    pointer-events:none;
  `;

  const inner = `
    <img src="icons/svg/d20-grey.svg" style="${imgStyle}" alt="" />
    <span style="${textStyle}">${labelHtml}</span>
  `;

  if (rerollHint !== null) {
    return `
      <button class="sta2e-die-pip" data-pool="${poolKey}" data-index="${index}"
        title="${tooltip}"
        style="background:none;border:none;padding:0;margin:0;${wrapStyle}"
        onmouseenter="this.querySelector('img').style.filter='drop-shadow(0 0 7px ${LC.secondary})'"
        onmouseleave="this.querySelector('img').style.filter='${glowFilter}'"
      >${inner}</button>`;
  }

  return `<div title="${tooltip}" style="${wrapStyle}">${inner}</div>`;
}

// ── In-card die selection (Working Results chat card) ─────────────────────────
//
// The chat card's dice are tagged `.sta2e-card-die[data-pool][data-index]` by the
// diceRow renderer in buildPlayerRollCardHtml. Reroll abilities on the card arm
// themselves and then let the player click those dice directly — no dialog, no
// radio buttons. Selection lives purely in the DOM; nothing is written to the
// message until the reroll actually fires.
//
// The d20 backdrop is Foundry's icons/svg/d20-grey.svg — a single #AAAAAA path on
// a transparent background — so a sepia+saturate filter chain tints it gold. The
// era theme's LC.yellow comes through in the glow, outline and box-shadow.

/**
 * Paint a card die in one of three states.
 * @param {HTMLElement} el     the `.sta2e-card-die` wrapper span
 * @param {"idle"|"eligible"|"selected"|"capped"} state
 */
export function setCardDieState(el, state) {
  if (!el) return;
  const img = el.querySelector("img");
  switch (state) {
    case "selected":
      el.style.cursor     = "pointer";
      el.style.outline    = `1px solid ${LC.yellow}`;
      el.style.boxShadow  = `0 0 6px ${LC.yellow}`;
      el.style.opacity    = "1";
      if (img) {
        img.style.opacity = "0.8";
        img.style.filter  =
          `sepia(1) saturate(6) hue-rotate(4deg) brightness(1.15) drop-shadow(0 0 5px ${LC.yellow})`;
      }
      break;
    case "eligible":
      el.style.cursor     = "pointer";
      el.style.outline    = `1px solid ${LC.borderDim}`;
      el.style.boxShadow  = "none";
      el.style.opacity    = "1";
      if (img) { img.style.opacity = "0.35"; img.style.filter = "none"; }
      break;
    case "capped":
      // Eligible but unselectable because the selection limit is reached.
      el.style.cursor     = "default";
      el.style.outline    = `1px solid ${LC.borderDim}`;
      el.style.boxShadow  = "none";
      el.style.opacity    = "0.45";
      if (img) { img.style.opacity = "0.35"; img.style.filter = "none"; }
      break;
    default:
      el.style.cursor     = "default";
      el.style.outline    = "none";
      el.style.boxShadow  = "none";
      el.style.opacity    = "1";
      if (img) { img.style.opacity = "0.2"; img.style.filter = "none"; }
  }
}

/**
 * Make a set of card dice clickable for reroll selection.
 *
 * @param {HTMLElement} root         element containing the rendered chat card
 * @param {object}      opts
 * @param {Array<{pool:string,index:number}>} opts.eligible  dice the player may pick
 * @param {boolean}     [opts.multi] allow more than one selection
 * @param {number}      [opts.max]   selection cap when multi
 * @param {Function}    [opts.onChange] called with the selected [{pool,index}] after every change
 * @returns {{ teardown: Function, getSelected: Function }}
 */
export function wireCardDieSelection(root, { eligible = [], multi = false, max = 1, onChange } = {}) {
  const limit    = multi ? Math.max(1, max) : 1;
  const entries  = [];   // { el, pool, index }
  const selected = new Set();   // keys into `entries` by "pool:index"

  const keyOf = (pool, index) => `${pool}:${index}`;

  for (const { pool, index } of eligible) {
    const el = root.querySelector(`.sta2e-card-die[data-pool="${pool}"][data-index="${index}"]`);
    if (el) entries.push({ el, pool, index });
  }

  // Single-select never dims the unpicked dice — clicking one just swaps the choice.
  const atCap = () => multi && selected.size >= limit;

  const repaint = () => {
    const capped = atCap();
    for (const { el, pool, index } of entries) {
      const isSel = selected.has(keyOf(pool, index));
      setCardDieState(el, isSel ? "selected" : (capped ? "capped" : "eligible"));
    }
    onChange?.(getSelected());
  };

  const getSelected = () => entries
    .filter(({ pool, index }) => selected.has(keyOf(pool, index)))
    .map(({ pool, index }) => ({ pool, index }));

  const listeners = [];
  const on = (el, type, fn) => { el.addEventListener(type, fn); listeners.push([el, type, fn]); };

  for (const entry of entries) {
    const { el, pool, index } = entry;
    const key = keyOf(pool, index);

    on(el, "click", ev => {
      ev.preventDefault();
      ev.stopPropagation();
      if (selected.has(key)) selected.delete(key);
      else {
        if (selected.size >= limit) {
          if (!multi) selected.clear();   // single-select swaps to the new die
          else return;                    // multi-select at cap — ignore
        }
        selected.add(key);
      }
      repaint();
    });

    on(el, "mouseenter", () => {
      if (selected.has(key) || atCap()) return;
      const img = el.querySelector("img");
      if (img) img.style.opacity = "0.55";
      el.style.outline = `1px solid ${LC.yellow}`;
    });
    on(el, "mouseleave", () => {
      if (selected.has(key)) return;
      setCardDieState(el, atCap() ? "capped" : "eligible");
    });
  }

  repaint();

  return {
    getSelected,
    teardown: () => {
      for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
      listeners.length = 0;
      for (const { el } of entries) setCardDieState(el, "idle");
      selected.clear();
    },
  };
}

// ── Result summary row ─────────────────────────────────────────────────────────

// `resultMods` is the live roll state — successes honour the assist gate,
// complications count every pool that rolled.
function resultSummaryHtml(resultMods) {
  const shipDice = resultMods?.shipDice ?? [];
  const reservePower = !!resultMods?.reservePower;
  const effectiveDifficulty = taskDifficulty(resultMods);
  const total = rollSuccessTotal(resultMods);
  // Reserve Power: ship complications count as 2 each
  const compls = rollComplicationTotal(resultMods);
  const passed = total >= effectiveDifficulty;
  const traitBonus = passed ? Math.max(0, Number(resultMods?.traitBonusMomentum ?? 0) || 0) : 0;
  const flightBonus = flightControllerBonusMomentum(resultMods, passed);
  const momentum = Math.max(0, total - effectiveDifficulty) + traitBonus + flightBonus;

  const passColor = passed ? LC.green : LC.red;
  const passText = passed ? "SUCCESS" : "FAILURE";

  const shipRawCompls = countComplications(shipDice);
  const reserveNote = reservePower && shipRawCompls > 0
    ? `<div style="font-size:9px;color:${LC.red};font-family:${LC.font};margin-top:2px;">
        ⚡ Reserve Power — ${shipRawCompls} ship complication${shipRawCompls > 1 ? "s" : ""} × 2 = ${shipRawCompls * 2}
      </div>`
    : "";

  const persistentNote = autoSuccesses(resultMods) > 0 || autoComplications(resultMods) > 0
    ? `<div style="font-size:9px;color:${LC.secondary};font-family:${LC.font};margin-top:2px;">
        Persistent: +${autoSuccesses(resultMods)} success, +${autoComplications(resultMods)} complication
      </div>`
    : "";
  const flightControllerNote = flightBonus > 0
    ? `<div style="font-size:9px;color:${LC.secondary};font-family:${LC.font};margin-top:2px;">
        Flight Controller: +${flightBonus} bonus Momentum for this piloting task
      </div>`
    : "";
  const navigatorIgnored = complicationsIgnored(resultMods);
  const navigatorNote = navigatorIgnored > 0
    ? `<div style="font-size:9px;color:${LC.secondary};font-family:${LC.font};margin-top:2px;">
        ${resultMods?.navigatorSource ?? "Navigator"}: spent ${navigatorIgnored} Momentum to ignore ${navigatorIgnored} complication${navigatorIgnored > 1 ? "s" : ""}
      </div>`
    : "";

  return `
    <div style="
      display:grid;grid-template-columns:repeat(4,1fr);gap:6px;
      padding:8px 10px;background:rgba(0,0,0,0.4);
      border-top:1px solid ${LC.borderDim};
    ">
      <div style="text-align:center;">
        <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
          text-transform:uppercase;letter-spacing:0.1em;">Successes</div>
        <div style="font-size:20px;font-weight:700;color:${LC.tertiary};
          font-family:${LC.font};">${total}</div>
      </div>
      <div style="text-align:center;">
        <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
          text-transform:uppercase;letter-spacing:0.1em;">Difficulty</div>
        <div style="font-size:20px;font-weight:700;color:${LC.text};
          font-family:${LC.font};">${effectiveDifficulty}</div>
      </div>
      <div style="text-align:center;">
        <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
          text-transform:uppercase;letter-spacing:0.1em;">Threat</div>
        <div style="font-size:20px;font-weight:700;color:${momentum > 0 ? LC.secondary : LC.textDim};
          font-family:${LC.font};">${momentum}</div>
      </div>
      <div style="text-align:center;">
        <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
          text-transform:uppercase;letter-spacing:0.1em;">Complic.</div>
        <div style="font-size:20px;font-weight:700;color:${compls > 0 ? LC.red : LC.textDim};
          font-family:${LC.font};">${compls}</div>
      </div>
    </div>
    ${resultMods?.showOffSelected ? `<div style="font-size:9px;color:${LC.secondary};font-family:${LC.font};padding:2px 10px 0;background:rgba(0,0,0,0.4);">
      ${resultMods.showOffSource ?? "Show-Off"} - Difficulty increased by 1
    </div>` : ""}${reserveNote}${persistentNote}${flightControllerNote}${navigatorNote}
    <div style="
      text-align:center;padding:6px 10px 8px;
      font-size:14px;font-weight:700;letter-spacing:0.15em;
      color:${passColor};font-family:${LC.font};
      text-transform:uppercase;
      border-top:1px solid ${LC.borderDim};
    ">
      ${passText}
      ${momentum > 0 ? `<span style="font-size:10px;color:${LC.secondary};font-weight:400;margin-left:8px;">
        +${momentum} Threat gained</span>` : ""}
      ${compls > 0 ? `<span style="font-size:10px;color:${LC.red};font-weight:400;margin-left:8px;">
        ${compls} Complication${compls > 1 ? "s" : ""}!</span>` : ""}
    </div>`;
}

// ── NPC Crew quality presets ─────────────────────────────────────────────────
export const CREW_QUALITIES = [
  { key: "poor", label: "Poor", attr: 7, dept: 0 },
  { key: "basic", label: "Basic", attr: 8, dept: 1 },
  { key: "proficient", label: "Proficient", attr: 9, dept: 2 },
  { key: "talented", label: "Talented", attr: 10, dept: 3 },
  { key: "exceptional", label: "Exceptional", attr: 11, dept: 4 },
];

function crewQualityForKey(key) {
  return CREW_QUALITIES.find(q => q.key === key)
    ?? CREW_QUALITIES.find(q => q.key === "proficient");
}

function resolveCrewRollScores(state = {}) {
  if (state.isAssistRoll && !state.playerMode && !state.groundMode) {
    const attr = Number(state.shipSystems ?? 8) || 8;
    const dept = Number(state.shipDept ?? 2) || 2;
    return {
      attr,
      dept,
      target: attr + dept,
      critThreshold: Math.max(1, dept),
    };
  }

  if (state.officer) {
    const attr = Number(state.officer.attributes?.[state.officerAttrKey] ?? state.crewAttr ?? 9) || 9;
    const dept = Number(state.officer.disciplines?.[state.officerDiscKey] ?? state.crewDept ?? 2) || 2;
    const critThreshold = state.hasDedicatedFocus
      ? Math.min(20, Math.max(1, dept * 2))
      : state.hasFocus
        ? Math.max(1, dept)
        : 1;
    return {
      attr,
      dept,
      target: attr + dept,
      critThreshold,
    };
  }

  const quality = crewQualityForKey(state.crewQuality);
  const attr = Number(quality.attr ?? state.crewAttr ?? 9) || 9;
  // Poor crew has Department 0 (sta v2.7.0), so 0 is a real value here.
  const deptRaw = Number(quality.dept ?? state.crewDept ?? 2);
  const dept = Number.isFinite(deptRaw) ? deptRaw : 2;
  return {
    attr,
    dept,
    target: attr + dept,
    critThreshold: Math.max(1, dept),
  };
}

function applyCrewRollScores(state = {}) {
  const scores = resolveCrewRollScores(state);
  state.crewAttr = scores.attr;
  state.crewDept = scores.dept;
  state.crewTarget = scores.target;
  state.crewCritThresh = scores.critThreshold;
  return scores;
}

// Complication threshold: range N means complications on (21 - N) to 20
// e.g. range 1 → complications on 20; range 3 → complications on 18-20
const COMPLICATION_RANGES = [1, 2, 3, 4, 5];

// ── Officer attribute + discipline label maps (used in setup and rolled phases) ─
const ATTR_LABELS = {
  control: "Control", daring: "Daring", fitness: "Fitness",
  insight: "Insight", presence: "Presence", reason: "Reason",
};
const DISC_LABELS = {
  command: "Command", conn: "Conn", engineering: "Engineering",
  medicine: "Medicine", science: "Science", security: "Security",
};

// Station display labels used in the chat card to identify which station rolled.
const STATION_LABELS = {
  tactical: "Tactical",
  helm: "Helm",
  comms: "Communications",
  sensors: "Sensors",
  operations: "Operations",
  command: "Command",
  navigator: "Navigator",
  medical: "Medical",
};

// ── Full dialog HTML ──────────────────────────────────────────────────────────

// Meta-action keys that are not rollable tasks (skip in combat panel)
const _COMBAT_PANEL_SKIP = new Set([
  "assist", "assist-command", "task-roll", "override", "pass", "ready",
]);

// Tasks that only appear in the character's own station section — never in the Override list.
// "direct" is a Command-exclusive ability; defense-mode and attack-pattern tasks are ship-self actions.
const _OVERRIDE_SKIP = new Set(["direct", "evasive-action", "defensive-fire", "attack-pattern", "reroute-power", "modulate-shields"]);

// Tasks rendered as instant-apply buttons (close roller → confirm → apply effect to ship).
// These bypass the normal task-roll flow entirely.
const _INSTANT_APPLY_TASKS = new Set(["evasive-action", "defensive-fire", "attack-pattern", "reroute-power", "modulate-shields", "direct"]);

function _selectedCombatTargetToken(state) {
  const actorId = state.selectedTargetId ?? state.combatTaskContext?._selected?.targetId ?? null;
  if (actorId) {
    const byActor = canvas.tokens?.placeables
      .find(t => t.actor?.id === actorId) ?? null;
    if (byActor) return byActor;
  }
  return Array.from(game.user.targets ?? [])[0] ?? null;
}

/** The ship firing the weapon, for rules that compare attacker against target. */
function _combatAttackerShipActor(state) {
  const shipActorId = state.weaponContext?.shipActorId
    ?? state.combatTaskContext?.combatShip?.actorId
    ?? null;
  return shipActorId ? (game.actors?.get(shipActorId) ?? null) : null;
}

/**
 * Small Craft: +1 Difficulty to hit one, waived when the attacker is small craft
 * too.  Guarded exactly like _attackPatternDifficultyReduction below — without
 * it the bonus leaks onto Task Maker / extended / ground rolls, which resolve
 * their target through the game.user.targets fallback above.
 */
function _smallCraftDifficultyMod(state) {
  if (state.groundMode || !state.weaponContext) return 0;
  if (isDestructible(_selectedCombatTargetToken(state))) return 0;
  return smallCraftDifficultyPenalty(
    _combatAttackerShipActor(state),
    _selectedCombatTargetToken(state)?.actor,
  );
}

/**
 * Concealment (region-terrain.js): +2 to fire on a revealed hidden vessel, or
 * +potency on a target inside a Sensor Shroud that affects attacks. Applies to
 * ship and ground attacks alike, so — unlike Small Craft — no groundMode guard.
 * Opposed rolls carry it as the opposed pipeline's `concealmentPenalty`.
 */
function _concealmentTarget(state) {
  // A revealed *cloaked* ship cannot be Foundry-targeted, so it arrives as the
  // explicit pick from resolveStarshipActionTarget — read that before the
  // game.user.targets fallback, or the Reveal's +2 is silently lost.
  const explicitId = state.weaponContext?.primaryTargetTokenId;
  const explicit = explicitId ? canvas.tokens?.get(explicitId) : null;
  if (explicit) return explicit;
  // The reveal is per TOKEN, but _selectedCombatTargetToken finds the target by
  // ACTOR id — with several unlinked ships built from one actor that returns
  // the first token of that actor, not necessarily the revealed one. The
  // Foundry target is the exact token, so prefer it whenever it matches.
  const actorId = state.selectedTargetId ?? state.combatTaskContext?._selected?.targetId ?? null;
  const targeted = Array.from(game.user.targets ?? []).find(t => !actorId || t.actor?.id === actorId);
  return targeted ?? _selectedCombatTargetToken(state);
}

function _concealmentDifficultyMod(state) {
  if (!state.weaponContext) return 0;
  const target = _concealmentTarget(state);
  if (!target || isDestructible(target)) return 0;
  return concealmentAttackDifficulty(target.document ?? target).mod;
}

function _concealmentDifficultyLabel(state) {
  if (!state.weaponContext) return "";
  const target = _concealmentTarget(state);
  if (!target || isDestructible(target)) return "";
  const c = concealmentAttackDifficulty(target.document ?? target);
  return c.mod ? `+${c.mod} ${c.label}` : "";
}

function _attackPatternDifficultyReduction(state) {
  if (state.groundMode || !state.weaponContext) return 0;
  const CombatHUD = game.sta2eToolkit?.CombatHUD;
  return CombatHUD?.getAttackPatternDifficultyReduction?.(_selectedCombatTargetToken(state)) ?? 0;
}

/**
 * Build the right-side combat task panel HTML shown when the roller is opened
 * during starship combat and the character is assigned to a ship combatant.
 * Returns an empty string when state.combatTaskContext is not set.
 */
function _buildCombatTaskPanelHtml(state) {
  if (!state.combatTaskContext) return "";
  const { bridgeStations, taskParams, myStations, combatShip, shipWeapons, targetShips, preTargetId } = state.combatTaskContext;

  // Ships without Reserve Power (NPC/allied NPC vessels, by default) never
  // offer the actions that exist purely to manage it.
  const shipUsesReservePower = state.combatTaskContext.shipUsesReservePower ?? true;

  // Station display label(s) for header
  const myStationLabels = myStations.length > 0
    ? myStations.map(id => bridgeStations.find(s => s.id === id)?.label ?? id).join(" · ")
    : "No Station Assigned";

  // Collect rollable task keys per station, deduped across stations.
  // Two-pass approach ensures tasks shared across multiple stations (e.g. create-trait)
  // always appear in "Your Station" for whichever officer has that post.
  const myTaskItems = [];  // { key, label, action } for character's stations
  const otherTaskItems = [];  // same for other stations (Override)
  const seen = new Set();

  // Pass 1 — character's own stations → always "Your Station"
  for (const station of bridgeStations) {
    if (!myStations.includes(station.id)) continue;
    for (const action of (station.major ?? [])) {
      if (!action.key) continue;
      if (_COMBAT_PANEL_SKIP.has(action.key)) continue;
      if (action.isReserveOnly && !shipUsesReservePower) continue;
      if (action.isInfo) continue;
      if (!taskParams[action.key]) continue;
      if (seen.has(action.key)) continue;
      seen.add(action.key);
      myTaskItems.push({ key: action.key, label: action.label ?? action.key, stationId: station.id, action });
    }
  }

  // Always include Create Trait — it is a universal action available at every post
  if (taskParams["create-trait"] && !seen.has("create-trait")) {
    seen.add("create-trait");
    myTaskItems.push({ key: "create-trait", label: "Create Trait", stationId: myStations[0] ?? null, action: { key: "create-trait" } });
  }

  // Pass 2 — other stations → Override section (skip station-exclusive tasks)
  for (const station of bridgeStations) {
    if (myStations.includes(station.id)) continue;
    for (const action of (station.major ?? [])) {
      if (!action.key) continue;
      if (_COMBAT_PANEL_SKIP.has(action.key)) continue;
      if (_OVERRIDE_SKIP.has(action.key)) continue;  // defense modes + direct never in Override
      if (action.isReserveOnly && !shipUsesReservePower) continue;
      if (action.isInfo) continue;
      if (!taskParams[action.key]) continue;
      if (seen.has(action.key)) continue;
      seen.add(action.key);
      otherTaskItems.push({ key: action.key, label: action.label ?? action.key, stationId: station.id, action });
    }
  }

  // Build a single task button
  const taskBtn = ({ key, label, stationId: taskStationId = null }, diffMod = 0) => {
    const tp = taskParams[key];
    const attrLbl = tp.charAttr ? (ATTR_LABELS[tp.charAttr] ?? tp.charAttr) : null;
    const discLbl = tp.charDisc ? (DISC_LABELS[tp.charDisc] ?? tp.charDisc) : null;
    const diffDisplay = tp.difficulty !== undefined ? tp.difficulty + diffMod : null;
    const action = bridgeStations.flatMap(s => s.major).find(a => a.key === key);
    const needsTarget = action?.needsTarget ? "1" : "0";
    const isSelected = state.selectedTaskKey === key;
    return `
      <button type="button" class="sta2e-task-btn"
        data-task-key="${key}"
        data-attr="${tp.charAttr ?? ""}"
        data-disc="${tp.charDisc ?? ""}"
        data-diff="${tp.difficulty ?? 1}"
        data-diff-mod="${diffMod}"
        data-needs-target="${needsTarget}"
        data-station-id="${taskStationId ?? ""}"
        style="display:flex;align-items:center;justify-content:space-between;
          width:100%;padding:5px 7px;margin-bottom:3px;cursor:pointer;text-align:left;
          background:${isSelected ? `rgba(255,153,0,0.12)` : 'transparent'};
          border:1px solid ${isSelected ? LC.primary : LC.borderDim};border-radius:2px;
          font-family:${LC.font};color:${LC.text};transition:border-color 0.15s,background 0.15s;">
        <span style="font-size:10px;font-weight:700;">${label}</span>
        <span style="font-size:8px;color:${LC.textDim};text-align:right;line-height:1.3;">
          ${attrLbl ? `${attrLbl}` : ""}${attrLbl && discLbl ? "<br>" : ""}${discLbl ?? ""}
          ${diffDisplay !== null ? `<br><span style="color:${LC.tertiary};">Diff ${diffDisplay}</span>` : ""}
        </span>
      </button>`;
  };

  // Instant-apply button for no-roll tasks (Evasive Action, Defensive Fire, Reroute Power, etc.).
  // These bypass the dice roll — clicking closes the roller and applies the effect directly.
  const _instantBtnSubLabel = key =>
    key === "reroute-power" ? "Select System → Apply"
      : key === "direct" ? "Pick Station → Declare"
        : key === "modulate-shields" ? "Toggle Modulation"
          : "Instant Apply";
  const instantBtn = ({ key, label }) => `
    <button type="button" class="sta2e-defense-btn"
      data-condition-key="${key}"
      style="display:flex;align-items:center;justify-content:space-between;
        width:100%;padding:5px 7px;margin-bottom:3px;cursor:pointer;text-align:left;
        background:transparent;border:1px solid ${LC.borderDim};border-radius:2px;
        font-family:${LC.font};color:${LC.primary};
        transition:border-color 0.15s,background 0.15s;">
      <span style="font-size:10px;font-weight:700;">${label}</span>
      <span style="font-size:8px;color:${LC.textDim};">${_instantBtnSubLabel(key)}</span>
    </button>`;

  const myTasksHtml = myTaskItems.map(t =>
    _INSTANT_APPLY_TASKS.has(t.key) ? instantBtn(t) : taskBtn(t, 0)
  ).join("") || `<div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};padding:2px 0;">
          No specific tasks for this station.
        </div>`;

  const otherTasksHtml = otherTaskItems.map(t => taskBtn(t, 1)).join("");

  // Weapon buttons for Tactical (shown when character is at Tactical station)
  const hasTactical = myStations.includes("tactical");
  const weaponsList = shipWeapons ?? [];
  const _weaponBtn = (w, isOverride) => `
    <button type="button" class="sta2e-weapon-fire-btn" data-weapon-id="${w.id}"
      data-is-torpedo="${w.isTorpedo ? "1" : "0"}"
      data-is-override="${isOverride ? "1" : "0"}"
      style="display:flex;align-items:center;justify-content:space-between;
        width:100%;padding:5px 7px;margin-bottom:3px;cursor:pointer;text-align:left;
        background:transparent;border:1px solid ${LC.borderDim};
        border-radius:2px;font-family:${LC.font};color:${LC.text};
        transition:border-color 0.15s,background 0.15s;">
      <span style="display:flex;align-items:center;gap:5px;font-size:10px;font-weight:700;">
        ${w.img ? `<img src="${w.img}" style="width:20px;height:20px;object-fit:contain;flex-shrink:0;" />` : ""}
        ${w.name}
      </span>
      <span style="font-size:8px;color:${LC.textDim};">Dmg ${w.damage}</span>
    </button>`;
  const weaponBtnsHtml = hasTactical && weaponsList.length > 0
    ? `<div style="margin-top:6px;border-top:1px solid ${LC.borderDim};padding-top:6px;">
        <div style="font-size:8px;color:${LC.textDim};font-family:${LC.font};
          letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Fire Weapon</div>
        ${weaponsList.map(w => _weaponBtn(w, false)).join("")}
      </div>`
    : "";
  const overrideWeaponBtnsHtml = !hasTactical && weaponsList.length > 0
    ? `<div style="margin-top:4px;border-top:1px solid ${LC.borderDim};padding-top:6px;">
        <div style="font-size:8px;color:${LC.textDim};font-family:${LC.font};
          letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Fire Weapon</div>
        ${weaponsList.map(w => _weaponBtn(w, true)).join("")}
      </div>`
    : "";

  // Minor actions section — shown for Tactical, Helm, and Sensor station officers
  const minorStates = state.combatTaskContext.tacticalMinorStates ?? null;
  const helmStates = state.combatTaskContext.helmMinorStates ?? null;
  const sensorStates = state.combatTaskContext.sensorMinorStates ?? null;
  const minorActionsHtml = (minorStates || helmStates || sensorStates) ? (() => {
    const stateLabel = (on) =>
      `<span class="sta2e-minor-status"
        style="font-size:8px;font-weight:700;
          color:${on ? LC.green : LC.textDim};">${on ? "● ON" : "○ OFF"}</span>`;
    const infoLabel = () =>
      `<span style="font-size:9px;color:${LC.textDim};">→</span>`;
    const minorBtn = (key, label, statusHtml) => `
      <button type="button" class="sta2e-minor-btn" data-minor-key="${key}"
        style="display:flex;align-items:center;justify-content:space-between;
          width:100%;padding:5px 7px;margin-bottom:3px;cursor:pointer;text-align:left;
          background:transparent;border:1px solid ${LC.borderDim};border-radius:2px;
          font-family:${LC.font};color:${LC.text};
          transition:border-color 0.15s,background 0.15s;">
        <span style="font-size:10px;font-weight:700;">${label}</span>
        ${statusHtml}
      </button>`;
    const stationSubLabel = (label) =>
      `<div style="font-size:8px;color:${LC.textDim};letter-spacing:0.06em;
        text-transform:uppercase;margin:4px 0 3px;opacity:0.7;">— ${label}</div>`;
    return `
      <div style="border-top:1px solid ${LC.borderDim};padding:6px 8px 5px;">
        <div style="font-size:8px;color:${LC.textDim};letter-spacing:0.08em;
          text-transform:uppercase;margin-bottom:4px;">Minor Actions</div>
        ${minorStates ? `
          ${(minorStates && (helmStates || sensorStates)) ? stationSubLabel("Tactical") : ""}
          ${minorBtn("calibrate-weapons", "Calibrate Weapons",
      stateLabel(minorStates.calibrateWeapons))}
          ${minorBtn("targeting-solution", "Targeting Solution",
        stateLabel(minorStates.targetingSolution))}
          ${minorStates.targetingSolution ? `
          <div id="sta2e-ts-benefit-row" style="display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-top:-1px;margin-bottom:3px;">
            <button type="button" class="sta2e-minor-btn" data-minor-key="ts-reroll"
              style="padding:3px 5px;background:rgba(255,153,0,0.04);
                border:1px solid ${LC.borderDim};border-radius:2px;
                color:${LC.secondary};font-size:8px;font-weight:700;
                font-family:${LC.font};letter-spacing:0.05em;
                text-transform:uppercase;cursor:pointer;">
              ↺ Reroll d20
            </button>
            <button type="button" class="sta2e-minor-btn" data-minor-key="ts-pick-system"
              style="padding:3px 5px;background:rgba(255,153,0,0.04);
                border:1px solid ${LC.borderDim};border-radius:2px;
                color:${LC.secondary};font-size:8px;font-weight:700;
                font-family:${LC.font};letter-spacing:0.05em;
                text-transform:uppercase;cursor:pointer;">
              Target System
            </button>
          </div>
          <div id="sta2e-ts-sys-picker" style="display:none;grid-template-columns:1fr 1fr 1fr;gap:3px;margin-top:2px;margin-bottom:3px;">
            ${["communications", "computers", "engines", "sensors", "structure", "weapons"].map(s =>
          `<button type="button" class="sta2e-minor-btn" data-minor-key="ts-system-${s}"
                style="padding:3px 5px;background:rgba(255,153,0,0.04);
                  border:1px solid ${LC.borderDim};border-radius:2px;
                  color:${LC.secondary};font-size:8px;font-weight:700;
                  font-family:${LC.font};letter-spacing:0.05em;
                  text-transform:uppercase;cursor:pointer;">
                ${_systemLabel(s)}
              </button>`
        ).join("")}
            <button type="button" class="sta2e-minor-btn" data-minor-key="ts-system-random"
              style="padding:3px 5px;background:rgba(255,153,0,0.04);
                border:1px solid ${LC.borderDim};border-radius:2px;
                color:${LC.secondary};font-size:8px;font-weight:700;
                font-family:${LC.font};letter-spacing:0.05em;
                text-transform:uppercase;cursor:pointer;grid-column:1/-1;">
              Roll Randomly
            </button>
          </div>` : ""}
          ${minorBtn("prepare", "Prepare",
          `<span style="font-size:8px;color:${LC.textDim};">
                ${minorStates.weaponsArmed ? "Armed" : "Unarmed"} ·
                ${minorStates.shieldsLowered ? "Shields ↓" : "Shields ↑"}
              </span>`)}
          ${state.combatTaskContext.shipHasCloakingDevice ? (() => {
          const _isCloaked = state.combatTaskContext.cloakingDeviceActive ?? false;
          const _tp = state.combatTaskContext.taskParams?.["cloak-toggle"];
          if (_isCloaked) {
            // ── Cloaked: instant deactivation (minor action) ──────────────
            return `<button type="button" class="sta2e-minor-btn" data-minor-key="cloak-deactivate"
                style="display:flex;align-items:center;justify-content:space-between;
                  width:100%;padding:5px 7px;margin-bottom:3px;cursor:pointer;text-align:left;
                  background:rgba(100,0,200,0.10);
                  border:1px solid #aa44ff;border-radius:2px;
                  font-family:${LC.font};color:#cc88ff;
                  transition:border-color 0.15s,background 0.15s;">
                <span style="font-size:10px;font-weight:700;">Cloaking Device</span>
                <span class="sta2e-cloak-status" style="font-size:8px;font-weight:700;color:#aa44ff;">
                  ACTIVE · Minor
                </span>
              </button>`;
          } else {
            // ── Uncloaked: activation task — routes through the sheet roller ──
            return `<button type="button" class="sta2e-task-btn"
                data-task-key="cloak-toggle"
                data-attr="${_tp?.charAttr ?? "control"}"
                data-disc="${_tp?.charDisc ?? "engineering"}"
                data-diff="${_tp?.difficulty ?? 2}"
                data-diff-mod="0"
                data-needs-target="0"
                style="display:flex;align-items:center;justify-content:space-between;
                  width:100%;padding:5px 7px;margin-bottom:3px;cursor:pointer;text-align:left;
                  background:rgba(100,0,200,0.06);
                  border:1px solid rgba(170,68,255,0.4);border-radius:2px;
                  font-family:${LC.font};color:#cc88ff;
                  transition:border-color 0.15s,background 0.15s;">
                <span style="font-size:10px;font-weight:700;">Cloaking Device</span>
                <span style="font-size:8px;color:${LC.textDim};text-align:right;line-height:1.3;">
                  Control<br>Engineering<br>
                  <span style="color:#aa44ff;">Diff 2 · Major</span>
                </span>
              </button>`;
          }
        })() : ""}
        ` : ""}
        ${helmStates !== null ? `
          ${(minorStates || sensorStates) ? stationSubLabel("Helm") : ""}
          ${minorBtn("impulse", "Impulse", infoLabel())}
          ${minorBtn("thrusters", "Thrusters", infoLabel())}
        ` : ""}
        ${sensorStates !== null ? `
          ${(minorStates || helmStates) ? stationSubLabel("Sensors") : ""}
          ${minorBtn("calibrate-sensors", "Calibrate Sensors",
          stateLabel(sensorStates.calibrateSensors))}
          ${sensorStates.calibrateSensors ? `
          <div id="sta2e-cs-benefit-row" style="display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-top:-1px;margin-bottom:3px;">
            <button type="button" class="sta2e-minor-btn" data-minor-key="cs-reroll"
              style="padding:3px 5px;background:rgba(255,153,0,0.04);
                border:1px solid ${LC.borderDim};border-radius:2px;
                color:${LC.secondary};font-size:8px;font-weight:700;
                font-family:${LC.font};letter-spacing:0.05em;
                text-transform:uppercase;cursor:pointer;">
              ↺ Reroll d20
            </button>
            <button type="button" class="sta2e-minor-btn" data-minor-key="cs-ignore-trait"
              style="padding:3px 5px;background:rgba(255,153,0,0.04);
                border:1px solid ${LC.borderDim};border-radius:2px;
                color:${LC.secondary};font-size:8px;font-weight:700;
                font-family:${LC.font};letter-spacing:0.05em;
                text-transform:uppercase;cursor:pointer;">
              ⊘ Ignore Trait
            </button>
          </div>` : ""}
          ${minorBtn("launch-probe", "Launch Probe", infoLabel())}
        ` : ""}
      </div>`;
  })() : "";

  // Target ship dropdown (always visible when targets are available)
  const preSelected = preTargetId ?? "";
  const targetDropdownHtml = (targetShips ?? []).length > 0
    ? `<div id="sta2e-ctp-target" style="margin-top:8px;padding:0 8px 8px;">
        <div style="font-size:8px;color:${LC.textDim};font-family:${LC.font};
          letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Target Ship</div>
        <select id="sta2e-ctp-target-select"
          style="width:100%;padding:4px 6px;background:${LC.bg};
            border:1px solid ${LC.border};border-radius:2px;
            color:${LC.text};font-size:10px;font-family:${LC.font};">
          <option value="">— Select target —</option>
          ${(targetShips).map(t => `
            <option value="${t.actorId}" data-token-id="${t.tokenId ?? ""}" ${t.actorId === preSelected ? "selected" : ""}>
              ${t.label}
            </option>`).join("")}
        </select>
      </div>`
    : "";

  return `
    <div id="sta2e-combat-task-panel"
      style="width:240px;background:${LC.bg};border:1px solid ${LC.border};
        border-radius:3px;font-family:${LC.font};flex-shrink:0;align-self:flex-start;">
      <div style="background:${LC.primary};color:${LC.bg};font-size:9px;font-weight:700;
        letter-spacing:0.14em;text-transform:uppercase;padding:3px 8px;">Combat Task</div>
      <div style="padding:4px 8px 5px;border-bottom:1px solid ${LC.borderDim};">
        <div style="font-size:9px;font-weight:700;color:${LC.text};font-family:${LC.font};">
          ${combatShip.label}
        </div>
        <div style="font-size:8px;color:${LC.textDim};">${myStationLabels}</div>
      </div>
      ${minorActionsHtml}
      <div style="padding:6px 8px;${minorActionsHtml ? `border-top:1px solid ${LC.borderDim};` : ""}">
        <div style="font-size:8px;color:${LC.textDim};letter-spacing:0.08em;
          text-transform:uppercase;margin-bottom:4px;">Major Actions</div>
        ${myTasksHtml}
        ${weaponBtnsHtml}
      </div>
      ${(otherTasksHtml || overrideWeaponBtnsHtml) ? `
      <div style="border-top:1px solid ${LC.borderDim};">
        <details>
          <summary style="padding:5px 8px;cursor:pointer;font-size:9px;font-weight:700;
            color:${LC.textDim};font-family:${LC.font};letter-spacing:0.06em;
            text-transform:uppercase;list-style:none;user-select:none;">
            ▶ Override (+1 Difficulty)
          </summary>
          <div style="padding:0 8px 8px;">${otherTasksHtml}${overrideWeaponBtnsHtml}</div>
        </details>
      </div>` : ""}
      ${targetDropdownHtml}
    </div>`;
}

function _usesPlayerPayment(state, actor = null) {
  if (_isAlliedNpcActor(actor) || state?.isAlliedNpc) return true;
  const sheetClass = actor?.sheet?.constructor?.name ?? "";
  const npcType = `${actor?.system?.npcType ?? ""}`.trim().toLowerCase();
  const isNpcType = npcType === "minor" || npcType === "notable" || npcType === "major";
  const isNpcSheet = /npc/i.test(sheetClass);
  const isPlayerCharacterSheet = sheetClass === "STACharacterSheet2e"
    || sheetClass === "STASupportingSheet2e"
    || sheetClass === "STACharacterSheet";

  if (isNpcSheet || npcType === "notable" || npcType === "major") return false;
  if (npcType === "minor" && !isPlayerCharacterSheet) return false;

  if (state?.usesPlayerPayment === true) return true;
  if (state?.usesPlayerPayment === false) return false;

  if (state?.playerMode) return true;
  if (state?.groundMode) return !state.groundIsNpc;

  return !!(state?.sheetMode && isPlayerCharacterSheet && !isNpcType);
}

function _isAlliedNpcActor(actor) {
  if (!actor) return false;
  if (actor.getFlag?.(MODULE, "isAlliedNpc")) return true;
  if (actor.isToken) {
    const baseActor = game.actors?.get?.(actor.id ?? actor._id);
    if (baseActor?.getFlag?.(MODULE, "isAlliedNpc")) return true;
  }
  return false;
}

function _alliedMomentumPool(actor, state = {}) {
  const source = state.alliedMomentumSource
    ?? actor?.getFlag?.(MODULE, "alliedMomentumSource")
    ?? "allied";
  return source === "player" ? "momentum" : "alliedNpcMomentum";
}

function _rollResourceProfile(state = {}, actor = null) {
  const allied = _isAlliedNpcActor(actor) || !!state.isAlliedNpc;
  const momentumPool = allied ? _alliedMomentumPool(actor, state) : "momentum";
  const usesPlayerPayment = _usesPlayerPayment(state, actor);
  return {
    allied,
    momentumPool,
    usesPlayerPayment,
    generatedPool: usesPlayerPayment ? momentumPool : "threat",
    momentumLabel: allied ? "Allied Momentum" : "Momentum",
  };
}

function buildDialogContent(state, actorSystems = {}, actorDepts = {}, actor = null) {
  const {
    crewNumDice, crewQuality,
    shipNumDice, shipSystemKey, shipDeptKey,
    difficulty, complicationRange,
    hasTargetingSolution, crewAssist,
    phase, crewDice, crewAssistDice, shipDice,
    officer, officerAttrKey, officerDiscKey,
    pendingAssistName,
    hasActorAtStation,
    hasActorAtHelm, helmActorName,
    assistOfficers,
    playerMode,
    sheetMode,
    isAssistRoll,
    availableShips: _availableShips,
    selectedShipIdx,
  } = state;
  const availableShips = _availableShips ?? [];
  // True when a player ship opens the roller directly from its sheet as an assist roll
  // Ground NPCs are excluded — they use character attr/disc, not ship system/dept
  const isShipAssistMode = isAssistRoll && !playerMode && !state.groundMode;
  const isMethodicalPlanningAssist = !!state.methodicalPlanningAssist;
  const apAssistDice = state.apAssistDice ?? [];

  // Officer mode: use real stats. Generic mode: use crew quality preset.
  const isOfficerMode = !!officer;
  const quality = crewQualityForKey(crewQuality);
  const crewAttr = isOfficerMode
    ? (officer.attributes[officerAttrKey] ?? 9)
    : quality.attr;
  const crewDept = isOfficerMode
    ? (officer.disciplines[officerDiscKey] ?? 2)
    : quality.dept;
  const shipSysVal = actorSystems[shipSystemKey]?.value ?? state.shipSystems;
  const shipDptVal = actorDepts[shipDeptKey]?.value ?? state.shipDept;

  // Under an era skin the header is bare: the era stylesheet draws it
  // (roller-skin.js, styles/roller-<era>.css).
  const eraSkin = isSkinnedRoller();
  const sectionHeader = (label) => eraSkin ? `<div class="tbr-head">${label}</div>` : `
    <div style="
      background:${LC.primary};color:${LC.bg};
      font-size:9px;font-weight:700;letter-spacing:0.15em;
      text-transform:uppercase;padding:3px 10px;
      font-family:${LC.font};
    ">${label}</div>`;

  // Slider row with live value display
  const sliderRow = (id, label, val, min, max) => `
    <div style="display:flex;align-items:center;gap:8px;">
      <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
        text-transform:uppercase;letter-spacing:0.08em;min-width:100px;">${label}</span>
      <input id="${id}" type="range" min="${min}" max="${max}" value="${val}"
        style="flex:1;accent-color:${LC.primary};" />
      <span id="${id}-val" style="font-size:12px;font-weight:700;
        color:${LC.tertiary};font-family:${LC.font};min-width:16px;text-align:right;">
        ${val}
      </span>
    </div>`;

  // Select dropdown
  const selectRow = (id, label, options, selected) => `
    <div style="display:flex;align-items:center;gap:8px;">
      <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
        text-transform:uppercase;letter-spacing:0.08em;min-width:100px;">${label}</span>
      <select id="${id}" style="flex:1;padding:2px 4px;background:${LC.panel};
        border:1px solid ${LC.border};border-radius:2px;
        color:${LC.text};font-size:11px;font-family:${LC.font};">
        ${options.map(o => `<option value="${o.value}" ${o.value === selected ? "selected" : ""}>${o.label}</option>`).join("")}
      </select>
    </div>`;

  // ── Setup phase ────────────────────────────────────────────────────────────
  if (phase === "setup") {

    // ── Crew section: officer mode or generic quality ────────────────────────
    // Officer mode: named character with Attribute + Discipline selects
    // Generic mode: crew quality radio buttons (Basic / Proficient / etc.)

    const ATTR_KEYS = Object.keys(ATTR_LABELS);
    const DISC_KEYS = Object.keys(DISC_LABELS);

    const crewSectionHeader = isOfficerMode
      ? officer.name
      : playerMode ? "No Officer Assigned" : "NPC Crew Quality";

    const crewSectionContent = isOfficerMode ? (sheetMode ? `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
        <div>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
            letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Attribute</div>
          <div id="officer-attr-display" style="padding:3px 6px;background:${LC.panel};border:1px solid ${LC.border};
            border-radius:2px;color:${LC.tertiary};font-size:12px;font-weight:700;
            font-family:${LC.font};">${ATTR_LABELS[officerAttrKey] ?? officerAttrKey} (${crewAttr})</div>
          <input type="hidden" id="officer-attr" value="${officerAttrKey}">
        </div>
        <div>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
            letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Discipline</div>
          <div id="officer-disc-display" style="padding:3px 6px;background:${LC.panel};border:1px solid ${LC.border};
            border-radius:2px;color:${LC.tertiary};font-size:12px;font-weight:700;
            font-family:${LC.font};">${DISC_LABELS[officerDiscKey] ?? officerDiscKey} (${crewDept})</div>
          <input type="hidden" id="officer-disc" value="${officerDiscKey}">
        </div>
      </div>
      <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};margin-bottom:6px;">
        Target: <span id="crew-target-display"
          style="color:${LC.tertiary};font-weight:700;">${crewAttr + crewDept}</span>
        &nbsp;·&nbsp;
        Focus: <span id="crew-focus-display"
          style="color:${LC.primary};">1–${Math.max(1, crewDept)}</span>
      </div>` : `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
        <div>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
            letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Attribute</div>
          <select id="officer-attr"
            style="width:100%;padding:3px 6px;background:${LC.panel};
              border:1px solid ${LC.border};border-radius:2px;
              color:${LC.tertiary};font-size:12px;font-weight:700;font-family:${LC.font};">
            ${ATTR_KEYS.filter(k => officer.attributes[k] !== null).map(k => `
              <option value="${k}" ${k === officerAttrKey ? "selected" : ""}>
                ${ATTR_LABELS[k]} (${officer.attributes[k]})
              </option>`).join("")}
          </select>
        </div>
        <div>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
            letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Discipline</div>
          <select id="officer-disc"
            style="width:100%;padding:3px 6px;background:${LC.panel};
              border:1px solid ${LC.border};border-radius:2px;
              color:${LC.tertiary};font-size:12px;font-weight:700;font-family:${LC.font};">
            ${DISC_KEYS.filter(k => officer.disciplines[k] !== null).map(k => `
              <option value="${k}" ${k === officerDiscKey ? "selected" : ""}>
                ${DISC_LABELS[k]} (${officer.disciplines[k]})
              </option>`).join("")}
          </select>
        </div>
      </div>
      <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};margin-bottom:6px;">
        Target: <span id="crew-target-display"
          style="color:${LC.tertiary};font-weight:700;">${crewAttr + crewDept}</span>
        &nbsp;·&nbsp;
        Focus: <span id="crew-focus-display"
          style="color:${LC.primary};">1–${Math.max(1, crewDept)}</span>
      </div>`) : `
      ${playerMode ? `
      <div style="padding:5px 8px;margin-bottom:6px;
        background:rgba(255,153,0,0.06);border:1px solid ${LC.borderDim};border-radius:2px;">
        <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
          text-transform:uppercase;letter-spacing:0.08em;margin-bottom:3px;">
          No PC Assigned
        </div>
        <div style="font-size:10px;color:${LC.textDim};font-family:${LC.font};line-height:1.5;">
          Assign a crew member to this station in the Crew Manifest, or set dice count manually
          to match the character's Attribute + Discipline total.
        </div>
      </div>` : (() => {
      const q = crewQualityForKey(crewQuality);
      return `
        <div style="padding:5px 8px;margin-bottom:6px;
          background:rgba(255,153,0,0.06);border:1px solid ${LC.borderDim};border-radius:2px;">
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
            text-transform:uppercase;letter-spacing:0.08em;margin-bottom:3px;">
            Crew Quality
          </div>
          <div style="display:flex;align-items:baseline;gap:8px;">
            <span style="font-size:12px;font-weight:700;color:${LC.primary};
              font-family:${LC.font};">${q.label}</span>
            <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};">
              Attr ${q.attr} · Dept ${q.dept} · Target ${q.attr + q.dept}
            </span>
          </div>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};margin-top:1px;">
            Set quality in the Combat HUD
          </div>
        </div>`;
    })()}
      ${playerMode ? "" : `<div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
        margin-bottom:6px;">
        Attribute: <span id="crew-attr-display"
          style="color:${LC.tertiary};">${crewAttr}</span>
        &nbsp;·&nbsp;
        Discipline: <span id="crew-dept-display"
          style="color:${LC.tertiary};">${crewDept}</span>
        &nbsp;·&nbsp;
        Target: <span id="crew-target-display"
          style="color:${LC.tertiary};font-weight:700;">${crewAttr + crewDept}</span>
        &nbsp;·&nbsp;
        Focus: <span id="crew-focus-display"
          style="color:${LC.primary};">1–${Math.max(1, crewDept)}</span>
      </div>`}`;

    // Ship system options from actor
    const sysOptions = Object.entries(actorSystems).map(([k, s]) => ({
      value: k,
      label: `${_systemLabel(k)} (${s.value})`,
    }));
    const deptOptions = Object.entries(actorDepts).map(([k, d]) => ({
      value: k,
      label: `${_deptLabel(k)} (${d.value})`,
    }));

    // A complication trait forces the slider to base+delta. An increasing trait
    // locks the floor (can still rise to 5); a reducing trait subtracts from the
    // current range and locks the ceiling (can still drop to 1).
    const compDelta = Number(state.traitComplicationDelta ?? 0) || 0;
    const compBase = Math.max(1, Math.min(5, Number(state.baseComplicationRange ?? complicationRange) || 1));
    const compForced = Math.max(1, Math.min(5, compBase + compDelta));
    const compMin = compDelta > 0 ? compForced : 1;
    const compMax = 5;
    const effComplicationRange = Math.max(compMin, Math.min(compMax, Number(complicationRange) || 1));
    const compThreshold = 21 - effComplicationRange;
    const compDesc = effComplicationRange === 1
      ? "Complications on: 20"
      : `Complications on: ${compThreshold}–20`;

    const _rollerHtml = `
      <div id="sta2e-npc-roller" style="background:${LC.bg};color:${LC.text};width:380px;max-height:calc(100vh - 250px);overflow-y:auto;">

        ${state.weaponContext ? `
        <div style="
          background:rgba(255,153,0,0.08);
          border-bottom:2px solid ${LC.primary};
          padding:6px 10px;
          display:flex;align-items:center;gap:8px;">
          <span style="font-size:11px;font-weight:700;color:${LC.primary};
            font-family:${LC.font};letter-spacing:0.06em;text-transform:uppercase;">
            ${state.weaponContext.name}
          </span>
          <span style="font-size:9px;color:${LC.textDim};font-family:${LC.font};">
            ${state.weaponContext.severity != null
    ? `SEV ${state.weaponContext.severity}`
    : `DMG ${state.weaponContext.damage}`}
            ${state.weaponContext.isTorpedo ? " · TORPEDO" : ""}
            ${state.hasRapidFireTorpedo && state.weaponContext.isTorpedo
          ? ` <span style="color:${LC.green};">· Rapid-Fire +1</span>` : ""}
          </span>
        </div>` : ""}

        <!-- NPC Crew Pool / Named Officer -->
        ${isShipAssistMode ? sectionHeader("Ship Assist Roll") : sectionHeader(crewSectionHeader)}
        <div style="padding:8px 10px;">
          ${isShipAssistMode ? `
          <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:4px;">
            <div style="font-size:12px;font-weight:700;color:${LC.text};font-family:${LC.font};">
              ${_systemLabel(shipSystemKey)} + ${_deptLabel(shipDeptKey)}
              <span style="color:${LC.textDim};font-weight:400;font-size:10px;"> &mdash; Target: </span>
              <span style="color:${LC.tertiary};">${shipSysVal + shipDptVal}</span>
            </div>
            ${state.hasAdvancedSensors ? `<div id="adv-sensor-note" style="font-size:9px;color:${LC.green};font-family:${LC.font};padding:2px 0;">&#9733; Advanced Sensor Suites &#8212; 2 dice when rolling Sensors</div>` : ''}
          </div>` : crewSectionContent}
          ${!isShipAssistMode && isOfficerMode ? `
          <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:6px;
            padding:5px 7px;background:rgba(255,153,0,0.04);
            border:1px solid ${LC.borderDim};border-radius:2px;">
            <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
              letter-spacing:0.08em;text-transform:uppercase;margin-bottom:2px;">
              Officer Advantages
            </div>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-focus" type="checkbox"
                ${state.hasFocus ? "checked" : ""}
                style="accent-color:${LC.primary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                Has Focus — crit on 1–${Math.max(1, crewDept)}
              </span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-dedicated-forces" type="checkbox"
                ${state.hasDedicatedFocus ? "checked" : ""}
                style="accent-color:${LC.primary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.groundMode ? "Dedicated Focus" : "Dedicated Focus"} — crit on 1–${Math.min(20, Math.max(1, crewDept * 2))}
              </span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-determination" type="checkbox"
                ${state.hasDetermination ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                Spend Determination — force one die to roll 1
              </span>
            </label>
            ${state.hasPersistentTalent && !state.isAssistRoll ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-persistent" type="checkbox"
                ${state.persistentSelected ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                Persistent - +1 automatic success, +1 automatic complication
              </span>
            </label>` : ""}
            ${state.hasShowOff && !state.isAssistRoll ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-show-off" type="checkbox"
                ${state.showOffSelected ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.showOffSource ?? "Show-Off"} - +1 Difficulty, +2 bonus Momentum on success
              </span>
            </label>` : ""}
            ${state.hasTestingTheory && !state.isAssistRoll ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-testing-theory" type="checkbox"
                ${state.testingTheorySelected ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.testingTheorySource ?? "Testing a Theory"} - free extra d20, reroll one d20${state.hasTheoryIntoPractice ? `, +2 bonus Momentum on success (${state.theoryIntoPracticeSource ?? "Theory into Practice"})` : ""}
              </span>
            </label>` : ""}
            ${state.hasFlightController && !state.isAssistRoll && !state.groundMode && (officerDiscKey === "engineering" || state.flightControllerActive || state._flightControllerBaseDisc === "engineering") ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-flight-controller" type="checkbox"
                ${state.flightControllerActive ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.flightControllerSource ?? "Flight Controller"} - use Conn for Engineering flight/propulsion task
              </span>
            </label>` : ""}
            ${/* The +1 Momentum mark. Rendered for every Conn-capable roll and shown/hidden
                  live by the #officer-disc change listener, so switching discipline or picking
                  a task in the combat panel reveals it without a full re-render. Pre-ticked
                  when the pilot-task heuristic recognises the task, ticked by hand otherwise. */""}
            ${state.hasFlightController && !state.isAssistRoll && !state.groundMode ? `
            <label id="flight-controller-bonus-row"
              style="display:${officerDiscKey === "conn" ? "flex" : "none"};align-items:center;gap:6px;cursor:pointer;">
              <input id="flight-controller-bonus" type="checkbox"
                ${(state.flightControllerBonusSelected ?? isFlightControllerPilotTask(state)) ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.flightControllerSource ?? "Flight Controller"} - piloting a starship: +1 bonus Momentum on success
              </span>
            </label>` : ""}
            ${state.hasNavigator && !state.isAssistRoll && !state.groundMode && (officerDiscKey === "science" || state.navigatorActive || state._navigatorBaseDisc === "science") ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-navigator" type="checkbox"
                ${state.navigatorActive ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.navigatorSource ?? "Navigator"} - use Conn for an astrophysics / stellar navigation task
              </span>
            </label>` : ""}
            ${/* Deliberately NOT gated on isAssistRoll — the ability reads "attempt or Assist". */""}
            ${state.hasNavigator && !state.groundMode ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="navigator-terrain" type="checkbox"
                ${state.navigatorTerrainSelected ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.navigatorSource ?? "Navigator"} - difficult/dangerous terrain: spend 1 Momentum to ignore a complication
              </span>
            </label>` : ""}
            ${state.extendedTaskContext && state.hasMeticulous && !state.isAssistRoll ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-meticulous" type="checkbox"
                ${state.meticulousSelected ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.meticulousSource ?? "Meticulous"} - one die is a 1, +1 interval
              </span>
            </label>` : ""}
            ${state.extendedTaskContext && state.hasPercussiveMaintenance && !state.isAssistRoll && officerAttrKey === "control" && officerDiscKey === "engineering" ? `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="has-percussive-maintenance" type="checkbox"
                ${state.percussiveMaintenanceSelected ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.06em;">
                ${state.percussiveMaintenanceSource ?? "Percussive Maintenance"} - +1 Threat, use Daring, reduce interval on success
              </span>
            </label>` : ""}
            ${isOfficerMode ? `
            ${state.hasTalentReroll ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.talentRerollSource ?? "Bold / Cautious"} — reroll available post-roll
            </div>` : ""}
            ${state.hasAdvisorReroll ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.advisorRerollSource ?? "Advisor"} — reroll available post-roll
            </div>` : ""}
            ${state.hasSystemReroll ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.systemRerollSource ?? "System Talent"} — reroll available post-roll
            </div>` : ""}
            ${state.hasShipTalentReroll ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.shipTalentRerollSource} — reroll available post-roll
            </div>` : ""}
            ${state.hasChiefEngineer ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.chiefEngineerSource ?? "Chief Engineer"} - spend 1 Momentum to reroll on eligible Engineering tasks
            </div>` : ""}
            ${state.hasChiefMedicalOfficer ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.chiefMedicalOfficerSource ?? "Chief Medical Officer"} - Medicine tasks with assistance gain +1 bonus Momentum
            </div>` : ""}
            ${state.hasNavigator ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.navigatorSource ?? "Navigator"} - Conn for astrophysics / stellar navigation; 1 Momentum ignores a terrain complication
            </div>` : ""}
            ${state.hasChiefOfSecurity ? `
            <div style="font-size:9px;color:${LC.tertiary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ ${state.chiefOfSecuritySource ?? "Chief of Security"} - successful personal attacks can hinder the target's next attack
            </div>` : ""}
            ${state.hasProcedural ? `
            <div style="font-size:9px;color:${LC.primary};font-family:${LC.font};
              padding:1px 0;letter-spacing:0.05em;">
              ✦ Procedural Compliance — will auto-apply (–1 die · +1 auto-success)
            </div>` : ""}
            ${state.hasPiercingSalvo ? `
            <div style="font-size:9px;color:${LC.secondary};font-family:${LC.font};
              padding:3px 0 1px;letter-spacing:0.05em;">
              Piercing Salvo — on a hit, spend 2 Momentum for Piercing quality
            </div>` : ""}
            ${state.hasMultiTasking ? `
            <div id="multi-tasking-section" style="display:none;margin-top:4px;">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input id="multi-tasking-conn" type="checkbox"
                  style="accent-color:${LC.secondary};" />
                <span style="font-size:10px;color:${LC.secondary};text-transform:uppercase;
                  letter-spacing:0.08em;font-family:${LC.font};">
                  Multi-Tasking — Use Conn
                </span>
              </label>
              <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                padding-left:18px;line-height:1.4;">
                Override using Conn discipline + Conn department
              </div>
            </div>` : ""}` : ""}
          </div>` : ""}
          <div id="sta2e-crew-dice-pool-section" style="${state.isAssistRoll ? "display:none;" : ""}">
          ${(() => {
        const useInteractive = game.settings.get("sta2e-toolkit", "interactiveDicePayment");
        if (isShipAssistMode) {
          return sliderRow("crew-num-dice", "Dice Pool", state.advancedSensorsActive ? 2 : 1, 1, state.hasAdvancedSensors ? 2 : 1);
        } else if (state.isAssistRoll) {
          return "";
        } else if (!useInteractive) {
          // A squad may buy one die at most: base 2 + 1.
          return sliderRow("crew-num-dice", "Dice Pool", crewNumDice, 1, _squadBuys(state) ? 3 : 5);
        } else {
          // Interactive Dice Payment UI
          const _lim = _purchaseLimitsFor(state);
          const maxExtra = _lim.maxExtra;
          const slotsCount = _lim.slots;
          const totalCost = slotsCount;

          // Determine which payment sources to show:
          //   Player:                     Momentum + Threat
          //   Ground notable/major NPC:   Pool Threat + Personal Threat
          //   Ship NPC / Ground minor NPC: Pool Threat only
          const _showBothThreats = state.groundIsNpc &&
            (state.groundNpcType === "notable" || state.groundNpcType === "major");
          const resourceProfile = _rollResourceProfile(state, actor);
          const usesPlayerPayment = resourceProfile.usesPlayerPayment;
          const sourcesHtml = usesPlayerPayment
            ? `<div style="display:flex; justify-content:center; gap:15px; margin-bottom:8px;">
                     <div style="text-align:center;">
                       <img src="modules/sta2e-toolkit/assets/momentum.svg" class="sta2e-roller-coin-source" data-type="momentum" draggable="true"
                            style="width:36px; height:36px; cursor:grab; filter:drop-shadow(0 0 4px ${LC.primary});" title="Drag Momentum" />
                     </div>
                     <div style="text-align:center;">
                       <img src="modules/sta2e-toolkit/assets/threat.svg" class="sta2e-roller-coin-source" data-type="threat" draggable="true"
                            style="width:36px; height:36px; cursor:grab; filter:drop-shadow(0 0 4px ${LC.red});" title="Drag Threat" />
                     </div>
                   </div>`
            : (_showBothThreats
              ? `<div style="display:flex; flex-direction:column; align-items:center; margin-bottom:8px;">
                     <div style="display:flex; justify-content:center; gap:15px;">
                       <div style="text-align:center;">
                         <img src="modules/sta2e-toolkit/assets/threat.svg" class="sta2e-roller-coin-source" data-type="poolThreat" draggable="true"
                              style="width:36px; height:36px; cursor:grab; filter:drop-shadow(0 0 4px ${LC.red});" title="Drag Pool Threat" />
                         <div style="font-size:8px; color:${LC.textDim};">Pool</div>
                       </div>
                       <div style="text-align:center;">
                         <img src="modules/sta2e-toolkit/assets/threat.svg" class="sta2e-roller-coin-source" data-type="personalThreat" draggable="true"
                              style="width:36px; height:36px; cursor:grab; filter:drop-shadow(0 0 4px ${LC.orange});" title="Drag Personal Threat" />
                         <div style="font-size:8px; color:${LC.textDim};">Personal</div>
                       </div>
                     </div>
                   </div>`
              : `<div style="display:flex; justify-content:center; margin-bottom:8px;">
                     <div style="text-align:center;">
                       <img src="modules/sta2e-toolkit/assets/threat.svg" class="sta2e-roller-coin-source" data-type="poolThreat" draggable="true"
                            style="width:36px; height:36px; cursor:grab; filter:drop-shadow(0 0 4px ${LC.red});" title="Drag Pool Threat" />
                     </div>
                   </div>`);

          return `
                <div style="padding:6px 0; border-top:1px solid ${LC.borderDim}; border-bottom:1px solid ${LC.borderDim}; margin:5px 0;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <span style="font-size:10px; color:${LC.textDim}; font-family:${LC.font}; text-transform:uppercase; letter-spacing:0.08em;">Dice Pool: <strong style="color:${LC.tertiary};">${crewNumDice}</strong></span>
                    <div style="display:flex; align-items:center; gap:6px;">
                      <span style="font-size:8px; color:${LC.textDim}; font-family:${LC.font}; text-transform:uppercase; letter-spacing:0.06em; white-space:nowrap;">+<span id="sta2e-easy-fill-val" style="color:${LC.tertiary};">${state.easyFillValue ?? 0}</span>D</span>
                      <input type="range" id="sta2e-easy-fill" min="0" max="${maxExtra}" value="${Math.min(state.easyFillValue ?? 0, maxExtra)}"
                        style="width:55px; vertical-align:middle; accent-color:${LC.secondary}; cursor:pointer;" title="Quick Fill: auto-fill slots with momentum/threat" />
                    </div>
                    <div style="display:flex; gap:8px;">
                      <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                        <input type="checkbox" id="sta2e-free-extra-die" ${state.hasFreeExtraDie ? 'checked' : ''} style="accent-color:${LC.secondary};" />
                        <span style="font-size:8px;color:${LC.textDim};text-transform:uppercase;">Free Die</span>
                      </label>
                      <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                        <input type="checkbox" id="sta2e-auto-success-trade" ${state.hasAutoSuccessTrade ? 'checked' : ''} style="accent-color:${LC.secondary};" />
                        <span style="font-size:8px;color:${LC.textDim};text-transform:uppercase;">Auto-Success (-1 Die)</span>
                      </label>
                    </div>
                  </div>
                  
                  <div style="display:flex; align-items:center;">
                    <div style="flex:0 0 auto; margin-right:15px; border-right:1px solid ${LC.borderDim}; padding-right:15px;">
                      ${sourcesHtml}
                    </div>
                    <div class="sta2e-roller-slots" style="flex:1; display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                      ${Array.from({ length: totalCost }).map((_, i) => {
            const s = state.paymentSlots[i];
            let content = "";
            if (s === "momentum") content = `<img src="modules/sta2e-toolkit/assets/momentum.svg" style="width:100%;height:100%; border-radius:50%; filter:drop-shadow(0 0 2px ${LC.primary}); pointer-events:none;" />`;
            else if (s === "threat" || s === "poolThreat") content = `<img src="modules/sta2e-toolkit/assets/threat.svg" style="width:100%;height:100%; border-radius:50%; filter:drop-shadow(0 0 2px ${LC.red}); pointer-events:none;" />`;
            else if (s === "personalThreat") content = `<img src="modules/sta2e-toolkit/assets/threat.svg" style="width:100%;height:100%; border-radius:50%; filter:drop-shadow(0 0 2px ${LC.orange}); pointer-events:none;" />`;

            return `<div class="sta2e-roller-slot" data-index="${i}"
                             style="width:30px; height:30px; border-radius:50%;
                                    ${!s ? "background-image: url('data:image/svg+xml,%3Csvg xmlns=\\'http://www.w3.org/2000/svg\\' width=\\'512\\' height=\\'512\\' viewBox=\\'0 0 512 512\\'%3E%3Ccircle cx=\\'256\\' cy=\\'256\\' r=\\'240\\' fill=\\'none\\' stroke=\\'%23aaaaaa\\' stroke-width=\\'20\\' stroke-dasharray=\\'100 40\\'/%3E%3C/svg%3E');" : "background-image: none;"}
                                    background-size: cover; display:flex; align-items:center; justify-content:center;
                                    cursor:${s ? "pointer" : "default"};">
                               ${content}
                        </div>`;
          }).join("")}
                      <div style="font-size:8px; color:${LC.textDim}; margin-left:auto;">
                        <div style="text-align:right;">Cost:</div>
                        <div style="display:flex; gap:4px;">
                          ${(state.hasFreeExtraDie ? [0, ..._lim.thresholds.slice(1)] : _lim.thresholds.slice(1))
                            .map((cost, i) => `<span>${i ? "| " : ""}${i + 1}D=${cost === 0 && state.hasFreeExtraDie && i === 0 ? "free" : cost}</span>`)
                            .join("")}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              `;
        }
      })()}
          </div>
          ${!hasActorAtStation && !state.playerMode && !isShipAssistMode && !state.groundMode ? `
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:2px;">
            <input id="crew-assist" type="checkbox"
              ${state.crewAssist ? "checked" : ""}
              style="accent-color:${LC.secondary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">
              Assist from crew (+1 die)
            </span>
          </label>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};padding-left:18px;">
            Attack patterns, coordinated maneuvers, etc.
            <span style="color:${LC.orange ?? LC.red};"> · Only counts if crew scores ≥1 success</span>
          </div>` : ""}
          ${state.squadDiceCount > 0 ? `
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:2px;">
            <input id="squad-assist" type="checkbox"
              ${state.squadAssist ? "checked" : ""}
              style="accent-color:${LC.secondary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">
              Squad assist (+${state.squadDiceCount} ${state.squadDiceCount === 1 ? "die" : "dice"})
            </span>
          </label>
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};padding-left:18px;">
            ${state._squadAttack?.source === "tokens"
              ? `${state._squadAttack.size} ${state._squadAttack.kind === "ship" ? "ships" : "NPCs"} taking part`
              : "One die per squad member after the first"}${state._squadAttack?.bonus && state.weaponContext
              ? ` · ${state._squadAttack.kind === "ship" ? "Damage" : "Severity"} +${state._squadAttack.bonus} on a hit` : ""}
            · May buy 1 extra die at most
            <span style="color:${LC.orange ?? LC.red};"> · Only counts if the main pool scores ≥1 success</span>
          </div>` : ""}
          ${/* Rendered even when empty in sheetMode — the station (and therefore the
                declared assists) is only known once the player picks a combat task,
                and the task-select handler fills this in. */""}
          <div id="pending-assist-banner"
            style="font-size:9px;font-weight:700;color:${LC.primary};font-family:${LC.font};
            padding:3px 8px;margin-top:2px;border-left:2px solid ${LC.primary};
            background:rgba(255,153,0,0.06);border-radius:2px;
            display:${pendingAssistName ? "block" : "none"};">
            ${pendingAssistName ? (state.playerMode
          ? `${pendingAssistName} will roll their own assist ${(assistOfficers?.length ?? 0) > 1 ? "dice" : "die"} via the Working Results card`
          : `✋ Assist declared by ${pendingAssistName} — will clear after task is posted`) : ""}
          </div>

          ${(assistOfficers?.length > 0 && !state.playerMode) ? assistOfficers.map((ao, idx) => {
            // Each assisting officer gets a mini-section showing their name, attr/disc
            // selects, and focus checkboxes for their individual assist die.
            const aoKind = ao.type === "direct" ? "Direct"
              : ao.type === "methodical-planning" ? "Methodical Planning"
                : "Assisting";
            const aoAttrKey = ao.attrKey;
            const aoDiscKey = ao.discKey;
            const aoAttrVal = ao.stats ? (ao.stats.attributes[aoAttrKey] ?? null) : null;
            const aoDiscVal = ao.stats ? (ao.stats.disciplines[aoDiscKey] ?? null) : null;
            const ATTR_KEYS = Object.keys(ATTR_LABELS);
            const DISC_KEYS = Object.keys(DISC_LABELS);
            return `
            <div style="margin-top:6px;padding:6px 8px;
              background:rgba(255,153,0,0.05);
              border:1px solid ${LC.border};border-radius:2px;">
              <div style="font-size:9px;font-weight:700;color:${LC.primary};font-family:${LC.font};
                text-transform:uppercase;letter-spacing:0.08em;margin-bottom:6px;">
                ${ao.name} (${aoKind})
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:5px;">
                <div>
                  <div style="font-size:8px;color:${LC.textDim};font-family:${LC.font};
                    letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Attribute</div>
                  <select id="assist-${idx}-attr"
                    style="width:100%;padding:2px 4px;background:${LC.panel};
                      border:1px solid ${LC.border};border-radius:2px;
                      color:${LC.tertiary};font-size:11px;font-weight:700;font-family:${LC.font};">
                    ${ao.stats
                ? ATTR_KEYS.filter(k => ao.stats.attributes[k] !== null).map(k => `
                          <option value="${k}" ${k === aoAttrKey ? "selected" : ""}>
                            ${ATTR_LABELS[k]} (${ao.stats.attributes[k]})
                          </option>`).join("")
                : ATTR_KEYS.map(k => `
                          <option value="${k}" ${k === aoAttrKey ? "selected" : ""}>
                            ${ATTR_LABELS[k]}
                          </option>`).join("")}
                  </select>
                </div>
                <div>
                  <div style="font-size:8px;color:${LC.textDim};font-family:${LC.font};
                    letter-spacing:0.08em;text-transform:uppercase;margin-bottom:3px;">Discipline</div>
                  <select id="assist-${idx}-disc"
                    style="width:100%;padding:2px 4px;background:${LC.panel};
                      border:1px solid ${LC.border};border-radius:2px;
                      color:${LC.tertiary};font-size:11px;font-weight:700;font-family:${LC.font};">
                    ${ao.stats
                ? DISC_KEYS.filter(k => ao.stats.disciplines[k] !== null).map(k => `
                          <option value="${k}" ${k === aoDiscKey ? "selected" : ""}>
                            ${DISC_LABELS[k]} (${ao.stats.disciplines[k]})
                          </option>`).join("")
                : DISC_KEYS.map(k => `
                          <option value="${k}" ${k === aoDiscKey ? "selected" : ""}>
                            ${DISC_LABELS[k]}
                          </option>`).join("")}
                  </select>
                </div>
              </div>
              ${(aoAttrVal !== null && aoDiscVal !== null) ? `
              <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};margin-bottom:4px;">
                Target: <span style="color:${LC.tertiary};font-weight:700;">${aoAttrVal + aoDiscVal}</span>
                &nbsp;·&nbsp;
                Focus: <span style="color:${LC.primary};">1–${aoDiscVal}</span>
              </div>` : ""}
              <div style="display:flex;flex-direction:column;gap:3px;">
                <label style="display:flex;align-items:center;gap:5px;cursor:pointer;">
                  <input id="assist-${idx}-focus" type="checkbox"
                    ${ao.hasFocus ? "checked" : ""}
                    style="accent-color:${LC.primary};" />
                  <span style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                    text-transform:uppercase;letter-spacing:0.06em;">
                    Has Focus — assist die crits on 1–${aoDiscVal ?? "disc"}
                  </span>
                </label>
                <label style="display:flex;align-items:center;gap:5px;cursor:pointer;">
                  <input id="assist-${idx}-dedicated" type="checkbox"
                    ${ao.hasDedicatedFocus ? "checked" : ""}
                    style="accent-color:${LC.primary};" />
                  <span style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                    text-transform:uppercase;letter-spacing:0.06em;">
                    Dedicated Focus — crit on 1–${aoDiscVal !== null ? Math.min(20, aoDiscVal * 2) : "disc×2"}
                  </span>
                </label>
              </div>
            </div>`;
          }).join("") : ""}
        </div>

        <!-- NPC Ship Pool — hidden for ground character rolls or assist rolls.
             An explicitly supplied ship list wins over groundMode: that is how an
             opposed task stages a ship assist for a ground character without
             flipping groundMode, which also drives the Momentum/Threat profile. -->
        ${(!isMethodicalPlanningAssist && (!state.groundMode || state.groundIsNpc || availableShips.length > 0)) ? `
        <div id="sta2e-ship-pool-section">
        ${state.sheetMode && eraSkin ? `
        <div class="tbr-head"><span>Ship Pool</span>
          <button id="sta2e-manage-ships" type="button" style="color:${LC.tertiary};">Manage</button>
        </div>` : state.sheetMode ? `
        <div style="display:flex;align-items:center;justify-content:space-between;
          background:${LC.primary};padding:3px 6px 3px 10px;">
          <span style="font-size:9px;font-weight:700;letter-spacing:0.15em;
            text-transform:uppercase;color:${LC.bg};font-family:${LC.font};">Ship Pool</span>
          <button id="sta2e-manage-ships"
            style="font-size:9px;padding:1px 6px;background:transparent;
              border:1px solid ${LC.bg};border-radius:2px;color:${LC.bg};
              cursor:pointer;font-family:${LC.font};letter-spacing:0.05em;">
            Manage
          </button>
        </div>` : sectionHeader(availableShips.length > 0 ? "Ship Pool" : "NPC Ship Pool")}
        <div style="padding:8px 10px;display:flex;flex-direction:column;gap:6px;">
          ${availableShips.length > 0 ? `
          <!-- Sheet mode: checkbox reveals ship selector + pool body -->
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="ship-assist" type="checkbox"
              ${selectedShipIdx >= 0 ? "checked" : ""}
              style="accent-color:${LC.primary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">
              Ship is assisting this roll
            </span>
          </label>
          <div id="ship-select-body" style="${selectedShipIdx >= 0 ? 'display:flex;' : 'display:none;'}flex-direction:column;gap:6px;">
            <label style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">Assisting Ship</label>
            <select id="sheet-ship-select" style="width:100%;padding:3px 5px;
              background:#1a1a2e;color:${LC.text};border:1px solid ${LC.borderDim};
              border-radius:3px;font-family:${LC.font};font-size:11px;">
              <option value="-1">&mdash; No ship assist &mdash;</option>
              ${availableShips.map((s, i) => `<option value="${i}"
                ${selectedShipIdx === i ? "selected" : ""}
                data-actor-id='${s.actorId ?? ""}'
                data-systems='${JSON.stringify(s.systems).replace(/'/g, "&#39;")}'
                data-depts='${JSON.stringify(s.depts).replace(/'/g, "&#39;")}'
                data-has-advanced-sensors='${s.hasAdvancedSensors ? "1" : "0"}'
                data-sensors-breaches='${s.sensorsBreaches ?? 0}'
              >${s.label}</option>`).join("")}
            </select>
          <div id="ship-pool-body" style="display:flex;flex-direction:column;gap:6px;">
          ` : `
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="ship-assist" type="checkbox"
              ${state.shipAssist ? "checked" : ""}
              style="accent-color:${LC.primary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">
              Ship assists this roll
            </span>
          </label>
          <div id="ship-pool-body" style="display:flex;flex-direction:column;gap:6px;${state.shipAssist ? "" : "opacity:0.4;pointer-events:none;"
        }">
          `}
            <div id="ship-adv-sensors-notice">${state.advancedSensorsActive
          ? `<div style="font-size:9px;color:${LC.green};font-family:${LC.font};
                  display:flex;align-items:center;gap:6px;">
                  <span>★ Advanced Sensor Suites — rolling 2 dice (Sensors selected)</span>
                </div>`
          : `${state.hasAdvancedSensors && state.sensorsBreaches === 0
            ? `<div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};">
                      ★ Advanced Sensor Suites available — select Sensors system to activate (rolls 2 dice)
                    </div>`
            : ""}
                ${state.hasAdvancedSensors && state.sensorsBreaches > 0
            ? `<div style="font-size:9px;color:${LC.red};font-family:${LC.font};">
                      ✗ Advanced Sensor Suites unavailable — Sensors has ${state.sensorsBreaches} breach${state.sensorsBreaches > 1 ? "es" : ""}
                    </div>`
            : ""}`
        }</div>
            ${selectRow("ship-system-key", "System", sysOptions, shipSystemKey)}
            ${selectRow("ship-dept-key", "Department", deptOptions, shipDeptKey)}
            <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};">
              Target: <span id="ship-target-display"
                style="color:${LC.tertiary};font-weight:700;">${shipSysVal + shipDptVal}</span>
              &nbsp;·&nbsp;
              Focus: <span id="ship-focus-display" style="color:${LC.primary};">1–${shipDptVal}</span>
            </div>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:2px;">
              <input id="reserve-power" type="checkbox"
                ${state.reservePower ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
                letter-spacing:0.08em;font-family:${LC.font};">
                Reserve Power rerouted to this system
              </span>
            </label>
            <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};padding-left:18px;">
              Assist die counts as 1 (automatic critical) · each complication counts as 2
            </div>
          </div>
          ${availableShips.length > 0 ? `</div>` : ""}
        </div>
        </div>
        ` : ""}

        <!-- Attack Pattern assist section -->
        <!-- Shows whenever hasAttackPattern is true, regardless of whether a named
             helm officer is assigned. Without a named officer the die rolls at crew
             quality target / focus range. -->
        ${state.hasAttackPattern ? `
        ${sectionHeader("Attack Pattern — Helm Assist")}
        <div style="padding:6px 10px;display:flex;flex-direction:column;gap:5px;">
          <div style="font-size:10px;color:${LC.text};font-family:${LC.font};line-height:1.4;">
            ${state.helmOfficer
          ? `<strong style="color:${LC.primary};">${state.helmOfficer.name}</strong>
                 may assist this attack using <strong>Control + Conn</strong>
                 (target ${(state.helmOfficer.attributes?.control ?? 0) + (state.helmOfficer.disciplines?.conn ?? 0)},
                 focus 1–${state.helmOfficer.disciplines?.conn ?? 0}).`
          : state.hasActorAtHelm
            ? `<strong style="color:${LC.primary};">${helmActorName ?? "Helm Officer"}</strong>
                   may assist this attack using <strong>Control + Conn</strong>
                   (crew quality target ${crewAttr + crewDept}, focus 1–${Math.max(1, crewDept)}).`
            : `Helm crew assist this attack using <strong>Control + Conn</strong>
                   (crew quality — target ${crewAttr + crewDept}, focus 1–${Math.max(1, crewDept)}).`}
          </div>
          ${!state.attackRunActive ? `
          <div style="font-size:10px;color:${LC.yellow};font-family:${LC.font};
            padding:3px 6px;border-left:2px solid ${LC.yellow};border-radius:2px;
            background:rgba(255,204,0,0.06);">
            Attack Pattern penalty: attacks against this ship have Difficulty −1
            until your next turn.
          </div>` : `
          <div style="font-size:10px;color:${LC.green};font-family:${LC.font};
            padding:3px 6px;border-left:2px solid ${LC.green};border-radius:2px;
            background:rgba(0,200,100,0.06);">
            ★ Attack Run: Difficulty penalty suppressed — attacks against this ship
            are not reduced.
          </div>`}
          ${state.apPending ? `
          <!-- An actor holds Helm — the attr/disc/focus choice is theirs, made in
               their own dialog when they click the assist button on the chat card. -->
          <div style="font-size:10px;color:${LC.secondary};font-family:${LC.font};
            padding:3px 6px;border-left:2px solid ${LC.secondary};border-radius:2px;
            background:rgba(0,150,255,0.06);">
            ${state.helmOfficer?.name ?? helmActorName ?? "Helm Officer"} will roll
            their own Attack Pattern die via the Working Results card.
          </div>` : state.helmOfficer ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
            <div>
              <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                letter-spacing:0.08em;text-transform:uppercase;margin-bottom:2px;">Attribute</div>
              <select id="ap-attr"
                style="width:100%;padding:3px 6px;background:${LC.panel};
                  border:1px solid ${LC.border};border-radius:2px;
                  color:${LC.tertiary};font-size:11px;font-weight:700;font-family:${LC.font};">
                ${Object.entries(state.helmOfficer.attributes ?? {})
            .filter(([, v]) => v !== null)
            .map(([k, v]) => `<option value="${k}" ${k === "control" ? "selected" : ""}>${ATTR_LABELS[k] ?? k} (${v})</option>`)
            .join("")}
              </select>
            </div>
            <div>
              <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                letter-spacing:0.08em;text-transform:uppercase;margin-bottom:2px;">Discipline</div>
              <select id="ap-disc"
                style="width:100%;padding:3px 6px;background:${LC.panel};
                  border:1px solid ${LC.border};border-radius:2px;
                  color:${LC.tertiary};font-size:11px;font-weight:700;font-family:${LC.font};">
                ${Object.entries(state.helmOfficer.disciplines ?? {})
            .filter(([, v]) => v !== null)
            .map(([k, v]) => `<option value="${k}" ${k === "conn" ? "selected" : ""}>${DISC_LABELS[k] ?? k} (${v})</option>`)
            .join("")}
              </select>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="ap-has-focus" type="checkbox"
              ${state.apHasFocus ? "checked" : ""}
              style="accent-color:${LC.primary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.06em;font-family:${LC.font};">
              Has Focus — crit on 1–${state.helmOfficer.disciplines?.conn ?? 0}
            </span>
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="ap-dedicated-forces" type="checkbox"
              ${state.apDedicatedFocus ? "checked" : ""}
              style="accent-color:${LC.primary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.06em;font-family:${LC.font};">
              Dedicated Focus — crit on 1–${Math.min(20, (state.helmOfficer.disciplines?.conn ?? 0) * 2)}
            </span>
          </label>` : state.hasActorAtHelm ? `
          <!-- Actor at helm but no STA2e stats — show unlabelled selects + focus flags -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
            <div>
              <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                letter-spacing:0.08em;text-transform:uppercase;margin-bottom:2px;">Attribute</div>
              <select id="ap-attr"
                style="width:100%;padding:3px 6px;background:${LC.panel};
                  border:1px solid ${LC.border};border-radius:2px;
                  color:${LC.tertiary};font-size:11px;font-weight:700;font-family:${LC.font};">
                ${ATTR_KEYS.map(k => `<option value="${k}" ${k === "control" ? "selected" : ""}>${ATTR_LABELS[k]}</option>`).join("")}
              </select>
            </div>
            <div>
              <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
                letter-spacing:0.08em;text-transform:uppercase;margin-bottom:2px;">Discipline</div>
              <select id="ap-disc"
                style="width:100%;padding:3px 6px;background:${LC.panel};
                  border:1px solid ${LC.border};border-radius:2px;
                  color:${LC.tertiary};font-size:11px;font-weight:700;font-family:${LC.font};">
                ${DISC_KEYS.map(k => `<option value="${k}" ${k === "conn" ? "selected" : ""}>${DISC_LABELS[k]}</option>`).join("")}
              </select>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="ap-has-focus" type="checkbox"
              ${state.apHasFocus ? "checked" : ""}
              style="accent-color:${LC.primary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.06em;font-family:${LC.font};">
              Has Focus — crit on 1–${Math.max(1, crewDept)}
            </span>
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="ap-dedicated-forces" type="checkbox"
              ${state.apDedicatedFocus ? "checked" : ""}
              style="accent-color:${LC.primary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.06em;font-family:${LC.font};">
              Dedicated Focus — crit on 1–${Math.min(20, Math.max(1, crewDept * 2))}
            </span>
          </label>` : `
          <!-- Pure NPC helm crew — always assumes focus, no GM input required -->
          <div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};
            padding:3px 6px;border-left:2px solid ${LC.borderDim};border-radius:2px;">
            NPC helm crew — always assumes focus (crit on 1–${Math.max(1, crewDept)}).
          </div>`}
        </div>` : ""}

        <!-- Breach / strain penalty warnings -->
        ${state.breachPenalty?.penaltyNote ? `
        <div style="margin:4px 10px;padding:5px 8px;border-radius:2px;
          background:${state.breachPenalty.isDestroyed ? "rgba(255,0,0,0.12)" : "rgba(255,136,0,0.10)"};
          border-left:3px solid ${state.breachPenalty.isDestroyed ? LC.red : LC.yellow};">
          <div style="font-size:10px;font-weight:700;font-family:${LC.font};
            color:${state.breachPenalty.isDestroyed ? LC.red : LC.yellow};
            letter-spacing:0.06em;">
            ${state.breachPenalty.penaltyNote}
          </div>
          ${state.breachPenalty.isDestroyed ? `
          <div style="font-size:9px;color:${LC.red};font-family:${LC.font};margin-top:2px;">
            This task cannot be attempted — the system is destroyed.
          </div>` : ""}
        </div>` : ""}
        ${(() => {
        const CombatHUD = game.sta2eToolkit?.CombatHUD;
        const deptStrain = CombatHUD ? CombatHUD.getDeptStrainRange(actor, state.officerDiscKey) : 0;
        return deptStrain > 0 ? `
        <div style="margin:4px 10px;padding:5px 8px;border-radius:2px;
          background:rgba(255,153,0,0.08);
          border-left:3px solid ${LC.orange};">
          <div style="font-size:10px;font-weight:700;font-family:${LC.font};
            color:${LC.orange};letter-spacing:0.06em;">
            Crew Casualties — ${CombatHUD.deptLabel(state.officerDiscKey)} dept
            complication range +${deptStrain}
          </div>
        </div>` : "";
      })()}

        <!-- Task Options -->
        <div id="sta2e-task-options-section">
        ${sectionHeader("Task Options")}
        <div style="padding:8px 10px;display:flex;flex-direction:column;gap:6px;">
          ${state.opposedDefenseType ? `
            <div style="padding:5px 8px;background:rgba(255,153,0,0.08);
              border-left:3px solid ${LC.primary};border-radius:2px;
              font-family:${LC.font};">
              <div style="font-size:9px;font-weight:700;color:${LC.primary};
                letter-spacing:0.06em;text-transform:uppercase;margin-bottom:2px;">
                ${state.opposedDefenseType === "evasive-action" ? "Opposed — Evasive Action"
          : state.opposedDefenseType === "defensive-fire" ? "Opposed — Defensive Fire"
            : state.opposedDefenseType === "point-defense" ? "Opposed — Point Defense"
            : state.opposedDefenseType === "melee" ? "Opposed — Melee"
              : "Opposed — Cover"}
              </div>
              <div style="font-size:9px;color:${LC.text};">
                Defender rolled <strong style="color:${LC.tertiary};">${state.defenderSuccesses}</strong> success${state.defenderSuccesses !== 1 ? "es" : ""} — Difficulty locked to <strong style="color:${LC.tertiary};">${state.difficulty}</strong>
              </div>
            </div>` : ""}
          <div id="sta2e-difficulty-row" style="${(isMethodicalPlanningAssist || isShipAssistMode || (state.isAssistRoll && state.groundMode)) ? 'display:none;' : 'display:flex;'}align-items:center;gap:8px;">
            <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
              text-transform:uppercase;letter-spacing:0.08em;min-width:100px;">Difficulty</span>
            <input id="difficulty" type="number" min="0" value="${difficulty}"
              ${state.opposedDefenseType ? "readonly" : ""}
              style="width:60px;padding:3px 6px;background:${LC.panel};
                border:1px solid ${state.opposedDefenseType ? LC.primary : LC.border};border-radius:2px;
                color:${LC.tertiary};font-size:13px;font-weight:700;
                font-family:${LC.font};text-align:center;
                ${state.opposedDefenseType ? "opacity:0.7;cursor:not-allowed;" : ""}" />
            <span id="difficulty-final" title="Final Difficulty after trait effects"
              style="display:none;font-size:13px;font-weight:700;color:${LC.secondary};
              font-family:${LC.font};white-space:nowrap;"></span>
            <!-- Starship Cumbersome: +1 Difficulty (the ground rule is a Prepare
                 gate instead, so this never shows for a character weapon). -->
            <span id="sta2e-cumbersome-note"
              title="Cumbersome — this weapon is difficult to bring to bear, increasing the Difficulty of an attack by 1"
              style="${state.weaponContext?.cumbersome && !state.groundMode ? "display:inline" : "display:none"};
              font-size:9px;color:${LC.textDim};font-family:${LC.font};white-space:nowrap;">
              +1 Cumbersome
            </span>
            <!-- Small Craft: +1 Difficulty for a larger vessel to hit one. Waived
                 when the attacker is small craft too, so this is driven off the
                 attacker/target pair rather than the target alone. -->
            <span id="sta2e-smallcraft-note"
              title="Small Craft — this vessel is a nimble target for a larger ship, increasing the Difficulty of an attack by 1"
              style="${_smallCraftDifficultyMod(state) ? "display:inline" : "display:none"};
              font-size:9px;color:${LC.textDim};font-family:${LC.font};white-space:nowrap;">
              +1 Small Craft
            </span>
            <!-- Concealment: a revealed hidden vessel (+2) or a target inside a
                 Sensor Shroud (+potency). Region Terrain, region-terrain.js. -->
            <span id="sta2e-concealment-note"
              title="Concealment — the target is a revealed hidden vessel or is inside a Sensor Shroud"
              style="${_concealmentDifficultyMod(state) ? "display:inline" : "display:none"};
              font-size:9px;color:${LC.textDim};font-family:${LC.font};white-space:nowrap;">
              ${_concealmentDifficultyLabel(state)}
            </span>
            <span style="font-size:9px;color:${LC.textDim};font-family:${LC.font};">
              (0 = routine, no limit)
            </span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:10px;color:${LC.textDim};font-family:${LC.font};
              text-transform:uppercase;letter-spacing:0.08em;min-width:100px;">
              Complication
            </span>
            <input id="complication-range" type="range" min="${compMin}" max="${compMax}"
              value="${effComplicationRange}"
              style="flex:1;accent-color:${LC.red};" />
            <span id="complication-range-val" style="font-size:12px;font-weight:700;
              color:${LC.red};font-family:${LC.font};min-width:16px;text-align:right;">
              ${effComplicationRange}
            </span>
          </div>
          <div id="complication-desc" style="font-size:9px;color:${LC.textDim};
            font-family:${LC.font};padding-left:108px;">${compDesc}</div>
          ${!isMethodicalPlanningAssist && !state.groundMode && !isShipAssistMode && !state.isAssistRoll ? `
          <div id="targeting-solution-label" style="${state.sheetMode && state.selectedShipIdx < 0 ? "display:none;" : "display:flex;flex-direction:column;gap:4px;"}">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="targeting-solution" type="checkbox"
                ${hasTargetingSolution ? "checked" : ""}
                style="accent-color:${LC.secondary};" />
              <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
                letter-spacing:0.08em;font-family:${LC.font};">
                Targeting Solution
              </span>
            </label>
            <div id="ts-benefit-section" style="display:${hasTargetingSolution ? "flex" : "none"};flex-direction:column;gap:3px;margin-left:20px;">
              <div style="display:flex;gap:6px;">
                <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                  <input type="radio" name="ts-benefit" id="ts-benefit-reroll" value="reroll"
                    ${(state.tsChoice ?? "reroll") === "reroll" ? "checked" : ""}
                    style="accent-color:${LC.secondary};" />
                  <span style="font-size:9px;color:${LC.textDim};font-family:${LC.font};text-transform:uppercase;letter-spacing:0.06em;">Reroll d20</span>
                </label>
                <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                  <input type="radio" name="ts-benefit" id="ts-benefit-system" value="system"
                    ${state.tsChoice === "system" ? "checked" : ""}
                    style="accent-color:${LC.secondary};" />
                  <span style="font-size:9px;color:${LC.textDim};font-family:${LC.font};text-transform:uppercase;letter-spacing:0.06em;">Target System</span>
                </label>
              </div>
              <div id="ts-system-picker" style="display:${state.tsChoice === "system" ? "grid" : "none"};grid-template-columns:1fr 1fr 1fr;gap:3px;margin-top:2px;">
                ${["communications", "computers", "engines", "sensors", "structure", "weapons"].map(s => {
                const _sysHud = game.sta2eToolkit?.CombatHUD;
                const _lbl = _sysHud ? _sysHud.systemLabel(s) : s.charAt(0).toUpperCase() + s.slice(1);
                return `
                  <button type="button" class="ts-sys-btn" data-system="${s}"
                    style="padding:2px 4px;font-size:8px;font-family:${LC.font};
                    text-transform:uppercase;letter-spacing:0.05em;cursor:pointer;
                    border-radius:2px;
                    background:${state.tsSystem === s ? "rgba(255,153,0,0.15)" : "rgba(255,153,0,0.04)"};
                    border:1px solid ${state.tsSystem === s ? LC.secondary : LC.borderDim};
                    color:${state.tsSystem === s ? LC.primary : LC.secondary};">
                    ${_lbl}
                  </button>`;
              }).join("")}
                <button type="button" class="ts-sys-btn" data-system="random"
                  style="padding:2px 4px;font-size:8px;font-family:${LC.font};
                  text-transform:uppercase;letter-spacing:0.05em;cursor:pointer;
                  grid-column:1/-1;
                  border-radius:2px;
                  background:${state.tsSystem === null && state.tsChoice === "system" ? "rgba(255,153,0,0.15)" : "rgba(255,153,0,0.04)"};
                  border:1px solid ${state.tsSystem === null && state.tsChoice === "system" ? LC.secondary : LC.borderDim};
                  color:${state.tsSystem === null && state.tsChoice === "system" ? LC.primary : LC.secondary};">
                  Roll Randomly
                </button>
              </div>
            </div>
          </div>
          <label id="calibrate-sensors-label" style="display:flex;align-items:center;gap:6px;cursor:pointer;${state.sheetMode && state.selectedShipIdx < 0 ? "display:none;" : ""}">
            <input id="calibrate-sensors" type="checkbox"
              ${state.hasCalibratesensors ? "checked" : ""}
              style="accent-color:${LC.secondary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">
              Calibrate Sensors (ignore 1 trait OR re-roll 1d20)
            </span>
          </label>
          ${state.weaponContext ? `
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input id="calibrate-weapons" type="checkbox"
              ${state.hasCalibrateWeapons ? "checked" : ""}
              style="accent-color:${LC.secondary};" />
            <span style="font-size:10px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;font-family:${LC.font};">
              Calibrate Weapons (+1 damage on this attack)
            </span>
          </label>` : ""}
          ` : ""}
        ${!isMethodicalPlanningAssist && (((state.sheetMode || state.showAssistRollToggle) && state.playerMode && !isShipAssistMode) || (state.groundMode && state.groundIsNpc)) ? `
        <label id="assist-roll-label" style="display:flex;align-items:center;gap:6px;cursor:pointer;
          margin-top:4px;padding:5px 7px;border-radius:2px;
          background:${state.isAssistRoll ? 'rgba(0,150,255,0.10)' : 'transparent'};
          border:1px solid ${state.isAssistRoll ? LC.secondary : 'transparent'};
          transition:background 0.15s,border 0.15s;">
          <input id="is-assist-roll" type="checkbox"
            ${state.isAssistRoll ? "checked" : ""}
            style="accent-color:${LC.secondary};" />
          <span style="font-size:10px;color:${LC.secondary};text-transform:uppercase;
            letter-spacing:0.08em;font-family:${LC.font};">
            Roll as Assist — apply to another player's task
          </span>
        </label>` : ""}
        </div>
        </div><!-- /sta2e-task-options-section -->
        ${isMethodicalPlanningAssist ? "" : renderTraitSuggestionPanel(state.traitSuggestions ?? [], state.traitSelectedIds ?? [], state.traitDifficultyDirections ?? {})}

      </div>
      `;  // end setup phase roller content
    // Wrap in flex container with combat task panel on the right if in combat
    if (state.combatTaskContext) {
      return `<div style="display:flex;gap:12px;align-items:flex-start;">${_rollerHtml}${_buildCombatTaskPanelHtml(state)}</div>`;
    }
    return _rollerHtml;
  }

  // ── Rolled phase ───────────────────────────────────────────────────────────
  const crewTarget = crewAttr + crewDept;
  const shipTarget = shipSysVal + shipDptVal;
  const crewSucc = countSuccesses(crewDice);
  const shipSucc = countSuccesses(shipDice);

  // Targeting Solution: benefit depends on pre-declared choice
  const _tsChoice = state.tsChoice ?? "reroll";   // default to reroll if not declared
  const tsAvailable = hasTargetingSolution && _tsChoice !== "system" && !state.tsRerollUsed;
  const tsNote = hasTargetingSolution
    ? (() => {
      if (_tsChoice === "system") {
        const CombatHUD = game.sta2eToolkit?.CombatHUD;
        const sysLabel = state.tsSystem && CombatHUD
          ? CombatHUD.systemLabel(state.tsSystem) : "random";
        const ftsExtra = state.hasFastTargeting
          ? ` <span style="color:${LC.primary};"> · Fast Targeting Systems: also re-rolling d20</span>`
          : "";
        return `<div style="font-size:9px;color:${LC.secondary};padding:2px 10px 4px;font-family:${LC.font};">
            Targeting Solution — targeting ${sysLabel} system on hit${ftsExtra}</div>`;
      }
      // reroll or both
      const _ftsExtra = state.hasFastTargeting
        ? ` <span style="color:${LC.primary};"> · Fast Targeting Systems: also choose system hit</span>`
        : "";
      return tsAvailable
        ? `<div style="font-size:9px;color:${LC.secondary};padding:2px 10px 4px;font-family:${LC.font};">
              Targeting Solution — click any crew die to reroll (free, one use)${_ftsExtra}</div>`
        : `<div style="font-size:9px;color:${LC.textDim};padding:2px 10px 4px;font-family:${LC.font};">
              Targeting Solution reroll used${_ftsExtra}</div>`;
    })()
    : "";

  // Rapid-Fire Torpedo Launcher: one free reroll of any ship die
  const rfAvailable = state.hasRapidFireTorpedo && !state.rfRerollUsed;
  const rfNote = state.hasRapidFireTorpedo
    ? (rfAvailable
      ? `<div style="font-size:9px;color:${LC.green};padding:2px 10px 4px;font-family:${LC.font};">
            Rapid-Fire Torpedo Launcher — click any ship die to reroll (free, one use)</div>`
      : `<div style="font-size:9px;color:${LC.textDim};padding:2px 10px 4px;font-family:${LC.font};">
            Rapid-Fire Torpedo reroll used</div>`)
    : "";

  // Calibrate Sensors: one free reroll of any crew die (consumed when used)
  const csAvailable = state.hasCalibratesensors && !state.csRerollUsed;
  const csNote = state.hasCalibratesensors
    ? (csAvailable
      ? `<div style="font-size:9px;color:${LC.secondary};padding:2px 10px 4px;font-family:${LC.font};">
            Calibrate Sensors — click any crew die to reroll (free, one use)</div>`
      : `<div style="font-size:9px;color:${LC.textDim};padding:2px 10px 4px;font-family:${LC.font};">
            Calibrate Sensors reroll used</div>`)
    : "";

  // Aim: reroll 1 die (2 with Accurate weapon) — granted by ground Aim minor action
  const aimRemaining = (state.aimRerolls ?? 0) - (state.aimRerollsUsed ?? 0);
  const aimNote = state.aimRerolls > 0
    ? (aimRemaining > 0
      ? `<div style="font-size:9px;color:${LC.secondary};padding:2px 10px 4px;font-family:${LC.font};">
            Aim — click any die to re-roll (${aimRemaining} remaining)</div>`
      : `<div style="font-size:9px;color:${LC.textDim};padding:2px 10px 4px;font-family:${LC.font};">
            Aim reroll${state.aimRerolls > 1 ? "s" : ""} used</div>`)
    : "";

  // Calibrate Weapons: +1 damage on this attack — show as a status note
  const cwNote = state.hasCalibrateWeapons && state.weaponContext
    ? (!state.cwBonusApplied
      ? `<div style="font-size:9px;color:${LC.primary};padding:2px 10px 4px;font-family:${LC.font};">
            Calibrate Weapons — +1 damage will be applied on resolve</div>`
      : `<div style="font-size:9px;color:${LC.textDim};padding:2px 10px 4px;font-family:${LC.font};">
            Calibrate Weapons bonus applied</div>`)
    : "";

  // Crew die pip hint: glow only when an arm button is active OR TS/CS is available.
  // Talent/Advisor/System/ShipTalent rerolls now require pressing an "arm" button first.
  const crewRerollHint = (() => {
    const armed = state.activeRerollAbility;
    if (armed && armed !== "detReroll") {
      // An arm button is active — show "click to use" hint on all crew pips
      const src = {
        talent: state.talentRerollSource,
        advisor: state.advisorRerollSource,
        testingTheory: state.testingTheorySource ?? "Testing a Theory",
        system: state.systemRerollSource,
        shipTalent: state.shipTalentRerollSource
      }[armed];
      return `Click to reroll (${src ?? armed})`;
    }
    // TS / CS / Aim still work via direct pip click (no button required)
    if (tsAvailable) return "Click to use Targeting Solution — free reroll";
    if (csAvailable) return "Click to use Calibrate Sensors — free reroll";
    if (aimRemaining > 0) return `Click to use Aim — re-roll (${aimRemaining} remaining)`;
    return null;
  })();
  const shipRerollHint = (state.hasRapidFireTorpedo && !state.rfRerollUsed)
    ? "Click to use Rapid-Fire Torpedo Launcher — free reroll"
    : null;

  const poolRow = (label, dice, poolKey) => `
    <div style="padding:6px 10px;">
      <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
        letter-spacing:0.08em;margin-bottom:4px;font-family:${LC.font};">
        ${label} — ${countSuccesses(dice)} success${countSuccesses(dice) !== 1 ? "es" : ""}
        ${countComplications(dice) > 0
      ? `<span style="color:${LC.red};"> · ${countComplications(dice)} complication${countComplications(dice) > 1 ? "s" : ""}</span>`
      : ""}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${dice.map((d, i) => {
        const hint = poolKey === "crew"
          ? (state.activeRerollAbility === "detReroll" ? null : crewRerollHint)
          : (poolKey === "ship" ? shipRerollHint : null);
        return diePipHtml(d, i, poolKey, hint);
      }).join("")}
      </div>
    </div>`;

  // Assist die row — slightly dimmed, dashed outline to distinguish from main pool
  // Attack Pattern assist die display row
  const apAssistRow = (apAssistDice.length > 0) ? `
    <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
      <div style="font-size:9px;color:${LC.primary};text-transform:uppercase;
        letter-spacing:0.08em;margin-bottom:4px;font-family:${LC.font};font-weight:700;">
        Attack Pattern — ${state.helmOfficer?.name ?? "Helm"} assist
        (${ATTR_LABELS[state.apAttrKey] ?? state.apAttrKey}+${DISC_LABELS[state.apDiscKey] ?? state.apDiscKey})
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${apAssistDice.map(d => {
    const txtColor = d.crit ? critDieColour() : d.success ? successDieColour() : d.complication ? LC.red : "#aaaaaa";
    const fsize = d.value >= 10 ? "9px" : "11px";
    const tip = `AP Assist die ${d.value}${d.crit ? " (CRITICAL — 2 successes)" : d.success ? " (success)" : ""}${d.complication ? " (COMPLICATION)" : ""}`;
    const lbl = d.crit
      ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0px;">
                <span style="font-size:7px;letter-spacing:-1px;color:${txtColor};">★★</span>
                <span style="font-size:${fsize};">${d.value}</span>
               </span>`
      : `<span style="font-size:${fsize};">${d.value}</span>`;
    return `
            <div title="${tip}" style="
              position:relative;display:inline-flex;align-items:center;justify-content:center;
              width:38px;height:38px;
              outline:2px dashed ${LC.primary};outline-offset:2px;border-radius:2px;
              background:rgba(255,153,0,0.06);">
              <img src="icons/svg/d20-grey.svg"
                style="position:absolute;top:0;left:0;width:38px;height:38px;
                  opacity:0.2;pointer-events:none;" alt="" />
              <span style="position:relative;z-index:1;color:${txtColor};
                font-weight:700;font-family:${LC.font};
                text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;">
                ${lbl}
              </span>
            </div>`;
  }).join("")}
      </div>
    </div>` : "";

  const assistRow = (crewAssistDice && crewAssistDice.length > 0) ? `
    <div style="padding:4px 10px 6px;">
      <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
        letter-spacing:0.08em;margin-bottom:4px;font-family:${LC.font};">
        ${crewAssistDice.some(d => d.squad) ? "Assist dice (incl. squad)" : "Assist die"}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${crewAssistDice.map(d => {
    const txtColor = d.crit ? critDieColour()
      : d.success ? successDieColour()
        : d.complication ? LC.red
          : "#aaaaaa";
    const fsize = d.value >= 10 ? "9px" : "11px";
    const tip = `${d.squad ? "Squad die" : "Assist die"} ${d.value}${d.crit ? " (CRITICAL — 2 successes)" : d.success ? " (success)" : ""}${d.complication ? " (COMPLICATION)" : ""}`;
    const lbl = d.crit
      ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0px;">
                <span style="font-size:7px;letter-spacing:-1px;color:${txtColor};">★★</span>
                <span style="font-size:${fsize};">${d.value}</span>
               </span>`
      : `<span style="font-size:${fsize};">${d.value}</span>`;
    return `
            <div title="${tip}" style="
              position:relative;display:inline-flex;align-items:center;justify-content:center;
              width:38px;height:38px;
              outline:2px dashed ${LC.borderDim};outline-offset:2px;border-radius:2px;">
              <img src="icons/svg/d20-grey.svg"
                style="position:absolute;top:0;left:0;width:38px;height:38px;
                  opacity:0.2;pointer-events:none;" alt="" />
              <span style="position:relative;z-index:1;color:${txtColor};
                font-weight:700;font-family:${LC.font};
                text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;">
                ${lbl}
              </span>
            </div>`;
  }).join("")}
      </div>
    </div>` : "";

  return `
    <div id="sta2e-npc-roller" style="background:${LC.bg};color:${LC.text};width:360px;max-height:calc(100vh - 250px);overflow-y:auto;">

      ${sectionHeader(isOfficerMode
    ? (() => {
      const focusRange = state.hasDedicatedFocus
        ? `1–${Math.min(20, Math.max(1, state.crewDept * 2))} (Dedicated Focus)`
        : state.hasFocus
          ? `1–${Math.max(1, state.crewDept)} (Focus)`
          : "1 only";
      return `${officer.name} · ${ATTR_LABELS[officerAttrKey] ?? officerAttrKey} + ${DISC_LABELS[officerDiscKey] ?? officerDiscKey} · Target: ${crewTarget} · Crit: ${focusRange}`;
    })()
    : `NPC Crew · ${quality.label} · Target: ${crewTarget} · Focus: 1–${Math.max(1, state.crewDept)}`)}
      ${poolRow("NPC Crew", crewDice, "crew")}
      ${isOfficerMode && crewDice.length > 0 ? (() => {
      const armed = state.activeRerollAbility;
      const btnBase = `width:100%;padding:5px 8px;border-radius:2px;font-size:9px;font-weight:700;
          letter-spacing:0.05em;font-family:${LC.font};text-transform:uppercase;cursor:pointer;
          transition:all 0.12s;text-align:left;`;
      const btnOff = `${btnBase}background:rgba(255,255,255,0.03);border:1px solid ${LC.borderDim};
          color:${LC.textDim};`;
      const btnOn = `${btnBase}background:rgba(150,100,255,0.12);border:1px solid ${LC.secondary};
          color:${LC.secondary};`;
      const mkTalent = (ability, label, hasIt, usedIt) => (hasIt && !usedIt)
        ? `<button class="reroll-arm-btn" data-ability="${ability}"
              style="${armed === ability ? btnOn : btnOff}">
              ${armed === ability ? "▶ " : ""}${label} — click a die
             </button>`
        : "";
      const mkDet = (ability, label, usedIt) => usedIt ? ""
        : `<button class="reroll-arm-btn" data-ability="${ability}"
              style="${armed === ability ? btnOn : btnOff}">
              ${armed === ability ? "▶ " : ""}${label}
             </button>`;
      const buttons = [
        mkTalent("talent", state.talentRerollSource ?? "Bold / Cautious",
          state.hasTalentReroll, state.talentRerollUsed),
        mkTalent("advisor", state.advisorRerollSource ?? "Advisor",
          state.hasAdvisorReroll, state.advisorRerollUsed),
        mkTalent("testingTheory", state.testingTheorySource ?? "Testing a Theory",
          state.testingTheorySelected, state.testingTheoryRerollUsed),
        mkTalent("system", state.systemRerollSource ?? "System Talent",
          state.hasSystemReroll, state.systemRerollUsed),
        mkTalent("shipTalent", state.shipTalentRerollSource ?? "Ship Talent",
          state.hasShipTalentReroll, state.shipTalentRerollUsed),
        mkTalent("chiefEngineer", "Chief Engineer - Spend 1 Momentum",
          state.hasChiefEngineerReroll, state.chiefEngineerRerollUsed),
        mkTalent("adaptAndExcel", state.adaptAndExcelSource ?? "Adapt and Excel - Suffer 1 Stress",
          state.hasAdaptAndExcelReroll, state.adaptAndExcelRerollUsed),
        mkDet("detReroll", "Spend Determination — Reroll Dice", state.detRerollUsed),
        // Generic reroll — always available once per roll for any talent/trait not listed above
        mkTalent("genericReroll", state.traitRerollSource ?? "Talent / Trait Reroll", true, state.genericRerollUsed),
      ].filter(Boolean).join("");
      // Navigator's complication buy-off is a SPEND, not a reroll — it never arms
      // a die pip, so it sits in its own row rather than joining the reroll list.
      // The guard reads the live complication total, which already subtracts what
      // has been ignored, so the button retires itself once the last complication
      // is bought off. That is what makes it correctly Repeatable with no cap of
      // its own.
      const navigatorBtn = state.hasNavigator && state.navigatorTerrainSelected
        && rollComplicationTotal(state) > 0
        ? `<button class="navigator-ignore-compl-btn" style="${btnOff}">
             ${state.navigatorSource ?? "Navigator"} — Spend 1 Momentum: Ignore a Complication${state.navigatorComplicationsIgnored > 0 ? ` (${state.navigatorComplicationsIgnored} ignored)` : ""}
           </button>`
        : "";
      if (!buttons && !navigatorBtn) return "";
      return `
        <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
          ${buttons ? `
          <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
            letter-spacing:0.08em;margin-bottom:5px;font-family:${LC.font};">
            Available Rerolls
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            ${buttons}
          </div>` : ""}
          ${navigatorBtn ? `
          <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
            letter-spacing:0.08em;margin:${buttons ? "7px" : "0"} 0 5px;font-family:${LC.font};">
            Momentum Spends
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            ${navigatorBtn}
          </div>` : ""}
          ${armed === "detReroll" && !state.detRerollUsed ? `
          <div id="det-reroll-panel" style="padding:6px 0 0;">
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
              ${crewDice.map((d, i) => {
        const fsize = d.value >= 10 ? "9px" : "11px";
        const txtColor = d.crit ? critDieColour() : d.success ? successDieColour() : d.complication ? LC.red : "#aaa";
        return `<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;
                  padding:2px 5px;border:1px solid ${LC.borderDim};border-radius:2px;">
                  <input type="checkbox" class="det-die-cb" value="${i}"
                    style="accent-color:${LC.secondary};" />
                  <span style="font-size:${fsize};font-weight:700;color:${txtColor};">
                    ${d.value}${d.crit ? "★★" : ""}
                  </span></label>`;
      }).join("")}
            </div>
            <button id="det-reroll-btn" disabled
              style="width:100%;padding:4px 8px;
                background:rgba(150,100,255,0.06);border:1px solid ${LC.secondary};
                border-radius:2px;color:${LC.secondary};font-size:9px;font-weight:700;
                letter-spacing:0.05em;font-family:${LC.font};text-transform:uppercase;
                opacity:0.4;cursor:default;transition:all 0.12s;">
              Reroll Selected (0)
            </button>
          </div>` : ""}
        </div>`;
    })() : ""}
      ${tsNote}
      ${csNote}
      ${aimNote}
      ${assistRow}
      ${(state.namedAssistDice?.length > 0) ? `
      <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:4px;font-family:${LC.font};">
          Named Assist Dice${state.hasChiefOfStaff && state.assistRerollsUsed.some(u => !u)
        ? ` · <span style="color:${LC.secondary};">${state.chiefOfStaffSource ?? "Chief of Staff"} — click to reroll</span>`
        : ""}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;">
          ${state.namedAssistDice.map((d, i) => {
          const hint = (state.hasChiefOfStaff && !state.assistRerollsUsed[i])
            ? `${state.chiefOfStaffSource ?? "Chief of Staff"} — free reroll`
            : null;
          return diePipHtml(d, i, "named-assist", hint);
        }).join("")}
        </div>
      </div>` : ""}
      ${apAssistRow}

      ${state.crewFailed && !state.isAssistRoll
      ? `<div style="
            margin:6px 10px;padding:8px 10px;
            background:rgba(180,0,0,0.1);
            border:1px solid ${LC.red};border-left:3px solid ${LC.red};
            border-radius:2px;
            font-size:10px;color:${LC.red};
            font-family:${LC.font};letter-spacing:0.08em;text-transform:uppercase;">
            ✗ ${ASSIST_GATE_NOTE}
          </div>`
      : ""}

      ${sectionHeader(`NPC Ship · ${_systemLabel(state.shipSystemKey)}/${_deptLabel(state.shipDeptKey)} · Target: ${shipTarget} · Focus: 1–${state.shipDept}`)}
      ${!state.shipAssist
        ? `<div style="padding:6px 10px;font-size:9px;color:${LC.textDim};
                 font-family:${LC.font};letter-spacing:0.08em;text-transform:uppercase;">
                 Ship did not assist this roll
               </div>`
        : `${poolRow("NPC Ship", shipDice, "ship")}
                ${rfNote}
                ${cwNote}
                ${state.reservePower
          ? `<div style="font-size:9px;color:${LC.secondary};padding:2px 10px 4px;font-family:${LC.font};">
                      Reserve Power — assist die set to 1 · ship complications count double
                    </div>`
          : ""}
                ${state.communicationsOfficerShipAssistActive
          ? `<div style="font-size:9px;color:${LC.secondary};padding:2px 10px 4px;font-family:${LC.font};">
                      ${state.communicationsOfficerSource ?? "Communications Officer"} - ship assist die counted as 1
                    </div>`
          : ""}
                ${state.advancedSensorsActive
          ? `<div style="font-size:9px;color:${LC.green};padding:2px 10px 4px;font-family:${LC.font};">
                      ★ Advanced Sensor Suites — 2 ship dice rolled
                    </div>`
          : ""}`}

      ${state.hasTechExpertise && !state.techExpertiseUsed
      && (state.shipSystemKey === "computers" || state.shipSystemKey === "sensors")
      && (crewDice.length > 0 || shipDice.length > 0) ? `
      <div id="te-reroll-panel" style="padding:4px 10px 8px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.secondary};font-family:${LC.font};
          text-transform:uppercase;letter-spacing:0.08em;margin-bottom:5px;">
          ${state.techExpertiseSource ?? "Technical Expertise"} — select one die to reroll
        </div>
        <div style="font-size:8px;color:${LC.textDim};font-family:${LC.font};margin-bottom:5px;">
          Choose one die from either pool — crew or ship
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
          ${[...crewDice.map((d, i) => ({ d, i, pool: "crew" })),
    ...shipDice.map((d, i) => ({ d, i, pool: "ship" }))
      .filter(({ d }) => !d.communicationsOfficerForced)].map(({ d, i, pool }) => {
      const fsize = d.value >= 10 ? "9px" : "11px";
      const txtC = d.crit ? critDieColour() : d.success ? successDieColour() : d.complication ? LC.red : "#aaa";
      return `
            <label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;
              padding:2px 5px;border:1px solid ${LC.borderDim};border-radius:2px;">
              <input type="radio" name="te-die-choice" class="te-die-rb"
                value="${pool}:${i}" style="accent-color:${LC.secondary};" />
              <span style="font-size:${fsize};font-weight:700;color:${txtC};">
                ${pool === "ship" ? "Ship " : ""}${d.value}${d.crit ? "★★" : ""}
              </span>
            </label>`;
    }).join("")}
        </div>
        <button id="te-reroll-btn" disabled
          style="width:100%;padding:4px 8px;
            background:rgba(0,200,255,0.06);border:1px solid ${LC.secondary};
            border-radius:2px;color:${LC.secondary};
            font-size:9px;font-weight:700;letter-spacing:0.05em;font-family:${LC.font};
            text-transform:uppercase;opacity:0.4;cursor:default;transition:all 0.12s;">
          Reroll Selected Die
        </button>
      </div>` : ""}

      ${resultSummaryHtml(state)}

    </div>`;
}

// ── Chat card ─────────────────────────────────────────────────────────────────

function buildChatCard(actorName, state) {
  const { crewDice, shipDice, difficulty, crewAttr, crewDept, shipSystems, shipDept, crewQuality,
    officer, officerAttrKey, officerDiscKey,
    stationId,
    assistOfficers, namedAssistDice, apAssistDice, crewAssistDice,
    apAttrKey, apDiscKey, helmOfficer, hasActorAtHelm, helmActorName,
    sheetMode, availableShips, selectedShipIdx,
    complicationRange, shipSystemKey, shipDeptKey, noPoolButton } = state;
  const quality = crewQualityForKey(crewQuality);
  const isOfficerMode = !!officer;
  const stationLabel = STATION_LABELS[stationId] ?? null;
  const crewTarget = crewAttr + crewDept;
  // Ship name from inline selector (sheetMode) or blank when using direct ship actor
  const _selectedShip = (availableShips?.length > 0 && selectedShipIdx >= 0)
    ? availableShips[selectedShipIdx] : null;
  const shipLabel = _selectedShip?.label ?? null;
  // Complication threshold display: range=1 → "20", range=2 → "19–20", etc.
  const _compRange = complicationRange ?? 1;
  const compRangeDisplay = _compRange <= 1 ? "20" : `${21 - _compRange}–20`;
  const shipTarget = shipSystems + shipDept;
  const crewFailed = state.crewFailed ?? false;
  const total = rollSuccessTotal(state);
  const compls = rollComplicationTotal(state);
  const effectiveDifficulty = taskDifficulty(state);
  const passed = total >= effectiveDifficulty;
  const resourceProfile = _rollResourceProfile(state);
  const traitPoolBonus = passed
    ? Math.max(0, Number(resourceProfile.generatedPool === "threat" ? state.traitBonusThreat : state.traitBonusMomentum) || 0)
    : 0;
  const flightBonus = flightControllerBonusMomentum(state, passed);
  const chiefMedicalBonus = chiefMedicalOfficerBonusMomentum(state, passed);
  const packTacticsBonus = packTacticsBonusMomentum(state, passed);
  const momentum = Math.max(0, total - effectiveDifficulty) + traitPoolBonus + flightBonus + chiefMedicalBonus + packTacticsBonus;
  const generatedPoolLabel = resourceProfile.generatedPool === "threat"
    ? "Threat"
    : resourceProfile.momentumLabel;
  const passColor = passed ? LC.green : LC.red;
  const passText = passed ? "✓ SUCCESS" : "✗ FAILURE";
  const callOutTargetsPotential = callOutTargetsBonusMomentum(state, true);
  const planOfActionPotential = planOfActionBonusMomentum(state.appliedTraitEffects ?? [], state.officer ? game.actors.get(state.officer.id) : null);
  const flightControllerPotential = flightControllerBonusMomentum(state, true);
  const chiefMedicalPotential = chiefMedicalOfficerBonusMomentum(state, true);
  const packTacticsPotential = packTacticsBonusMomentum(state, true);
  const packTacticsNames = packTacticsSources(state);

  const diceRow = (dice, target) => `
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:2px;">
      ${dice.map(d => {
    const isSuccessComplication = !!d.success && !!d.complication && !d.crit;
    const txtColor = d.crit ? critDieColour()
      : isSuccessComplication ? LC.red
        : d.success ? successDieColour()
          : d.complication ? LC.red
            : "#aaaaaa";
    const tip = `${d.value}${d.crit ? " (CRIT)" : d.success ? " (success)" : ""}${d.complication ? " (COMPLICATION)" : ""}`;
    const lbl = d.crit
      ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0;">
              <span style="font-size:7px;letter-spacing:-1px;color:${txtColor};">★★</span>
              <span style="font-size:11px;">${d.value}</span>
             </span>`
      : isSuccessComplication
        ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0;">
                 <span style="font-size:8px;letter-spacing:-1px;color:${successDieColour()};">*</span>
                 <span style="font-size:11px;">${d.value}</span>
               </span>`
        : `<span style="font-size:11px;">${d.value}</span>`;
    return `
          <span title="${tip}" style="
            position:relative;display:inline-flex;align-items:center;justify-content:center;
            width:32px;height:32px;vertical-align:middle;">
            <img src="icons/svg/d20-grey.svg"
              style="position:absolute;top:0;left:0;width:32px;height:32px;
                opacity:0.2;pointer-events:none;" alt="" />
            <span style="position:relative;z-index:1;color:${txtColor};
              font-weight:700;font-family:${LC.font};
              text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;">
              ${lbl}
            </span>
          </span>`;
  }).join("")}
    </div>`;

  const summaryTitle = `${state.taskLabel ? `${state.taskLabel} — ` : sheetMode ? "Task Roll — " : "NPC Task Roll — "}${actorName}`;
  const summaryBody = `
      ${state.taskContext ? `
      <div style="padding:2px 10px 4px;background:rgba(255,153,0,0.06);
        border-bottom:1px solid ${LC.borderDim};
        font-size:9px;color:${LC.textDim};font-family:${LC.font};
        letter-spacing:0.06em;text-transform:uppercase;">
        ${state.taskContext}
      </div>` : ""}

      <div style="padding:6px 10px;">
        ${stationLabel ? `
        <div style="font-size:8px;color:${LC.primary};font-family:${LC.font};
          letter-spacing:0.12em;text-transform:uppercase;font-weight:700;margin-bottom:2px;">
          ${stationLabel}
        </div>` : ""}
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;">
          ${isOfficerMode
      ? `${officer.name} · ${ATTR_LABELS[officerAttrKey] ?? officerAttrKey}+${DISC_LABELS[officerDiscKey] ?? officerDiscKey} (target: ${crewTarget})`
      : `Crew · ${quality.label} (target: ${crewTarget})`}
        </div>
        <div>${diceRow(crewDice, crewTarget)}</div>
        ${(() => {
      const rerollNotes = [
        state.determinationAutoUsed ? "Determination (auto-1)" : null,
        state.detRerollUsed ? "Determination (reroll)" : null,
        state.talentRerollUsed ? (state.talentRerollSource ?? "Talent Reroll") : null,
        state.advisorRerollUsed ? (state.advisorRerollSource ?? "Advisor") : null,
        state.testingTheoryRerollUsed ? (state.testingTheorySource ?? "Testing a Theory") : null,
        state.systemRerollUsed ? (state.systemRerollSource ?? "System Talent Reroll") : null,
        state.techExpertiseUsed ? (state.techExpertiseSource ?? "Technical Expertise") : null,
        state.proceduralUsed ? "Procedural Compliance (auto-success)" : null,
        state.hasAutoSuccessTrade ? "Auto-Success Trade (−1 die, +1 success)" : null,
        state.persistentUsed ? "Persistent (+1 success, +1 complication)" : null,
        state.showOffSelected ? `${state.showOffSource ?? "Show-Off"} (+1 Difficulty, +2 bonus Momentum on success)` : null,
        state.testingTheorySelected ? `${state.testingTheorySource ?? "Testing a Theory"} (free d20, one reroll${state.hasTheoryIntoPractice ? ", +2 bonus Momentum on success" : ""})` : null,
        (state.extraActionDifficulty > 0) ? "Extra Major Action (+1 Difficulty)" : null,
        state.meticulousUsed ? `${state.meticulousSource ?? "Meticulous"} (die set to 1, +1 interval)` : null,
        state.percussiveMaintenanceUsed ? `${state.percussiveMaintenanceSource ?? "Percussive Maintenance"} (+1 Threat, Daring for Control, -1 interval on success)` : null,
        callOutTargetsPotential > 0 ? `Call Out Targets (+${callOutTargetsPotential} bonus Momentum on success)` : null,
        planOfActionPotential > 0 ? `Plan of Action (+${planOfActionPotential} bonus Momentum on success)` : null,
        flightControllerPotential > 0 ? `Flight Controller (+${flightControllerPotential} bonus Momentum on success)` : null,
        chiefMedicalPotential > 0 ? `Chief Medical Officer (+${chiefMedicalPotential} bonus Momentum on success)` : null,
        packTacticsPotential > 0
          ? `Pack Tactics${packTacticsNames.length ? ` (${packTacticsNames.join(", ")})` : ""} `
            + `(+${packTacticsPotential} bonus Momentum on success)`
          : null,
        state.hasChiefOfStaff ? (state.chiefOfStaffSource ?? "Chief of Staff") : null,
        state.shipTalentRerollUsed ? (state.shipTalentRerollSource ?? "Ship Talent Reroll") : null,
        state.hasPiercingSalvo ? "Piercing Salvo (offered on a hit — 2 Momentum for Piercing)" : null,
        state.multiTaskingActive ? "Multi-Tasking (Conn)" : null,
        state.flightControllerActive ? "Flight Controller (Conn)" : null,
        state.navigatorActive ? `${state.navigatorSource ?? "Navigator"} (Conn)` : null,
        (state.navigatorComplicationsIgnored ?? 0) > 0
          ? `${state.navigatorSource ?? "Navigator"}: spent ${state.navigatorComplicationsIgnored} Momentum to ignore `
            + `${state.navigatorComplicationsIgnored} complication${state.navigatorComplicationsIgnored > 1 ? "s" : ""}`
          : null,
        state.chiefEngineerRerollUsed ? "Chief Engineer (1 Momentum reroll)" : null,
        state.adaptAndExcelRerollUsed ? `${state.adaptAndExcelSource ?? "Adapt and Excel"} (Stress reroll)` : null,
      ].filter(Boolean).join(" · ");
      return rerollNotes
        ? `<div style="font-size:8px;color:${LC.secondary};font-family:${LC.font};
                letter-spacing:0.06em;margin-top:2px;padding-top:2px;
                border-top:1px solid ${LC.borderDim};">
                ✦ ${rerollNotes}
               </div>`
        : "";
    })()}
      </div>

      ${(assistOfficers ?? []).map((ao, idx) => {
      const die = (namedAssistDice ?? [])[idx];
      if (!die) return "";
      const aoKind = ao.type === "direct" ? "Direct"
        : ao.type === "methodical-planning" ? "Methodical Planning"
          : "Assisting";
      const aoIcon = ao.type === "direct" ? "🎖️"
        : ao.type === "methodical-planning" ? "📋"
          : "🤝";
      const aoAttrVal = ao.stats ? (ao.stats.attributes[ao.attrKey] ?? null) : null;
      const aoDiscVal = ao.stats ? (ao.stats.disciplines[ao.discKey] ?? null) : null;
      const aoTarget = (aoAttrVal !== null && aoDiscVal !== null) ? aoAttrVal + aoDiscVal : crewTarget;
      return `
      <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;">
          ${aoIcon} ${ao.name} (${aoKind})${ao.stats
          ? ` · ${ATTR_LABELS[ao.attrKey] ?? ao.attrKey}+${DISC_LABELS[ao.discKey] ?? ao.discKey} (target: ${aoTarget})`
          : ""}
        </div>
        <div>${diceRow([die], aoTarget)}</div>
      </div>`;
    }).join("")}

      ${(apAssistDice ?? []).length > 0 ? (() => {
      const apAttrVal = helmOfficer ? (helmOfficer.attributes?.[apAttrKey] ?? null) : null;
      const apDiscVal = helmOfficer ? (helmOfficer.disciplines?.[apDiscKey] ?? null) : null;
      const apTarget = (apAttrVal !== null && apDiscVal !== null) ? apAttrVal + apDiscVal : crewTarget;
      const apDisplayName = helmOfficer?.name ?? (hasActorAtHelm ? helmActorName : null);
      return `
      <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;">
          ⚡ ${apDisplayName ? `${apDisplayName} — ` : ""}Helm Assist (Attack Pattern)${helmOfficer
          ? ` · ${ATTR_LABELS[apAttrKey] ?? apAttrKey}+${DISC_LABELS[apDiscKey] ?? apDiscKey} (target: ${apTarget})`
          : hasActorAtHelm
            ? ` · ${ATTR_LABELS[apAttrKey] ?? apAttrKey}+${DISC_LABELS[apDiscKey] ?? apDiscKey} (target: ${apTarget})`
            : ` (crew quality, target: ${apTarget})`}
        </div>
        <div>${diceRow(apAssistDice, apTarget)}</div>
      </div>`;
    })() : ""}

      ${(crewAssistDice ?? []).length > 0 ? `
      <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;">
          🤝 ${crewAssistDice.some(d => d.squad) ? "Crew / Squad Assist" : "Crew Assist"} (target: ${crewTarget})
        </div>
        <div>${diceRow(crewAssistDice, crewTarget)}</div>
      </div>` : ""}

      <div style="padding:6px 10px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <span>${shipLabel ? `${shipLabel} — ` : ""}Ship${shipSystemKey && shipDeptKey ? ` · ${_systemLabel(shipSystemKey)}+${_deptLabel(shipDeptKey)}` : ""} (target: ${shipTarget})</span>
          ${state.hasAdvancedSensors && state.advancedSensorsActive ? `<span style="color:${LC.green};font-size:8px;">★ Advanced Sensor Suites</span>` : ""}
          ${state.reservePower ? `<span style="color:${LC.secondary};font-size:8px;">⚡ Reserve Power</span>` : ""}
        </div>
        ${!state.shipAssist
      ? `<div style="font-size:9px;color:${LC.textDim};letter-spacing:0.06em;padding:2px 0;">
                Ship did not assist this roll
              </div>`
      : `<div>
            ${state.communicationsOfficerShipAssistActive ? `<div style="font-size:8px;color:${LC.secondary};letter-spacing:0.06em;margin-bottom:3px;">${state.communicationsOfficerSource ?? "Communications Officer"} - ship assist die counted as 1</div>` : ""}
            ${diceRow(shipDice, shipTarget)}
          </div>`}
      </div>

      ${crewFailed && !state.isAssistRoll ? `
      <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
        font-family:${LC.font};font-size:9px;color:${LC.red};letter-spacing:0.06em;text-transform:uppercase;">
        ✗ ${ASSIST_GATE_NOTE}
      </div>` : ""}

      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:4px;
        padding:6px 10px;border-top:1px solid ${LC.borderDim};">
        ${[
      ["Successes", total, LC.tertiary],
      ["Difficulty", effectiveDifficulty, LC.text],
      [generatedPoolLabel, momentum, momentum > 0 ? LC.secondary : LC.textDim],
      ["Complic.", compls, compls > 0 ? LC.red : LC.textDim],
      ["Comp. Range", compRangeDisplay, _compRange > 1 ? LC.red : LC.textDim],
    ].map(([lbl, val, col]) => `
          <div style="text-align:center;">
            <div style="font-size:8px;color:${LC.textDim};text-transform:uppercase;
              letter-spacing:0.08em;">${lbl}</div>
            <div style="font-size:${typeof val === "string" ? "11" : "16"}px;font-weight:700;color:${col};">${val}</div>
          </div>`).join("")}
      </div>

      <div style="text-align:center;padding:5px 10px;
        border-top:1px solid ${LC.borderDim};
        font-size:12px;font-weight:700;letter-spacing:0.12em;
        color:${passColor};text-transform:uppercase;">
        ${passText}
        ${momentum > 0 ? `<span style="font-size:9px;color:${LC.secondary};font-weight:400;
          margin-left:6px;">+${momentum} ${generatedPoolLabel}</span>` : ""}
        ${compls > 0 ? `<span style="font-size:9px;color:${LC.red};font-weight:400;
          margin-left:6px;">${compls} Complication${compls > 1 ? "s" : ""}!</span>` : ""}
      </div>
      ${momentum > 0 && !noPoolButton && state.autoBanked ? `
      <div style="padding:4px 8px 6px;border-top:1px solid ${LC.borderDim};
        text-align:center;font-family:${LC.font};font-size:10px;
        color:${resourceProfile.generatedPool === "threat" ? LC.primary : LC.secondary};letter-spacing:0.06em;">
        ${state.playerMode ? "💫" : "⚡"} +${state.trackerBanked ?? momentum} ${state.playerMode ? "Momentum" : "Threat"} banked to pool${(state.trackerFloat ?? 0) > 0 ? ` · ${state.trackerFloat} floating (see tracker)` : ""}
      </div>` : (momentum > 0 && !noPoolButton ? `
      <div style="padding:4px 8px 6px;border-top:1px solid ${LC.borderDim};">
        <button class="sta2e-add-to-pool"
          data-pool="${resourceProfile.generatedPool}"
          data-amount="${momentum}"
          data-token-id=""
          style="width:100%;padding:5px 8px;background:rgba(0,0,0,0.25);
            border:1px solid ${LC.primary};border-radius:2px;cursor:pointer;
            font-family:${LC.font};font-size:10px;font-weight:700;
            color:${LC.primary};letter-spacing:0.06em;text-align:center;">
          ${state.playerMode ? "💫" : "⚡"} +${momentum} ${state.playerMode ? "Momentum" : "Threat"} → Pool
        </button>
      </div>` : "")}`;

  return lcarsChatCard({
    title: summaryTitle,
    accent: LC.primary,
    body: summaryBody,
    legacy: () => `
    <div style="background:${LC.bg};border:1px solid ${LC.border};
      border-radius:3px;overflow:hidden;font-family:${LC.font};">
      <div style="background:${LC.primary};color:${LC.bg};
        font-size:9px;font-weight:700;letter-spacing:0.15em;
        text-transform:uppercase;padding:3px 10px;">
        ${summaryTitle}
      </div>${summaryBody}
    </div>`,
  });
}

/**
 * Build the interactive LCARS "Working Results" chat card for player-ship rolls.
 * All interactive buttons carry the full rollData in data-payload so each click
 * posts a new self-contained card (stateless chain-card pattern).
 *
 * @param {object} rollData - Serialisable roll state (from _postPlayerRollToChat).
 * @returns {string} HTML string.
 */
export function buildPlayerRollCardHtml(rollData) {
  // The rolling actor's Sheet Skin (stamped by openNpcRoller) dresses the card,
  // on every client and through every rebuild, since rebuilds spread rollData.
  return withLcTheme(rollData?.skinTheme, () => _buildPlayerRollCardHtml(rollData));
}

function _buildPlayerRollCardHtml(rollData) {
  const {
    taskLabel, taskContext: rawTaskContext, officerName: rawOfficerName, difficulty: baseDifficulty,
    crewDice, shipDice, crewAssistDice, apAssistDice, namedAssistDice,
    crewFailed, shipTarget,
    pendingAssists,
    hasTalentReroll, talentRerollUsed, talentRerollSource,
    hasAdvisorReroll, advisorRerollUsed, advisorRerollSource,
    testingTheorySelected, testingTheoryRerollUsed, testingTheorySource,
    hasSystemReroll, systemRerollUsed, systemRerollSource,
    hasShipTalentReroll, shipTalentRerollUsed, shipTalentRerollSource,
    detRerollUsed, genericRerollUsed,
    hasChiefEngineerReroll, chiefEngineerRerollUsed,
    hasAdaptAndExcelReroll, adaptAndExcelRerollUsed, adaptAndExcelSource,
    hasMakeYourOwnLuck, makeYourOwnLuckUsed, makeYourOwnLuckSource,
    hasTargetingSolution, tsChoice, tsRerollUsed,
    hasCalibratesensors, csRerollUsed,
    aimRerolls, aimRerollsUsed,
    weaponContext, groundMode, groundIsNpc, noPoolButton,
    officerAttrKey, officerDiscKey, crewTarget, crewQuality,
    complicationRange, shipName, shipSystemKey, shipDeptKey,
    hasAdvancedSensors, advancedSensorsActive, sheetMode,
    communicationsOfficerShipAssistActive, communicationsOfficerSource,
    hasTechExpertise, techExpertiseUsed, techExpertiseSource,
    isAssistRoll, assistOfficerName, assistApplied, playerMode,
    confirmed, confirmedSuccesses, confirmedMomentum, confirmedPassed,
    persistentUsed, persistentAutoSuccesses, persistentAutoComplications,
  } = rollData;
  const difficulty = taskDifficulty({ ...rollData, difficulty: baseDifficulty });

  const compRangeDisplay = (complicationRange ?? 1) <= 1 ? "20" : `${21 - (complicationRange ?? 1)}–20`;

  const totalSuccesses = rollSuccessTotal(rollData);
  const contextLeftLabel = rawTaskContext || rawOfficerName || "";
  const contextRightLabel = `Comp Range ${compRangeDisplay}`;
  const taskContext = null;
  const officerName = (contextLeftLabel || contextRightLabel)
    ? `<span style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;">
         <span style="text-align:left;min-width:0;color:${LC.textDim};">${contextLeftLabel}</span>
         <span style="text-align:right;white-space:nowrap;flex-shrink:0;color:${LC.textDim};">${contextRightLabel}</span>
       </span>`
    : null;
  const displaySuccesses = confirmed ? (confirmedSuccesses ?? totalSuccesses) : totalSuccesses;
  const effectiveDifficulty = taskDifficulty(rollData);
  const passed = confirmed ? !!confirmedPassed : rollPassed(rollData);
  const succeedAtCost = !!rollData.succeedAtCost;
  const resourceProfile = _rollResourceProfile(rollData);
  const traitPoolBonus = passed
    ? Math.max(0, Number(resourceProfile.generatedPool === "threat" ? rollData.traitBonusThreat : rollData.traitBonusMomentum) || 0)
    : 0;
  const flightBonus = flightControllerBonusMomentum(rollData, passed);
  const chiefMedicalBonus = chiefMedicalOfficerBonusMomentum(rollData, passed);
  const packTacticsBonus = packTacticsBonusMomentum(rollData, passed);
  const displayMomentum = confirmed
    ? (confirmedMomentum ?? Math.max(0, totalSuccesses - effectiveDifficulty) + traitPoolBonus + flightBonus + chiefMedicalBonus + packTacticsBonus)
    : Math.max(0, totalSuccesses - effectiveDifficulty) + traitPoolBonus + flightBonus + chiefMedicalBonus + packTacticsBonus;
  const passColor = passed ? LC.green : LC.red;
  const finalResultLabel = succeedAtCost ? "Success at Cost" : passed ? "Success" : "Failed";
  const callOutTargetsPotential = callOutTargetsBonusMomentum(rollData, true);
  const planOfActionPotential = planOfActionBonusMomentum(rollData.appliedTraitEffects ?? [], game.actors.get(rollData.officerActorId ?? rollData.actorId));
  const flightControllerPotential = flightControllerBonusMomentum(rollData, true);
  const chiefMedicalPotential = chiefMedicalOfficerBonusMomentum(rollData, true);
  const packTacticsPotential = packTacticsBonusMomentum(rollData, true);
  const packTacticsNames = packTacticsSources(rollData);
  const generatedPool = resourceProfile.generatedPool;
  const poolLabel = generatedPool === "threat" ? "Threat" : resourceProfile.momentumLabel;
  const poolColor = displayMomentum > 0 ? LC.secondary : LC.textDim;
  const totalComplications = Math.max(0, allRolledDice(rollData)
    .filter(d => d.complication).length
    + autoComplications(rollData)
    + succeedAtCostComplications(rollData)
    - complicationsIgnored(rollData));
  // ── TNG LCARS frame ──────────────────────────────────────────────────────
  // Spine, top elbow, notched results bar and edge ticks. Opting in is a CLASS on
  // the root, not a data-theme selector in the stylesheet: every other era is then
  // out of reach of those rules, and opting one in later is this line rather than
  // a CSS rewrite. See styles/task-card.css.
  const lcarsFrame = getActiveLcThemeKey() === "lcars-tng";

  // Buttons read as filled LCARS keys inside the frame and stay outlined outside
  // it. Only the two colour declarations move — padding, font size and border
  // width stay written at each site, so the non-frame card renders as it always
  // did. _armCardSelection owns these same two properties while a reroll is
  // armed, which is why they are inline here and never in the stylesheet.
  const btnFill = (accent, tint) => lcarsFrame
    ? `background:${accent};color:${LC.bg};`
    : `background:${tint};color:${accent};`;

  const completedPoolButton = confirmed && displayMomentum > 0 && !noPoolButton
    ? (rollData.autoBanked
        ? ""
        : `<button class="sta2e-add-to-pool"
            data-pool="${generatedPool}"
            data-amount="${displayMomentum}"
            data-token-id="${rollData.tokenId ?? ""}"
            style="width:100%;${btnFill(LC.secondary, "rgba(0,0,0,0.25)")}
              border:2px solid ${LC.secondary};cursor:pointer;
              font-family:${LC.font};font-size:11px;font-weight:700;
              letter-spacing:0.06em;text-align:center;">
            Add ${poolLabel} to Pool (+${displayMomentum})
          </button>`)
    : "";

  // Inline dice-row renderer (matches buildChatCard style)
  // poolKey tags each die so in-card reroll selection can find it (see wireCardDieSelection).
  // opts.size / opts.fontSize let the slim skin draw the same die markup smaller;
  // the defaults reproduce the classic 32px die byte-for-byte.
  const diceRow = (dice, poolKey = "crew", opts = {}) => {
    const dieSize  = opts.size ?? 32;
    const dieFont  = opts.fontSize ?? 11;
    const critFont = Math.max(6, dieFont - 4);
    const scFont   = Math.max(6, dieFont - 3);
    if (!dice || dice.length === 0) return `<span style="font-size:9px;color:${LC.textDim};">—</span>`;
    return `<div style="display:flex;flex-wrap:wrap;gap:2px;justify-content:center;">
      ${dice.map((d, i) => {
      const isSuccessComplication = !!d.success && !!d.complication && !d.crit;
      const txtColor = d.crit ? critDieColour() : isSuccessComplication ? LC.red : d.success ? successDieColour() : d.complication ? LC.red : "#aaaaaa";
      const lbl = d.crit
        ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0;">
               <span style="font-size:${critFont}px;letter-spacing:-1px;color:${txtColor};">★★</span>
               <span style="font-size:${dieFont}px;">${d.value}</span>
             </span>`
        : isSuccessComplication
          ? `<span style="display:flex;flex-direction:column;align-items:center;line-height:1;gap:0;">
                 <span style="font-size:${scFont}px;letter-spacing:-1px;color:${successDieColour()};">*</span>
                 <span style="font-size:${dieFont}px;">${d.value}</span>
               </span>`
          : `<span style="font-size:${dieFont}px;">${d.value}</span>`;
      return `<span class="sta2e-card-die" data-pool="${poolKey}" data-index="${i}"
          style="position:relative;display:inline-flex;align-items:center;
            justify-content:center;width:${dieSize}px;height:${dieSize}px;vertical-align:middle;
            border-radius:3px;">
          <img src="icons/svg/d20-grey.svg"
            style="position:absolute;top:0;left:0;width:${dieSize}px;height:${dieSize}px;opacity:0.2;pointer-events:none;
              transition:opacity 0.12s, filter 0.12s;" alt=""/>
          <span style="position:relative;z-index:1;color:${txtColor};font-weight:700;
            font-family:${LC.font};text-shadow:0 1px 2px rgba(0,0,0,0.9);pointer-events:none;">
            ${lbl}
          </span>
        </span>`;
    }).join("")}
    </div>`;
  };

  const isShipAssistCrewRoll = !!(isAssistRoll && !playerMode && !groundMode && shipSystemKey && shipDeptKey);
  const hasOfficerRollLabel = !!(rawOfficerName && officerAttrKey && officerDiscKey);
  const quality = crewQuality ? crewQualityForKey(crewQuality) : null;
  const crewDiceHeading = isShipAssistCrewRoll
    ? `${_systemLabel(shipSystemKey)} + ${_deptLabel(shipDeptKey)}${crewTarget != null ? ` (target: ${crewTarget})` : ""}`
    : hasOfficerRollLabel
      ? `${ATTR_LABELS[officerAttrKey] ?? officerAttrKey} + ${DISC_LABELS[officerDiscKey] ?? officerDiscKey}${crewTarget != null ? ` (target: ${crewTarget})` : ""}`
      : `${quality && !playerMode ? `Crew · ${quality.label}` : "Crew Dice"}${crewTarget != null ? ` (target: ${crewTarget})` : ""}`;

  // Assist dice rolled at the crew target: a squad's other members, or plain crew assists.
  const crewAssistHeading = `${(crewAssistDice ?? []).some(d => d.squad)
    ? (rollData.squadRoll?.kind === "ship" ? "Squadron Assist" : "Squad Assist")
    : "Crew Assist"}${crewTarget != null ? ` (target: ${crewTarget})` : ""}`;

  const p = encodeURIComponent(JSON.stringify(rollData));
  // Include the edit action in stored card HTML so the GM sees it even when a
  // player created or rerolled the card. Non-GM clients remove it at render time.
  const canGmEditCard = !confirmed && !isAssistRoll;

  // Determine if Bold/Cautious reroll is valid:
  // Bold (Disc)    — requires at least 1 Threat added to the GM pool during this roll.
  // Cautious (Disc) — requires at least 1 Momentum spent during this roll.
  // When interactive payment is off we fall back to always-valid (no way to verify resource).
  const interactiveActive = game.settings.get("sta2e-toolkit", "interactiveDicePayment");
  const _spent = rollData.paymentSpent ?? {};
  // `size` lets the slim skin draw smaller pips; 21 reproduces the classic token.
  const renderResourceTokens = (label, count, type, color, size = 21) => {
    const numeric = Number(count ?? 0);
    const total = Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
    if (!total) return "";
    const src = type === "momentum"
      ? "modules/sta2e-toolkit/assets/momentum.svg"
      : "modules/sta2e-toolkit/assets/threat.svg";
    const tokens = Array.from({ length: total }, () => `
        <img src="${src}" alt="" title="${label}"
          style="width:${size}px;height:${size}px;border-radius:50%;object-fit:contain;
            filter:drop-shadow(0 0 2px ${color});flex:0 0 auto;" />`).join("");
    return `<span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:nowrap;">
        <span style="font-size:9px;color:${LC.textDim};font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${label}</span>
        <span aria-label="${total} ${label}" style="display:inline-flex;align-items:center;gap:3px;flex-wrap:wrap;">${tokens}</span>
      </span>`;
  };
  const resourcesGainedBlock = confirmed && displayMomentum > 0 && !noPoolButton
    ? `<div style="padding:4px 10px 5px;border-top:1px solid ${LC.borderDim};">
        <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;">Resources Gained</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
          ${renderResourceTokens(poolLabel, displayMomentum, groundIsNpc ? "threat" : "momentum", LC.secondary)}
          ${rollData.autoBanked ? `<span style="font-size:9px;color:${LC.textDim};letter-spacing:0.06em;text-transform:uppercase;">
            ${rollData.trackerBanked ?? displayMomentum} banked to pool${(rollData.trackerFloat ?? 0) > 0 ? ` · ${rollData.trackerFloat} floating` : ""}
          </span>` : ""}
        </div>
      </div>`
    : "";
  const _talentName = (talentRerollSource ?? "").toLowerCase();
  const _isBold     = _talentName.includes("bold");
  const _isCautious = _talentName.includes("cautious");
  // Bold needs threat added; Cautious needs momentum spent; unknown talent accepts either.
  const spentResources = _isBold
    ? (_spent.threat ?? 0) > 0
    : _isCautious
      ? (_spent.momentum ?? 0) > 0
      : ((_spent.momentum ?? 0) > 0 || (_spent.threat ?? 0) > 0 || (_spent.personalThreat ?? 0) > 0);
  const talentRerollValid = hasTalentReroll && (!interactiveActive || spentResources);
  const anyRerollUsed = !!(
    talentRerollUsed || advisorRerollUsed || testingTheoryRerollUsed || systemRerollUsed || shipTalentRerollUsed
    || detRerollUsed || genericRerollUsed || tsRerollUsed || csRerollUsed
    || techExpertiseUsed || chiefEngineerRerollUsed || adaptAndExcelRerollUsed
    || ((aimRerollsUsed ?? 0) > 0)
  );
  const failedOwnLuckDice = (crewDice ?? [])
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => !d.success);
  const showMakeYourOwnLuck = !!hasMakeYourOwnLuck
    && !makeYourOwnLuckUsed
    && !anyRerollUsed
    && !confirmed
    && !isAssistRoll
    && failedOwnLuckDice.length > 0
    && crewTarget != null;

  // Reroll abilities that still have charges.
  // `label` is the ability name, and is what data-ability-label carries into
  // the armed tray hint; `labelShort` is the full effect, kept as the button
  // tooltip; `cost` is the optional small second line under the name in the
  // two-column grid — set only where the effect is not a plain "Reroll a Die".
  const rerollButtons = makeYourOwnLuckUsed ? [] : [
    talentRerollValid && !talentRerollUsed ? { ability: "talent", label: talentRerollSource ?? "Bold / Cautious", labelShort: "Reroll a Die" } : null,
    hasAdvisorReroll && !advisorRerollUsed ? { ability: "advisor", label: advisorRerollSource ?? "Advisor", labelShort: "Reroll a Die" } : null,
    testingTheorySelected && !testingTheoryRerollUsed ? { ability: "testingTheory", label: testingTheorySource ?? "Testing a Theory", labelShort: "Reroll a Die" } : null,
    hasSystemReroll && !systemRerollUsed ? { ability: "system", label: systemRerollSource ?? "System Talent", labelShort: "Reroll a Die" } : null,
    hasShipTalentReroll && !shipTalentRerollUsed ? { ability: "shipTalent", label: shipTalentRerollSource ?? "Ship Talent", labelShort: "Reroll a Die" } : null,
    !detRerollUsed ? { ability: "detReroll", label: "Spend Determination", labelShort: "Reroll Dice", cost: "Multiple dice" } : null,
    hasTargetingSolution && tsChoice !== "system" && !tsRerollUsed
      ? { ability: "ts", label: "Targeting Solution", labelShort: "Reroll a Die" } : null,
    hasCalibratesensors && !csRerollUsed ? { ability: "cs", label: "Calibrate Sensors", labelShort: "Reroll a Die" } : null,
    hasTechExpertise && !techExpertiseUsed
      && (shipSystemKey === "computers" || shipSystemKey === "sensors")
      ? { ability: "techExpertise", label: techExpertiseSource ?? "Technical Expertise", labelShort: "Reroll a Die (Crew or Ship)", cost: "Crew or ship" } : null,
    hasChiefEngineerReroll && !chiefEngineerRerollUsed
      ? { ability: "chiefEngineer", label: "Chief Engineer", labelShort: "Spend 1 Momentum - Reroll a Die", cost: "1 Momentum" } : null,
    hasAdaptAndExcelReroll && !adaptAndExcelRerollUsed
      ? { ability: "adaptAndExcel", label: adaptAndExcelSource ?? "Adapt and Excel", labelShort: "Suffer 1 Stress - Reroll a Die", cost: "1 Stress" } : null,
    (aimRerolls ?? 0) > (aimRerollsUsed ?? 0) ? { ability: "aim", label: `Aim (${(aimRerolls ?? 0) - (aimRerollsUsed ?? 0)} remaining)`, labelShort: "Reroll a Die" } : null,
    !genericRerollUsed ? { ability: "genericReroll", label: "Talent / Trait Reroll", labelShort: "Reroll a Die" } : null,
  ].filter(Boolean);

  // Button face for one reroll entry. Two columns leave ~half the width, so the
  // name gets the line and the cost (when there is one) a small line beneath;
  // the full effect stays in the tooltip. Both skins render the same body.
  const rerollButtonBody = rb => `
        <span class="sta2e-rr-name">${rb.label}</span>${rb.cost
          ? `<span class="sta2e-rr-cost">${rb.cost}</span>` : ""}`;

  // The results bar heads the block below the dice, and is the frame's stand-in
  // for the classic header: same accent and the same three labels, so a confirmed
  // card turns the whole bar pass/fail coloured. Uses rollData.officerName rather
  // than the `officerName` local, which is an HTML blob (see the slim skin's note).
  const frameBarAccent = confirmed ? passColor : (isAssistRoll ? LC.secondary : LC.primary);
  const frameBarLabel = isAssistRoll
    ? `Assist Roll — ${assistOfficerName ?? rollData.officerName ?? "Officer"}`
    : `${taskLabel || "Task Roll"} — ${confirmed ? finalResultLabel : "Working"}`;

  // Confirm / resolve button label
  const confirmLabel = weaponContext
    ? `${totalSuccesses >= (difficulty ?? 0) ? "Resolve HIT" : "Resolve MISS"} (${totalSuccesses} succ.)`
    : `Confirm Results (${totalSuccesses} success${totalSuccesses !== 1 ? "es" : ""})`;

  // Succeed at Cost — offered instead of taking the failure. One click resolves
  // the task as a success and adds one complication; it shares the confirm handler.
  const showSucceedAtCost = canSucceedAtCost(rollData);
  const succeedAtCostLabel = weaponContext
    ? "Hit at Cost (+1 Complication)"
    : "Succeed at Cost (+1 Complication)";

  // ── Slim LCARS skin ────────────────────────────────────────────────────────
  // Same content, tighter chrome. The view is assembled inside this branch on
  // purpose: six of its fields are computed inline inside the classic template
  // below, so building them unconditionally would run — and risk throwing in —
  // new code on the classic path, which must stay byte-identical.
  //
  // The TOS, TMP, TNG, ENT, Klingon and Romulan eras have their own skins (task-card-tos.js,
  // task-card-tmp.js, task-card-tng.js, task-card-ent.js, task-card-klingon.js,
  // task-card-romulan.js) fed the same view. They take precedence
  // over taskCardStyle, so under lcars-tng the classic card's spine frame
  // (lcarsFrame below) is no longer reached.
  let cardStyle = "classic";
  try { cardStyle = game.settings.get(MODULE, "taskCardStyle") ?? "classic"; } catch { /* pre-init */ }
  const tosSkin = getActiveLcThemeKey() === "tos-panel";
  const tmpSkin = ["tmp-console", "tmp-monitor"].includes(getActiveLcThemeKey());
  // lcars-tng and lcars-fc (First Contact) — BRACKET_THEME_KEYS in lcars-theme.js.
  const tngSkin = isBracketTheme(getActiveLcThemeKey());
  const entSkin = isEntTheme(getActiveLcThemeKey());
  const klingonSkin = isKlingonTheme(getActiveLcThemeKey());
  const romulanSkin = isRomulanTheme(getActiveLcThemeKey());
  if (cardStyle === "slim" || tosSkin || tmpSkin || tngSkin || entSkin || klingonSkin || romulanSkin) {
    const showShipBlock = (shipDice ?? []).length > 0;
    const skinView = ({
      rollData, diceRow, renderResourceTokens, p,
      headerAccent: confirmed ? passColor : (isAssistRoll ? LC.secondary : LC.primary),
      passColor, passed, finalResultLabel,
      contextLeftLabel, contextRightLabel,
      crewDiceHeading, crewAssistHeading,
      interactiveActive, showMakeYourOwnLuck, rerollButtons, rerollButtonBody,
      canGmEditCard, confirmLabel,
      succeedAtCostButton: { visible: showSucceedAtCost, label: succeedAtCostLabel },

      shipDiceHeading: [
        shipName ?? null,
        (shipSystemKey && shipDeptKey)
          ? `${_systemLabel(shipSystemKey)} + ${_deptLabel(shipDeptKey)}`
          : "Ship",
        `(target: ${shipTarget ?? "—"})`,
      ].filter(Boolean).join(" · "),

      namedAssistBlocks: (namedAssistDice ?? []).map(d => ({
        die: d,
        heading: `${d.officerName ?? "Assist"} — Assist Die`,
        subHeading: ((d.shipSystemKey && d.shipDeptKey) || (d.attrKey && d.discKey))
          ? [
              d.shipName ?? null,
              (d.shipSystemKey && d.shipDeptKey)
                ? `${_systemLabel(d.shipSystemKey)} + ${_deptLabel(d.shipDeptKey)}`
                : `${ATTR_LABELS[d.attrKey] ?? d.attrKey} + ${DISC_LABELS[d.discKey] ?? d.discKey}`,
            ].filter(Boolean).join(" · ")
          : "",
      })),

      // Every classic note strip, in one wrapping chip group. The two ship
      // badges keep the classic gate (they only show with the ship dice block);
      // the Make Your Own Luck note is the else-branch of the luck button.
      noteStrips: [
        succeedAtCost
          ? { tone: "warn", text: SUCCEED_AT_COST_NOTE } : null,
        crewFailed && !isAssistRoll
          ? { tone: "warn", text: ASSIST_GATE_NOTE } : null,
        showShipBlock && advancedSensorsActive
          ? { tone: "note", text: "Advanced Sensor Suites" } : null,
        showShipBlock && communicationsOfficerShipAssistActive
          ? { tone: "note", text: `${communicationsOfficerSource ?? "Communications Officer"} - ship assist die counted as 1` } : null,
        persistentUsed
          ? { tone: "note", text: `Persistent: +${persistentAutoSuccesses ?? 1} success, +${persistentAutoComplications ?? 1} complication` } : null,
        rollData.showOffSelected
          ? { tone: "note", text: `${rollData.showOffSource ?? "Show-Off"}: +1 Difficulty, +2 bonus Momentum on success` } : null,
        rollData.testingTheorySelected
          ? { tone: "note", text: `${rollData.testingTheorySource ?? "Testing a Theory"}: free d20, one reroll${rollData.hasTheoryIntoPractice ? `; ${rollData.theoryIntoPracticeSource ?? "Theory into Practice"}: +2 bonus Momentum on success` : ""}` } : null,
        rollData.meticulousUsed
          ? { tone: "note", text: `${rollData.meticulousSource ?? "Meticulous"}: one die set to 1, +1 interval` } : null,
        rollData.percussiveMaintenanceUsed
          ? { tone: "note", text: `${rollData.percussiveMaintenanceSource ?? "Percussive Maintenance"}: +1 Threat, Daring for Control, -1 interval on success` } : null,
        rollData.flightControllerActive
          ? { tone: "note", text: `${rollData.flightControllerSource ?? "Flight Controller"}: using Conn for this task` } : null,
        rollData.navigatorActive
          ? { tone: "note", text: `${rollData.navigatorSource ?? "Navigator"}: using Conn for this task` } : null,
        complicationsIgnored(rollData) > 0
          ? { tone: "note", text: `${rollData.navigatorSource ?? "Navigator"}: spent ${complicationsIgnored(rollData)} Momentum to ignore `
              + `${complicationsIgnored(rollData)} complication${complicationsIgnored(rollData) > 1 ? "s" : ""}` } : null,
        rollData.chiefEngineerRerollUsed
          ? { tone: "note", text: `${rollData.chiefEngineerSource ?? "Chief Engineer"}: spent 1 Momentum to reroll a d20` } : null,
        rollData.adaptAndExcelRerollUsed
          ? { tone: "note", text: `${rollData.adaptAndExcelSource ?? "Adapt and Excel"}: suffered 1 Stress to reroll a d20` } : null,
        (!showMakeYourOwnLuck && makeYourOwnLuckUsed)
          ? { tone: "note", text: `${makeYourOwnLuckSource ?? "Make Your Own Luck"} used - rerolls unavailable for this task` } : null,
        callOutTargetsPotential > 0
          ? { tone: "bonus", text: `Call Out Targets: +${callOutTargetsPotential} bonus Momentum on success` } : null,
        planOfActionPotential > 0
          ? { tone: "bonus", text: `Plan of Action: +${planOfActionPotential} bonus Momentum on success` } : null,
        flightControllerPotential > 0
          ? { tone: "bonus", text: `Flight Controller: +${flightControllerPotential} bonus Momentum on success` } : null,
        chiefMedicalPotential > 0
          ? { tone: "bonus", text: `Chief Medical Officer: +${chiefMedicalPotential} bonus Momentum on success` } : null,
        packTacticsPotential > 0
          ? { tone: "bonus", text: `Pack Tactics${packTacticsNames.length ? ` (${packTacticsNames.join(", ")})` : ""}: +${packTacticsPotential} bonus Momentum on success` } : null,
      ].filter(Boolean),

      // Raw trait data rather than traitSummaryHtml(), which bakes in the
      // classic card's padding. The slim renderer escapes these itself.
      traitNotes: (rollData.appliedTraitEffects ?? []).map(e => ({
        name: e.traitName, label: e.label, value: e.value,
      })),

      // Same array the classic grid maps over, so the 4-vs-5 column logic and
      // the Result special-case carry over unchanged.
      statCells: [
        ["Successes", displaySuccesses, LC.tertiary],
        ["Difficulty", difficulty ?? 0, LC.text],
        [poolLabel, displayMomentum, poolColor],
        ...(totalComplications > 0 ? [["Complic.", totalComplications, LC.red]] : []),
        ["Result", confirmed ? finalResultLabel : succeedAtCost ? "COST" : (passed ? "PASS" : "FAIL"), passColor],
      ],

      spentVisible: (_spent.momentum ?? 0) > 0 || (_spent.threat ?? 0) > 0 || (_spent.personalThreat ?? 0) > 0,
      spentGroups: [
        ["Momentum", _spent.momentum, "momentum", LC.tertiary],
        ["Threat", _spent.threat, "threat", LC.red],
        ["Personal Threat", _spent.personalThreat, "threat", LC.secondary],
      ],
      gained: {
        visible: !!(confirmed && displayMomentum > 0 && !noPoolButton),
        label: poolLabel,
        amount: displayMomentum,
        type: groundIsNpc ? "threat" : "momentum",
        color: LC.secondary,
        autoBanked: !!rollData.autoBanked,
        banked: rollData.trackerBanked ?? displayMomentum,
        floating: rollData.trackerFloat ?? 0,
      },
      poolButton: {
        visible: !!(confirmed && displayMomentum > 0 && !noPoolButton && !rollData.autoBanked),
        pool: generatedPool,
        amount: displayMomentum,
        tokenId: rollData.tokenId ?? "",
        label: `Add ${poolLabel} to Pool (+${displayMomentum})`,
      },
    });
    return tosSkin ? renderTosTaskCard(skinView)
      : tmpSkin ? renderTmpTaskCard(skinView)
      : tngSkin ? renderTngTaskCard(skinView)
      : entSkin ? renderEntTaskCard(skinView)
      : klingonSkin ? renderKlingonTaskCard(skinView)
      : romulanSkin ? renderRomulanTaskCard(skinView)
      : renderSlimTaskCard(skinView);
  }

  return `
<div class="sta2e-task-card${lcarsFrame ? " sta2e-task-card--frame" : ""}" data-theme="${getActiveLcThemeKey()}"
  style="${getLcCssVars("tc")}${lcarsFrame ? `--tcf-frame-c:${frameBarAccent};` : `border:2px solid ${LC.primary};`}background:${LC.bg};
    overflow:hidden;font-family:${LC.font};">
  ${lcarsFrame ? `<span class="tcf-spine" aria-hidden="true"></span>` : ""}
  ${lcarsFrame ? `
  <div class="tcf-ident">
    <span class="tcf-ident-name">${contextLeftLabel}</span>
    <span class="tcf-ident-meta">${contextRightLabel}</span>
  </div>` : `
  <div class="sta2e-task-head"
    style="background:${frameBarAccent};color:${LC.bg};font-size:9px;font-weight:700;
    letter-spacing:0.15em;text-transform:uppercase;padding:3px 10px;">
    ${isAssistRoll
      ? `ASSIST ROLL — ${assistOfficerName ?? officerName ?? "Officer"}`
      : confirmed
        ? `${taskLabel || "Task Roll"} — ${finalResultLabel}`
        : `${taskLabel || "Task Roll"} — Working Results`}
  </div>
  ${(contextLeftLabel || contextRightLabel) ? `
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:2px 10px 4px;background:rgba(255,153,0,0.06);
    border-bottom:1px solid ${LC.borderDim};font-size:9px;color:transparent;
    font-family:${LC.font};letter-spacing:0.06em;text-transform:uppercase;">
    ${[officerName, taskContext].filter(Boolean).join(" · ")}
  </div>` : ""}`}

  <div style="padding:6px 10px;">
    ${!groundMode ? `<div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
          letter-spacing:0.08em;margin-bottom:3px;text-align:center;">${crewDiceHeading}</div>` : ""}
    ${diceRow(crewDice ?? [], "crew")}
  </div>

  ${(namedAssistDice ?? []).length > 0 ? (namedAssistDice).map(d => `
  <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:3px;text-align:center;">
      ${d.officerName ?? "Assist"} — Assist Die
    </div>
    ${(d.shipSystemKey && d.shipDeptKey) || (d.attrKey && d.discKey) ? `
    <div style="font-size:8px;color:${LC.textDim};letter-spacing:0.06em;margin-bottom:3px;text-align:center;">
      ${[
        d.shipName ?? null,
        (d.shipSystemKey && d.shipDeptKey)
          ? `${_systemLabel(d.shipSystemKey)} + ${_deptLabel(d.shipDeptKey)}`
          : (d.attrKey && d.discKey)
            ? `${ATTR_LABELS[d.attrKey] ?? d.attrKey} + ${DISC_LABELS[d.discKey] ?? d.discKey}`
            : null,
      ].filter(Boolean).join(" · ")}
    </div>` : ""}
    ${diceRow([d], "named-assist")}
  </div>`).join("") : ""}

  ${(apAssistDice ?? []).length > 0 ? `
  <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:3px;text-align:center;">Helm — Attack Pattern</div>
    ${diceRow(apAssistDice, "ap-assist")}
  </div>` : ""}

  ${(crewAssistDice ?? []).length > 0 ? `
  <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:3px;text-align:center;">${crewAssistHeading}</div>
    ${diceRow(crewAssistDice, "crew-assist")}
  </div>` : ""}

  ${(shipDice ?? []).length > 0 ? `
  <div style="padding:4px 10px 6px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:3px;text-align:center;">${[
        shipName ?? null,
        (shipSystemKey && shipDeptKey)
          ? `${_systemLabel(shipSystemKey)} + ${_deptLabel(shipDeptKey)}`
          : "Ship",
        `(target: ${shipTarget ?? "—"})`,
      ].filter(Boolean).join(" · ")
      }</div>
    ${advancedSensorsActive ? `<div style="font-size:8px;color:${LC.secondary};letter-spacing:0.06em;margin-bottom:3px;text-align:center;">Advanced Sensor Suites</div>` : ""}
    ${communicationsOfficerShipAssistActive ? `<div style="font-size:8px;color:${LC.secondary};letter-spacing:0.06em;margin-bottom:3px;text-align:center;">${communicationsOfficerSource ?? "Communications Officer"} - ship assist die counted as 1</div>` : ""}
    ${diceRow(shipDice, "ship")}
  </div>` : ""}

  ${crewFailed && !isAssistRoll ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.red};letter-spacing:0.06em;text-transform:uppercase;">
    ${ASSIST_GATE_NOTE}
  </div>` : ""}

  ${succeedAtCost ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.red};letter-spacing:0.06em;text-transform:uppercase;">
    ${SUCCEED_AT_COST_NOTE}
  </div>` : ""}

  ${persistentUsed ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    Persistent: +${persistentAutoSuccesses ?? 1} success, +${persistentAutoComplications ?? 1} complication
  </div>` : ""}

  ${rollData.showOffSelected ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.showOffSource ?? "Show-Off"}: +1 Difficulty, +2 bonus Momentum on success
  </div>` : ""}

  ${rollData.testingTheorySelected ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.testingTheorySource ?? "Testing a Theory"}: free d20, one reroll${rollData.hasTheoryIntoPractice ? ` · ${rollData.theoryIntoPracticeSource ?? "Theory into Practice"}: +2 bonus Momentum on success` : ""}
  </div>` : ""}

  ${rollData.meticulousUsed ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.meticulousSource ?? "Meticulous"}: one die set to 1, +1 interval
  </div>` : ""}

  ${rollData.percussiveMaintenanceUsed ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.percussiveMaintenanceSource ?? "Percussive Maintenance"}: +1 Threat, Daring for Control, -1 interval on success
  </div>` : ""}

  ${rollData.flightControllerActive ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.flightControllerSource ?? "Flight Controller"}: using Conn for this task
  </div>` : ""}

  ${rollData.navigatorActive ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.navigatorSource ?? "Navigator"}: using Conn for this task
  </div>` : ""}

  ${complicationsIgnored(rollData) > 0 ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.navigatorSource ?? "Navigator"}: spent ${complicationsIgnored(rollData)} Momentum to ignore ${complicationsIgnored(rollData)} complication${complicationsIgnored(rollData) > 1 ? "s" : ""}
  </div>` : ""}

  ${rollData.chiefEngineerRerollUsed ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.chiefEngineerSource ?? "Chief Engineer"}: spent 1 Momentum to reroll a d20
  </div>` : ""}

  ${rollData.adaptAndExcelRerollUsed ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    ${rollData.adaptAndExcelSource ?? "Adapt and Excel"}: suffered 1 Stress to reroll a d20
  </div>` : ""}

  ${traitSummaryHtml(rollData.appliedTraitEffects ?? [])}

  ${callOutTargetsPotential > 0 ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    Call Out Targets: +${callOutTargetsPotential} bonus Momentum on success
  </div>` : ""}

  ${planOfActionPotential > 0 ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    Plan of Action: +${planOfActionPotential} bonus Momentum on success
  </div>` : ""}

  ${flightControllerPotential > 0 ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    Flight Controller: +${flightControllerPotential} bonus Momentum on success
  </div>` : ""}

  ${chiefMedicalPotential > 0 ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    Chief Medical Officer: +${chiefMedicalPotential} bonus Momentum on success
  </div>` : ""}

  ${packTacticsPotential > 0 ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.secondary};letter-spacing:0.06em;text-transform:uppercase;">
    Pack Tactics${packTacticsNames.length ? ` (${packTacticsNames.join(", ")})` : ""}: +${packTacticsPotential} bonus Momentum on success
  </div>` : ""}

  ${lcarsFrame ? `
  <div class="tcf-bar">${frameBarLabel}</div>` : ""}

  ${!isAssistRoll ? `<div style="display:grid;grid-template-columns:repeat(${totalComplications > 0 ? 5 : 4},1fr);gap:4px;
    padding:6px 10px;border-top:1px solid ${LC.borderDim};">
    ${[
        ["Successes", displaySuccesses, LC.tertiary],
        ["Difficulty", difficulty ?? 0, LC.text],
        [poolLabel, displayMomentum, poolColor],
        ...(totalComplications > 0 ? [["Complic.", totalComplications, LC.red]] : []),
        ["Result", confirmed ? finalResultLabel : succeedAtCost ? "COST" : (passed ? "PASS" : "FAIL"), passColor],
      ].map(([lbl, val, col]) => `
      <div style="text-align:center;">
        <div style="font-size:8px;color:${LC.textDim};text-transform:uppercase;letter-spacing:0.08em;">${lbl}</div>
        <div style="font-size:${lbl === "Result" ? "11px" : "16px"};font-weight:700;color:${col};">${val}</div>
      </div>`).join("")}
  </div>` : ""}

  ${interactiveActive && ((_spent.momentum ?? 0) > 0 || (_spent.threat ?? 0) > 0 || (_spent.personalThreat ?? 0) > 0) ? `
  <div style="padding:4px 10px 5px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:9px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:3px;">Resources Spent</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
      ${renderResourceTokens("Momentum", _spent.momentum, "momentum", LC.tertiary)}
      ${renderResourceTokens("Threat", _spent.threat, "threat", LC.red)}
      ${renderResourceTokens("Personal Threat", _spent.personalThreat, "threat", LC.secondary)}
    </div>
  </div>` : ""}

  ${resourcesGainedBlock}

  ${!confirmed && (pendingAssists ?? []).length > 0 ? `
  <div class="sta2e-working-actions sta2e-working-actions--assists"
    style="padding:5px 10px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:8px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:4px;">Pending Assists</div>
    <div style="display:flex;flex-direction:column;gap:3px;">
      ${(pendingAssists).map((ao, i) => `
      <button class="sta2e-player-assist-roll"
        data-payload="${p}"
        data-assist-index="${i}"
        style="width:100%;${btnFill(LC.primary, "rgba(255,153,0,0.10)")}
          border:1px solid ${LC.primary};cursor:pointer;
          font-family:${LC.font};font-size:10px;font-weight:700;
          letter-spacing:0.04em;text-align:left;">
        Roll Assist Die — ${ao.name}${ao.type === "direct" ? " (Direct)"
          : ao.type === "methodical-planning" ? " (Methodical Planning)"
          : ao.type === "attack-pattern" ? " (Attack Pattern)" : ""}
      </button>`).join("")}
    </div>
  </div>` : ""}

  ${showMakeYourOwnLuck ? `
  <div class="sta2e-working-actions sta2e-working-actions--luck"
    style="padding:5px 10px;border-top:1px solid ${LC.borderDim};">
    <button class="sta2e-make-own-luck"
      data-payload="${p}"
      ${lcarsFrame ? 'data-filled="1"' : ""}
      style="width:100%;${btnFill(LC.primary, "rgba(255,153,0,0.10)")}
        border:1px solid ${LC.primary};cursor:pointer;
        font-family:${LC.font};font-size:10px;font-weight:700;
        letter-spacing:0.04em;text-align:left;">
      ${makeYourOwnLuckSource ?? "Make Your Own Luck"} - suffer 1 Stress, change a failed die to ${crewTarget}
    </button>
  </div>` : makeYourOwnLuckUsed ? `
  <div style="padding:5px 10px;border-top:1px solid ${LC.borderDim};
    font-family:${LC.font};font-size:9px;color:${LC.primary};letter-spacing:0.06em;text-transform:uppercase;">
    ${makeYourOwnLuckSource ?? "Make Your Own Luck"} used - rerolls unavailable for this task
  </div>` : ""}

  ${!confirmed && !isAssistRoll && rerollButtons.length > 0 ? `
  <div class="sta2e-working-actions sta2e-working-actions--rerolls"
    style="padding:5px 10px;border-top:1px solid ${LC.borderDim};">
    <div style="font-size:8px;color:${LC.textDim};text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:4px;">Rerolls Available</div>
    <div class="sta2e-task-rerolls">
      ${rerollButtons.map(rb => `
      <button class="sta2e-player-reroll"
        data-payload="${p}"
        data-ability="${rb.ability}"
        data-ability-label="${rb.label}"
        title="${rb.label} — ${rb.labelShort}"
        ${lcarsFrame ? 'data-filled="1"' : ""}
        style="width:100%;${btnFill(LC.secondary, "rgba(150,100,255,0.08)")}
          border:1px solid ${LC.secondary};cursor:pointer;
          font-family:${LC.font};font-size:10px;font-weight:700;
          letter-spacing:0.04em;">${rerollButtonBody(rb)}
      </button>`).join("")}
    </div>
  </div>` : ""}

  ${isAssistRoll ? `
  <div class="sta2e-working-actions sta2e-working-actions--assist-apply"
    style="padding:6px 10px;border-top:1px solid ${LC.borderDim};">
    ${assistApplied ? `
    <div class="sta2e-task-btn" style="${btnFill(LC.secondary, "rgba(0,150,255,0.08)")}
      border:1px solid ${LC.secondary};
      font-family:${LC.font};font-size:10px;font-weight:700;
      letter-spacing:0.06em;text-align:center;">
      Applied to: ${assistApplied}
    </div>` : `
    <button class="sta2e-assist-to-roll"
      data-payload="${p}"
      style="width:100%;${btnFill(LC.secondary, "rgba(0,150,255,0.10)")}
        border:2px solid ${LC.secondary};cursor:pointer;
        font-family:${LC.font};font-size:11px;font-weight:700;
        letter-spacing:0.06em;">
      Add to Task Roll →
    </button>`}
  </div>` : confirmed ? `
  <div class="sta2e-working-actions sta2e-working-actions--confirm"
    style="padding:6px 10px;border-top:1px solid ${LC.borderDim};">
    ${completedPoolButton || `
    <div class="sta2e-task-btn" style="width:100%;
      ${btnFill(passColor, passed ? "rgba(0,200,100,0.12)" : "rgba(255,80,80,0.08)")}
      border:2px solid ${passColor};
      font-family:${LC.font};font-size:11px;font-weight:700;
      letter-spacing:0.06em;text-align:center;">
      Completed
    </div>`}
  </div>` : `
  <div class="sta2e-working-actions sta2e-working-actions--confirm"
    style="padding:6px 10px;border-top:1px solid ${LC.borderDim};">
    ${canGmEditCard ? `
    <button class="sta2e-edit-roll-card"
      data-payload="${p}"
      style="width:100%;margin-bottom:5px;
        ${btnFill(LC.primary, "rgba(255,153,0,0.08)")}
        border:1px solid ${LC.primary};cursor:pointer;
        font-family:${LC.font};font-size:10px;font-weight:700;
        letter-spacing:0.06em;">
      Edit Results
    </button>` : ""}
    ${showSucceedAtCost ? `
    <button class="sta2e-succeed-at-cost"
      data-payload="${p}"
      title="Resolve this task as a success. It gains 1 extra complication; the GM narrates the cost."
      style="width:100%;margin-bottom:5px;
        ${btnFill(LC.primary, "rgba(255,153,0,0.10)")}
        border:1px solid ${LC.primary};cursor:pointer;
        font-family:${LC.font};font-size:10px;font-weight:700;
        letter-spacing:0.06em;">
      ${succeedAtCostLabel}
    </button>` : ""}
    <button class="sta2e-player-confirm"
      data-payload="${p}"
      style="width:100%;
        ${btnFill(passColor, passed ? "rgba(0,200,100,0.12)" : "rgba(255,80,80,0.08)")}
        border:2px solid ${passColor};cursor:pointer;
        font-family:${LC.font};font-size:11px;font-weight:700;
        letter-spacing:0.06em;">
      ${confirmLabel}
    </button>
  </div>`}
</div>`;
}

// ── Main entry point ──────────────────────────────────────────────────────────

/**
 * Open the Adv. Dice Roller dialog for the given actor/token.
 *
 * @param {Actor}    actor             - The ship actor (or character actor when sheetMode)
 * @param {Token}    token             - The token (used for speaker)
 * @param {object}   opts
 * @param {boolean}  opts.hasTargetingSolution - Whether Targeting Solution is active
 * @param {object[]} opts.availableShips       - Serialized ship list for sheet-mode selector
 */
export async function openNpcRoller(actor, token, { hasTargetingSolution = false, hasRapidFireTorpedo = false, weaponContext = null, stationId = null, officer = null, opposedDifficulty = null, opposedDefenseType = null, pointDefenseActive = false, pointDefensePenalty = 0, defenderSuccesses = null, opposedDefenderBonus = 0, hasAttackPattern = false, helmOfficer = null, attackRunActive = false, rallyContext = false, taskLabel = null, taskContext = null, taskCallback = null, opposedTaskRef = null, opposedTraitTarget = null, callOutTargetsEligible = false, difficulty: startDifficulty = null, complicationRange: startComplicationRange = null, ignoreBreachPenalty = false, noShipAssist = false, shipSystemKey: overrideShipSysKey = null, shipDeptKey: overrideShipDeptKey = null, crewQuality: overrideCrewQuality = null, playerMode = false, groundMode = false, groundIsNpc = false, usesPlayerPayment: overrideUsesPlayerPayment = null, aimRerolls = 0, defaultAttr = null, defaultDisc = null, noPoolButton = false, sheetMode = false, showAssistRollToggle = false, availableShips = [], isAssistRoll = false, methodicalPlanningAssist = false, onAssignShips = null, combatTaskContext = null, extendedTaskContext = null, shipAssist: initialShipAssist = null, selectedShipIdx: initialShipIdx = -1, suppressWeaponResolution = false, initialTraitSelectedIds = [], initialTraitDifficultyDirections = {}, regionLogicContext = null } = {}) {

  if (groundMode && weaponContext && !isAssistRoll && opposedTaskRef?.side !== "defender") {
    const attackWeapon = actor?.items?.get?.(weaponContext.weaponId)
      ?? actor?.items?.find?.(item => item.type === "characterweapon2e" && item.name === weaponContext.name);
    if (nervePinchDisciplines(actor, attackWeapon).length > 1) {
      defaultDisc = await chooseNervePinchDiscipline(actor, attackWeapon);
      if (!defaultDisc) return;
    }
  }

  // Read calibrate flags live from the token document
  const tokenDoc = token?.document ?? token;
  // For character-sheet rolls the token is the PC token, but the CS flag lives on the ship token.
  // combatTaskContext.sensorMinorStates.calibrateSensors is already read from the ship token in main.js,
  // so prefer that value; fall back to the token flag for non-context (ship-direct) rolls.
  const hasCalibratesensors = combatTaskContext?.sensorMinorStates?.calibrateSensors
    ?? tokenDoc?.getFlag(MODULE, "calibrateSensors")
    ?? false;
  const hasCalibrateWeapons = tokenDoc?.getFlag(MODULE, "calibrateWeapons") ?? false;

  // Read the pre-declared Targeting Solution benefit from the combat ship when
  // available. Character-sheet rolls use the PC token, but the declaration is
  // stored on the ship token; without this snapshot the selected system was
  // silently lost and the roller fell back to a d20 reroll.
  const _tsCombatState = combatTaskContext?.targetingSolution ?? null;
  const _tsFlagRaw = _tsCombatState ?? (hasTargetingSolution
    ? (tokenDoc?.getFlag(MODULE, "targetingSolution") ?? null) : null);
  const _tsFlagObj = _tsFlagRaw && typeof _tsFlagRaw === "object" && _tsFlagRaw.active
    ? _tsFlagRaw : null;
  const _hasTargetingSolution = !!_tsFlagObj || _tsFlagRaw === true || hasTargetingSolution;
  const _tsInitChoice = _tsFlagObj?.benefit ?? (_hasTargetingSolution ? "reroll" : null);
  const _tsInitSystem = _tsFlagObj?.system ?? null;

  // Read any pending crew assist declarations for this station.
  // Multiple assisters can stack — e.g. Helm declares Attack Pattern assist for Tactical.
  // Storage format and legacy shapes are handled in assist-pending.js / resolveAssistEntries.
  //
  // Character-sheet rolls arrive with stationId null (the station is only known once
  // the player picks a task in the combat panel) and with the PC token rather than the
  // ship token — that path re-resolves in the task-select handler further down.
  const _resolvedAssists = stationId
    ? resolveAssistEntries(tokenDoc, stationId, actor.id)
    : [];

  // Named character assists — separate actors with their own dice + attr/disc display
  const _namedCharAssists = _resolvedAssists.filter(a => !a.isNpcCrew);
  // NPC crew assists — ship's own crew declaring assist; handled via crewAssist die
  const _npcCrewAssistCount = _resolvedAssists.filter(a => a.isNpcCrew).length;

  // Ground mode: read assistPending["ground"] from the rolling character's own token.
  // These are declared by other characters via the HUD Assist / Direct actions.
  // ownerActorId is deliberately null — a ground assist never comes from the token's
  // own actor, so every entry with an actorId resolves as a named character.
  const _groundAssists = groundMode
    ? resolveAssistEntries(tokenDoc, "ground", null)
      .map(a => ({ ...a, isNpcCrew: false, type: a.type ?? "assist" }))
    : [];

  // Effective named assists: ground mode uses ground-declared assists; ship mode uses station assists
  const _effectiveNamedAssists = groundMode ? _groundAssists : _namedCharAssists;

  // Display name for the "✋ Assist declared by..." notification in the dialog
  const _allAssists = groundMode ? _groundAssists : _resolvedAssists;
  const pendingAssistName = _allAssists.length > 0
    ? _allAssists.map(a => a.name).join(", ")
    : null;

  // Helper: clear this station's assist flag once the task result is posted.
  // Guards on the key only — pendingAssistName may be null for legacy string flags
  // but the key still needs to be removed.
  //
  // Character-sheet rolls have no stationId and hold the PC token; the task-select
  // handler records the ship token + station it actually loaded assists from, and
  // those take priority. clearAssistPending routes through the GM when the roller
  // is a player who cannot update the ship token.
  const _clearAssistFlag = async () => {
    if (groundMode) return clearAssistPending(tokenDoc, "ground");
    if (state?._assistStationId) {
      return clearAssistPending(state._assistTokenDoc ?? tokenDoc, state._assistStationId);
    }
    if (!stationId) return;
    return clearAssistPending(tokenDoc, stationId);
  };

  // Temporary bridge minor actions expire once any bridge task on the same ship
  // is completed. Weapon and targeting variants are already cleared by
  // ship-attack resolution; Calibrate Sensors needs explicit cleanup because
  // its reroll is optional.
  const _clearCompletedTaskMinors = async () => {
    await clearCompletedBridgeTaskMinors(state, token);
    // A Major Action bought with Momentum charges its +1 Difficulty to exactly one
    // Task. Called from all three roll-resolution paths, so the debt is settled
    // whichever way the roll finished.
    if (state.extraActionDifficulty > 0) {
      state.extraActionDifficulty = 0;
      await clearExtraActionDifficulty(actor).catch(err =>
        console.warn("STA2e Toolkit | could not clear extra-action difficulty:", err));
    }

    // Making a Task roll IS a Major Action. Flagging it here catches every roll,
    // including those made from a character sheet or the LCARS ring rather than
    // the Combat HUD's action buttons. Idempotent, so an action that both pressed
    // a HUD button and opened this roller is only charged once.
    await markTaskRollMajor(actor, {
      stationId:    stationId ?? null,
      isAssistRoll: !!isAssistRoll,
    }).catch(err => console.warn("STA2e Toolkit | could not flag the Major Action:", err));
  };

  // Station's own officer — passed in from the caller (crew manifest lookup).
  // Assisting officers (from combat HUD assist command) are kept SEPARATE in
  // state.assistOfficers and shown in the assist section, never replacing the
  // crew quality block or the officer mode of the station's own officer.
  // A disguised figure (a look's token name, or a mimic) rolls under the name
  // its token shows, so the card does not give the real character away.
  const _disguiseOf = (id) => {
    if (!id) return null;
    const same = id === actor?.id && tokenDoc;
    return disguisedNameFor(same ? tokenDoc : game.actors.get(id));
  };
  const _officerDisguise = officer ? _disguiseOf(officer.id) : null;
  const officerStats = officer
    ? (_officerDisguise ? { ...officer, name: _officerDisguise } : officer)
    : null;
  const _actorDisplayName = _disguiseOf(actor?.id) ?? actor?.name;

  // Detect whether an actor is assigned to this station even if readOfficerStats returned null
  // (e.g. actor lacks STA2e system.attributes/disciplines data). When true the actor provides
  // an ASSIST die (replacing the generic NPC crew assist) rather than overriding the main roll.
  // IMPORTANT: use getCrewManifest() — not actor.getFlag() directly — because for unlinked
  // tokens the manifest lives on the token document, not the world actor.
  const _crewManifest = getCrewManifest(actor);
  const _stationActorIds = stationId ? (_crewManifest[stationId] ?? []).filter(Boolean) : [];
  const _hasActorAtStation = officerStats === null && _stationActorIds.length > 0;

  // Similarly detect an actor assigned to the Helm station who lacks full STA2e stats.
  // Used exclusively for the Attack Pattern section — determines whether to show
  // attr/disc selects + focus checkboxes (actor present) or just roll NPC crew always-focus.
  const _helmActorIds = _crewManifest["helm"] ?? [];
  const _hasActorAtHelm = helmOfficer === null && _helmActorIds.length > 0;
  const _helmActorName = _hasActorAtHelm
    ? (game.actors.get(_helmActorIds[0])?.name ?? null)
    : null;

  // Station-aware default Attribute + Discipline for officer mode.
  const stationDefaults = stationOfficerDefaults(stationId);
  // Station-officer defaults (attr/disc key pre-selection)
  const defaultOfficerAttr = defaultAttr ?? (officerStats
    ? (officerStats.attributes[stationDefaults.attr] !== null ? stationDefaults.attr
      : Object.keys(officerStats.attributes).find(k => officerStats.attributes[k] !== null) ?? "presence")
    : stationDefaults.attr);
  const defaultOfficerDisc = defaultDisc ?? (officerStats
    ? (officerStats.disciplines[stationDefaults.disc] !== null ? stationDefaults.disc
      : Object.keys(officerStats.disciplines).find(k => officerStats.disciplines[k] !== null) ?? "command")
    : stationDefaults.disc);

  // Build per-assisting-officer state objects.
  // Each named assisting officer adds their own d20 to the pool with a per-officer
  // crit threshold based on their discipline + focus flags.
  // All actors in the station's crew manifest slot (when officerStats is null) are
  // injected as assist entries — one die per actor — replacing the generic crew assist
  // checkbox. This handles multi-slot stations like Command (Captain + Executive Officer).
  const _stationAssistEntries = _hasActorAtStation
    ? _stationActorIds.map(actorId => ({
      name: game.actors.get(actorId)?.name ?? "Station Crew",
      actorId,
      stats: null,  // no STA2e data — rolls at crew quality target
      attrKey: stationDefaults.attr,
      discKey: stationDefaults.disc,
      hasFocus: false,
      hasDedicatedFocus: false,
    }))
    : [];

  const _assistOfficerStates = [
    ..._stationAssistEntries,
    ...buildAssistOfficerStates(_effectiveNamedAssists, stationDefaults),
  ];

  // Pull live system/dept maps from the actor
  const actorSystems = actor.system?.systems ?? {};
  const actorDepts = actor.system?.departments ?? {};
  // Not gated on sheetMode — opposed tasks preselect an assisting ship without it.
  const initialSelectedShip = availableShips?.length > 0 && initialShipIdx >= 0
    ? (availableShips[initialShipIdx] ?? null)
    : null;
  const initialShipSystems = initialSelectedShip?.systems ?? actorSystems;
  const initialShipDepts = initialSelectedShip?.depts ?? actorDepts;
  // Mutable reference — swapped by the in-roller ship selector when sheetMode + availableShips
  const _shipDataRef = { systems: initialShipSystems, depts: initialShipDepts };

  // Default selections: weapons system, first dept key available
  const defaultSysKey = Object.keys(initialShipSystems)[0] in initialShipSystems
    ? (initialShipSystems.weapons ? "weapons" : Object.keys(initialShipSystems)[0])
    : "weapons";
  const defaultDeptKey = initialShipDepts.security ? "security"
    : (Object.keys(initialShipDepts)[0] ?? "security");

  // Detect Advanced Sensors talent — grants a bonus ship die but ONLY when
  // the Sensors system is selected. Also check Sensors breaches.
  const hasAdvancedSensors = initialSelectedShip?.hasAdvancedSensors ?? actor.items.some(i =>
    i.name.toLowerCase().includes("advanced sensor suites") ||
    i.name.toLowerCase().includes("advanced sensors")
  );

  // Check if Sensors system has any breaches — Advanced Sensors can't be used if so
  const sensorsBreaches = initialSelectedShip?.sensorsBreaches ?? actor.system?.systems?.sensors?.breaches ?? 0;

  // If opened from a weapon button, default to Weapons system + Security dept
  const weaponContextSysKey = weaponContext ? "weapons" : defaultSysKey;
  const weaponContextDeptKey = weaponContext ? (initialShipDepts.security ? "security" : defaultDeptKey) : defaultDeptKey;

  // Re-evaluate Advanced Sensors for the starting system
  const startIsSensors = weaponContextSysKey === "sensors";
  const advancedSensorsActive = hasAdvancedSensors && startIsSensors && sensorsBreaches === 0;

  // Breach penalty for the relevant system
  // Weapon attacks always use "weapons"; station tasks use STATION_TO_SYSTEM.
  const breachSystemKey = weaponContext
    ? "weapons"
    : (STATION_TO_SYSTEM[stationId] ?? null);
  const CombatHUDClass = game.sta2eToolkit?.CombatHUD;
  const breachPenalty = (!ignoreBreachPenalty && CombatHUDClass)
    ? CombatHUDClass.getSystemBreachPenalty(actor, breachSystemKey)
    : { breaches: 0, destroyThreshold: 0, difficultyPenalty: 0, isDestroyed: false, penaltyNote: null };

  // Reroll talent detection — only relevant in officer mode (officerStats != null)
  const _officerActorFull = officerStats ? game.actors.get(officerStats.id) : null;
  const _talentReroll = _officerActorFull
    ? detectTalentReroll(_officerActorFull, defaultOfficerDisc)
    : { hasReroll: false, source: null };
  const _advisorReroll = detectAdvisorReroll(_assistOfficerStates);
  const _sysReroll = _officerActorFull
    ? detectSystemRerollTalent(_officerActorFull, weaponContextSysKey)
    : { hasReroll: false, source: null };

  // Precision Targeting: weapon attack reroll — merges into _talentReroll (weapon context only)
  if (!_talentReroll.hasReroll && weaponContext && _officerActorFull) {
    const pt = _officerActorFull.items
      .find(i => i.name.toLowerCase().includes("precision targeting"));
    if (pt) { _talentReroll.hasReroll = true; _talentReroll.source = pt.name; }
  }

  // Batch-2 talent detections
  // Detect talent presence only — system eligibility (sensors/computers) is checked at
  // render time using the live state.shipSystemKey so the GM's dropdown is respected.
  const _techExpertise = _officerActorFull
    ? detectTechExpertise(_officerActorFull)
    : { hasReroll: false, source: null };
  const _hasProcedural = _officerActorFull
    ? detectProceduralCompliance(_officerActorFull, stationId, defaultOfficerDisc)
    : false;
  const _hasPiercingSalvo = _officerActorFull
    ? detectPiercingSalvo(_officerActorFull, weaponContext)
    : false;
  const _cosReroll = detectChiefOfStaff(_assistOfficerStates, stationId, defaultOfficerDisc);
  const _hasFastTargeting = detectFastTargetingSystems(actor);   // ship actor
  const _shipTalentReroll = detectShipTalentCrewReroll(actor, stationId);   // DC-only ship talent
  const _hasMultiTasking = _officerActorFull
    ? detectMultiTasking(_officerActorFull)
    : false;
  const _communicationsOfficer = _officerActorFull
    ? detectCommunicationsOfficer(_officerActorFull)
    : { hasTalent: false, source: null };
  const _makeYourOwnLuck = _officerActorFull
    ? detectMakeYourOwnLuck(_officerActorFull)
    : { hasTalent: false, source: null };
  const _persistentTalent = _officerActorFull
    ? detectPersistentTalent(_officerActorFull)
    : { hasTalent: false, source: null };
  const _showOffTalent = _officerActorFull
    ? detectShowOffTalent(_officerActorFull)
    : { hasTalent: false, source: null };
  const _testingTheoryTalent = _officerActorFull
    ? detectNamedTalent(_officerActorFull, "Testing a Theory")
    : { hasTalent: false, source: null };
  const _theoryIntoPracticeTalent = _officerActorFull
    ? detectNamedTalent(_officerActorFull, "Theory into Practice")
    : { hasTalent: false, source: null };
  const _meticulousTalent = _officerActorFull
    ? detectNamedTalent(_officerActorFull, "Meticulous")
    : { hasTalent: false, source: null };
  const _percussiveTalent = _officerActorFull
    ? detectNamedTalent(_officerActorFull, "Percussive Maintenance")
    : { hasTalent: false, source: null };
  // Role abilities are matched with findRoleAbilityTalent, not detectNamedTalent:
  // sheets and the sta compendium commonly name these items "Role Ability: X",
  // which the exact-name matcher silently misses.
  const _flightControllerItem = _officerActorFull ? findFlightControllerTalent(_officerActorFull) : null;
  const _flightControllerTalent = _flightControllerItem
    ? { hasTalent: true, source: _flightControllerItem.name }
    : { hasTalent: false, source: null };
  const _navigatorItem = _officerActorFull ? findNavigatorTalent(_officerActorFull) : null;
  const _navigatorTalent = _navigatorItem
    ? { hasTalent: true, source: _navigatorItem.name }
    : { hasTalent: false, source: null };
  const _chiefEngineerItem = _officerActorFull ? findChiefEngineerTalent(_officerActorFull) : null;
  const _chiefEngineerTalent = _chiefEngineerItem
    ? { hasTalent: true, source: _chiefEngineerItem.name }
    : { hasTalent: false, source: null };
  const _chiefMedicalItem = _officerActorFull ? findChiefMedicalOfficerTalent(_officerActorFull) : null;
  const _chiefMedicalTalent = _chiefMedicalItem
    ? { hasTalent: true, source: _chiefMedicalItem.name }
    : { hasTalent: false, source: null };
  const _chiefSecurityItem = _officerActorFull ? findChiefOfSecurityTalent(_officerActorFull) : null;
  const _chiefSecurityTalent = _chiefSecurityItem
    ? { hasTalent: true, source: _chiefSecurityItem.name }
    : { hasTalent: false, source: null };
  const _chiefTacticalTalent = _officerActorFull && hasChiefTacticalOfficer(_officerActorFull)
    ? { hasTalent: true, source: _officerActorFull.items.find(i => String(i.name ?? "").toLowerCase().includes("chief tactical officer"))?.name ?? "Chief Tactical Officer" }
    : { hasTalent: false, source: null };
  const _adaptAndExcelTalent = _officerActorFull
    ? detectAdaptAndExcel(_officerActorFull)
    : { hasTalent: false, source: null, attribute: null };
  const _callOutTargetsEligible = !!weaponContext || !!callOutTargetsEligible;
  const _namedCallOutTargetsSources = _callOutTargetsEligible
    ? _assistOfficerStates
        .map(ao => ao.actorId ? callOutTargetsSourceForActor(game.actors.get(ao.actorId), ao.name) : null)
        .filter(Boolean)
    : [];
  const _helmCallOutTargetsSource = (() => {
    if (!_callOutTargetsEligible || !hasAttackPattern) return null;
    const helmActorId = helmOfficer?.id ?? (_hasActorAtHelm ? _helmActorIds[0] : null);
    const helmActor = helmActorId ? game.actors.get(helmActorId) : null;
    return helmActor ? callOutTargetsSourceForActor(helmActor, helmOfficer?.name ?? _helmActorName ?? helmActor.name) : null;
  })();
  const _initialCallOutTargetsSources = _callOutTargetsEligible
    ? [
        ...(!playerMode ? _namedCallOutTargetsSources : []),
        ...(_helmCallOutTargetsSource ? [_helmCallOutTargetsSource] : []),
      ]
    : [];

  // Mutable roller state — lives outside the dialog so button callbacks can mutate it
  const _autoShipAssist = !!(
    !groundMode
    && !isAssistRoll
    && !rallyContext
    && !noShipAssist
    && (overrideShipSysKey || weaponContext)
  );
  const _initialShipAssist = initialShipAssist !== null ? initialShipAssist : _autoShipAssist;
  const _isAlliedNpc = _isAlliedNpcActor(actor);
  const _alliedMomentumSource = actor.getFlag?.(MODULE, "alliedMomentumSource") ?? "allied";
  const _resourceProfile = _rollResourceProfile({
    playerMode,
    groundMode,
    groundIsNpc,
    sheetMode,
    isAlliedNpc: _isAlliedNpc,
    alliedMomentumSource: _alliedMomentumSource,
    usesPlayerPayment: overrideUsesPlayerPayment,
  }, actor);

  // Squad attack: members taking part against the explicit target, else the
  // user's targets. With no weapon every member counts (any task).
  const _squadAttack = (() => {
    try {
      const explicit = weaponContext?.primaryTargetTokenId
        ? canvas.tokens?.get(weaponContext.primaryTargetTokenId) : null;
      const targets = explicit ? [explicit] : Array.from(game.user?.targets ?? []);
      return token ? getSquadAttack(token, { weaponName: weaponContext?.name ?? null, targets }) : null;
    } catch (err) {
      console.warn("STA2e Toolkit | squad lookup failed:", err);
      return null;
    }
  })();

  const state = {
    actorName: _actorDisplayName,
    actorId: actor.id,
    // Interactive Extra Dice Payment
    paymentSlots: [null, null, null, null, null, null],
    hasFreeExtraDie: false,
    hasAutoSuccessTrade: false,
    easyFillValue: 0,
    npcThreatSource: "pool",
    groundNpcType: groundIsNpc ? (actor.system?.npcType ?? "minor") : null,

    // Crew
    crewNumDice: isAssistRoll ? 1 : 2,
    crewQuality: overrideCrewQuality ?? "proficient",
    playerMode,           // true = player-ship task roll (no NPC crew concepts)
    groundMode,           // true = ground character roll — hides ship pool entirely
    groundIsNpc,          // true = ground NPC → generates Threat (not Momentum)
    isAlliedNpc: _isAlliedNpc,
    alliedMomentumSource: _alliedMomentumSource,
    alliedMomentumPool: _resourceProfile.momentumPool,
    usesPlayerPayment: overrideUsesPlayerPayment ?? _resourceProfile.usesPlayerPayment,
    noPoolButton,         // true = suppress pool button on this roll (defender defense rolls)
    noShipAssist,         // true = this task cannot use the ship assist pool
    // Crew assist die: pre-checked when NPC crew (ship itself) declared a pending assist.
    // Named character-actor assists are handled separately via assistOfficers/namedAssistDice
    // and must NOT also trigger crewAssist (that would double-count their dice).
    crewAssist: !_hasActorAtStation && _npcCrewAssistCount > 0,
    // Squad: a token-group squad (squad.js — the members taking part, so in
    // range with the same weapon) or the system's Squad / Squadron trait. One
    // assist die per member after the leader, on by default as in the system.
    // An assist roll is one die from the squad as a whole, so it gets none.
    squadDiceCount: isAssistRoll ? 0 : (_squadAttack ? _squadAttack.size - 1 : squadAssistDiceCount(actor)),
    squadAssist: !isAssistRoll && (_squadAttack ? _squadAttack.size > 1 : squadAssistDiceCount(actor) > 0),
    // The squad's hit bonus travels on weaponContext.squad, set by _doRoll
    // only when the squad assist is ticked.
    _squadAttack: isAssistRoll ? null : _squadAttack,
    _squadTokenId: token?.id ?? token?.document?.id ?? null,
    pendingAssistName: pendingAssistName,
    hasActorAtStation: _hasActorAtStation,  // used to hide generic crew-assist checkbox
    // Ship — always 1 die; Advanced Sensor Suites forces 2 when Sensors is selected
    shipNumDice: advancedSensorsActive ? 2 : 1,
    shipAssist: _initialShipAssist,
    hasAdvancedSensors,
    sensorsBreaches,
    advancedSensorsActive,
    reservePower: false,   // Reserve Power rerouted — assist die set to 1, complications count double
    // Officer focus / determination — only relevant in officer mode
    hasFocus: false,  // officer has a relevant focus → crit range = 1 to disc
    hasDedicatedFocus: false,  // dedicated focus talent → crit range = 1 to (disc × 2)
    hasDetermination: false,  // officer may spend Determination to force one die to 1 (pre-roll)
    determinationAutoUsed: false,  // set true in _doRoll after force-to-1 fires
    hasPersistentTalent: _persistentTalent.hasTalent,
    persistentTalentSource: _persistentTalent.source,
    persistentSelected: false,
    persistentUsed: false,
    persistentAutoSuccesses: 0,
    persistentAutoComplications: 0,
    hasShowOff: _showOffTalent.hasTalent,
    showOffSource: _showOffTalent.source,
    showOffSelected: false,
    // Testing a Theory: a free extra d20 and one d20 reroll when the task tests
    // a theory (the player ticks it). Theory into Practice adds +2 bonus
    // Momentum on success, only while Testing a Theory is in use.
    hasTestingTheory: _testingTheoryTalent.hasTalent,
    testingTheorySource: _testingTheoryTalent.source,
    testingTheorySelected: false,
    testingTheoryRerollUsed: false,
    _freeDieFromTheory: false,
    hasTheoryIntoPractice: _theoryIntoPracticeTalent.hasTalent,
    theoryIntoPracticeSource: _theoryIntoPracticeTalent.source,
    extendedTaskContext,
    // A Region Logic Task Roll waiting on this roll (region-logic-behavior.js
    // resumes the flow from the confirmed card). Rebuilds spread rollData, so
    // it survives rerolls and the confirm.
    regionLogicContext,
    hasMeticulous: _meticulousTalent.hasTalent,
    meticulousSource: _meticulousTalent.source,
    meticulousSelected: false,
    meticulousUsed: false,
    hasPercussiveMaintenance: _percussiveTalent.hasTalent,
    percussiveMaintenanceSource: _percussiveTalent.source,
    percussiveMaintenanceSelected: false,
    percussiveMaintenanceUsed: false,
    percussiveMaintenanceThreatPaid: false,
    hasFlightController: _flightControllerTalent.hasTalent,
    flightControllerSource: _flightControllerTalent.source,
    flightControllerActive: false,
    _flightControllerBaseDisc: null,
    // Tri-state: null = untouched, fall back to isFlightControllerPilotTask().
    // Once the GM/player ticks or unticks the box their choice is authoritative.
    flightControllerBonusSelected: null,
    hasNavigator: _navigatorTalent.hasTalent,
    navigatorSource: _navigatorTalent.source,
    navigatorActive: false,
    _navigatorBaseDisc: null,
    navigatorTerrainSelected: false,
    navigatorComplicationsIgnored: 0,
    hasChiefEngineer: _chiefEngineerTalent.hasTalent,
    chiefEngineerSource: _chiefEngineerTalent.source,
    hasChiefEngineerReroll: false,
    chiefEngineerRerollUsed: false,
    hasChiefMedicalOfficer: _chiefMedicalTalent.hasTalent,
    chiefMedicalOfficerSource: _chiefMedicalTalent.source,
    hasChiefOfSecurity: _chiefSecurityTalent.hasTalent,
    chiefOfSecuritySource: _chiefSecurityTalent.source,
    hasChiefTacticalOfficer: _chiefTacticalTalent.hasTalent,
    chiefTacticalOfficerSource: _chiefTacticalTalent.source,
    hasAdaptAndExcel: _adaptAndExcelTalent.hasTalent,
    adaptAndExcelSource: _adaptAndExcelTalent.source,
    adaptAndExcelAttribute: _adaptAndExcelTalent.attribute,
    hasAdaptAndExcelReroll: false,
    adaptAndExcelRerollUsed: false,
    callOutTargetsSources: _initialCallOutTargetsSources,
    callOutTargetsEligible: _callOutTargetsEligible,
    shipSystemKey: defaultSysKey,
    shipDeptKey: defaultDeptKey,
    // Task
    complicationRange: startComplicationRange ?? (() => {
      // Auto-expand if power strain injury exists on this system
      const sysStrain = breachPenalty?.complicationRangeIncrease ?? 0;
      // Also expand if dept strain injury exists for this discipline
      const CombatHUD = game.sta2eToolkit?.CombatHUD;
      const deptStrain = CombatHUD ? CombatHUD.getDeptStrainRange(actor, defaultOfficerDisc) : 0;
      return 1 + sysStrain + deptStrain;
    })(),
    baseComplicationRange: startComplicationRange ?? null,
    opposedDifficulty,
    opposedDefenseType,
    pointDefenseActive: !!pointDefenseActive,
    pointDefensePenalty: Math.max(0, Number(pointDefensePenalty) || 0),
    defenderSuccesses,
    opposedDefenderBonus: Math.max(0, Number(opposedDefenderBonus) || 0),
    hasTargetingSolution: _hasTargetingSolution,
    tsChoice: _tsInitChoice,   // "reroll" | "system" | null; read from pre-declared flag if set
    tsSystem: _tsInitSystem,   // chosen system key, or null = random
    tsRerollUsed: false,
    hasRapidFireTorpedo,
    rfRerollUsed: false,
    aimRerolls,             // 0 = none, 1 = Aim, 2 = Aim+Accurate
    aimRerollsUsed: 0,
    hasCalibratesensors,
    csRerollUsed: false,   // Calibrate Sensors reroll consumed
    hasCalibrateWeapons,
    cwBonusApplied: false,   // Calibrate Weapons +1 dmg consumed
    crewAttr: 9,
    crewDept: 2,
    shipSystemKey: overrideShipSysKey ?? weaponContextSysKey,
    shipDeptKey: overrideShipDeptKey ?? weaponContextDeptKey,
    shipSystems: initialShipSystems[overrideShipSysKey ?? weaponContextSysKey]?.value ?? 8,
    shipDept: initialShipDepts[overrideShipDeptKey ?? weaponContextDeptKey]?.value ?? 2,
    // Roll state
    phase: "setup",
    traitSuggestions: [],
    traitSelectedIds: Array.isArray(initialTraitSelectedIds) ? [...initialTraitSelectedIds] : [],
    traitDifficultyDirections: foundry.utils.deepClone(initialTraitDifficultyDirections ?? {}),
    appliedTraitEffects: [],
    traitDifficultyDelta: 0,
    // +1 owed by a Major Action bought with Momentum this turn. Read once at open
    // time so the readout cannot drift if the turn ends mid-dialog.
    extraActionDifficulty: getExtraActionDifficulty(actor),
    traitComplicationDelta: 0,
    traitBonusMomentum: 0,
    traitBonusThreat: 0,
    hasTraitReroll: false,
    traitRerollSource: null,
    hasGenericTraitReroll: false,
    crewFailed: false,
    weaponContext,
    stationId,
    selectedTaskStationId: null,
    // Station's own named officer (from crew manifest). Never an assisting officer —
    // assisting officers are tracked separately in assistOfficers below.
    officer: officerStats,
    // Named assisting officers — one per pending assist declaration for this station.
    // Each adds their own d20 with a per-officer crit threshold.
    assistOfficers: _assistOfficerStates,
    namedAssistDice: [],    // populated by _doRoll
    // Attack Pattern — Helm officer (or crew) assists the attack roll using Control+Conn.
    // Three modes:
    //   helmOfficer != null            → named officer with full STA2e stats (selects + focus flags)
    //   hasActorAtHelm && !helmOfficer → actor at helm but no STA2e stats (selects + focus flags, crew target)
    //   !hasActorAtHelm                → pure NPC crew — always rolls with focus, no GM input needed
    hasAttackPattern,
    helmOfficer,          // readOfficerStats() result — null if no stats
    hasActorAtHelm: _hasActorAtHelm,  // actor at helm but no full STA2e stats
    helmActorName: _helmActorName,   // their name for display when hasActorAtHelm
    attackRunActive,      // true = Attack Run talent, Difficulty reduction suppressed
    apAttrKey: "control",
    apDiscKey: "conn",
    apHasFocus: false,
    apDedicatedFocus: false,
    apAssistDice: [],     // rolled AP assist dice
    // The Helm officer rolls their own Attack Pattern die from the Working Results
    // card whenever an actor holds the Helm slot — the same deal every other assist
    // gets. A bare crew-quality Helm (nobody assigned) still auto-rolls in _doRoll.
    helmActorId: helmOfficer?.id ?? _helmActorIds.find(Boolean) ?? null,
    apPending: hasAttackPattern && !!(helmOfficer || _hasActorAtHelm),
    rallyContext,         // true = Rally task — ship does not assist, post Threat card on result
    taskLabel,            // short label shown in dialog title + chat card header, e.g. "Rally"
    taskContext,          // optional longer description shown in chat card subheader
    taskCallback,         // optional fn({ successes, passed, state, actor, token }) called after post
    opposedTaskRef,       // optional serializable link back to an opposed-task chat card
    opposedTraitTarget,   // optional opponent reference for deterministic target trait collection
    suppressWeaponResolution,
    breachPenalty,        // { breaches, destroyThreshold, difficultyPenalty, isDestroyed, penaltyNote }
    // Apply breach difficulty penalty to starting difficulty
    // Priority: startDifficulty > opposedDifficulty > weapon type default (torpedo=3, energy=2)
    difficulty: (() => {
      const base = startDifficulty !== null ? startDifficulty
        : opposedDifficulty !== null ? opposedDifficulty
          : (weaponContext && isDestructible(_selectedCombatTargetToken({ weaponContext, groundMode, combatTaskContext }))
            ? getDestructibleConfig(_selectedCombatTargetToken({ weaponContext, groundMode, combatTaskContext })).difficulty
            : weaponContext?.isTorpedo ? 3 : 2) + (weaponContext?.cumbersome ? 1 : 0);
      // Opposed rolls carry their own small-craft term through the opposed
      // pipeline's `smallCraftPenalty` option (see opposed-task.js), so adding
      // it again here would double-count it.
      const smallCraftMod = opposedDifficulty !== null
        ? 0
        : _smallCraftDifficultyMod({
            selectedTargetId: combatTaskContext?.preTargetId ?? null,
            combatTaskContext,
            weaponContext,
            groundMode,
          });
      const attackPatternReduction = opposedDifficulty !== null
        ? 0
        : _attackPatternDifficultyReduction({
            selectedTargetId: combatTaskContext?.preTargetId ?? null,
            combatTaskContext,
            weaponContext,
            groundMode,
          });
      // Same opposed rule as Small Craft: the opposed pipeline carries it.
      const concealmentMod = opposedDifficulty !== null
        ? 0
        : _concealmentDifficultyMod({
            selectedTargetId: combatTaskContext?.preTargetId ?? null,
            combatTaskContext,
            weaponContext,
            groundMode,
          });
      if (!breachPenalty.isDestroyed && breachPenalty.difficultyPenalty > 0) {
        return Math.max(0, base + breachPenalty.difficultyPenalty + smallCraftMod + concealmentMod - attackPatternReduction);
      }
      return Math.max(0, base + smallCraftMod + concealmentMod - attackPatternReduction);
    })(),
    _isNpc: (() => {
      const CombatHUD = game.sta2eToolkit?.CombatHUD;
      return CombatHUD ? CombatHUD.isNpcShip(actor) : true;
    })(),
    officerAttrKey: defaultOfficerAttr,
    officerDiscKey: defaultOfficerDisc,
    sheetMode,        // true = opened from character sheet — attr/disc fixed, no selectors shown
    showAssistRollToggle: !!showAssistRollToggle,
    isAssistRoll: isAssistRoll,  // true = this roll assists another player's task
    methodicalPlanningAssist: !!methodicalPlanningAssist,
    availableShips,   // serialized ship list for sheet-mode ship selector
    onAssignShips,    // callback: opens assign dialog, returns updated ship list
    selectedShipIdx: initialShipIdx,   // restored from pending task or starts unselected
    combatTaskContext,     // { bridgeStations, taskParams, myStations, combatShip, shipWeapons, targetShips, preTargetId } | null
    selectedTaskKey: null,      // currently chosen task key from TASK_PARAMS
    selectedTargetId: combatTaskContext?.preTargetId ?? null,  // pre-populated from Foundry targeting
    _baseDifficulty: startDifficulty,  // snapshot for Override +1 calc
    crewDice: [],
    crewAssistDice: [],
    shipDice: [],
    // Token doc reference so flag cleanup works inside _wireDiePips
    _tokenDoc: token?.document ?? token,
    // Talent rerolls (officer mode only — populated by detection above)
    hasTalentReroll: _talentReroll.hasReroll,    // Bold / Cautious (Disc) — one free crew die reroll
    talentRerollSource: _talentReroll.source,       // e.g. "Bold (Command)"
    talentRerollUsed: false,
    hasAdvisorReroll: _advisorReroll.hasReroll,   // Advisor talent on command-assisting officer
    advisorRerollSource: _advisorReroll.source,      // e.g. "Advisor (Spock)"
    advisorRerollUsed: false,
    hasSystemReroll: _sysReroll.hasReroll,       // system-specific talent (framework, manual for now)
    systemRerollSource: _sysReroll.source,
    systemRerollUsed: false,
    // Determination — arm-button state (set post-roll by GM pressing a button)
    detRerollUsed: false,  // Determination multi-dice reroll consumed
    // Central arm state — which reroll ability button is currently "armed"
    // Values: null | "talent" | "advisor" | "system" | "shipTalent" | "detReroll"
    activeRerollAbility: null,
    // ── Batch-2 talent state ──────────────────────────────────────────────────
    // Technical Expertise — post-roll radio panel: choose one die (crew or ship)
    hasTechExpertise: _techExpertise.hasReroll,
    techExpertiseSource: _techExpertise.source,
    techExpertiseUsed: false,
    // Procedural Compliance — pre-roll: reduce pool by 1, inject auto-success die
    hasProcedural: _hasProcedural,
    proceduralUsed: false,
    // Piercing Salvo — note only (torpedo weapon context)
    hasPiercingSalvo: _hasPiercingSalvo,
    // Chief of Staff — assisting officer talent at Medical station
    hasChiefOfStaff: _cosReroll.hasReroll,
    chiefOfStaffSource: _cosReroll.source,
    assistRerollsUsed: [],   // populated in _doRoll: bool[] per namedAssistDice
    // Fast Targeting Systems — ship talent, enhances tsNote (no separate reroll)
    hasFastTargeting: _hasFastTargeting,
    // Ship talent crew die reroll — Improved Damage Control / Rugged Design (manual checkbox)
    hasShipTalentReroll: _shipTalentReroll.hasReroll,
    shipTalentRerollSource: _shipTalentReroll.source,
    shipTalentRerollUsed: false,
    // Multi-Tasking — Override task: use Conn disc + Conn dept instead of task default
    hasMultiTasking: _hasMultiTasking,
    multiTaskingActive: false,
    _taskDefaultDisc: null,   // stored when a task button is clicked, for revert on uncheck
    _taskDefaultShipDept: null,
    // Communications Officer: Computers/Communications ship assist die counts as 1
    hasCommunicationsOfficer: _communicationsOfficer.hasTalent,
    communicationsOfficerSource: _communicationsOfficer.source,
    communicationsOfficerShipAssistActive: false,
    // Make Your Own Luck: suffer 1 Stress to turn one failed task die into target number
    hasMakeYourOwnLuck: _makeYourOwnLuck.hasTalent,
    makeYourOwnLuckSource: _makeYourOwnLuck.source,
    makeYourOwnLuckUsed: false,
    // Generic one-die reroll — always available for any talent/trait effect not covered above
    genericRerollUsed: false,
    // NPC ship mode: after rolling, post the interactive chat card (same as playerMode)
    // instead of keeping the DialogV2 open for rerolls. This lets the sta2e-player-confirm
    // handler fire correctly — which is required for the opposed task chain to work.
    // True for any NPC ship roll that is not already player/ground/assist mode.
    npcShipMode: !playerMode && !groundMode && !isAssistRoll,
  };
  applyCrewRollScores(state);

  // ── Player mode: post-roll chat card ──────────────────────────────────────────
  // Defined here (inside openNpcRoller) to capture the state/actor/token closure.
  const _postPlayerRollToChat = () => {
    const callbackId = foundry.utils.randomID();
    const rollOwnerUserId = game.user.id;
    const allowedUserIds = rollOwnerUserId ? [rollOwnerUserId] : [];
    if (state.taskCallback) {
      PlayerRollCallbacks.set(callbackId, {
        taskCallback: state.taskCallback,
        actor,
        token,
      });
    }

    const rollData = {
      skinTheme,
      callbackId,
      // Whether a taskCallback was registered for this roll. PlayerRollCallbacks is
      // per-client, so the resolving client cannot infer this from the map alone.
      hasTaskCallback: !!state.taskCallback,
      opposedTaskRef: state.opposedTaskRef ?? null,
      actorId: actor.id,
      tokenId: token?.id ?? null,
      actorName: state.actorName,
      stationId: state.stationId,
      selectedTaskKey: state.selectedTaskKey ?? null,
      selectedTaskStationId: state.selectedTaskStationId ?? null,
      combatShipActorId: state.combatTaskContext?.combatShip?.actorId ?? null,
      // Where the pending assists were actually read from. On a character-sheet roll
      // that is the SHIP token, not this card's token — the confirm handler needs it
      // to clear the right key.
      assistStationId: state._assistStationId ?? null,
      assistTokenId:   state._assistTokenDoc?.id ?? null,
      assistSceneId:   state._assistTokenDoc?.parent?.id ?? null,
      paymentSpent: state.paymentSpent ?? null,

      taskLabel: state.taskLabel ?? "",
      taskContext: state.taskContext ?? null,
      selectedTaskKey: state.selectedTaskKey ?? state.combatTaskContext?._selected?.taskKey ?? null,
      taskKey: state.selectedTaskKey ?? state.combatTaskContext?._selected?.taskKey ?? null,
      weaponContext: state.weaponContext
        ? {
          name: state.weaponContext.name,
          isTorpedo: !!state.weaponContext.isTorpedo,
          weaponId: state.weaponContext.weaponId ?? null,
          shipActorId: state.weaponContext.shipActorId ?? null,
          primaryTargetTokenId: state.weaponContext.primaryTargetTokenId ?? null,
          isArray: !!state.weaponContext.isArray,
          isSalvo: !!state.weaponContext.isSalvo,
          salvoMode: state.weaponContext.salvoMode ?? null,
          useStun: state.weaponContext.useStun ?? null,
          deadlyCostsThreat: state.weaponContext.deadlyCostsThreat ?? false,
          // Ground Charge quality picked at declaration ("area"|"intense"|"piercing")
          chargeQuality: state.weaponContext.chargeQuality ?? null,
          // Squad attack: the hit bonus, set by _doRoll (squad.js)
          squad: state.weaponContext.squad ?? null,
        }
        : null,
      callOutTargetsEligible: state.callOutTargetsEligible ?? false,
      rallyContext: state.rallyContext ?? false,

      difficulty: state.difficulty,
      crewDice: state.crewDice,
      shipDice: state.shipDice ?? [],
      crewAssistDice: state.crewAssistDice ?? [],
      apAssistDice: state.apAssistDice ?? [],
      namedAssistDice: [],   // empty until officers roll via chat card buttons

      crewTarget: state.crewTarget,
      shipTarget: state.shipTarget,
      crewCritThresh: state.crewCritThresh,
      shipCritThresh: state.shipCritThresh,
      crewAttr: state.crewAttr,
      crewDept: state.crewDept,
      shipSystems: state.shipSystems,
      shipDept: state.shipDept,
      compThresh: state.compThresh ?? 20,
      // Assist rolls always show the die regardless of success — "crew failed" concept
      // doesn't apply when the whole point is to display the single rolled die.
      crewFailed: state.isAssistRoll ? false : (state.crewFailed ?? false),

      hasTalentReroll: state.hasTalentReroll ?? false,
      talentRerollUsed: state.talentRerollUsed ?? false,
      talentRerollSource: state.talentRerollSource ?? null,
      hasAdvisorReroll: state.hasAdvisorReroll ?? false,
      advisorRerollUsed: state.advisorRerollUsed ?? false,
      advisorRerollSource: state.advisorRerollSource ?? null,
      hasSystemReroll: state.hasSystemReroll ?? false,
      systemRerollUsed: state.systemRerollUsed ?? false,
      systemRerollSource: state.systemRerollSource ?? null,
      hasShipTalentReroll: state.hasShipTalentReroll ?? false,
      shipTalentRerollUsed: state.shipTalentRerollUsed ?? false,
      shipTalentRerollSource: state.shipTalentRerollSource ?? null,
      detRerollUsed: state.detRerollUsed ?? false,
      genericRerollUsed: state.genericRerollUsed ?? false,
      hasTargetingSolution: state.hasTargetingSolution ?? false,
      hasFastTargeting: state.hasFastTargeting ?? false,
      tsChoice: state.tsChoice ?? null,
      tsSystem: state.tsSystem ?? null,
      tsRerollUsed: state.tsRerollUsed ?? false,
      hasCalibratesensors: state.hasCalibratesensors ?? false,
      csRerollUsed: state.csRerollUsed ?? false,
      hasTechExpertise: state.hasTechExpertise ?? false,
      techExpertiseUsed: state.techExpertiseUsed ?? false,
      techExpertiseSource: state.techExpertiseSource ?? null,
      aimRerolls: state.aimRerolls ?? 0,
      aimRerollsUsed: state.aimRerollsUsed ?? 0,
      appliedTraitEffects: state.appliedTraitEffects ?? [],
      traitDifficultyDelta: state.traitDifficultyDelta ?? 0,
      extraActionDifficulty: state.extraActionDifficulty ?? 0,
      traitComplicationDelta: state.traitComplicationDelta ?? 0,
      traitBonusMomentum: state.traitBonusMomentum ?? 0,
      traitBonusThreat: state.traitBonusThreat ?? 0,
      hasTraitReroll: state.hasTraitReroll ?? false,
      traitRerollSource: state.traitRerollSource ?? null,
      hasFlightController: state.hasFlightController ?? false,
      flightControllerSource: state.flightControllerSource ?? null,
      flightControllerActive: state.flightControllerActive ?? false,
      // Tri-state, so the card and the combat-HUD confirm path reach the same
      // verdict the dialog did — including "explicitly unticked", which must not
      // fall back to the heuristic.
      flightControllerBonusSelected: state.flightControllerBonusSelected ?? null,
      hasNavigator: state.hasNavigator ?? false,
      navigatorSource: state.navigatorSource ?? null,
      navigatorActive: state.navigatorActive ?? false,
      navigatorTerrainSelected: state.navigatorTerrainSelected ?? false,
      navigatorComplicationsIgnored: state.navigatorComplicationsIgnored ?? 0,
      hasChiefEngineer: state.hasChiefEngineer ?? false,
      chiefEngineerSource: state.chiefEngineerSource ?? null,
      hasChiefEngineerReroll: state.hasChiefEngineerReroll ?? false,
      chiefEngineerRerollUsed: state.chiefEngineerRerollUsed ?? false,
      hasChiefMedicalOfficer: state.hasChiefMedicalOfficer ?? false,
      chiefMedicalOfficerSource: state.chiefMedicalOfficerSource ?? null,
      hasChiefOfSecurity: state.hasChiefOfSecurity ?? false,
      chiefOfSecuritySource: state.chiefOfSecuritySource ?? null,
      hasChiefTacticalOfficer: state.hasChiefTacticalOfficer ?? false,
      chiefTacticalOfficerSource: state.chiefTacticalOfficerSource ?? null,
      hasPiercingSalvo: state.hasPiercingSalvo ?? false,
      hasAdaptAndExcel: state.hasAdaptAndExcel ?? false,
      adaptAndExcelSource: state.adaptAndExcelSource ?? null,
      adaptAndExcelAttribute: state.adaptAndExcelAttribute ?? null,
      hasAdaptAndExcelReroll: state.hasAdaptAndExcelReroll ?? false,
      adaptAndExcelRerollUsed: state.adaptAndExcelRerollUsed ?? false,

      officerName: state.officer?.name ?? null,
      officerActorId: state.officer?.id ?? null,
      officerAttrKey: state.officerAttrKey ?? null,
      officerDiscKey: state.officerDiscKey ?? null,
      hasFocus: state.hasFocus ?? false,
      hasDedicatedFocus: state.hasDedicatedFocus ?? false,
      crewTarget: state.crewTarget,
      complicationRange: state.complicationRange ?? 1,
      shipName: (state.availableShips?.length > 0 && state.selectedShipIdx >= 0)
        ? (state.availableShips[state.selectedShipIdx]?.label ?? null)
        : null,
      shipAssist: state.shipAssist ?? false,
      shipSystemKey: state.shipSystemKey ?? null,
      shipDeptKey: state.shipDeptKey ?? null,
      hasAdvancedSensors: state.hasAdvancedSensors ?? false,
      advancedSensorsActive: state.advancedSensorsActive ?? false,
      reservePower: state.reservePower ?? false,
      hasCommunicationsOfficer: state.hasCommunicationsOfficer ?? false,
      communicationsOfficerSource: state.communicationsOfficerSource ?? null,
      communicationsOfficerShipAssistActive: state.communicationsOfficerShipAssistActive ?? false,
      hasMakeYourOwnLuck: state.hasMakeYourOwnLuck ?? false,
      makeYourOwnLuckSource: state.makeYourOwnLuckSource ?? null,
      makeYourOwnLuckUsed: state.makeYourOwnLuckUsed ?? false,
      hasPersistentTalent: state.hasPersistentTalent ?? false,
      persistentTalentSource: state.persistentTalentSource ?? null,
      persistentSelected: state.persistentSelected ?? false,
      persistentUsed: state.persistentUsed ?? false,
      persistentAutoSuccesses: state.persistentAutoSuccesses ?? 0,
      persistentAutoComplications: state.persistentAutoComplications ?? 0,
      hasShowOff: state.hasShowOff ?? false,
      showOffSource: state.showOffSource ?? null,
      showOffSelected: state.showOffSelected ?? false,
      testingTheorySelected: !state.isAssistRoll && !!state.testingTheorySelected,
      testingTheorySource: state.testingTheorySource ?? null,
      testingTheoryRerollUsed: state.testingTheoryRerollUsed ?? false,
      hasTheoryIntoPractice: state.hasTheoryIntoPractice ?? false,
      theoryIntoPracticeSource: state.theoryIntoPracticeSource ?? null,
      extendedTaskContext: state.extendedTaskContext ?? null,
      regionLogicContext: state.regionLogicContext ?? null,
      squadRoll: state.squadRoll ?? null,
      hasMeticulous: state.hasMeticulous ?? false,
      meticulousSource: state.meticulousSource ?? null,
      meticulousSelected: state.meticulousSelected ?? false,
      meticulousUsed: state.meticulousUsed ?? false,
      hasPercussiveMaintenance: state.hasPercussiveMaintenance ?? false,
      percussiveMaintenanceSource: state.percussiveMaintenanceSource ?? null,
      percussiveMaintenanceSelected: state.percussiveMaintenanceSelected ?? false,
      percussiveMaintenanceUsed: state.percussiveMaintenanceUsed ?? false,
      sheetMode: state.sheetMode ?? false,
      showAssistRollToggle: state.showAssistRollToggle ?? false,
      availableShips: state.availableShips ?? [],
      selectedShipIdx: state.selectedShipIdx ?? -1,
      playerMode: state.playerMode ?? false,
      crewQuality: state.crewQuality ?? null,
      isAlliedNpc: state.isAlliedNpc ?? false,
      alliedMomentumSource: state.alliedMomentumSource ?? "allied",
      alliedMomentumPool: state.alliedMomentumPool ?? "alliedNpcMomentum",
      usesPlayerPayment: state.usesPlayerPayment ?? false,
      isAssistRoll: state.isAssistRoll ?? false,
      assistOfficerName: state.isAssistRoll ? (state.officer?.name ?? actor.name) : null,
      assistApplied: null,

      // Pending assist officers (not yet rolled)
      pendingAssists: [
        ...(state.assistOfficers ?? []).map(ao => ({
          name: ao.name,
          actorId: ao.actorId ?? null,
          attrKey: ao.attrKey,
          discKey: ao.discKey,
          type: ao.type ?? null,
          hasFocus: ao.hasFocus,
          hasDedicatedFocus: ao.hasDedicatedFocus,
          callOutTargetsSource: state.callOutTargetsEligible && ao.actorId
            ? callOutTargetsSourceForActor(game.actors.get(ao.actorId), ao.name)
            : null,
          // Pre-compute target values so handler doesn't need live actor lookups
          attrVal: ao.stats ? (ao.stats.attributes[ao.attrKey] ?? 9) : 9,
          discVal: ao.stats ? (ao.stats.disciplines[ao.discKey] ?? 2) : 2,
        })),
        // Attack Pattern — the Helm officer's own die, deferred to them.
        // Not held in state.assistOfficers: that array drives the setup dialog's
        // assist section, the NPC named-assist auto-roll and _clearAssistFlag, and
        // this die belongs to none of them. It joins the queue only here.
        ...(state.apPending ? [{
          name: state.helmOfficer?.name ?? state.helmActorName ?? "Helm Officer",
          actorId: state.helmActorId ?? null,
          attrKey: state.apAttrKey,
          discKey: state.apDiscKey,
          type: "attack-pattern",
          hasFocus: state.apHasFocus,
          hasDedicatedFocus: state.apDedicatedFocus,
          callOutTargetsSource: null,
          // No stats on the actor → the crew-quality target, matching the old auto-roll.
          attrVal: state.helmOfficer?.attributes?.[state.apAttrKey] ?? state.crewAttr,
          discVal: state.helmOfficer?.disciplines?.[state.apDiscKey] ?? state.crewDept,
        }] : []),
      ],

      hasRapidFireTorpedo: state.hasRapidFireTorpedo ?? false,
      hasCalibrateWeapons: state.hasCalibrateWeapons ?? false,
      defenderSuccesses: state.defenderSuccesses ?? null,
      opposedDefenseType: state.opposedDefenseType ?? null,
      pointDefenseActive: !!state.pointDefenseActive,
      pointDefensePenalty: Number(state.pointDefensePenalty ?? 0),
      opposedDefenderBonus: state.opposedDefenderBonus ?? 0,
      groundMode: state.groundMode ?? false,
      groundIsNpc: state.groundIsNpc ?? false,
      noPoolButton: state.noPoolButton ?? false,
      suppressWeaponResolution: state.suppressWeaponResolution ?? false,
      // Snapshot of payment slots — used by downstream consumers (e.g. damage
      // card spend panel) to detect Threat-purchased d20s for Andorian Intense.
      // hasFreeExtraDie shifts the coins→dice thresholds, so it must travel too.
      paymentSlots: Array.isArray(state.paymentSlots) ? [...state.paymentSlots] : [],
      hasFreeExtraDie: !!state.hasFreeExtraDie,
      callOutTargetsSources: state.callOutTargetsSources ?? [],
    };

    ChatMessage.create({
      content: buildPlayerRollCardHtml(rollData),
      speaker: ChatMessage.getSpeaker({ token }),
      flags: {
        "sta2e-toolkit": {
          playerRollCard: !rollData.isAssistRoll,  // only main task cards are picker targets
          assistCard: rollData.isAssistRoll,
          rollOwnerUserId,
          allowedUserIds,
          rollData,        // stored for clean retrieval without HTML parsing
        },
      },
    }).catch(err => {
      console.error("STA2e Toolkit | failed to post task card:", err);
      ui.notifications?.error("STA2e Toolkit: could not post the task card — see console (F12).");
    });
    consumeSingleTaskTraits(state.appliedTraitEffects ?? []).catch(err =>
      console.warn("STA2e Toolkit | single-task trait cleanup failed:", err));
  };

  // ── Render setup dialog ──────────────────────────────────────────────────────
  let dialog;
  let dialogPosition = null;

  const _rememberDialogPosition = () => {
    if (!dialog) return;
    const pos = dialog.position ?? {};
    const rect = dialog.element?.getBoundingClientRect?.();
    const left = Number.isFinite(pos.left) ? pos.left : rect?.left;
    const top = Number.isFinite(pos.top) ? pos.top : rect?.top;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return;

    dialogPosition = {
      left,
      top,
    };
  };

  // The rolling actor's Sheet Skin (an explicit era, or Klingon / Romulan by
  // faction) dresses this roller and every card it posts. It is held for as long
  // as the roller is open — handlers write themed markup long after the build —
  // and travels on rollData as skinTheme for the card's rebuilds. The persistent
  // HUDs render under withBaseLcTheme, so holding it does not repaint them.
  const skinTheme = actorSkinTheme(actor)
    ?? (state.officer?.id ? actorSkinTheme(game.actors.get(state.officer.id)) : null);
  const releaseSkin = skinTheme ? pushLcThemeOverride(skinTheme) : () => {};

  const openDialog = async () => {
    // Player mode, NPC ship mode, ground character, OR ship-sheet assist:
    // post an interactive chat card immediately after rolling and close the dialog.
    // npcShipMode is included so the sta2e-player-confirm handler fires on the chat
    // card — required for the opposed task chain (defender roll → attacker roller)
    // to work correctly for all attacker/defender combinations.
    if ((state.playerMode || state.npcShipMode || state.groundMode || state.isAssistRoll) && state.phase === "rolled") {
      _postPlayerRollToChat();
      if (dialog) { try { dialog.close({ force: true }); } catch { } }
      return;
    }

    if (dialog) {
      _rememberDialogPosition();
      try { dialog.close(); } catch { }
    }

    const isRolled = state.phase === "rolled";
    if (!isRolled) {
      state.traitSuggestions = rollTraitSuggestions(actor, token, state);
      if (!state.traitSelectedIds?.length) {
        state.traitSelectedIds = state.traitSuggestions
          .filter(s => s.checked && !s.noteOnly)
          .map(s => s.id);
      }
      state.traitDifficultyDirections ??= {};
    }

    // Actor document to test for the extra-d20 species abilities (Andorian
    // Intense / Trill Patient). state.officer is a plain stats object
    // ({ id, name, attributes, ... }) with no .items, so it must be resolved to
    // the real Actor first. Falling back to `actor` is safe: in officer mode
    // that is the ship, which never carries a species ability.
    const _speciesSubjectActor = () =>
      (state.officer?.id ? game.actors.get(state.officer.id) : null) ?? actor ?? null;

    // Under an era with a roller skin (roller-skin.js) the content wears that era's
    // card frame; every other era renders exactly as before.
    const _rawContent = buildDialogContent(state, _shipDataRef.systems, _shipDataRef.depts, actor);
    const _content = isSkinnedRoller()
      ? skinRollerHtml(_rawContent, {
        title: state.weaponContext?.name ?? state.taskLabel ?? "Dice Roller",
        phase: isRolled ? "rolled" : "setup",
        passed: isRolled ? rollSuccessTotal(state) >= taskDifficulty(state) : true,
      })
      : _rawContent;

    dialog = new foundry.applications.api.DialogV2({
      window: {
        title: state.weaponContext
          ? `${actor.name} — ${state.weaponContext.name}`
          : state.taskLabel
            ? `${actor.name} — ${state.taskLabel}`
            : `Adv. Dice Roller — ${actor.name}`, resizable: false
      },
      ...(dialogPosition ? { position: dialogPosition } : {}),
      content: _content,
      buttons: isRolled
        ? [
          ...(state.weaponContext ? [{
            action: "resolve",
            label: `${rollSuccessTotal(state) >= taskDifficulty(state) ? "Resolve HIT" : "✗ Resolve MISS"}`,
            icon: "fas fa-crosshairs",
            default: true,
            callback: async () => {
              const totalSuccesses = rollSuccessTotal(state);
              const effectiveDifficulty = taskDifficulty(state);
              const isHit = totalSuccesses >= effectiveDifficulty;

              // Find the weapon item.
              // Sheet-roller path: weaponId + shipActorId are stored on weaponContext.
              // HUD roller path: weapon is on actor (which IS the ship actor).
              const _weaponSrcActor = state.weaponContext.shipActorId
                ? game.actors.get(state.weaponContext.shipActorId)
                : actor;
              const weapon = state.weaponContext.weaponId
                ? _weaponSrcActor?.items.get(state.weaponContext.weaponId)
                : _weaponSrcActor?.items.find(i =>
                  i.name === state.weaponContext.name && i.type === "starshipweapon2e"
                );
              if (!weapon) {
                ui.notifications.warn(`Could not find weapon "${state.weaponContext.name}".`);
                return;
              }

              // Auto-bank float to pool + post the Momentum Overflow Tracker
              // BEFORE the summary card so the summary renders the "banked" notice
              // and downstream damage cards can link via state.trackerMessageId.
              const _hitSuccesses = rollSuccessTotal(state);
              const _hitMomentum = Math.max(0, _hitSuccesses - effectiveDifficulty);
              const _hitSpeciesBonus = speciesExtraDieBonusMomentum({
                slots: state.paymentSlots,
                hasFreeExtraDie: state.hasFreeExtraDie,
                passed: isHit,
                actor: _speciesSubjectActor(),
              });
              const _hitShowOffBonus = (showOffBonusMomentum(state, isHit) + theoryIntoPracticeBonusMomentum(state, isHit));
              const _hitCallOutTargetsBonus = callOutTargetsBonusMomentum(state, isHit);
              const _hitPlanOfActionBonus = isHit ? planOfActionBonusMomentum(state.appliedTraitEffects ?? [], state.officer ? game.actors.get(state.officer.id) : actor) : 0;
              const _hitFlightControllerBonus = flightControllerBonusMomentum(state, isHit);
              const _hitChiefMedicalBonus = chiefMedicalOfficerBonusMomentum(state, isHit);
              const _hitPackTacticsBonus = packTacticsBonusMomentum(state, isHit);
              const _hitPool = _rollResourceProfile(state, actor).generatedPool;
              const _hitTraitBonus = isHit
                ? Math.max(0, Number(_hitPool === "threat" ? state.traitBonusThreat : state.traitBonusMomentum) || 0)
                : 0;
              const _hitWQ = weapon?.system?.qualities ?? {};
              const _hitVersatile = Number(_hitWQ.versatilex ?? _hitWQ.versatile ?? 0) || 0;
              if (isHit && !state.noPoolButton && (_hitMomentum > 0 || _hitSpeciesBonus > 0 || _hitShowOffBonus > 0 || _hitCallOutTargetsBonus > 0 || _hitPlanOfActionBonus > 0 || _hitFlightControllerBonus > 0 || _hitChiefMedicalBonus > 0 || _hitPackTacticsBonus > 0 || _hitTraitBonus > 0 || _hitVersatile > 0)) {
                try {
                  const _hitTrackerRes = await createTracker(actor, {
                    totalGenerated: _hitMomentum,
                    bonus: _hitSpeciesBonus + _hitShowOffBonus + _hitCallOutTargetsBonus + _hitPlanOfActionBonus + _hitFlightControllerBonus + _hitChiefMedicalBonus + _hitPackTacticsBonus + _hitTraitBonus,
                    versatile: _hitVersatile,
                    weaponName: weapon?.name ?? null,
                    pool:  _hitPool,
                    speakerToken: token,
                  });
                  state.autoBanked = true;
                  state.trackerMessageId = _hitTrackerRes?.message?.id ?? null;
                  state.trackerFloat = _hitTrackerRes?.float ?? 0;
                  state.trackerBanked = _hitTrackerRes?.banked ?? 0;
                } catch (err) { console.error("STA2e Toolkit | createTracker error:", err); }
              }

              // Post the roller summary to chat
              ChatMessage.create({
                content: buildChatCard(state.actorName, state),
                speaker: ChatMessage.getSpeaker({ token }),
              }).catch(err => {
                console.error("STA2e Toolkit | failed to post task card:", err);
                ui.notifications?.error("STA2e Toolkit: could not post the task card — see console (F12).");
              });
              consumeSingleTaskTraits(state.appliedTraitEffects ?? []).catch(err =>
                console.warn("STA2e Toolkit | single-task trait cleanup failed:", err));

              // Clear any pending assist flag for this station (same as the non-weapon path)
              (async () => { await _clearAssistFlag(); })();
              await _clearCompletedTaskMinors();

              // Then run the full ship attack resolution flow
              const CombatHUD = game.sta2eToolkit?.CombatHUD;
              if (!CombatHUD) { ui.notifications.warn("CombatHUD not available."); return; }

              // Calibrate Weapons: +1 damage on this attack, then consume the flag
              const calibrateWeaponsBonus = state.hasCalibrateWeapons && !state.cwBonusApplied ? 1 : 0;
              if (calibrateWeaponsBonus) {
                state.cwBonusApplied = true;
                const tokenDoc = state._tokenDoc;
                if (tokenDoc) tokenDoc.unsetFlag("sta2e-toolkit", "calibrateWeapons").catch(() => { });
              }

              // Compute attacker's total successes for opposed task delta
              const attackerTotalSuccesses = rollSuccessTotal(state);
              const attackComplications = Math.max(0, allRolledDice(state)
                .filter(d => d.complication).length + autoComplications(state)
                - complicationsIgnored(state));

              // Sheet-roller path: use the ship token, not the character token
              const resolveToken = state.weaponContext.shipActorId
                ? canvas.tokens?.placeables.find(t => t.actor?.id === state.weaponContext.shipActorId) ?? token
                : token;

              if (!resolveToken) {
                ui.notifications.warn("Could not find ship token — attack resolution cancelled.");
                return;
              }

              // Sync Targeting Solution benefit choice to token flag so resolveShipAttack
              // can read the pre-declared choice without a post-roll dialog.
              if (state.hasTargetingSolution && state.tsChoice) {
                const _tsBenefit = state.hasFastTargeting ? "both" : state.tsChoice;
                await CombatHUD.setTargetingSolution(resolveToken, {
                  active: true,
                  benefit: _tsBenefit,
                  system: state.tsSystem ?? null,
                });
              }

              // Floating momentum = the unbankable overflow returned by createTracker
              // (computed earlier in this callback). The full overflow has already
              // been split into banked (to pool) + float (to tracker) above.
              const _floatingMomentum = state.trackerFloat ?? 0;
              // Extra-d20 species abilities (extra dice cost a cumulative 1/3/6 coins).
              // Andorian Intense: +1 per extra d20 PURCHASED so long as at least one
              // coin was Threat. Trill Patient: +1 per extra d20 whose own cost segment
              // contained a Momentum coin. Capped at the dice bought. Not bankable.
              const _speciesTalentBonus = speciesExtraDieBonusMomentum({
                slots: state.paymentSlots,
                hasFreeExtraDie: state.hasFreeExtraDie,
                passed: isHit,
                actor: _speciesSubjectActor(),
              });
              const _showOffTalentBonus = (showOffBonusMomentum(state, isHit) + theoryIntoPracticeBonusMomentum(state, isHit));
              const _callOutTargetsTalentBonus = callOutTargetsBonusMomentum(state, isHit);
              const _planOfActionTalentBonus = isHit ? planOfActionBonusMomentum(state.appliedTraitEffects ?? [], state.officer ? game.actors.get(state.officer.id) : actor) : 0;
              const _flightControllerTalentBonus = flightControllerBonusMomentum(state, isHit);
              const _chiefMedicalTalentBonus = chiefMedicalOfficerBonusMomentum(state, isHit);
              const _packTacticsTalentBonus = packTacticsBonusMomentum(state, isHit);
              const _traitTalentBonus = isHit
                ? Math.max(0, Number(_hitPool === "threat" ? state.traitBonusThreat : state.traitBonusMomentum) || 0)
                : 0;
              await CombatHUD.resolveShipAttack(resolveToken, weapon, isHit, {
                squad: state.weaponContext.squad ?? null,
                overrideTargets: state.weaponContext.primaryTargetTokenId
                  ? [canvas.tokens?.get(state.weaponContext.primaryTargetTokenId)].filter(Boolean)
                  : null,
                salvoMode: state.weaponContext.salvoMode ?? "area",
                rapidFireBonus: state.hasRapidFireTorpedo && state.weaponContext.isTorpedo ? 1 : 0,
                calibrateWeaponsBonus,
                chiefTacticalOfficerAvailable: !!state.hasChiefTacticalOfficer,
                piercingSalvoAvailable: !!state.hasPiercingSalvo,
                defenderSuccesses: state.defenderSuccesses,
                opposedDefenseType: state.opposedDefenseType,
                pointDefenseActive: !!state.pointDefenseActive,
                pointDefensePenalty: Number(state.pointDefensePenalty ?? 0),
                attackerSuccesses: state.opposedDefenseType !== null ? attackerTotalSuccesses : null,
                opposedDefenderBonus: state.opposedDefenderBonus ?? 0,
                floatingMomentum: _floatingMomentum,
                intenseTalentBonus: _speciesTalentBonus + _showOffTalentBonus + _callOutTargetsTalentBonus + _planOfActionTalentBonus + _flightControllerTalentBonus + _chiefMedicalTalentBonus + _packTacticsTalentBonus + _traitTalentBonus,
                trackerMessageId: state.trackerMessageId ?? null,
                momentumPool: _hitPool,
                complications: attackComplications,
                opposedMomentumAwarded: state.opposedDefenseType !== null && (
                  (state.trackerBanked ?? 0) > 0
                  || (state.trackerFloat ?? 0) > 0
                  || !!state.trackerMessageId
                ),
              });

              // Attack Pattern stays active after the attack — it persists until the
              // helm officer's next turn per STA2e rules, allowing multiple attacks to
              // use it in the same round. The GM clears it via the Combat HUD status row.
            },
          }] : [{
            action: state.taskCallback ? "post-resolve" : "post",
            label: state.rallyContext ? "Post Rally Result" : state.taskCallback ? `✓ Post & Resolve` : "Post to Chat",
            icon: state.taskCallback ? "fas fa-check-circle" : "fas fa-comments",
            default: true,
            callback: async () => {
              // Compute success/momentum so we can auto-bank + post tracker BEFORE
              // the summary card renders. The summary then shows "banked" instead
              // of the manual → Pool button, and downstream damage cards (from
              // taskCallback) can link via state.trackerMessageId.
              const _prAllDice = allRolledDice(state);
              const _prSuccesses = rollSuccessTotal(state);
              const _prDifficulty = taskDifficulty(state);
              const _prPassed = _prSuccesses >= _prDifficulty;
              const _prMomentum = Math.max(0, _prSuccesses - _prDifficulty);
              const _prComplications = Math.max(0, _prAllDice.filter(d => d.complication).length
                + autoComplications(state) - complicationsIgnored(state));
              const _prSpeciesBonus = speciesExtraDieBonusMomentum({
                slots: state.paymentSlots,
                hasFreeExtraDie: state.hasFreeExtraDie,
                passed: _prPassed,
                actor: _speciesSubjectActor(),
              });
              const _prShowOffBonus = (showOffBonusMomentum(state, _prPassed) + theoryIntoPracticeBonusMomentum(state, _prPassed));
              const _prCallOutTargetsBonus = callOutTargetsBonusMomentum(state, _prPassed);
              const _prPlanOfActionBonus = _prPassed ? planOfActionBonusMomentum(state.appliedTraitEffects ?? [], state.officer ? game.actors.get(state.officer.id) : actor) : 0;
              const _prFlightControllerBonus = flightControllerBonusMomentum(state, _prPassed);
              const _prChiefMedicalBonus = chiefMedicalOfficerBonusMomentum(state, _prPassed);
              const _prPackTacticsBonus = packTacticsBonusMomentum(state, _prPassed);
              const _prPool = _rollResourceProfile(state, actor).generatedPool;
              const _prTraitBonus = _prPassed
                ? Math.max(0, Number(_prPool === "threat" ? state.traitBonusThreat : state.traitBonusMomentum) || 0)
                : 0;
              if (_prPassed && !state.noPoolButton && !state.rallyContext && (_prMomentum > 0 || _prSpeciesBonus > 0 || _prShowOffBonus > 0 || _prCallOutTargetsBonus > 0 || _prPlanOfActionBonus > 0 || _prFlightControllerBonus > 0 || _prChiefMedicalBonus > 0 || _prPackTacticsBonus > 0 || _prTraitBonus > 0)) {
                try {
                  const _prTrackerRes = await createTracker(actor, {
                    totalGenerated: _prMomentum,
                    bonus: _prSpeciesBonus + _prShowOffBonus + _prCallOutTargetsBonus + _prPlanOfActionBonus + _prFlightControllerBonus + _prChiefMedicalBonus + _prPackTacticsBonus + _prTraitBonus,
                    pool:  _prPool,
                    speakerToken: token,
                  });
                  state.autoBanked = true;
                  state.trackerMessageId = _prTrackerRes?.message?.id ?? null;
                  state.trackerFloat = _prTrackerRes?.float ?? 0;
                  state.trackerBanked = _prTrackerRes?.banked ?? 0;
                } catch (err) { console.error("STA2e Toolkit | createTracker error:", err); }
              }

              // Always post the roller summary card
              ChatMessage.create({
                content: buildChatCard(state.actorName, state),
                speaker: ChatMessage.getSpeaker({ token }),
              }).catch(err => {
                console.error("STA2e Toolkit | failed to post task card:", err);
                ui.notifications?.error("STA2e Toolkit: could not post the task card — see console (F12).");
              });
              consumeSingleTaskTraits(state.appliedTraitEffects ?? []).catch(err =>
                console.warn("STA2e Toolkit | single-task trait cleanup failed:", err));

              // Clear any pending assist flag for this station now that the task is posted
              (async () => { await _clearAssistFlag(); })();
              await _clearCompletedTaskMinors();

              // Fire taskCallback if provided — passes full context so the
              // caller can resolve success/failure without a second dialog
              if (state.taskCallback) {
                // Use async IIFE so async callbacks are awaited and errors caught
                (async () => {
                  try {
                    await state.taskCallback({ successes: _prSuccesses, passed: _prPassed, momentum: _prMomentum, complications: _prComplications, state, actor, token });
                  } catch (err) {
                    console.error("STA2e Toolkit | taskCallback error:", err);
                    ui.notifications?.error("STA2e Toolkit: Task result error — see console.");
                  }
                })();
              }

              // Rally: immediately follow with a Threat/Momentum result card
              if (state.rallyContext) {
                // Rally counts the crew pool plus the generic crew assist die only —
                // and the assist die scores nothing if the crew pool scored nothing.
                const allDice = state.crewFailed
                  ? [...state.crewDice]
                  : [...state.crewDice, ...(state.crewAssistDice ?? [])];
                const successes = countSuccesses(allDice) + autoSuccesses(state);
                const isNpc = state._isNpc ?? true;
                const currency = isNpc ? "Threat" : "Momentum";
                const icon = isNpc ? "⚡" : "💫";
                const { LC } = game.sta2eToolkit ?? {};
                const font = LC?.font ?? "var(--font-primary)";
                const primary = LC?.primary ?? "#ff9900";
                const tertiary = LC?.tertiary ?? "#ffcc66";
                const textDim = LC?.textDim ?? "#888";

                const rallyTitle = `${icon} RALLY — ${currency.toUpperCase()} GENERATED`;
                const rallyBody = `
                        <div style="font-size:12px;font-weight:700;color:${tertiary};
                          margin-bottom:6px;">${actor.name}</div>
                        <div style="font-size:32px;font-weight:700;color:${primary};
                          text-align:center;padding:4px 0;font-family:${font};">
                          +${successes}
                        </div>
                        <div style="font-size:11px;color:${textDim};text-align:center;">
                          ${currency}${successes !== 1 ? "" : ""} · Presence + Command · Difficulty 0
                        </div>`;

                ChatMessage.create({
                  content: lcarsChatCard({
                    title: rallyTitle,
                    accent: primary,
                    body: rallyBody,
                    legacy: () => `
                      <div style="border:2px solid ${primary};border-radius:3px;
                        background:rgba(255,153,0,0.06);padding:8px 10px;
                        font-family:${font};">
                        <div style="font-size:9px;font-weight:700;color:${primary};
                          letter-spacing:0.1em;text-transform:uppercase;margin-bottom:5px;">
                          ${rallyTitle}
                        </div>${rallyBody}
                      </div>`,
                  }),
                  speaker: ChatMessage.getSpeaker({ token }),
                }).catch(err => {
                  console.error("STA2e Toolkit | failed to post Rally card:", err);
                  ui.notifications?.error("STA2e Toolkit: could not post the Rally card — see console (F12).");
                });
              }
            },
          }]),
          {
            action: "post",
            label: state.taskCallback ? "Post Dice Only" : "Post Results",
            icon: "fas fa-comments",
            default: false,
            callback: async () => {
              ChatMessage.create({
                content: buildChatCard(state.actorName, state),
                speaker: ChatMessage.getSpeaker({ token }),
              }).catch(err => {
                console.error("STA2e Toolkit | failed to post task card:", err);
                ui.notifications?.error("STA2e Toolkit: could not post the task card — see console (F12).");
              });
              consumeSingleTaskTraits(state.appliedTraitEffects ?? []).catch(err =>
                console.warn("STA2e Toolkit | single-task trait cleanup failed:", err));
              // Clear any pending assist flag for this station now that the task is posted
              (async () => { await _clearAssistFlag(); })();
              await _clearCompletedTaskMinors();
            },
          },
          {
            action: "reroll-all",
            label: "Re-roll All",
            icon: "fas fa-dice",
            callback: () => {
              // Re-roll all main + ship dice (assist dice are never rerolled)
              // Post a public shaming message to chat first
              const quip = "Your GM has committed an act of skullduggery and invoked the dice gods to force them to do the GM's bidding!";
              ChatMessage.create({
                content: `
                    <div style="background:#1a0000;border:2px solid #ff3333;border-radius:4px;
                      padding:8px 12px;font-family:'Arial Narrow',sans-serif;">
                      <div style="color:#ff3333;font-size:11px;font-weight:700;
                        letter-spacing:0.15em;text-transform:uppercase;margin-bottom:4px;">
                        🚨 GM CHEATING DETECTED 🚨
                      </div>
                      <div style="color:#ffcc88;font-size:12px;">
                        ${quip}
                      </div>
                    </div>`,
                speaker: ChatMessage.getSpeaker({ token }),
              });
              const speaker = ChatMessage.getSpeaker({ token });
              // finally: the DialogV2 has already closed by now, so a throw here
              // would otherwise leave the user with no dialog and no chat card.
              (async () => {
                try {
                  await _doRoll(state, speaker);
                } catch (err) {
                  console.error("STA2e Toolkit | task roll failed:", err);
                  ui.notifications?.error("STA2e Toolkit: task roll failed — see console (F12).");
                } finally {
                  openDialog();
                }
              })();
            },
          },
          {
            action: "back",
            label: "← Setup",
            icon: "fas fa-arrow-left",
            callback: () => {
              state.phase = "setup";
              openDialog();
            },
          },
        ]
        : [
          {
            action: "roll",
            label: state.breachPenalty?.isDestroyed ? "System Destroyed" : "Roll",
            icon: "fas fa-dice-d20",
            default: !state.breachPenalty?.isDestroyed,
            callback: (event, btn, dlg) => {
              if (state.breachPenalty?.isDestroyed) {
                ui.notifications.warn(`STA2e Toolkit: ${state.breachPenalty.label} is destroyed — this task cannot be attempted.`);
                return;
              }
              const speaker = ChatMessage.getSpeaker({ token });
              _readSetupInputs(state, dlg.element ?? dlg, _shipDataRef.systems, _shipDataRef.depts);
              // finally: the DialogV2 has already closed by now, so a throw here
              // would otherwise leave the user with no dialog and no chat card.
              (async () => {
                try {
                  await _doRoll(state, speaker);
                } catch (err) {
                  console.error("STA2e Toolkit | task roll failed:", err);
                  ui.notifications?.error("STA2e Toolkit: task roll failed — see console (F12).");
                } finally {
                  openDialog();
                }
              })();
            },
          },
          {
            action: "cancel",
            label: "Cancel",
            icon: "fas fa-times",
          },
        ],
    });

    await dialog.render(true);
    // Era skins only: Roll / Resolve / Cancel move inside the frame.
    try {
      seatRollerFooter(dialog.element);
      // The footer moved and the skin's screen now gives way under core's
      // height cap (roller.css); measure again so core re-clamps the top.
      if (dialog.element?.classList.contains("sta2e-roller-win")) dialog.setPosition({ height: "auto" });
    }
    catch (err) { console.warn("STA2e Toolkit | roller footer skin failed:", err); }

    if (isRolled) {
      // Wire die reroll clicks — TS/CS for crew dice, Rapid-Fire for ship dice, talent/det for officer
      // TS reroll die-click only applies when benefit is "reroll" or "both" (not "system")
      const _tsIsReroll = state.tsChoice !== "system";
      const anyPipReroll = (state.hasTargetingSolution && _tsIsReroll && !state.tsRerollUsed)
        || (state.hasRapidFireTorpedo && !state.rfRerollUsed)
        || (state.hasCalibratesensors && !state.csRerollUsed)
        || (state.hasTechExpertise && !state.techExpertiseUsed)
        || (state.hasChiefOfStaff && state.assistRerollsUsed.some(u => !u));
      const isOfficerMode = !!state.officer;
      if (anyPipReroll || isOfficerMode || state.activeRerollAbility !== null) {
        _wireDiePips(state, dialog, openDialog);
      }
    } else {
      _wireSetupInputs(dialog, actorSystems, actorDepts, state, _shipDataRef, openDialog, token, actor);
    }
  };

  // Return a Promise that resolves when the roller dialog is fully closed.
  // Uses a persistent closeDialogV2 hook that tracks whichever dialog
  // instance is current (re-rolls create new instances).
  return new Promise(resolve => {
    let hookId = null;
    hookId = Hooks.on("closeDialogV2", (closedApp) => {
      // Only resolve when the current roller dialog closes, not some other dialog
      if (closedApp === dialog) {
        Hooks.off("closeDialogV2", hookId);
        releaseSkin();
        resolve();
      }
    });
    openDialog().catch(err => { releaseSkin(); throw err; });
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// ── Display label helpers ─────────────────────────────────────────────────────

const SYSTEM_LABELS = {
  communications: "Communications",
  computers: "Computers",
  engines: "Engines",
  sensors: "Sensors",
  structure: "Structure",
  weapons: "Weapons",
};

const DEPT_LABELS = {
  command: "Command",
  conn: "Conn",
  security: "Security",
  engineering: "Engineering",
  science: "Science",
  medicine: "Medicine",
};

function _systemLabel(key) {
  return SYSTEM_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

// Maps station IDs to their primary ship system for breach penalty lookup.
// A task at a station that uses a breached system gets +1 Difficulty per breach,
// and an auto-fail if the system is destroyed.
const STATION_TO_SYSTEM = {
  command: "computers",    // Command uses Computers for most bridge tasks
  comms: "communications",
  helm: "engines",
  navigator: "engines",
  operations: "computers",
  sensors: "sensors",
  tactical: "weapons",
  medical: null,           // Medical has no primary ship system dependency
};

function _deptLabel(key) {
  return DEPT_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

// ---------------------------------------------------------------------------
// Post the defense chat card and store pendingOpposedTask in world settings
// for a side-panel weapon attack where an opposing defense is already known.
// Called from the Roll button callback when state._opposedTaskPending is set.
// The chat card is posted via checkOpposedTaskForTokens (same as the HUD path)
// so that the defender sees the "Roll Defense" button in chat.
// ---------------------------------------------------------------------------
async function checkOpposedTaskForTokens_postCard(defMode, state, token, actor) {
  // Resolve target token for the chat card
  let targetToken = null;
  if (state.weaponContext?.primaryTargetTokenId) {
    targetToken = canvas.tokens?.get(state.weaponContext.primaryTargetTokenId) ?? null;
  }
  if (!targetToken && state.selectedTargetId) {
    targetToken = canvas.tokens?.placeables
      .find(t => t.actor?.id === state.selectedTargetId) ?? null;
  }
  if (!targetToken) {
    targetToken = Array.from(game.user.targets ?? [])[0] ?? null;
  }
  if (!targetToken) return; // nowhere to send the card

  const _tokenId  = token?.id ?? token?.document?.id ?? actor?.id ?? "unknown";
  const _actorId  = actor?.id ?? state.actorId ?? "unknown";
  const attackerToken = canvas.tokens?.get(_tokenId) ?? canvas.tokens?.placeables.find(t => t.actor?.id === _actorId) ?? null;

  if (state.groundMode && defMode === "cover") {
    const starter = game.sta2eToolkit?.startGroundCombatOpposedTask;
    if (!starter || !attackerToken?.actor || !targetToken?.actor) return;

    const weaponContext = { ...(state.weaponContext ?? {}) };
    const weapon = (weaponContext.weaponId ? actor?.items?.get?.(weaponContext.weaponId) : null)
      ?? actor?.items?.find?.(i => i.type === "characterweapon2e" && i.name === weaponContext.name);
    const hasStun = weapon?.system?.qualities?.stun ?? false;
    const hasDeadly = weapon?.system?.qualities?.deadly ?? false;
    const attackerIsNpc = !!state.groundIsNpc;
    let useStun;

    if (hasStun && hasDeadly) {
      const modeChoice = await foundry.applications.api.DialogV2.wait({
        window: { title: `${weapon?.name ?? weaponContext.name ?? "Weapon"} - Injury Type` },
        content: `
          <div style="font-family:${LC.font};padding:4px 0;">
            <div style="font-size:11px;color:${LC.text};margin-bottom:8px;">
              <strong style="color:${LC.primary};">${weapon?.name ?? weaponContext.name ?? "Weapon"}</strong>
              can inflict either a <strong style="color:${LC.secondary};">Stun</strong>
              or a <strong style="color:${LC.red};">Deadly</strong> injury.
            </div>
            <div style="font-size:10px;color:${LC.textDim};padding:4px 8px;
              border-left:3px solid ${LC.borderDim};border-radius:0 2px 2px 0;line-height:1.6;">
              Stun - target becomes Incapacitated<br>
              Deadly - target suffers a Deadly injury
              ${!attackerIsNpc ? `<br><span style="color:${LC.yellow};">Choosing Deadly gives the GM <strong>+1 Threat</strong>.</span>` : ""}
            </div>
          </div>`,
        buttons: [
          { action: "stun", label: "Stun", icon: "fas fa-bolt", default: true },
          { action: "deadly", label: "Deadly", icon: "fas fa-skull" },
          { action: "cancel", label: "Cancel", icon: "fas fa-times" },
        ],
      });
      if (!modeChoice || modeChoice === "cancel") return;
      useStun = modeChoice === "stun";
    } else {
      useStun = hasStun && !hasDeadly;
    }

    if (!useStun && hasDeadly && !attackerIsNpc) {
      const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Deadly Attack - Confirm" },
        content: `
          <div style="font-family:${LC.font};padding:4px 0;line-height:1.6;">
            <div style="font-size:11px;color:${LC.text};margin-bottom:8px;">
              <strong style="color:${LC.red};">${weapon?.name ?? weaponContext.name ?? "Weapon"}</strong> will be used
              as a <strong>Deadly</strong> weapon.
            </div>
            <div style="font-size:10px;padding:6px 8px;
              background:rgba(255,50,50,0.06);border-left:3px solid ${LC.red};
              border-radius:0 2px 2px 0;color:${LC.text};">
              The GM receives <strong style="color:${LC.yellow};">+1 Threat</strong>
              immediately, regardless of hit or miss.
            </div>
          </div>`,
        yes: { label: "Confirm Deadly (+1 Threat)", icon: "fas fa-skull" },
        no: { label: "Cancel", icon: "fas fa-times" },
      });
      if (!confirmed) return;
      await game.sta2eToolkit?.CombatHUD?._applyToPool?.("threat", 1, attackerToken);
    }

    const targetIsProne = targetToken.actor?.statuses?.has("prone") ?? false;
    const targetIsProneInCover = targetIsProne && !!targetToken.document?.getFlag(MODULE, "coverActive");
    let pronePenalty = 0;
    if (targetIsProne) {
      const isDistant = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Prone Target - Range Check" },
        content: `
          <div style="font-family:${LC.font};padding:4px 0;font-size:10px;
            color:${LC.text};line-height:1.6;">
            <strong style="color:${LC.secondary};">${targetToken.name ?? "Target"}</strong>
            is <strong>Prone</strong>.<br>
            Are they at <strong>Medium range or further</strong>?
          </div>`,
        yes: { label: "Yes - Medium or further (+1 Difficulty)", icon: "fas fa-arrows-alt-h" },
        no:  { label: "No - Close range (no modifier)",          icon: "fas fa-map-marker-alt" },
      });
      if (isDistant) pronePenalty = 1;
    }
    const chiefSecurityPenaltyData = await game.sta2eToolkit?.CombatHUD?.consumeChiefSecurityAttackPenalty?.(attackerToken);
    const chiefSecurityPenalty = chiefSecurityPenaltyData ? 1 : 0;
    // This is a ranged attack, so Defensive Training (Ranged) on the defender
    // applies, as does any Close Protection spent on them.
    const defTrainPenalty = await defensiveTrainingPenalty([targetToken], false);
    const closeProtectionData = await game.sta2eToolkit?.CombatHUD?.consumeCloseProtection?.(targetToken);

    weaponContext.useStun = useStun;
    weaponContext.deadlyCostsThreat = !useStun && hasDeadly && !attackerIsNpc;
    weaponContext.targetTokenIds = [targetToken.id];

    await starter({
      taskName: state.taskLabel ?? `Ranged Attack - ${weaponContext.name ?? "Weapon"}`,
      flavor: `${actor.name} fires on ${targetToken.name}, who is in cover.`,
      defenseType: "cover",
      attackerActorId: attackerToken.actor.id,
      attackerTokenId: attackerToken.id,
      defenderActorId: targetToken.actor.id,
      defenderTokenId: targetToken.id,
      weaponContext,
      guardPenalty: targetToken.document?.getFlag(MODULE, "guardActive") ? 1 : 0,
      chiefSecurityPenalty,
      defensiveTrainingPenalty: defTrainPenalty,
      closeProtectionPenalty: closeProtectionData ? 1 : 0,
      closeProtectionSource: closeProtectionData?.protectorName ?? null,
      pronePenalty,
      targetIsProne,
      targetIsProneInCover,
      defenderSuggestedAttr: "control",
      defenderSuggestedDisc: "security",
      attackerSuggestedAttr: "control",
      attackerSuggestedDisc: "security",
    });
    return;
  }

  // Re-use the standalone function exposed on the toolkit API to post the card.
  // It returns { proceed: "pending", defMode } when the card is posted.
  // token may be a TokenDocument or null; checkOpposedTaskForTokens only uses
  // it for the pending-task write (handled below), so pass null safely here.
  const checkFn = game.sta2eToolkit?.checkOpposedTaskForTokens;
  let pointDefenseActive = false;
  let pointDefensePenalty = 0;
  if (checkFn) {
    const shipWeapon = state.weaponContext?.weaponId
      ? actor?.items?.get?.(state.weaponContext.weaponId)
      : actor?.items?.find?.(i => i.type === "starshipweapon2e" && i.name === state.weaponContext?.name);
    const checked = await checkFn(state.weaponContext?.name ?? "", attackerToken ?? token ?? null, [targetToken], {
      weapon: shipWeapon ?? null,
    });
    if (checked?.proceed === "pending") {
      defMode = checked.defMode ?? defMode;
      pointDefenseActive = !!checked.pointDefenseActive;
      pointDefensePenalty = Number(checked.pointDefensePenalty ?? 0);
    }
  }

  const defLabel = defMode === "evasive-action" ? "Evasive Action"
    : defMode === "defensive-fire" ? "Defensive Fire"
    : defMode === "point-defense" ? "Point Defense" : "Cover";
  const attackPatternPenalty = game.sta2eToolkit?.CombatHUD
    ?.getAttackPatternDifficultyReduction?.(targetToken) ?? 0;

  const starter = game.sta2eToolkit?.startStarshipCombatOpposedTask;
  if (starter && attackerToken?.actor && targetToken?.actor) {
    await starter({
      taskName: state.taskLabel ?? `Attack - ${state.weaponContext?.name ?? "Weapon"}`,
      attackerActorId: attackerToken.actor.id,
      attackerTokenId: attackerToken.id,
      defenderActorId: targetToken.actor.id,
      defenderTokenId: targetToken.id,
      defenseType: defMode,
      pointDefenseActive,
      pointDefensePenalty,
      weaponContext: state.weaponContext,
      hasTargetingSolution: state.hasTargetingSolution ?? false,
      hasRapidFireTorpedo: state.hasRapidFireTorpedo ?? false,
      hasAttackPattern: state.hasAttackPattern ?? false,
      helmOfficer: state.helmOfficer ?? null,
      attackRunActive: state.attackRunActive ?? false,
      attackPatternPenalty,
      cumbersomePenalty: state.weaponContext?.cumbersome ? 1 : 0,
      attackerOfficer: state.officer ?? null,
      attackerStationId: state.stationId ?? "tactical",
      attackerCrewQuality: state._isNpc && !state.officer ? state.crewQuality : null,
    });
    return;
  }

  await game.settings.set("sta2e-toolkit", "pendingOpposedTask", {
    taskId:          `${_tokenId}-${Date.now()}`,
    attackerUserId:  game.userId,
    attackerTokenId: _tokenId,
    attackerActorId: _actorId,
    isNpcAttacker:   state._isNpc ?? false,
    defMode,
    pointDefenseActive,
    pointDefensePenalty,
    weaponName:      state.weaponContext?.name ?? "",
    attackPatternPenalty,
    concealmentPenalty: targetToken ? concealmentAttackDifficulty(targetToken.document ?? targetToken).mod : 0,
    rollerOpts: {
      // Weapon & combat flags
      weaponContext:        state.weaponContext,
      hasTargetingSolution: state.hasTargetingSolution ?? false,
      hasRapidFireTorpedo:  state.hasRapidFireTorpedo  ?? false,
      hasAttackPattern:     state.hasAttackPattern      ?? false,
      helmOfficer:          state.helmOfficer            ?? null,
      attackRunActive:      state.attackRunActive        ?? false,
      cumbersomePenalty:    state.weaponContext?.cumbersome ? 1 : 0,
      taskLabel:            state.taskLabel ?? `Attack — ${state.weaponContext?.name ?? "Weapon"}`,
      taskContext:          `Opposed — ${defLabel}`,
      // Character-sheet roller identity — required so the reopened roller
      // knows it is a player-character sheet roll with the correct officer,
      // attribute/discipline, ship list, and side-panel context.
      playerMode:           state.playerMode    ?? false,
      sheetMode:            state.sheetMode      ?? false,
      showAssistRollToggle: state.showAssistRollToggle ?? false,
      groundMode:           state.groundMode     ?? false,
      officer:              state.officer        ?? null,
      defaultAttr:          state.officerAttrKey  ?? null,
      defaultDisc:          state.officerDiscKey  ?? null,
      availableShips:       state.availableShips  ?? [],
      // Ship-assist selections — preserve which ship, system, and dept the
      // player had chosen so the reopened roller restores them exactly.
      shipAssist:           state.shipAssist      ?? false,
      selectedShipIdx:      state.selectedShipIdx ?? -1,
      shipSystemKey:        state.shipSystemKey   ?? null,
      shipDeptKey:          state.shipDeptKey     ?? null,
      // taskCallback and onAssignShips are functions and cannot survive JSON
      // serialisation into world settings — omit them.  The reopened roller
      // is always a weapon-attack roll, so taskCallback is not needed, and
      // the player can reassign ships after the opposed task resolves.
      combatTaskContext:    state.combatTaskContext,
    },
  });
}

function _readSetupInputs(state, el, actorSystems, actorDepts) {
  const vi = (id, fallback) => {
    const v = parseInt(el.querySelector(`#${id}`)?.value ?? fallback);
    return isNaN(v) ? fallback : v;
  };
  const vs = (id, fallback) => el.querySelector(`#${id}`)?.value ?? fallback;

  // Crew
  state.crewNumDice = vi("crew-num-dice", state.crewNumDice);
  // Quality is set via HUD and passed in as crewQuality param — not editable in roller

  // Ship
  state.shipAssist = el.querySelector("#ship-assist")?.checked ?? state.shipAssist;
  const shipSelector = el.querySelector("#sheet-ship-select");
  if (shipSelector) {
    const selectedShipIdx = parseInt(shipSelector.value, 10);
    state.selectedShipIdx = Number.isNaN(selectedShipIdx) ? state.selectedShipIdx : selectedShipIdx;
  }
  state.shipSystemKey = vs("ship-system-key", state.shipSystemKey);
  state.shipDeptKey = vs("ship-dept-key", state.shipDeptKey);
  state.shipSystems = actorSystems[state.shipSystemKey]?.value ?? state.shipSystems;
  state.shipDept = actorDepts[state.shipDeptKey]?.value ?? state.shipDept;
  if (state.methodicalPlanningAssist) {
    state.shipAssist = false;
    state.selectedShipIdx = -1;
    state.shipDice = [];
  }

  // Re-evaluate Advanced Sensors activation based on current system selection
  const isSensors = state.shipSystemKey === "sensors";
  state.advancedSensorsActive = state.hasAdvancedSensors && isSensors && state.sensorsBreaches === 0;

  // Ship dice count is not user-controlled — always 1, or 2 if Advanced Sensor Suites active
  state.shipNumDice = state.advancedSensorsActive ? 2 : 1;
  state.communicationsOfficerShipAssistActive = isCommunicationsOfficerShipAssistActive(state);

  // Ship-sheet assist roll: crew die uses ship system + dept as target, not quality preset
  // Excludes ground NPCs — they use character attr/disc as the assist target
  if (state.isAssistRoll && !state.playerMode && !state.groundMode) {
    state.crewAttr = state.shipSystems;
    state.crewDept = state.shipDept;
    state.crewNumDice = state.advancedSensorsActive ? 2 : 1;
    state.shipAssist = false;   // ship IS the roller — no separate ship dice pool
  }

  // Reserve Power to Sensors (Advanced Sensors rule)
  state.reservePower = el.querySelector("#reserve-power")?.checked ?? false;

  // Task options — difficulty is locked when in opposed task mode (defender set it)
  if (!state.opposedDefenseType) {
    state.difficulty = Math.max(0, vi("difficulty", state.difficulty));
  }
  // When opposed, always restore from state.opposedDifficulty to prevent any drift
  if (state.opposedDefenseType && state.opposedDifficulty !== null) {
    state.difficulty = state.opposedDifficulty;
  }
  const sliderComplicationRange = vi("complication-range", state.complicationRange);
  const selectedTraitIds = Array.from(el.querySelectorAll(".sta2e-trait-effect-cb:checked"))
    .map(cb => cb.value);
  const traitDifficultyDirections = {};
  el.querySelectorAll(".sta2e-trait-difficulty-direction").forEach(input => {
    const id = input.dataset.traitEffectId;
    if (id) traitDifficultyDirections[id] = input.checked ? "increase" : "reduce";
  });
  state.traitSelectedIds = selectedTraitIds;
  state.traitDifficultyDirections = traitDifficultyDirections;
  state.traitSuggestions = rollTraitSuggestions(game.actors.get(state.actorId), state._tokenDoc, state);
  applyTraitSelectionsToState(state, state.traitSuggestions, selectedTraitIds, traitDifficultyDirections);
  syncMethodicalPlanningAssists(state, game.actors.get(state.actorId));
  const compDelta = Number(state.traitComplicationDelta ?? 0) || 0;
  if (compDelta === 0) state.baseComplicationRange = sliderComplicationRange;
  const compBase = Math.max(1, Math.min(5, Number(state.baseComplicationRange ?? sliderComplicationRange) || 1));
  const compForced = Math.max(1, Math.min(5, compBase + compDelta));
  const compMin = compDelta > 0 ? compForced : 1;
  const compMax = 5;
  state.complicationRange = Math.max(compMin, Math.min(compMax, sliderComplicationRange));
  state.hasTargetingSolution = el.querySelector("#targeting-solution")?.checked
    ?? state.hasTargetingSolution;
  if (state.hasTargetingSolution) {
    const benefitRadio = el.querySelector("input[name='ts-benefit']:checked");
    if (benefitRadio) state.tsChoice = benefitRadio.value;
    if (state.tsChoice !== "system") state.tsSystem = null;
  } else {
    state.tsChoice = null;
    state.tsSystem = null;
  }
  state.hasCalibratesensors = el.querySelector("#calibrate-sensors")?.checked
    ?? state.hasCalibratesensors;
  state.hasCalibrateWeapons = el.querySelector("#calibrate-weapons")?.checked
    ?? state.hasCalibrateWeapons;
  if (state.methodicalPlanningAssist) {
    state.hasTargetingSolution = false;
    state.tsChoice = null;
    state.tsSystem = null;
    state.hasCalibratesensors = false;
    state.hasCalibrateWeapons = false;
  }
  state.crewAssist = el.querySelector("#crew-assist")?.checked
    ?? state.crewAssist;
  state.squadAssist = el.querySelector("#squad-assist")?.checked
    ?? state.squadAssist;
  if (((state.sheetMode || state.showAssistRollToggle) && state.playerMode) || (state.groundMode && state.groundIsNpc)) {
    state.isAssistRoll = el.querySelector("#is-assist-roll")?.checked ?? false;
  }
  if (state.isAssistRoll) {
    state.crewNumDice = 1;
    state.hasTargetingSolution = false;
    state.tsChoice = null;
    state.tsSystem = null;
    state.hasCalibratesensors = false;
  }

  // Attack Pattern: read Helm attr/disc and focus selections.
  // Attr/disc selects only exist when a named helm officer is assigned;
  // in crew-quality fallback mode only the focus/dedicated-forces checkboxes render.
  if (state.hasAttackPattern) {
    const apAttrSel = el.querySelector("#ap-attr");
    const apDiscSel = el.querySelector("#ap-disc");
    const apFocusCb = el.querySelector("#ap-has-focus");
    const apDedCb = el.querySelector("#ap-dedicated-forces");
    if (apAttrSel?.value) state.apAttrKey = apAttrSel.value;
    if (apDiscSel?.value) state.apDiscKey = apDiscSel.value;
    if (apFocusCb !== null) state.apHasFocus = apFocusCb.checked;
    if (apDedCb !== null) state.apDedicatedFocus = apDedCb.checked;
    if (state.apDedicatedFocus) state.apHasFocus = false;
  }

  // Read attr/disc key selections and focus flags — officer mode only
  if (state.officer) {
    const attrSel = el.querySelector("#officer-attr");
    const discSel = el.querySelector("#officer-disc");
    const focusCb = el.querySelector("#has-focus");
    const dedForceCb = el.querySelector("#has-dedicated-forces");
    const determCb = el.querySelector("#has-determination");
    const persistentCb = el.querySelector("#has-persistent");
    const showOffCb = el.querySelector("#has-show-off");
    const flightControllerCb = el.querySelector("#has-flight-controller");
    const flightControllerBonusCb = el.querySelector("#flight-controller-bonus");
    const navigatorCb = el.querySelector("#has-navigator");
    const meticulousCb = el.querySelector("#has-meticulous");
    const percussiveCb = el.querySelector("#has-percussive-maintenance");
    if (attrSel?.value) state.officerAttrKey = attrSel.value;
    if (discSel?.value) state.officerDiscKey = discSel.value;
    if (focusCb !== null) state.hasFocus = focusCb.checked;
    if (dedForceCb !== null) state.hasDedicatedFocus = dedForceCb.checked;
    // Dedicated Focus overrides plain focus — can't have both
    if (state.hasDedicatedFocus) state.hasFocus = false;
    if (determCb !== null) state.hasDetermination = determCb.checked;
    state.persistentSelected = !!(persistentCb?.checked && state.hasPersistentTalent && !state.isAssistRoll);
    state.showOffSelected = !!(showOffCb?.checked && state.hasShowOff && !state.isAssistRoll);
    const testingTheoryCb = el.querySelector("#has-testing-theory");
    if (testingTheoryCb) {
      state.testingTheorySelected = !!(testingTheoryCb.checked && state.hasTestingTheory && !state.isAssistRoll);
    }
    const wasFlightControllerActive = !!state.flightControllerActive;
    const flightControllerBaseDisc = wasFlightControllerActive
      ? (state._flightControllerBaseDisc ?? "engineering")
      : state.officerDiscKey;
    const flightControllerEligible = state.hasFlightController
      && !state.isAssistRoll
      && !state.groundMode
      && flightControllerBaseDisc === "engineering";
    state.flightControllerActive = !!(flightControllerCb?.checked && flightControllerEligible);
    if (state.flightControllerActive) {
      state._flightControllerBaseDisc = flightControllerBaseDisc;
      state.officerDiscKey = "conn";
    } else if (wasFlightControllerActive && state._flightControllerBaseDisc) {
      state.officerDiscKey = state._flightControllerBaseDisc;
      state._flightControllerBaseDisc = null;
    }
    // The +1 Momentum mark. Absent element leaves the tri-state at null, so the
    // pilot-task heuristic keeps seeding the default until the box is touched.
    if (flightControllerBonusCb !== null) {
      state.flightControllerBonusSelected = flightControllerBonusCb.checked;
    }
    // Navigator's Science -> Conn swap. A direct mirror of the Flight Controller
    // machine above; the two can never both be live (one needs a base discipline
    // of Engineering, the other Science) and each restore branch only undoes its
    // own swap, keyed on its own _…BaseDisc.
    const wasNavigatorActive = !!state.navigatorActive;
    const navigatorBaseDisc = wasNavigatorActive
      ? (state._navigatorBaseDisc ?? "science")
      : state.officerDiscKey;
    const navigatorEligible = state.hasNavigator
      && !state.isAssistRoll
      && !state.groundMode
      && navigatorBaseDisc === "science";
    state.navigatorActive = !!(navigatorCb?.checked && navigatorEligible);
    if (state.navigatorActive) {
      state._navigatorBaseDisc = navigatorBaseDisc;
      state.officerDiscKey = "conn";
    } else if (wasNavigatorActive && state._navigatorBaseDisc) {
      state.officerDiscKey = state._navigatorBaseDisc;
      state._navigatorBaseDisc = null;
    }
    // No isAssistRoll gate — the ability covers attempting OR Assisting the task.
    const navigatorTerrainCb = el.querySelector("#navigator-terrain");
    state.navigatorTerrainSelected = !!(navigatorTerrainCb?.checked
      && state.hasNavigator && !state.groundMode);
    state.meticulousSelected = !!(meticulousCb?.checked && state.extendedTaskContext && state.hasMeticulous && !state.isAssistRoll);
    const percussiveEligible = state.extendedTaskContext
      && state.hasPercussiveMaintenance
      && !state.isAssistRoll
      && state.officerAttrKey === "control"
      && state.officerDiscKey === "engineering";
    state.percussiveMaintenanceSelected = !!(percussiveCb?.checked && percussiveEligible);
    if (state.percussiveMaintenanceSelected) state.officerAttrKey = "daring";
    state.crewAttr = state.officer.attributes[state.officerAttrKey] ?? state.crewAttr;
    state.crewDept = state.officer.disciplines[state.officerDiscKey] ?? state.crewDept;
    state.hasChiefEngineerReroll = !!(state.hasChiefEngineer
      && !state.chiefEngineerRerollUsed
      && state.officerDiscKey === "engineering"
      && isChiefEngineerTask(state));
    state.hasAdaptAndExcelReroll = !!(state.hasAdaptAndExcel
      && !state.adaptAndExcelRerollUsed
      && state.adaptAndExcelAttribute
      && state.officerAttrKey === state.adaptAndExcelAttribute);
  }

  // Per-assisting-officer attr/disc selection and focus flags
  (state.assistOfficers ?? []).forEach((ao, idx) => {
    const attrSel = el.querySelector(`#assist-${idx}-attr`);
    const discSel = el.querySelector(`#assist-${idx}-disc`);
    const focusCb = el.querySelector(`#assist-${idx}-focus`);
    const dedCb = el.querySelector(`#assist-${idx}-dedicated`);
    if (attrSel?.value) ao.attrKey = attrSel.value;
    if (discSel?.value) ao.discKey = discSel.value;
    if (dedCb !== null) ao.hasDedicatedFocus = dedCb.checked;
    if (focusCb !== null) ao.hasFocus = focusCb.checked;
    if (ao.hasDedicatedFocus) ao.hasFocus = false; // Dedicated Focus overrides focus
  });

  applyCrewRollScores(state);
}

/** True when this roll is made as a squad, which may buy one die at most. */
function _squadBuys(state) {
  return !!(state?.squadAssist && state.squadDiceCount > 0 && !state.isAssistRoll);
}

/** Payment slots, reachable extra dice and valid coin counts for this roll. */
function _purchaseLimitsFor(state) {
  return purchaseLimits({ squad: _squadBuys(state), freeDie: !!state?.hasFreeExtraDie });
}

function _validateInteractivePaymentThreshold(state) {
  if (!game.settings.get("sta2e-toolkit", "interactiveDicePayment") || state.isAssistRoll) {
    return { valid: true };
  }

  const filled = state.paymentSlots.filter(s => s !== null).length;
  const validThresholds = _purchaseLimitsFor(state).thresholds;
  if (validThresholds.includes(filled)) return { valid: true };

  const previous = [...validThresholds].reverse().find(v => v < filled) ?? 0;
  const next = validThresholds.find(v => v > filled) ?? null;
  return {
    valid: false,
    filled,
    previous,
    next,
    validThresholds,
  };
}

async function _doRoll(state, speaker) {
  const paymentValidation = _validateInteractivePaymentThreshold(state);
  if (!paymentValidation.valid) {
    const thresholdsLabel = paymentValidation.validThresholds.join(", ");
    const nextHint = paymentValidation.next === null
      ? `Remove ${paymentValidation.filled - paymentValidation.previous} to reach the last valid cost.`
      : `Add ${paymentValidation.next - paymentValidation.filled} more or remove ${paymentValidation.filled - paymentValidation.previous}.`;
    ui.notifications.warn(
      `Extra dice payment must match an exact threshold (${thresholdsLabel}). `
      + `You currently have ${paymentValidation.filled} assigned. ${nextHint}`
    );
    return false;
  }

  // ── Deduct interactive payment resources ───────────────────────────────────
  if (!state.paymentCostDeducted && game.settings.get("sta2e-toolkit", "interactiveDicePayment") && !state.isAssistRoll) {
    let momentumUsed = 0, threatUsed = 0, personalThreatUsed = 0;
    for (let s of state.paymentSlots) {
      if (s === "momentum") momentumUsed++;
      else if (s === "poolThreat" || s === "threat") threatUsed++;
      else if (s === "personalThreat") personalThreatUsed++;
    }

    state.paymentSpent = { momentum: momentumUsed, threat: threatUsed, personalThreat: personalThreatUsed };

    const resourceProfile = _rollResourceProfile(state, game.actors.get(state.actorId));
    const usesPlayerPayment = resourceProfile.usesPlayerPayment;
    const paymentContext = {
      actor: game.actors.get(state.actorId),
      token: canvas.tokens?.placeables.find(t => t.actor?.id === state.actorId) ?? null,
    };
    if (usesPlayerPayment) {
      if (momentumUsed > 0) {
        await adjustPool(resourceProfile.momentumPool, -momentumUsed, { source: "diceRoller", ...paymentContext });
      }
      if (threatUsed > 0) {
        await adjustPool("threat", threatUsed, { source: "diceRoller", ...paymentContext });
      }
    } else {
      if (threatUsed > 0) {
        await adjustPool("threat", -threatUsed, { source: "diceRoller", ...paymentContext });
      }
      if (personalThreatUsed > 0) {
        const _ptActor = canvas.tokens?.placeables.find(t => t.actor?.id === state.actorId)?.actor
          ?? game.actors.get(state.actorId);
        const _ptTokenDoc = canvas.tokens?.placeables.find(t => t.actor?.id === state.actorId)?.document ?? null;
        if (_ptActor) {
          const _CombatHUD = game.sta2eToolkit?.CombatHUD;
          if (_CombatHUD) {
            const current = _CombatHUD.getNpcPersonalThreat(_ptActor, _ptTokenDoc);
            await _CombatHUD.setNpcPersonalThreat(_ptActor, _ptTokenDoc, current - personalThreatUsed);
          }
        }
      }
    }
    state.paymentCostDeducted = true;
  }

  if (state.percussiveMaintenanceSelected && !state.percussiveMaintenanceThreatPaid) {
    const paid = await adjustPool("threat", 1, {
      source: "diceRoller",
      actor: game.actors.get(state.actorId),
      token: canvas.tokens?.placeables.find(t => t.actor?.id === state.actorId) ?? null,
    });
    if (!paid) return false;
    state.percussiveMaintenanceThreatPaid = true;
    state.percussiveMaintenanceUsed = true;
  } else {
    state.percussiveMaintenanceUsed = !!state.percussiveMaintenanceSelected;
  }

  applyCrewRollScores(state);
  const shipTarget = state.shipSystems + state.shipDept;
  // For a ship-sheet assist roll there is no NPC crew — dice roll against the ship's own target.
  // Ground NPCs in assist mode roll against their own attr + disc, not ship target.
  const crewTarget = (state.isAssistRoll && !state.playerMode && !state.groundMode)
    ? shipTarget
    : (state.crewAttr + state.crewDept);
  const compThresh = 21 - (state.complicationRange ?? 1);

  // ── Crew crit threshold ────────────────────────────────────────────────────
  // Generic crew: always full focus (1 to dept) per STA NPC rules.
  // Named officer:
  //   • No focus flag    → crit only on natural 1
  //   • hasFocus         → crit on 1 to disc (standard focus range)
  //   • hasDedicatedFocus → crit on 1 to (disc × 2), max 20
  //   • 1 is ALWAYS a crit regardless of any flag
  let crewCritThresh;
  if (state.isAssistRoll && !state.playerMode && !state.groundMode) {
    // Ship-sheet assist — crit threshold matches ship dept (same as ship dice)
    crewCritThresh = Math.max(1, state.shipDept);
  } else if (state.officer) {
    // Named officer: respect the Focus / Dedicated Focus flags the GM set
    if (state.hasDedicatedFocus) {
      crewCritThresh = Math.min(20, Math.max(1, state.crewDept * 2));
    } else if (state.hasFocus) {
      crewCritThresh = Math.max(1, state.crewDept);
    } else {
      crewCritThresh = 1; // only natural 1 crits without a focus
    }
  } else {
    // Generic quality crew — always assumed to have focus on relevant task
    crewCritThresh = Math.max(1, state.crewDept);
  }
  const shipCritThresh = Math.max(1, state.shipDept);

  // ── Step 1: Roll crew dice ────────────────────────────────────────────────
  if (state.officer && state.hasDetermination && state.crewNumDice >= 1) {
    // Determination: force one die to a natural 1 (critical success worth 2 successes).
    // Roll the remaining dice normally, then prepend the forced die.
    const forcedDie = {
      value: 1, success: true, crit: true, complication: false,
      critThreshold: crewCritThresh, determinationForced: true,
    };
    const rest = rollPool(Math.max(0, state.crewNumDice - 1), crewTarget, compThresh, crewCritThresh);
    state.crewDice = [forcedDie, ...rest];
    state.determinationAutoUsed = true;
    state.hasDetermination = false;
  } else {
    state.crewDice = rollPool(state.crewNumDice, crewTarget, compThresh, crewCritThresh);
  }

  // Procedural Compliance: remove 1 die from pool, inject one auto-success die.
  // Runs after Determination block so both state flags are respected independently.
  if (state.officer && state.hasProcedural && !state.proceduralUsed) {
    state.proceduralUsed = true;
    const proceduralDie = {
      value: crewTarget,  // equals target — a plain success, not a crit
      success: true, crit: false, complication: false,
      critThreshold: crewCritThresh, proceduralForced: true,
    };
    const reducedN = Math.max(0, state.crewNumDice - 1);
    state.crewDice = [proceduralDie, ...rollPool(reducedN, crewTarget, compThresh, crewCritThresh)];
  }

  // Auto-Success Trade: crewNumDice already has -1 applied from _calcDiceFromSlots,
  // so roll crewNumDice remaining dice alongside the one guaranteed success die.
  if (state.hasAutoSuccessTrade) {
    // crewNumDice is the full pool size. Trade 1 die for the guaranteed success die,
    // so roll crewNumDice-1 real dice alongside it — total displayed = crewNumDice.
    const autoSuccessDie = {
      value: 1,  // lowest value — always a success, never a complication, but forced non-crit
      success: true, crit: false, complication: false,
      critThreshold: crewCritThresh, autoSuccessTradeForced: true,
    };
    state.crewDice = [autoSuccessDie, ...rollPool(Math.max(0, state.crewNumDice - 1), crewTarget, compThresh, crewCritThresh)];
  }

  if (state.officer && state.meticulousSelected && !state.meticulousUsed) {
    const meticulousDie = {
      value: 1,
      success: true,
      crit: 1 <= crewCritThresh,
      complication: false,
      critThreshold: crewCritThresh,
      meticulousForced: true,
    };
    if (state.crewDice.length > 0) {
      const replaceIdx = state.crewDice.findIndex(d =>
        !d.determinationForced && !d.proceduralForced && !d.autoSuccessTradeForced
      );
      state.crewDice[replaceIdx >= 0 ? replaceIdx : state.crewDice.length - 1] = meticulousDie;
    } else {
      state.crewDice = [meticulousDie];
    }
    state.meticulousUsed = true;
  } else {
    state.meticulousUsed = false;
  }

  state.persistentUsed = !!(state.officer && state.hasPersistentTalent && state.persistentSelected && !state.isAssistRoll);
  state.persistentAutoSuccesses = state.persistentUsed ? 1 : 0;
  state.persistentAutoComplications = state.persistentUsed ? 1 : 0;

  const crewSuccesses = countSuccesses(state.crewDice) + autoSuccesses(state);

  // ── Step 2: Assist/ship dice always roll — successes gate on the crew pool ──
  // crewFailed does NOT stop any die from being rolled. It means the assist and
  // ship SUCCESSES do not score (see scoringDice); their complications still do.
  state.crewFailed = crewSuccesses === 0;

  // Generic crew assist die (ASSIST FROM CREW checkbox)
  state.crewAssistDice = state.crewAssist
    ? rollPool(1, crewTarget, compThresh, crewCritThresh)
    : [];

  // Re-read the squad as the dice roll: a member downed while the dialog was
  // open neither rolls nor adds to the bonus.
  if (state._squadAttack?.source === "tokens" && state._squadTokenId && !state.isAssistRoll) {
    const leader = canvas.tokens?.get(state._squadTokenId);
    const fresh = leader ? getSquadAttack(leader, {}) : null;
    state._squadAttack = fresh;
    state.squadDiceCount = fresh ? fresh.size - 1 : 0;
  }

  // The squad's hit bonus rides on the weapon context into the card and the
  // damage resolution — only when the roll was made as a squad.
  // Any roll made as a squad is recorded (`squadRoll`, copied into the card's
  // rollData), so an extended task can add its Impact too.
  {
    const sq = state._squadAttack;
    state.squadRoll = (sq && state.squadAssist && !state.isAssistRoll && state.squadDiceCount > 0)
      ? { kind: sq.kind, size: sq.size, bonus: sq.bonus, label: sq.label,
          memberTokenIds: sq.memberTokenIds, source: sq.source }
      : null;
  }
  if (state.weaponContext) state.weaponContext.squad = state.squadRoll;

  // Squad / Squadron members — same target and focus as the main pool.
  if (state.squadAssist && !state.isAssistRoll && state.squadDiceCount > 0) {
    state.crewAssistDice.push(
      ...rollPool(state.squadDiceCount, crewTarget, compThresh, crewCritThresh)
        .map(d => ({ ...d, squad: true })),
    );
  }

  // Named assisting officer dice — one per officer, each with its own crit threshold
  // derived from the officer's selected discipline + focus flags.
  // Player mode: skip auto-rolling; each officer rolls their own die from the chat card.
  if (state.playerMode) {
    state.namedAssistDice = [];
    state.assistRerollsUsed = [];
  } else {
    state.namedAssistDice = (state.assistOfficers ?? []).flatMap(ao => {
      const aoAttrVal = ao.stats ? (ao.stats.attributes[ao.attrKey] ?? 9) : 9;
      const aoDiscVal = ao.stats ? (ao.stats.disciplines[ao.discKey] ?? 2) : 2;
      const aoTarget = ao.stats ? aoAttrVal + aoDiscVal : crewTarget;
      let aoCrit;
      if (ao.hasDedicatedFocus) {
        aoCrit = Math.min(20, Math.max(1, aoDiscVal * 2));
      } else if (ao.hasFocus) {
        aoCrit = Math.max(1, aoDiscVal);
      } else {
        aoCrit = 1; // only natural 1 crits without focus
      }
      return rollPool(1, aoTarget, compThresh, aoCrit).map(d => ({
        ...d,
        officerName: ao.name,
        assistActorId: ao.actorId ?? null,
        attrKey: ao.attrKey,
        discKey: ao.discKey,
      }));
    });
    // Chief of Staff: initialise per-assist-die reroll flags (one bool per named die)
    state.assistRerollsUsed = state.namedAssistDice.map(() => false);
  }

  // Ship assist dice — only if ship is assisting this roll
  state.communicationsOfficerShipAssistActive = isCommunicationsOfficerShipAssistActive(state);

  if (!state.shipAssist) {
    state.shipDice = [];
  } else if (state.communicationsOfficerShipAssistActive) {
    state.shipDice = [communicationsOfficerShipDie(shipCritThresh)];
  } else if (state.reservePower) {
    // Reserve Power rerouted: first die is automatically a 1 (critical success).
    // Any complications rolled on ship dice count as 2 complications each — flag
    // them with reservePowerComp so the summary can double-count them correctly.
    const forced = { value: 1, success: true, crit: true, complication: false, critThreshold: shipCritThresh, reservePowerForced: true };
    // Advanced Sensors adds a second normally-rolled die on top
    const rest = state.advancedSensorsActive
      ? rollPool(1, shipTarget, compThresh, shipCritThresh).map(d => ({ ...d, reservePowerComp: d.complication }))
      : [];
    state.shipDice = [forced, ...rest];
  } else {
    state.shipDice = rollPool(state.shipNumDice, shipTarget, compThresh, shipCritThresh);
  }

  state.crewTarget = crewTarget;
  state.shipTarget = shipTarget;
  state.crewCritThresh = crewCritThresh;
  state.shipCritThresh = shipCritThresh;
  state.compThresh = compThresh;
  state.phase = "rolled";

  // ── Attack Pattern assist die ─────────────────────────────────────────────
  // Helm officer (or crew quality fallback) rolls 1 die using Control + Conn.
  // Always rolls (same rule as all assist dice); its successes score only when
  // the crew pool scored at least one.
  //
  // apPending: an actor holds the Helm slot, so the die is theirs to roll — it is
  // emitted as a pendingAssists entry on the chat card instead of being rolled here.
  if (state.hasAttackPattern && !state.apPending) {
    let apAttr, apDisc;
    if (state.helmOfficer) {
      // Named helm officer: use their actual attribute + discipline values
      apAttr = state.helmOfficer.attributes?.[state.apAttrKey] ?? 9;
      apDisc = state.helmOfficer.disciplines?.[state.apDiscKey] ?? 2;
    } else {
      // No named helm officer — fall back to crew quality (same target as main pool)
      apAttr = state.crewAttr;
      apDisc = state.crewDept;
    }
    const apTarget = apAttr + apDisc;
    // Crit threshold: named actor (officer or hasActorAtHelm) → use GM focus flags.
    // Pure NPC helm crew → always assumes focus per STA2e NPC rules.
    let apCrit;
    if (state.helmOfficer || state.hasActorAtHelm) {
      apCrit = state.apDedicatedFocus
        ? Math.min(20, apDisc * 2)
        : state.apHasFocus
          ? Math.max(1, apDisc)
          : 1;
    } else {
      // Pure NPC helm crew — always rolls with focus
      apCrit = Math.max(1, apDisc);
    }
    state.apAssistDice = rollPool(1, apTarget, compThresh, apCrit)
      .map(d => ({ ...d, isApAssist: true }));
  } else {
    state.apAssistDice = [];
  }

  const allDice = allRolledDice(state).filter(d => !d.communicationsOfficerForced);
  await dsnShowPool(allDice, speaker);
}

function _wireSetupInputs(dialog, actorSystems, actorDepts, state, _shipDataRef = { systems: actorSystems, depts: actorDepts }, openDialog = null, token = null, actor = null) {
  setTimeout(() => {
    const el = dialog.element ?? document.querySelector(".app.dialog-v2");
    if (!el) return;

    // Auto-check "Has Focus" when "Dedicated Focus" is checked (dedicated focus requires a focus)
    const _dedForceCbWire = el.querySelector("#has-dedicated-forces");
    const _focusCbWire    = el.querySelector("#has-focus");
    if (_dedForceCbWire && _focusCbWire) {
      _dedForceCbWire.addEventListener("change", () => {
        if (_dedForceCbWire.checked) _focusCbWire.checked = true;
      });
    }

    // Sliders → live value readout (difficulty is a number input; ship dice has no slider)
    ["crew-num-dice"].forEach(id => {
      const slider = el.querySelector(`#${id}`);
      const output = el.querySelector(`#${id}-val`);
      if (slider && output) {
        slider.addEventListener("input", () => { output.textContent = slider.value; });
      }
    });

    // Show the trait-adjusted final Difficulty and Complication range next to their inputs.
    const _diffInputEl = el.querySelector("#difficulty");
    const _diffFinalEl = el.querySelector("#difficulty-final");
    const _compSliderEl = el.querySelector("#complication-range");
    const updateTraitModifierDisplays = () => {
      const selectedTraitIds = Array.from(el.querySelectorAll(".sta2e-trait-effect-cb:checked")).map(cb => cb.value);
      const dirs = {};
      el.querySelectorAll(".sta2e-trait-difficulty-direction").forEach(input => {
        const id = input.dataset.traitEffectId;
        if (id) dirs[id] = input.checked ? "increase" : "reduce";
      });
      applyTraitSelectionsToState(state, state.traitSuggestions ?? [], selectedTraitIds, dirs);
      if (_diffFinalEl && _diffInputEl) {
        // The readout covers every non-base modifier, so a bought extra Major
        // Action's +1 shows up here the same way a trait's delta does.
        const delta = (Number(state.traitDifficultyDelta ?? 0) || 0)
          + (Number(state.extraActionDifficulty ?? 0) || 0);
        if (state.opposedDefenseType || delta === 0) {
          _diffFinalEl.style.display = "none";
        } else {
          const base = Math.max(0, Number(_diffInputEl.value ?? state.difficulty) || 0);
          _diffFinalEl.textContent = `= ${taskDifficulty({ ...state, difficulty: base })}`;
          _diffFinalEl.style.color = delta < 0 ? (LC.green ?? LC.secondary) : (LC.red ?? LC.tertiary);
          _diffFinalEl.style.display = "";
        }
      }
      if (_compSliderEl) {
        const compDelta = Number(state.traitComplicationDelta ?? 0) || 0;
        const base = Math.max(1, Math.min(5, Number(state.baseComplicationRange ?? _compSliderEl.value) || 1));
        state.baseComplicationRange = base;
        const forced = Math.max(1, Math.min(5, base + compDelta));
        _compSliderEl.min = String(compDelta > 0 ? forced : 1);
        _compSliderEl.max = "5";
        _compSliderEl.value = String(forced);
        state.complicationRange = forced;
        const valEl = el.querySelector("#complication-range-val");
        if (valEl) valEl.textContent = String(forced);
        const descEl = el.querySelector("#complication-desc");
        if (descEl) descEl.textContent = forced === 1 ? "Complications on: 20" : `Complications on: ${21 - forced}–20`;
      }
    };
    _diffInputEl?.addEventListener("input", updateTraitModifierDisplays);

    el.querySelectorAll(".sta2e-trait-effect-cb").forEach(cb => {
      const row = cb.closest("label");
      const directions = row?.querySelectorAll(".sta2e-trait-difficulty-direction");
      cb.addEventListener("change", updateTraitModifierDisplays);
      if (!directions?.length) return;
      const sync = () => directions.forEach(direction => { direction.disabled = !cb.checked; });
      cb.addEventListener("change", sync);
      sync();
    });
    el.querySelectorAll(".sta2e-trait-difficulty-direction").forEach(direction => {
      direction.addEventListener("change", updateTraitModifierDisplays);
    });
    updateTraitModifierDisplays();

    // ── Interactive Dice Payment UI ──────────────────────────────────────────
    const freeExtraDieCb = el.querySelector("#sta2e-free-extra-die");
    const autoSuccessCb = el.querySelector("#sta2e-auto-success-trade");
    const paymentSlots = el.querySelectorAll(".sta2e-roller-slot");
    const paymentSources = el.querySelectorAll(".sta2e-roller-coin-source");

    // Compute dice count from current slot state — called before every re-render
    // so the display is always in sync with the slots.
    // Thresholds here are mirrored by the quick-fill slider's `coinsFor` map below
    // and by paidExtraDiceFromSlots() in momentum-spend.js — update all three together.
    const _calcDiceFromSlots = () => {
      const isFree = state.hasFreeExtraDie;
      // A squad buys one die at most — drop any coin past its slots.
      const _lim = _purchaseLimitsFor(state);
      for (let i = _lim.slots; i < state.paymentSlots.length; i++) state.paymentSlots[i] = null;
      const filled = state.paymentSlots.filter(s => s !== null).length;
      let baseDice = 2;
      let purchasedDice = 0;
      if (isFree) {
        if (filled === 0) purchasedDice = 1;
        else if (filled >= 5) purchasedDice = 3;
        else if (filled >= 2) purchasedDice = 2;
        else purchasedDice = 1;
      } else {
        if (filled >= 6) purchasedDice = 3;
        else if (filled >= 3) purchasedDice = 2;
        else if (filled >= 1) purchasedDice = 1;
      }
      return Math.min(5, baseDice + Math.min(purchasedDice, _lim.maxExtra));
    };

    const _updateSlotVisuals = () => {
      // Snapshot the current setup form before full rebuild so manual values like
      // difficulty survive payment-slot re-renders.
      const _snapEl = dialog?.element ?? document.querySelector(".app.dialog-v2");
      if (_snapEl) {
        _readSetupInputs(state, _snapEl, _shipDataRef.systems, _shipDataRef.depts);
      }
      // Update crewNumDice NOW so buildDialogContent sees the correct value on re-render
      state.crewNumDice = _calcDiceFromSlots();
      openDialog();
    };

    el.querySelector("#has-testing-theory")?.addEventListener("change", (e) => {
      const on = !!e.target.checked;
      state.testingTheorySelected = on;
      if (on && !state.hasFreeExtraDie) {
        state.hasFreeExtraDie = true;
        state._freeDieFromTheory = true;
        state.paymentSlots[5] = null;
      } else if (!on && state._freeDieFromTheory) {
        state.hasFreeExtraDie = false;
        state._freeDieFromTheory = false;
      }
      state.paymentSlotsChanged = true;
      _updateSlotVisuals();
    });

    if (freeExtraDieCb) {
      freeExtraDieCb.addEventListener("change", (e) => {
        state.hasFreeExtraDie = e.target.checked;
        state._freeDieFromTheory = false;
        if (state.hasFreeExtraDie) {
          // Free die mode only has 5 slots — clear the 6th if filled
          state.paymentSlots[5] = null;
        }
        state.paymentSlotsChanged = true;
        _updateSlotVisuals();
      });
    }

    // Ticking or unticking the squad assist changes how many dice may be bought.
    el.querySelector("#squad-assist")?.addEventListener("change", (e) => {
      state.squadAssist = e.target.checked;
      if (!game.settings.get("sta2e-toolkit", "interactiveDicePayment")) return;
      state.paymentSlotsChanged = true;
      _updateSlotVisuals();
    });

    if (autoSuccessCb) {
      autoSuccessCb.addEventListener("change", (e) => {
        state.hasAutoSuccessTrade = e.target.checked;
        state.paymentSlotsChanged = true;
        _updateSlotVisuals();
      });
    }

    // ── Quick-fill slider ───────────────────────────────────────────────────
    const easyFillSlider = el.querySelector("#sta2e-easy-fill");
    const easyFillValEl  = el.querySelector("#sta2e-easy-fill-val");
    if (easyFillSlider) {
      easyFillSlider.addEventListener("input", () => {
        const targetExtra = Math.min(parseInt(easyFillSlider.value, 10), _purchaseLimitsFor(state).maxExtra);
        if (easyFillValEl) easyFillValEl.textContent = targetExtra;
        state.easyFillValue = targetExtra;

        // Coins needed to achieve N purchased extra dice above the base 2.
        // (These thresholds mirror _calcDiceFromSlots in reverse; they are also
        // mirrored by paidExtraDiceFromSlots() in momentum-spend.js.)
        const isFree   = state.hasFreeExtraDie;
        const coinsFor = isFree ? [0, 0, 2, 5] : [0, 1, 3, 6];
        const need     = coinsFor[targetExtra] ?? 0;

        // Reset all slots first
        state.paymentSlots = Array(state.paymentSlots.length).fill(null);

        if (need > 0) {
          // Helper: fill `count` slots starting at `startIdx` with `type`, capped by pool.
          // Returns how many were actually filled.
          const _fill = (type, count, startIdx) => {
            const avail = Math.min(count, _getAvailablePool(type));
            for (let i = 0; i < avail; i++) state.paymentSlots[startIdx + i] = type;
            return avail;
          };

          let cursor = 0;
          const resourceProfile = _rollResourceProfile(state, game.actors.get(state.actorId));
          const usesPlayerPayment = resourceProfile.usesPlayerPayment;
          if (usesPlayerPayment) {
            // Player: momentum first, then threat to cover any remainder
            const mFilled = _fill("momentum", need, cursor);
            cursor += mFilled;
            if (cursor < need) _fill("threat", need - cursor, cursor);
          } else {
            // NPC: pool threat first; notable/major ground NPCs can also use personal threat
            const ptFilled = _fill("poolThreat", need, cursor);
            cursor += ptFilled;
            if (cursor < need && state.groundIsNpc &&
                (state.groundNpcType === "notable" || state.groundNpcType === "major")) {
              _fill("personalThreat", need - cursor, cursor);
            }
          }
        }

        state.paymentSlotsChanged = true;
        _updateSlotVisuals();
      });
    }

    // Determine currently available pools to validate drops
    const _getAvailablePool = (type) => {
      if (type === "momentum") {
        const resourceProfile = _rollResourceProfile(state, game.actors.get(state.actorId));
        return readPool(resourceProfile.momentumPool);
      } else if (type === "threat" || type === "poolThreat") {
        const usesPlayerPayment = _rollResourceProfile(state, game.actors.get(state.actorId)).usesPlayerPayment;
        if (usesPlayerPayment && type === "threat") return 99; // players generate threat, no pool cap
        return readPool("threat");
      } else if (type === "personalThreat") {
        const a = canvas.tokens?.placeables.find(t => t.actor?.id === state.actorId)?.actor
          ?? game.actors.get(state.actorId);
        const _CombatHUD = game.sta2eToolkit?.CombatHUD;
        if (_CombatHUD) return _CombatHUD.getNpcPersonalThreat(a, state._tokenDoc) ?? 0;
        return a?.system?.stress?.value ?? 0;
      }
      return 0;
    };

    paymentSources.forEach(src => {
      src.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", e.target.dataset.type);
        e.target.style.opacity = "0.5";
      });
      src.addEventListener("dragend", (e) => {
        e.target.style.opacity = "1";
      });
      src.addEventListener("dblclick", () => {
        const type = src.dataset.type;
        const firstEmpty = state.paymentSlots.findIndex(s => s === null);
        if (firstEmpty === -1) return;
        const currentAssigned = state.paymentSlots.filter(s => s === type).length;
        const available = _getAvailablePool(type);
        if ((currentAssigned + 1) > available) {
          ui.notifications.warn(`Not enough ${type} available!`);
          return;
        }
        state.paymentSlots[firstEmpty] = type;
        state.paymentSlotsChanged = true;
        _updateSlotVisuals();
      });
    });

    paymentSlots.forEach(slot => {
      slot.addEventListener("dragover", (e) => {
        e.preventDefault();
        slot.style.filter = "brightness(1.5)";
      });
      slot.addEventListener("dragleave", (e) => {
        slot.style.filter = "none";
      });
      slot.addEventListener("drop", (e) => {
        e.preventDefault();
        slot.style.filter = "none";
        const type = e.dataTransfer.getData("text/plain");
        if (!type) return;

        const idx = parseInt(slot.dataset.index, 10);

        // Count how many we ALREADY have of this type in the state, plus the new one
        let currentAssigned = 0;
        for (let i = 0; i < state.paymentSlots.length; i++) {
          if (i !== idx && state.paymentSlots[i] === type) {
            currentAssigned++;
          }
        }

        const available = _getAvailablePool(type);
        if ((currentAssigned + 1) > available) {
          ui.notifications.warn(`Not enough ${type} available!`);
          return;
        }

        state.paymentSlots[idx] = type;
        state.paymentSlotsChanged = true;
        _updateSlotVisuals();
      });

      slot.addEventListener("click", () => {
        const idx = parseInt(slot.dataset.index, 10);
        if (state.paymentSlots[idx] !== null) {
          state.paymentSlots[idx] = null;
          state.paymentSlotsChanged = true;
          _updateSlotVisuals();
        }
      });
    });

    // Ship assist checkbox
    const shipAssistCb = el.querySelector("#ship-assist");
    const shipPoolBody = el.querySelector("#ship-pool-body");
    const shipSelectBody = el.querySelector("#ship-select-body"); // sheet mode wrapper
    if (shipAssistCb) {
      shipAssistCb.addEventListener("change", () => {
        if (shipSelectBody) {
          // Sheet mode: show/hide the entire selector + pool body
          shipSelectBody.style.display = shipAssistCb.checked ? "flex" : "none";
          const sel = el.querySelector("#sheet-ship-select");
          if (shipAssistCb.checked) {
            // Auto-select first ship if none chosen yet
            if (sel && parseInt(sel.value, 10) < 0 && sel.options.length > 1) {
              sel.value = sel.options[1].value;
              sel.dispatchEvent(new Event("change"));
            }
          } else {
            // Deselect ship
            if (sel) { sel.value = "-1"; sel.dispatchEvent(new Event("change")); }
          }
        } else if (shipPoolBody) {
          // NPC mode: enable/disable pool body
          shipPoolBody.style.opacity = shipAssistCb.checked ? "1" : "0.4";
          shipPoolBody.style.pointerEvents = shipAssistCb.checked ? "auto" : "none";
        }
      });
    }

    // Complication range slider
    const compSlider = el.querySelector("#complication-range");
    const compValEl = el.querySelector("#complication-range-val");
    const compDescEl = el.querySelector("#complication-desc");
    if (compSlider) {
      compSlider.addEventListener("input", () => {
        const n = Math.max(1, Math.min(5, parseInt(compSlider.value) || 1));
        // With no complication trait active, the slider sets the base range.
        // While a trait is forcing it, dragging only adjusts within the locked window.
        const compDelta = Number(state.traitComplicationDelta ?? 0) || 0;
        if (compDelta === 0) state.baseComplicationRange = n;
        state.complicationRange = n;
        if (compValEl) compValEl.textContent = n;
        if (compDescEl) compDescEl.textContent = n === 1
          ? "Complications on: 20"
          : `Complications on: ${21 - n}\u201320`;
      });
    }

    // Quality is read-only in roller — set via HUD crew quality selector

    // Targeting Solution benefit sub-options
    const tsCb = el.querySelector("#targeting-solution");
    const tsBenefitSect = el.querySelector("#ts-benefit-section");
    const tsSystemPicker = el.querySelector("#ts-system-picker");
    if (tsCb && tsBenefitSect) {
      tsCb.addEventListener("change", () => {
        tsBenefitSect.style.display = tsCb.checked ? "flex" : "none";
        if (!tsCb.checked) {
          state.tsChoice = null;
          state.tsSystem = null;
        } else if (!state.tsChoice) {
          state.tsChoice = "reroll";
          el.querySelector("#ts-benefit-reroll").checked = true;
        }
      });

      el.querySelectorAll("input[name='ts-benefit']").forEach(radio => {
        radio.addEventListener("change", () => {
          state.tsChoice = radio.value;
          if (tsSystemPicker) {
            tsSystemPicker.style.display = state.tsChoice === "system" ? "grid" : "none";
          }
          if (state.tsChoice !== "system") state.tsSystem = null;
        });
      });

      el.querySelectorAll(".ts-sys-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const sys = btn.dataset.system;
          state.tsSystem = sys === "random" ? null : sys;
          state.tsChoice = "system";
          // Visually mark chosen button
          el.querySelectorAll(".ts-sys-btn").forEach(b => {
            const chosen = b.dataset.system === sys;
            // Skinned keys are filled from --tbr-a; an inline wash would beat it.
            if (b.classList.contains("tbr-key")) {
              b.style.setProperty("--tbr-a", chosen ? LC.primary : LC.secondary);
              return;
            }
            b.style.background = chosen ? "rgba(255,153,0,0.15)" : "rgba(255,153,0,0.04)";
            b.style.borderColor = chosen ? "var(--sta2e-secondary, #ffaa00)" : "";
            b.style.color = chosen ? "var(--sta2e-primary, #ffcc00)" : "";
          });
        });
      });
    }

    // Officer selects → live target + focus display update
    const officerAttrSel = el.querySelector("#officer-attr");
    const officerDiscSel = el.querySelector("#officer-disc");
    if (officerAttrSel || officerDiscSel) {
      const updateOfficerTarget = () => {
        // Only live-update the numerical target in full officer mode.
        // In actor-at-station mode the options have no "(value)" suffix, so parsing
        // would yield 0 and incorrectly zero out the target display.
        if (!state.officer) return;
        const attrVal = parseInt(officerAttrSel?.selectedOptions[0]?.text?.match(/\d+/)?.[0]) || 0;
        const discVal = parseInt(officerDiscSel?.selectedOptions[0]?.text?.match(/\d+/)?.[0]) || 0;
        const targetEl = el.querySelector("#crew-target-display");
        const focusEl = el.querySelector("#crew-focus-display");
        if (targetEl) targetEl.textContent = attrVal + discVal;
        if (focusEl) focusEl.textContent = `1–${discVal}`;
      };
      // Flight Controller's +1 Momentum mark only applies to a Conn Task, so its
      // row follows the discipline live rather than waiting for a re-render. The
      // combat panel's task buttons already dispatch "change" on this select, so
      // picking a task reveals or hides the row for free.
      const updateFlightControllerBonusRow = () => {
        const row = el.querySelector("#flight-controller-bonus-row");
        if (!row) return;
        const disc = officerDiscSel?.value ?? state.officerDiscKey;
        row.style.display = disc === "conn" ? "flex" : "none";
      };
      updateFlightControllerBonusRow();
      officerAttrSel?.addEventListener("change", updateOfficerTarget);
      officerDiscSel?.addEventListener("change", updateOfficerTarget);
      officerDiscSel?.addEventListener("change", updateFlightControllerBonusRow);
    }

    // Ship system select → live ship target + focus + Advanced Sensors activation
    const sysSelect = el.querySelector("#ship-system-key");
    const deptSelect = el.querySelector("#ship-dept-key");
    const shipDisp = el.querySelector("#ship-target-display");
    const shipFocus = el.querySelector("#ship-focus-display");
    const shipDiceRow = el.querySelector("#ship-dice-row");

    const sensorsNoticeEl = el.querySelector("#ship-adv-sensors-notice");

    // Rebuild the Advanced Sensor Suites notice based on current state + selected system
    const updateSensorsNotice = () => {
      if (!sensorsNoticeEl) return;
      const active = state.hasAdvancedSensors && sysSelect?.value === "sensors" && state.sensorsBreaches === 0;
      const available = state.hasAdvancedSensors && !active && state.sensorsBreaches === 0;
      const unavailable = state.hasAdvancedSensors && state.sensorsBreaches > 0;
      state.advancedSensorsActive = active;
      state.shipNumDice = active ? 2 : 1;
      if (active) {
        sensorsNoticeEl.innerHTML = `<div style="font-size:9px;color:${LC.green};font-family:${LC.font};
            display:flex;align-items:center;gap:6px;">
            <span>★ Advanced Sensor Suites — rolling 2 dice (Sensors selected)</span>
          </div>`;
      } else if (available) {
        sensorsNoticeEl.innerHTML = `<div style="font-size:9px;color:${LC.textDim};font-family:${LC.font};">
            ★ Advanced Sensor Suites available — select Sensors system to activate (rolls 2 dice)
          </div>`;
      } else if (unavailable) {
        sensorsNoticeEl.innerHTML = `<div style="font-size:9px;color:${LC.red};font-family:${LC.font};">
            ✗ Advanced Sensor Suites unavailable — Sensors has ${state.sensorsBreaches} breach${state.sensorsBreaches > 1 ? "es" : ""}
          </div>`;
      } else {
        sensorsNoticeEl.innerHTML = "";
      }
    };

    const updateShipTarget = () => {
      const sv = _shipDataRef.systems[sysSelect?.value]?.value ?? 0;
      const dv = _shipDataRef.depts[deptSelect?.value]?.value ?? 0;
      if (shipDisp) shipDisp.textContent = sv + dv;
      if (shipFocus) shipFocus.textContent = `1\u2013${dv}`;
    };

    sysSelect?.addEventListener("change", () => {
      updateShipTarget();
      updateSensorsNotice();
    });
    deptSelect?.addEventListener("change", updateShipTarget);

    // Sheet-mode ship selector — swap _shipDataRef and repopulate system/dept selects
    const shipSelector = el.querySelector("#sheet-ship-select");
    if (shipSelector) {
      const applyShipSelection = () => {
        const idx = parseInt(shipSelector.value, 10);
        const opt = idx >= 0 ? shipSelector.options[shipSelector.selectedIndex] : null;
        const cb = el.querySelector("#ship-assist");
        const selBody = el.querySelector("#ship-select-body");
        const tsLabel = el.querySelector("#targeting-solution-label");
        const csLabel = el.querySelector("#calibrate-sensors-label");
        if (opt && idx >= 0) {
          const shipData = (state.availableShips ?? [])[idx] ?? null;
          _shipDataRef.systems = shipData?.systems ?? {};
          _shipDataRef.depts   = shipData?.depts   ?? {};
          const nextSystemKey = _shipDataRef.systems[state.shipSystemKey]
            ? state.shipSystemKey
            : (Object.keys(_shipDataRef.systems)[0] ?? state.shipSystemKey);
          const nextDeptKey = _shipDataRef.depts[state.shipDeptKey]
            ? state.shipDeptKey
            : (Object.keys(_shipDataRef.depts)[0] ?? state.shipDeptKey);
          state.shipSystemKey = nextSystemKey;
          state.shipDeptKey = nextDeptKey;
          state.shipSystems = _shipDataRef.systems[state.shipSystemKey]?.value ?? state.shipSystems;
          state.shipDept = _shipDataRef.depts[state.shipDeptKey]?.value ?? state.shipDept;
          // Update Advanced Sensors state from the ship data
          state.hasAdvancedSensors = shipData?.hasAdvancedSensors ?? false;
          state.sensorsBreaches    = shipData?.sensorsBreaches    ?? 0;
          // Read Targeting Solution state from the selected ship's canvas token
          const _tsCHUD = game.sta2eToolkit?.CombatHUD;
          const _tsTokEl = (shipData?.actorId)
            ? (canvas.tokens?.placeables.find(t => t.actor?.id === shipData.actorId) ?? null)
            : null;
          const _shipHasTS = (_tsCHUD && _tsTokEl) ? _tsCHUD.hasTargetingSolution(_tsTokEl) : false;
          const _shipTsObj = (_shipHasTS && _tsCHUD) ? _tsCHUD.getTargetingSolution(_tsTokEl) : null;
          state.hasTargetingSolution = _shipHasTS;
          state.tsChoice = _shipHasTS ? (_shipTsObj?.benefit ?? "reroll") : null;
          state.tsSystem = _shipHasTS ? (_shipTsObj?.system ?? null) : null;
          // Sync form elements to match the selected ship's TS state
          const _tsCb = el.querySelector("#targeting-solution");
          const _tsBenefitSect = el.querySelector("#ts-benefit-section");
          const _rerollRb = el.querySelector("#ts-benefit-reroll");
          const _sysRb = el.querySelector("#ts-benefit-system");
          const _formSysPicker = el.querySelector("#ts-system-picker");
          if (_tsCb) _tsCb.checked = _shipHasTS;
          if (_tsBenefitSect) _tsBenefitSect.style.display = _shipHasTS ? "flex" : "none";
          if (_shipHasTS) {
            if (_rerollRb) _rerollRb.checked = state.tsChoice !== "system";
            if (_sysRb) _sysRb.checked = state.tsChoice === "system";
          }
          if (_formSysPicker) _formSysPicker.style.display = (state.tsChoice === "system") ? "grid" : "none";
          if (cb) cb.checked = true;
          if (selBody) selBody.style.display = "flex";
          // Repopulate system and dept selects from the newly chosen ship
          if (sysSelect) {
            sysSelect.innerHTML = Object.entries(_shipDataRef.systems)
              .map(([k, s]) => `<option value="${k}" ${k === state.shipSystemKey ? "selected" : ""}>${_systemLabel(k)} (${s.value})</option>`)
              .join("");
          }
          if (deptSelect) {
            deptSelect.innerHTML = Object.entries(_shipDataRef.depts)
              .map(([k, d]) => `<option value="${k}" ${k === state.shipDeptKey ? "selected" : ""}>${_deptLabel(k)} (${d.value})</option>`)
              .join("");
          }
          // Show ship-specific options now that a ship is selected, unless this is an assist roll.
          if (state.isAssistRoll) {
            state.hasTargetingSolution = false;
            state.tsChoice = null;
            state.tsSystem = null;
            state.hasCalibratesensors = false;
            const tsCb = el.querySelector("#targeting-solution");
            const csCb = el.querySelector("#calibrate-sensors");
            if (tsLabel) { tsLabel.style.display = "none"; if (tsCb) tsCb.checked = false; }
            if (csLabel) { csLabel.style.display = "none"; if (csCb) csCb.checked = false; }
          } else {
            if (tsLabel) tsLabel.style.display = "flex";
            if (csLabel) csLabel.style.display = "flex";
          }
          updateShipTarget();
          updateSensorsNotice();
        } else {
          _shipDataRef.systems = {};
          _shipDataRef.depts = {};
          state.hasAdvancedSensors = false;
          state.sensorsBreaches = 0;
          if (cb) cb.checked = false;
          if (selBody) selBody.style.display = "none";
          if (shipPoolBody) { shipPoolBody.style.opacity = "0.4"; shipPoolBody.style.pointerEvents = "none"; }
          // Hide ship-specific options when no ship is selected
          state.hasTargetingSolution = false;
          state.tsChoice = null;
          state.tsSystem = null;
          const tsCb = el.querySelector("#targeting-solution");
          const csCb = el.querySelector("#calibrate-sensors");
          if (tsLabel) { tsLabel.style.display = "none"; if (tsCb) tsCb.checked = false; }
          if (csLabel) { csLabel.style.display = "none"; if (csCb) csCb.checked = false; }
          updateSensorsNotice();
        }
        state.selectedShipIdx = idx;
      };
      shipSelector.addEventListener("change", applyShipSelection);
      // If a ship was already selected on re-render, apply it immediately
      if (state.selectedShipIdx >= 0) applyShipSelection();
    }

    // Assist-roll checkbox — lock dice pool to 1, hide ship pool + difficulty
    const assistRollCb = el.querySelector("#is-assist-roll");
    const assistRollLabel = el.querySelector("#assist-roll-label");
    const diceSlider = el.querySelector("#crew-num-dice");
    const diceVal = el.querySelector("#crew-num-dice-val");
    const crewDicePoolSec = el.querySelector("#sta2e-crew-dice-pool-section");
    const shipPoolSec = el.querySelector("#sta2e-ship-pool-section");
    const difficultyRow = el.querySelector("#sta2e-difficulty-row");
    const targetingSolutionLabel = el.querySelector("#targeting-solution-label");
    const calibrateSensorsLabel = el.querySelector("#calibrate-sensors-label");
    const targetingSolutionCb = el.querySelector("#targeting-solution");
    const calibrateSensorsCb = el.querySelector("#calibrate-sensors");
    const targetingBenefitSection = el.querySelector("#ts-benefit-section");
    const targetingSystemPicker = el.querySelector("#ts-system-picker");
    if (assistRollCb) {
      const _applyAssistMode = (on) => {
        // Label highlight
        if (assistRollLabel) {
          assistRollLabel.style.background = on ? "rgba(0,150,255,0.10)" : "transparent";
          assistRollLabel.style.border = on ? `1px solid ${LC.secondary}` : "1px solid transparent";
        }
        // Lock/unlock dice pool slider
        if (diceSlider) {
          if (on) {
            diceSlider.dataset.prevMax = diceSlider.max;
            diceSlider.dataset.prevVal = diceSlider.value;
            diceSlider.value = "1";
            diceSlider.max = "1";
            diceSlider.disabled = true;
            diceSlider.style.opacity = "0.5";
          } else {
            diceSlider.max = diceSlider.dataset.prevMax ?? "5";
            diceSlider.value = diceSlider.dataset.prevVal ?? "2";
            diceSlider.disabled = false;
            diceSlider.style.opacity = "";
          }
          if (diceVal) diceVal.textContent = diceSlider.value;
        }
        if (crewDicePoolSec) crewDicePoolSec.style.display = on ? "none" : "";
        // Hide ship pool and difficulty when assisting
        if (shipPoolSec) shipPoolSec.style.display = on ? "none" : "";
        if (difficultyRow) difficultyRow.style.display = on ? "none" : "";
        if (on) {
          state._assistSuppressedTaskOptions ??= {
            hasTargetingSolution: state.hasTargetingSolution,
            tsChoice: state.tsChoice,
            tsSystem: state.tsSystem,
            hasCalibratesensors: state.hasCalibratesensors,
          };
          state.hasTargetingSolution = false;
          state.tsChoice = null;
          state.tsSystem = null;
          state.hasCalibratesensors = false;
          if (targetingSolutionCb) targetingSolutionCb.checked = false;
          if (calibrateSensorsCb) calibrateSensorsCb.checked = false;
          if (targetingBenefitSection) targetingBenefitSection.style.display = "none";
          if (targetingSystemPicker) targetingSystemPicker.style.display = "none";
        } else if (state._assistSuppressedTaskOptions) {
          state.hasTargetingSolution = !!state._assistSuppressedTaskOptions.hasTargetingSolution;
          state.tsChoice = state._assistSuppressedTaskOptions.tsChoice ?? null;
          state.tsSystem = state._assistSuppressedTaskOptions.tsSystem ?? null;
          state.hasCalibratesensors = !!state._assistSuppressedTaskOptions.hasCalibratesensors;
          if (targetingSolutionCb) targetingSolutionCb.checked = state.hasTargetingSolution;
          if (calibrateSensorsCb) calibrateSensorsCb.checked = state.hasCalibratesensors;
          if (targetingBenefitSection) targetingBenefitSection.style.display = state.hasTargetingSolution ? "flex" : "none";
          if (targetingSystemPicker) targetingSystemPicker.style.display = state.tsChoice === "system" ? "grid" : "none";
          delete state._assistSuppressedTaskOptions;
        }
        const canShowShipOptions = !(state.sheetMode && state.selectedShipIdx < 0);
        if (targetingSolutionLabel) targetingSolutionLabel.style.display = (on || !canShowShipOptions) ? "none" : "flex";
        if (calibrateSensorsLabel) calibrateSensorsLabel.style.display = (on || !canShowShipOptions) ? "none" : "flex";
      };
      assistRollCb.addEventListener("change", () => {
        state.isAssistRoll = assistRollCb.checked;
        _applyAssistMode(assistRollCb.checked);
      });
      // Apply immediately on open if already checked (e.g. re-render)
      if (assistRollCb.checked) _applyAssistMode(true);
    }

    // ── Ship-sheet assist rolls (isAssistRoll set at open time, no checkbox) ──
    // When a player ship sheet opens the roller with isAssistRoll:true but
    // playerMode is false, _applyAssistMode is never triggered by a checkbox.
    // Call it directly so the dice slider is locked to 1 and difficulty is hidden.
    // Ground NPCs are excluded — they toggle assist via a checkbox and re-render.
    if (state.isAssistRoll && !state.playerMode && !state.groundMode) {
      const _lockForShipAssist = () => {
        const sl = el.querySelector("#crew-num-dice");
        const vl = el.querySelector("#crew-num-dice-val");
        const dr = el.querySelector("#sta2e-difficulty-row");
        const sp = el.querySelector("#sta2e-ship-pool-section");
        const note = el.querySelector("#adv-sensor-note");
        const maxD = state.advancedSensorsActive ? 2 : 1;
        if (sl) { sl.value = String(maxD); sl.max = String(maxD); sl.disabled = true; sl.style.opacity = "0.5"; }
        if (vl) vl.textContent = String(maxD);
        if (dr) dr.style.display = "none";
        if (sp) sp.style.display = "none";
        if (note) note.style.color = state.advancedSensorsActive ? LC.green : LC.textDim;
      };
      _lockForShipAssist();
      // Re-evaluate Advanced Sensors dice count when system selector changes
      const sysSelectShip = el.querySelector("#ship-system-key");
      if (sysSelectShip && state.hasAdvancedSensors) {
        sysSelectShip.addEventListener("change", () => {
          const isSensors = sysSelectShip.value === "sensors";
          state.advancedSensorsActive = isSensors && (state.sensorsBreaches ?? 0) === 0;
          _lockForShipAssist();
        });
      }
    }

    // ── Manage assigned ships button ──────────────────────────────────────────
    const manageShipsBtn = el.querySelector("#sta2e-manage-ships");
    if (manageShipsBtn && state.onAssignShips) {
      manageShipsBtn.addEventListener("click", async () => {
        manageShipsBtn.disabled = true;
        try {
          const newShips = await state.onAssignShips();
          state.availableShips = newShips;
          state.selectedShipIdx = -1;
          state.shipAssist = false;
          if (openDialog) openDialog();
        } finally {
          manageShipsBtn.disabled = false;
        }
      });
    }

    // ── Combat task panel wiring ───────────────────────────────────────────────
    if (state.combatTaskContext) {
      // Task buttons — update attr/disc, difficulty, ship pool on selection
      const _syncCombatDifficultyInput = () => {
        // The notes run before the early returns: both are just as true when the
        // difficulty is locked by an opposed task, where the +1 is baked in
        // upstream — Cumbersome and Small Craft are carried into the locked
        // number as opposed-task options rather than added here.
        const smallCraftMod = _smallCraftDifficultyMod(state);
        const cumbNote = el.querySelector("#sta2e-cumbersome-note");
        if (cumbNote) {
          cumbNote.style.display = state.weaponContext?.cumbersome && !state.groundMode
            ? "inline" : "none";
        }
        const smallCraftNote = el.querySelector("#sta2e-smallcraft-note");
        if (smallCraftNote) {
          smallCraftNote.style.display = smallCraftMod ? "inline" : "none";
        }
        const concealmentMod = _concealmentDifficultyMod(state);
        const concealmentNote = el.querySelector("#sta2e-concealment-note");
        if (concealmentNote) {
          concealmentNote.style.display = concealmentMod ? "inline" : "none";
          concealmentNote.textContent = _concealmentDifficultyLabel(state);
        }
        const diffInput = el.querySelector("#difficulty");
        if (!diffInput) return;
        if (state.opposedDefenseType && state.opposedDifficulty !== null) {
          diffInput.value = state.opposedDifficulty;
          return;
        }
        const base = Number(state._combatTaskDifficultyBase);
        if (!Number.isFinite(base)) return;
        const target = _selectedCombatTargetToken(state);
        const objectBase = state.weaponContext && isDestructible(target)
          ? getDestructibleConfig(target).difficulty + (!state.groundMode && state.weaponContext.cumbersome ? 1 : 0)
          : base;
        const finalDifficulty = Math.max(0, objectBase + smallCraftMod + concealmentMod - _attackPatternDifficultyReduction(state));
        diffInput.value = finalDifficulty;
        state.difficulty = finalDifficulty;
      };

      const _setCombatShipAssist = ({ enabled, shipActorId = null, shipSystemKey = null, shipDeptKey = null } = {}) => {
        const shipSelectorEl = el.querySelector("#sheet-ship-select");
        const shipAssistEl = el.querySelector("#ship-assist");

        if (!enabled) {
          state.shipAssist = false;
          state.selectedShipIdx = -1;
          state.shipDice = [];
          if (shipSelectorEl) {
            if (shipSelectorEl.value !== "-1") {
              shipSelectorEl.value = "-1";
              shipSelectorEl.dispatchEvent(new Event("change"));
            } else {
              if (shipAssistEl) shipAssistEl.checked = false;
              const selBody = el.querySelector("#ship-select-body");
              if (selBody) selBody.style.display = "none";
            }
          } else {
            if (shipAssistEl) shipAssistEl.checked = false;
            const poolBody = el.querySelector("#ship-pool-body");
            if (poolBody) {
              poolBody.style.opacity = "0.4";
              poolBody.style.pointerEvents = "none";
            }
          }
          return;
        }

        state.shipAssist = true;
        if (shipSelectorEl) {
          const matchOpt = Array.from(shipSelectorEl.options)
            .find(o => o.dataset.actorId === shipActorId);
          if (matchOpt) {
            if (shipAssistEl) shipAssistEl.checked = true;
            if (shipSelectorEl.value !== matchOpt.value) {
              shipSelectorEl.value = matchOpt.value;
            }
            shipSelectorEl.dispatchEvent(new Event("change"));
          } else if (shipAssistEl && !shipAssistEl.checked) {
            shipAssistEl.checked = true;
            shipAssistEl.dispatchEvent(new Event("change"));
          }
        } else if (shipAssistEl) {
          if (!shipAssistEl.checked) {
            shipAssistEl.checked = true;
            shipAssistEl.dispatchEvent(new Event("change"));
          } else {
            const poolBody = el.querySelector("#ship-pool-body");
            if (poolBody) {
              poolBody.style.opacity = "1";
              poolBody.style.pointerEvents = "auto";
            }
          }
        }

        if (shipSystemKey && sysSelect) {
          state.shipSystemKey = shipSystemKey;
          sysSelect.value = shipSystemKey;
          sysSelect.dispatchEvent(new Event("change"));
        }
        if (shipDeptKey && deptSelect) {
          state.shipDeptKey = shipDeptKey;
          deptSelect.value = shipDeptKey;
          deptSelect.dispatchEvent(new Event("change"));
        }
        state.shipSystems = _shipDataRef.systems[state.shipSystemKey]?.value ?? state.shipSystems;
        state.shipDept = _shipDataRef.depts[state.shipDeptKey]?.value ?? state.shipDept;
      };

      el.querySelectorAll(".sta2e-task-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          // Highlight selected button; clear weapon fire button highlights
          el.querySelectorAll(".sta2e-task-btn, .sta2e-weapon-fire-btn").forEach(b => {
            b.style.background = "transparent";
            b.style.borderColor = LC.borderDim;
          });
          btn.style.background = "rgba(255,153,0,0.12)";
          btn.style.borderColor = LC.primary;

          // Selecting a non-weapon task — clear pending opposed state, remove
          // the request-defense button, and re-enable the Roll button.
          state._opposedTaskPending = null;
          el.querySelector("#sta2e-request-defense-btn")?.remove();
          const _rollBtn = el.closest(".app, [data-appid]")
            ?.querySelector?.('[data-action="roll"]')
            ?? el.querySelector('[data-action="roll"]');
          if (_rollBtn) {
            _rollBtn.disabled      = false;
            _rollBtn.style.opacity = "";
            _rollBtn.style.cursor  = "";
          }

          const taskKey = btn.dataset.taskKey;
          const taskStationId = btn.dataset.stationId || null;
          const attr = btn.dataset.attr || null;
          const disc = btn.dataset.disc || null;
          const diff = parseInt(btn.dataset.diff ?? "1");
          const diffMod = parseInt(btn.dataset.diffMod ?? "0");

          // Reset the Flight Controller mark to its tri-state null so the pilot-task
          // heuristic re-seeds for the newly picked task rather than carrying over a
          // tick made for the previous one.
          if (state.selectedTaskKey !== taskKey) state.flightControllerBonusSelected = null;
          state.selectedTaskKey = taskKey;
          state.selectedTaskStationId = taskStationId;

          // Now that the station is known, pull any Assist / Direct declared for it
          // off the SHIP token (this roller holds the character token).
          if (state.sheetMode && !state.groundMode) {
            loadStationAssistsForSheetRoll(state, taskStationId);
            _syncPendingAssistBanner(el, state);
          }

          // Store task defaults so Multi-Tasking checkbox can revert on uncheck
          state._taskDefaultDisc = disc;
          state._taskDefaultShipDept = state.combatTaskContext?.taskParams?.[taskKey]?.shipDeptKey ?? null;
          // Show/hide Multi-Tasking toggle — only for Override tasks (diffMod === 1)
          const _mtSection = el.querySelector("#multi-tasking-section");
          const _mtCheckbox = el.querySelector("#multi-tasking-conn");
          if (_mtSection) {
            const _isOverrideTask = diffMod === 1;
            _mtSection.style.display = (_isOverrideTask && state.hasMultiTasking) ? "block" : "none";
            if (!_isOverrideTask && _mtCheckbox?.checked) {
              _mtCheckbox.checked = false;
              state.multiTaskingActive = false;
            }
          }

          // Mirror selection onto combatTaskContext so taskCallback closures can
          // read it even in the chat-card confirm path where state is passed as null
          if (state.combatTaskContext) {
            state.combatTaskContext._selected ??= {};
            state.combatTaskContext._selected.taskKey = taskKey;
            state.combatTaskContext._selected.targetId = state.selectedTargetId ?? null;
            // Clear any stale per-task config from a previous selection
            state.combatTaskContext._selected.transportConfig = null;
          }

          // Transport: show config dialog before rolling to determine the correct difficulty
          if (taskKey === "transport" && state.combatTaskContext?.transportConfigDialog) {
            const shipActorId = state.combatTaskContext.combatShip?.actorId;
            const shipActor = game.actors?.get(shipActorId);
            const config = await state.combatTaskContext.transportConfigDialog(shipActor);
            if (!config) {
              // Dialog cancelled — deselect the task
              state.selectedTaskKey = null;
              if (state.combatTaskContext._selected) state.combatTaskContext._selected.taskKey = null;
              btn.style.background = "transparent";
              btn.style.borderColor = LC.borderDim;
              return;
            }
            state.combatTaskContext._selected.transportConfig = config;
          }

          // 1. Update officer attr/disc hidden inputs and display divs (sheetMode)
          const attrHidden = el.querySelector("#officer-attr");
          const discHidden = el.querySelector("#officer-disc");
          const attrDisp = el.querySelector("#officer-attr-display");
          const discDisp = el.querySelector("#officer-disc-display");
          const targetDisp = el.querySelector("#crew-target-display");
          const focusDisp = el.querySelector("#crew-focus-display");

          if (attr && attrHidden) attrHidden.value = attr;
          if (disc && discHidden) discHidden.value = disc;

          if (attr && attrDisp && state.officer) {
            const attrVal = state.officer.attributes[attr] ?? 0;
            attrDisp.textContent = `${ATTR_LABELS[attr] ?? attr} (${attrVal})`;
          }
          if (disc && discDisp && state.officer) {
            const discVal = state.officer.disciplines[disc] ?? 0;
            discDisp.textContent = `${DISC_LABELS[disc] ?? disc} (${discVal})`;
          }

          // Update crew target + focus display
          if (targetDisp && state.officer && attr && disc) {
            const av = state.officer.attributes[attr] ?? 0;
            const dv = state.officer.disciplines[disc] ?? 0;
            targetDisp.textContent = av + dv;
            if (focusDisp) focusDisp.textContent = `1\u2013${dv}`;
          }

          // Also update non-sheetMode selects (for other roller modes)
          const attrSel = el.querySelector("select#officer-attr");
          const discSel = el.querySelector("select#officer-disc");
          if (attr && attrSel) { attrSel.value = attr; attrSel.dispatchEvent(new Event("change")); }
          if (disc && discSel) { discSel.value = disc; discSel.dispatchEvent(new Event("change")); }

          // Flight Controller's +1 Momentum mark follows the task just picked.
          // Done here rather than by dispatching "change" on the hidden input,
          // because in sheetMode #officer-disc is an <input>, and the shared
          // change handler would parse its non-existent selectedOptions and zero
          // the target display the block above just set correctly.
          const fcBonusRow = el.querySelector("#flight-controller-bonus-row");
          const fcBonusCb = el.querySelector("#flight-controller-bonus");
          if (fcBonusRow) {
            fcBonusRow.style.display =
              (disc ?? state.officerDiscKey) === "conn" ? "flex" : "none";
          }
          // Only re-seed while the tri-state is untouched — an explicit tick from
          // the GM outranks the heuristic and must survive.
          if (fcBonusCb && state.flightControllerBonusSelected === null) {
            fcBonusCb.checked = isFlightControllerPilotTask(state);
          }

          // 2. Update difficulty input
          // For transport, use the value computed by the config dialog (type + site modifiers).
          // When an opposed task is active the difficulty is locked — never override it.
          const diffInput = el.querySelector("#difficulty");
          const transportCfg = taskKey === "transport"
            ? state.combatTaskContext?._selected?.transportConfig : null;
          if (diffInput) {
            if (state.opposedDefenseType && state.opposedDifficulty !== null) {
              diffInput.value = state.opposedDifficulty;
            } else {
              state._combatTaskDifficultyBase = transportCfg
                ? transportCfg.totalDiff
                : Math.max(0, diff + diffMod);
              _syncCombatDifficultyInput();
            }
          }

          // 3. Auto-enable ship assist and select the combat ship, then set system/dept.
          //    Ship selection must happen FIRST because applyShipSelection repopulates
          //    the sys/dept <select> elements — any value set before it fires is overwritten.
          const tp = state.combatTaskContext.taskParams?.[taskKey];
          const hasShipPool = !!(tp && !tp.noShipAssist && tp.shipSystemKey);
          const combatActorId = state.combatTaskContext.combatShip?.actorId ?? null;
          state.noShipAssist = !!tp?.noShipAssist || !hasShipPool;
          _setCombatShipAssist({
            enabled: hasShipPool && !!combatActorId,
            shipActorId: combatActorId,
            shipSystemKey: hasShipPool ? tp.shipSystemKey : null,
            shipDeptKey: hasShipPool ? tp.shipDeptKey : null,
          });

          // 4. Show/hide target ship picker
          const needsTarget = btn.dataset.needsTarget === "1";
          const targetBox = el.querySelector("#sta2e-ctp-target");
          // target box stays visible at all times

          // 5. Make Calibrate Sensors reroll available in the roller session when active
          if (state.combatTaskContext.sensorMinorStates?.calibrateSensors && taskStationId === "sensors") {
            const shipActorId2 = state.combatTaskContext.combatShip?.actorId;
            const shipTokenEl = canvas.tokens?.placeables
              .find(t => t.actor?.id === shipActorId2) ?? null;
            state._tokenDoc ??= shipTokenEl?.document ?? shipTokenEl ?? null;
            state.hasCalibratesensors = true;
            state.csRerollUsed = false;
          } else if (taskStationId !== "sensors") {
            state.hasCalibratesensors = false;
            state.csRerollUsed = false;
          }
        });
      });

      // Multi-Tasking checkbox — when checked, override disc → conn and shipDept → conn
      const _mtCb = el.querySelector("#multi-tasking-conn");
      if (_mtCb) {
        _mtCb.addEventListener("change", () => {
          state.multiTaskingActive = _mtCb.checked;
          const useConn = _mtCb.checked;
          const targetDisc = useConn ? "conn" : (state._taskDefaultDisc ?? state.officerDiscKey);
          const targetDept = useConn ? "conn" : (state._taskDefaultShipDept ?? state.shipDeptKey);

          // Update disc — hidden input (sheetMode) and/or select (non-sheetMode)
          const discHidden = el.querySelector("#officer-disc");
          const discSel = el.querySelector("select#officer-disc");
          const discDisp = el.querySelector("#officer-disc-display");
          const attrHidden = el.querySelector("#officer-attr");
          const targetDisp = el.querySelector("#crew-target-display");
          const focusDisp = el.querySelector("#crew-focus-display");

          if (discHidden) discHidden.value = targetDisc;
          if (discSel) { discSel.value = targetDisc; discSel.dispatchEvent(new Event("change")); }
          if (discDisp && state.officer) {
            const dv = state.officer.disciplines[targetDisc] ?? 0;
            discDisp.textContent = `${DISC_LABELS[targetDisc] ?? targetDisc} (${dv})`;
          }
          // Update crew target + focus displays
          if (targetDisp && state.officer) {
            const attrKey = attrHidden?.value ?? state.officerAttrKey;
            const av = state.officer.attributes[attrKey] ?? 0;
            const dv = state.officer.disciplines[targetDisc] ?? 0;
            targetDisp.textContent = av + dv;
            if (focusDisp) focusDisp.textContent = `1\u2013${dv}`;
          }
          // Update ship dept select
          const deptSel = el.querySelector("select#ship-dept-key");
          if (deptSel) { deptSel.value = targetDept; deptSel.dispatchEvent(new Event("change")); }
        });
      }

      // Target ship select — store selection in state and set Foundry targeting
      const targetSel = el.querySelector("#sta2e-ctp-target-select");
      const _applyTargetFromSelect = () => {
        state.selectedTargetId = targetSel.value || null;
        if (state.combatTaskContext?._selected) {
          state.combatTaskContext._selected.targetId = state.selectedTargetId;
        }
        // Target the selected token so Sequencer animations fire correctly
        const selectedOpt = targetSel.options[targetSel.selectedIndex];
        const tokenId = selectedOpt?.dataset?.tokenId || null;
        // v13 API: use Token#setTarget instead of the removed updateTokenTargets
        canvas.tokens?.placeables.forEach(t => t.setTarget(false, { user: game.user, releaseOthers: false, groupSelection: true }));
        if (tokenId) {
          canvas.tokens?.get(tokenId)?.setTarget(true, { user: game.user, releaseOthers: false });
        }
        _syncCombatDifficultyInput();
      };
      if (targetSel) {
        targetSel.addEventListener("change", _applyTargetFromSelect);
        // Apply pre-selected target immediately
        if (state.selectedTargetId) {
          targetSel.value = state.selectedTargetId;
          _applyTargetFromSelect();
        }
      }

      // Instant-apply buttons (Evasive Action / Defensive Fire / Attack Pattern / Reroute Power):
      // close this roller, then apply the effect — no dice roll involved.
      // Callbacks injected via combatTaskContext to avoid circular import.
      el.querySelectorAll(".sta2e-defense-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const conditionKey = btn.dataset.conditionKey;
          const shipActorId = state.combatTaskContext.combatShip?.actorId;
          const shipActor = game.actors?.get(shipActorId);
          const shipToken = canvas.tokens?.placeables
            .find(t => t.actor?.id === shipActorId) ?? null;

          if (conditionKey === "reroute-power") {
            // Reroute Power: show system dialog, close roller, apply effect — no roll
            if (!state.combatTaskContext.applyReroutePower) return;
            try { dialog?.close?.(); } catch { }
            await state.combatTaskContext.applyReroutePower(shipActor, shipToken);
          } else if (conditionKey === "modulate-shields") {
            // Modulate Shields: toggle +2 Resistance flag — no roll
            if (!state.combatTaskContext.applyModulateShields) return;
            try { dialog?.close?.(); } catch { }
            await state.combatTaskContext.applyModulateShields(shipActor, shipToken);
          } else if (conditionKey === "direct") {
            // Direct: show station + task picker, set assistPending, post card — no roll
            if (!state.combatTaskContext.applyDirect) return;
            try { dialog?.close?.(); } catch { }
            await state.combatTaskContext.applyDirect(shipActor, shipToken);
          } else {
            // Defence-mode conditions (evasive-action, defensive-fire, attack-pattern)
            if (!state.combatTaskContext.applyDefenseMode) return;
            try { dialog?.close?.(); } catch { }
            await state.combatTaskContext.applyDefenseMode(shipActor, shipToken, conditionKey);
          }
        });
      });

      // Minor action buttons (Calibrate Weapons, Targeting Solution, Prepare)
      // These do NOT close the roller — minor actions are separate from major actions.
      el.querySelectorAll(".sta2e-minor-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const minorKey = btn.dataset.minorKey;
          const shipActorId = state.combatTaskContext.combatShip?.actorId;
          const shipActor = game.actors?.get(shipActorId);
          const shipToken = canvas.tokens?.placeables
            .find(t => t.actor?.id === shipActorId) ?? null;

          if (minorKey === "calibrate-weapons" && state.combatTaskContext.applyCalibrateWeapons) {
            const newState = await state.combatTaskContext.applyCalibrateWeapons(shipActor, shipToken);
            // Update button status indicator in-place
            const statusEl = btn.querySelector(".sta2e-minor-status");
            if (statusEl) {
              statusEl.textContent = newState ? "● ON" : "○ OFF";
              statusEl.style.color = newState ? LC.green : LC.textDim;
            }

          } else if (minorKey === "targeting-solution" && state.combatTaskContext.applyTargetingSolution) {
            const newState = await state.combatTaskContext.applyTargetingSolution(shipActor, shipToken);
            const statusEl = btn.querySelector(".sta2e-minor-status");
            if (statusEl) {
              statusEl.textContent = newState ? "● ON" : "○ OFF";
              statusEl.style.color = newState ? LC.green : LC.textDim;
            }
            // Keep in-memory cache in sync so weapon-fire handler reads correct value
            if (state.combatTaskContext.tacticalMinorStates) {
              state.combatTaskContext.tacticalMinorStates.targetingSolution = newState;
            }
            if (!newState) {
              state.hasTargetingSolution = false;
              state.tsChoice = null;
              state.tsSystem = null;
            }
            // Dynamically show or hide the TS benefit row (and system picker)
            const existingTsRow = el.querySelector("#sta2e-ts-benefit-row");
            const existingTsSys = el.querySelector("#sta2e-ts-sys-picker");
            if (newState && !existingTsRow) {
              const _subBtnCss = `padding:3px 5px;background:rgba(255,153,0,0.04);
                border:1px solid ${LC.borderDim};border-radius:2px;
                color:${LC.secondary};font-size:8px;font-weight:700;
                font-family:${LC.font};letter-spacing:0.05em;
                text-transform:uppercase;cursor:pointer;`;
              const tsRow = document.createElement("div");
              tsRow.id = "sta2e-ts-benefit-row";
              tsRow.style.cssText = `display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-top:-1px;margin-bottom:3px;`;
              for (const [subKey, subLabel] of [["ts-reroll", "↺ Reroll d20"], ["ts-pick-system", "Target System"]]) {
                const subBtn = document.createElement("button");
                subBtn.type = "button";
                subBtn.className = "sta2e-minor-btn";
                subBtn.dataset.minorKey = subKey;
                subBtn.style.cssText = _subBtnCss;
                subBtn.textContent = subLabel;
                tsRow.appendChild(subBtn);
              }
              const sysPicker = document.createElement("div");
              sysPicker.id = "sta2e-ts-sys-picker";
              sysPicker.style.cssText = `display:none;grid-template-columns:1fr 1fr 1fr;gap:3px;margin-top:2px;margin-bottom:3px;`;
              for (const s of ["communications", "computers", "engines", "sensors", "structure", "weapons"]) {
                const sysBtn = document.createElement("button");
                sysBtn.type = "button";
                sysBtn.className = "sta2e-minor-btn";
                sysBtn.dataset.minorKey = `ts-system-${s}`;
                sysBtn.style.cssText = _subBtnCss;
                sysBtn.textContent = _systemLabel(s);
                sysPicker.appendChild(sysBtn);
              }
              const rndBtn = document.createElement("button");
              rndBtn.type = "button";
              rndBtn.className = "sta2e-minor-btn";
              rndBtn.dataset.minorKey = "ts-system-random";
              rndBtn.style.cssText = _subBtnCss + "grid-column:1/-1;";
              rndBtn.textContent = "Roll Randomly";
              sysPicker.appendChild(rndBtn);
              btn.insertAdjacentElement("afterend", sysPicker);
              btn.insertAdjacentElement("afterend", tsRow);
            } else if (!newState) {
              existingTsRow?.remove();
              existingTsSys?.remove();
            }

          } else if (minorKey === "prepare" && state.combatTaskContext.applyPrepare) {
            await state.combatTaskContext.applyPrepare(shipActor, shipToken);
            // Refresh the sub-label via the getMinorStates callback if provided
            const refreshed = state.combatTaskContext.getMinorActionStates?.();
            if (refreshed) {
              const subLabel = btn.querySelector("span:last-child");
              if (subLabel) subLabel.textContent =
                `${refreshed.weaponsArmed ? "Armed" : "Unarmed"} · ${refreshed.shieldsLowered ? "Shields ↓" : "Shields ↑"}`;
            }

          } else if (minorKey === "impulse" && state.combatTaskContext.applyImpulse) {
            await state.combatTaskContext.applyImpulse(shipActor, shipToken);

          } else if (minorKey === "thrusters" && state.combatTaskContext.applyThrusters) {
            await state.combatTaskContext.applyThrusters(shipActor, shipToken);

          } else if (minorKey === "calibrate-sensors" && state.combatTaskContext.applyCalibrateSensors) {
            const newState = await state.combatTaskContext.applyCalibrateSensors(shipActor, shipToken);
            const statusEl = btn.querySelector(".sta2e-minor-status");
            if (statusEl) {
              statusEl.textContent = newState ? "● ON" : "○ OFF";
              statusEl.style.color = newState ? LC.green : LC.textDim;
            }
            // Keep in-memory cache in sync so task button handler reads correct value
            if (state.combatTaskContext.sensorMinorStates) {
              state.combatTaskContext.sensorMinorStates.calibrateSensors = newState;
            }
            // Dynamically show or hide the benefit sub-button row
            const existingRow = el.querySelector("#sta2e-cs-benefit-row");
            if (newState && !existingRow) {
              const csRow = document.createElement("div");
              csRow.id = "sta2e-cs-benefit-row";
              csRow.style.cssText = `display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-top:-1px;margin-bottom:3px;`;
              for (const [subKey, subLabel] of [["cs-reroll", "↺ Reroll d20"], ["cs-ignore-trait", "⊘ Ignore Trait"]]) {
                const subBtn = document.createElement("button");
                subBtn.type = "button";
                subBtn.style.cssText = `padding:3px 5px;background:rgba(255,153,0,0.04);
                  border:1px solid ${LC.borderDim};border-radius:2px;
                  color:${LC.secondary};font-size:8px;font-weight:700;
                  font-family:${LC.font};letter-spacing:0.05em;
                  text-transform:uppercase;cursor:pointer;`;
                subBtn.textContent = subLabel;
                subBtn.addEventListener("click", async () => {
                  if (!state.combatTaskContext.consumeCalibrateSensors) return;
                  const _sid = state.combatTaskContext.combatShip?.actorId;
                  const _actor = game.actors?.get(_sid);
                  const _token = canvas.tokens?.placeables.find(t => t.actor?.id === _sid) ?? null;
                  const _ben = subKey === "cs-reroll" ? "reroll" : "ignore-trait";
                  await state.combatTaskContext.consumeCalibrateSensors(_actor, _token, _ben);
                  if (_ben === "reroll") {
                    state.hasCalibratesensors = true;
                    state.csRerollUsed = false;
                  } else {
                    if (state.combatTaskContext.sensorMinorStates) {
                      state.combatTaskContext.sensorMinorStates.calibrateSensors = false;
                    }
                    const _csBtn = el.querySelector(`[data-minor-key="calibrate-sensors"]`);
                    const _csSt = _csBtn?.querySelector(".sta2e-minor-status");
                    if (_csSt) { _csSt.textContent = "○ OFF"; _csSt.style.color = LC.textDim; }
                    csRow.remove();
                  }
                  csRow.querySelectorAll("button")
                    .forEach(b => { b.disabled = true; b.style.opacity = "0.35"; b.style.cursor = "default"; });
                });
                csRow.appendChild(subBtn);
              }
              btn.insertAdjacentElement("afterend", csRow);
            } else if (!newState && existingRow) {
              existingRow.remove();
            }

          } else if (minorKey === "launch-probe" && state.combatTaskContext.applyLaunchProbe) {
            await state.combatTaskContext.applyLaunchProbe(shipActor, shipToken);

          } else if (minorKey === "cloak-deactivate" && state.combatTaskContext.applyCloakDeactivate) {
            // Minor action — instant deactivation, no roll needed
            await state.combatTaskContext.applyCloakDeactivate(shipActor, shipToken);
            // Update the button in-place to show the inactive activation task button
            state.combatTaskContext.cloakingDeviceActive = false;
            const statusEl = btn.querySelector(".sta2e-cloak-status");
            if (statusEl) { statusEl.textContent = "INACTIVE"; statusEl.style.color = LC.textDim; }
            btn.dataset.minorKey = "";       // prevent re-firing
            btn.style.borderColor = LC.borderDim;
            btn.style.background = "transparent";
            btn.style.color = LC.text;
            btn.querySelector("span:first-child").textContent = "Cloaking Device";

          } else if ((minorKey === "cs-reroll" || minorKey === "cs-ignore-trait")
            && state.combatTaskContext.consumeCalibrateSensors) {
            const benefit = minorKey === "cs-reroll" ? "reroll" : "ignore-trait";
            await state.combatTaskContext.consumeCalibrateSensors(shipActor, shipToken, benefit);
            if (benefit === "reroll") {
              // CS flag stays ON — roller reads it when a task button is clicked.
              // Pre-arm the reroll in case a task was already selected.
              state.hasCalibratesensors = true;
              state.csRerollUsed = false;
            } else {
              // Ignore-trait: flag was cleared — update cache and CS button indicator.
              if (state.combatTaskContext.sensorMinorStates) {
                state.combatTaskContext.sensorMinorStates.calibrateSensors = false;
              }
              const csBtn = el.querySelector(`[data-minor-key="calibrate-sensors"]`);
              const csStatusEl = csBtn?.querySelector(".sta2e-minor-status");
              if (csStatusEl) {
                csStatusEl.textContent = "○ OFF";
                csStatusEl.style.color = LC.textDim;
              }
              el.querySelector("#sta2e-cs-benefit-row")?.remove();
            }
            // Disable both sub-buttons — benefit choice has been declared
            el.querySelectorAll(`[data-minor-key="cs-reroll"],[data-minor-key="cs-ignore-trait"]`)
              .forEach(b => { b.disabled = true; b.style.opacity = "0.35"; b.style.cursor = "default"; });

          } else if (minorKey === "ts-pick-system") {
            // Toggle the system picker grid visibility
            const _sysPicker = el.querySelector("#sta2e-ts-sys-picker");
            if (_sysPicker) _sysPicker.style.display = _sysPicker.style.display === "none" ? "grid" : "none";

          } else if ((minorKey === "ts-reroll" || minorKey.startsWith("ts-system-"))
            && state.combatTaskContext.consumeTargetingSolution) {
            const _sysk = minorKey.startsWith("ts-system-")
              ? (minorKey === "ts-system-random" ? null : minorKey.slice("ts-system-".length))
              : null;
            const _ben = minorKey === "ts-reroll" ? "reroll" : "system";
            await state.combatTaskContext.consumeTargetingSolution(shipActor, shipToken, _ben, _sysk);
            state.hasTargetingSolution = true;
            state.tsChoice = _ben;
            state.tsSystem = _sysk;
            // Sync form elements so _readSetupInputs picks up the right values
            const _tsCb = el.querySelector("#targeting-solution");
            const _tsBenefitSect = el.querySelector("#ts-benefit-section");
            const _rerollRb = el.querySelector("#ts-benefit-reroll");
            const _sysRb = el.querySelector("#ts-benefit-system");
            const _formSysPicker = el.querySelector("#ts-system-picker");
            if (_tsCb) _tsCb.checked = true;
            if (_tsBenefitSect) _tsBenefitSect.style.display = "flex";
            if (_rerollRb) _rerollRb.checked = _ben !== "system";
            if (_sysRb) _sysRb.checked = _ben === "system";
            if (_formSysPicker) _formSysPicker.style.display = _ben === "system" ? "grid" : "none";
            // Disable benefit choice buttons — declared for this attack
            el.querySelectorAll(`[data-minor-key="ts-reroll"],[data-minor-key="ts-pick-system"]`)
              .forEach(b => { b.disabled = true; b.style.opacity = "0.35"; b.style.cursor = "default"; });
            el.querySelectorAll("#sta2e-ts-sys-picker button")
              .forEach(b => { b.disabled = true; b.style.opacity = "0.35"; b.style.cursor = "default"; });
          }
        });
      });

      // Weapon fire buttons — update roller fields in-place (do not close/reopen)
      el.querySelectorAll(".sta2e-weapon-fire-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const weaponId = btn.dataset.weaponId;
          const shipActorId = state.combatTaskContext.combatShip.actorId;
          const shipActor = game.actors.get(shipActorId);
          const weapon = shipActor?.items.get(weaponId);
          if (!weapon) {
            ui.notifications.warn("STA2e Toolkit: Weapon not found.");
            return;
          }

          const shipTokenEl = canvas.tokens?.placeables.find(t => t.actor?.id === shipActorId) ?? null;
          const targetResolution = await game.sta2eToolkit?.CombatHUD?.resolveStarshipActionTarget(
            shipTokenEl,
            { weapon, actionLabel: btn.dataset.isOverride === "1" ? "Override Fire Weapons" : "Fire Weapons" },
          );
          if (targetResolution?.cancelled) return;

          // Highlight this weapon button; clear other task/weapon selections
          el.querySelectorAll(".sta2e-task-btn, .sta2e-weapon-fire-btn").forEach(b => {
            b.style.background = "transparent";
            b.style.borderColor = LC.borderDim;
          });
          btn.style.background = "rgba(255,153,0,0.12)";
          btn.style.borderColor = LC.primary;

          // Build and store weapon context (includes weaponId + shipActorId for resolve path)
          const buildCtx = state.combatTaskContext.buildWeaponContext;
          if (buildCtx) {
            state.weaponContext = {
              ...buildCtx(weapon),
              weaponId: weapon.id,
              shipActorId: shipActorId,
              primaryTargetTokenId: targetResolution?.explicit ? targetResolution.token?.id ?? null : null,
            };
          }

          // Set tactical flags from the ship (not the character token)
          state.hasRapidFireTorpedo = state.combatTaskContext.shipHasRapidFireTorpedo ?? false;
          state.hasCalibrateWeapons = state.combatTaskContext.tacticalMinorStates?.calibrateWeapons ?? false;
          state._tokenDoc = shipTokenEl?.document ?? shipTokenEl ?? null;
          state.selectedTaskKey = "attack";
          state.selectedTaskStationId = "tactical";
          state.hasCalibratesensors = false;
          state.csRerollUsed = false;

          // A Direct/Assist declared for Tactical applies to a weapon attack too
          if (state.sheetMode && !state.groundMode) {
            loadStationAssistsForSheetRoll(state, "tactical");
            _syncPendingAssistBanner(el, state);
          }
          if (targetResolution?.token?.actor?.id) state.selectedTargetId = targetResolution.token.actor.id;

          // Re-detect talent rerolls for security discipline (Cautious/Bold security, Precision Targeting)
          const _weaponOfficerActor = state.officer?.id ? game.actors.get(state.officer.id) : null;
          if (_weaponOfficerActor) {
            const tr = detectTalentReroll(_weaponOfficerActor, "security");
            if (!tr.hasReroll) {
              const pt = _weaponOfficerActor.items
                .find(i => i.name.toLowerCase().includes("precision targeting"));
              if (pt) { tr.hasReroll = true; tr.source = pt.name; }
            }
            state.hasTalentReroll = tr.hasReroll;
            state.talentRerollSource = tr.source;
            state.talentRerollUsed = false;
          }

          // Update attr/disc hidden inputs, display divs, and target/focus totals
          const attr = "control";
          const disc = "security";
          const attrHidden = el.querySelector("#officer-attr");
          const discHidden = el.querySelector("#officer-disc");
          const attrDisp = el.querySelector("#officer-attr-display");
          const discDisp = el.querySelector("#officer-disc-display");
          const targetDisp = el.querySelector("#crew-target-display");
          const focusDisp = el.querySelector("#crew-focus-display");

          if (attrHidden) attrHidden.value = attr;
          if (discHidden) discHidden.value = disc;
          if (attrDisp && state.officer) {
            const av = state.officer.attributes[attr] ?? 0;
            attrDisp.textContent = `${ATTR_LABELS[attr] ?? attr} (${av})`;
          }
          if (discDisp && state.officer) {
            const dv = state.officer.disciplines[disc] ?? 0;
            discDisp.textContent = `${DISC_LABELS[disc] ?? disc} (${dv})`;
          }
          if (targetDisp && state.officer) {
            const av = state.officer.attributes[attr] ?? 0;
            const dv = state.officer.disciplines[disc] ?? 0;
            targetDisp.textContent = av + dv;
            if (focusDisp) focusDisp.textContent = `1\u2013${dv}`;
          }
          // Non-sheetMode selects
          const attrSel = el.querySelector("select#officer-attr");
          const discSel = el.querySelector("select#officer-disc");
          if (attrSel) { attrSel.value = attr; attrSel.dispatchEvent(new Event("change")); }
          if (discSel) { discSel.value = disc; discSel.dispatchEvent(new Event("change")); }

          // Difficulty: energy weapons = 2, torpedoes = 3; +1 for override (non-tactical station)
          // When an opposed task is active the difficulty is locked — never override it.
          const _isTorpedo = state.weaponContext?.isTorpedo ?? (btn.dataset.isTorpedo === "1");
          const _isOverride = btn.dataset.isOverride === "1";
          const diffInput = el.querySelector("#difficulty");
          if (diffInput) {
            if (state.opposedDefenseType && state.opposedDifficulty !== null) {
              diffInput.value = state.opposedDifficulty;
            } else {
              state._combatTaskDifficultyBase = (_isTorpedo ? 3 : 2) + (_isOverride ? 1 : 0) + (state.weaponContext?.cumbersome ? 1 : 0);
              _syncCombatDifficultyInput();
            }
          }

          // Select the combat ship and set ship system = weapons, dept = security.
          state.noShipAssist = false;
          _setCombatShipAssist({
            enabled: true,
            shipActorId,
            shipSystemKey: "weapons",
            shipDeptKey: "security",
          });

          // Always show the target dropdown for weapon attacks
          const targetBox = el.querySelector("#sta2e-ctp-target");
          if (targetBox) targetBox.style.display = "block";

          // Apply any already-selected target to canvas
          const targetDropdownEl = el.querySelector("#sta2e-ctp-target-select");
          const dropdownTargetId = state.selectedTargetId ?? null;
          let targetTokenId = null;
          if (dropdownTargetId && targetDropdownEl) {
            const opt = Array.from(targetDropdownEl.options)
              .find(o => o.value === dropdownTargetId);
            targetTokenId = opt?.dataset?.tokenId || null;
          }
          if (!targetTokenId) {
            targetTokenId = Array.from(game.user.targets ?? [])[0]?.id ?? null;
          }
          if (targetTokenId && !state.weaponContext?.primaryTargetTokenId) {
            canvas.tokens?.get(targetTokenId)?.setTarget(true, { user: game.user, releaseOthers: true });
          }

          // ── Salvo mode toggle (Area / Spread) for beam arrays and torpedo salvos ──
          const _needsSalvoMode = state.weaponContext?.isArray || state.weaponContext?.isSalvo;
          let salvoRow = el.querySelector("#sta2e-salvo-mode-row");
          if (_needsSalvoMode) {
            // Default to "area" if not yet set
            if (!state.weaponContext.salvoMode) state.weaponContext.salvoMode = "area";

            // Create the row if not present yet; otherwise reuse it
            if (!salvoRow) {
              salvoRow = document.createElement("div");
              salvoRow.id = "sta2e-salvo-mode-row";
              salvoRow.style.cssText =
                "display:flex;gap:4px;padding:4px 0 0;margin:0;";

              // Insert after the target box (or just append to a sensible container)
              const targetBox2 = el.querySelector("#sta2e-ctp-target");
              if (targetBox2?.parentNode) {
                targetBox2.parentNode.insertBefore(salvoRow, targetBox2.nextSibling);
              } else {
                el.appendChild(salvoRow);
              }
            }

            // Render (or re-render) the two toggle buttons
            const font = typeof LC !== "undefined" ? LC.font : "var(--font-primary)";
            const primary = typeof LC !== "undefined" ? LC.primary : "#ff9900";
            const secondary = typeof LC !== "undefined" ? LC.secondary : "#cc88ff";
            const textDim = typeof LC !== "undefined" ? LC.textDim : "#888";
            const borderDim = typeof LC !== "undefined" ? LC.borderDim : "#333";

            const renderSalvoButtons = () => {
              salvoRow.innerHTML = "";
              const modeLabel = state.weaponContext.isArray ? "Arrays" : "Torpedo Salvo";
              [
                { mode: "area", label: "AREA", color: primary, bg: "rgba(255,153,0,0.18)" },
                { mode: "spread", label: "SPREAD", color: secondary, bg: "rgba(180,100,255,0.2)" },
              ].forEach(({ mode, label, color, bg }) => {
                const active = state.weaponContext.salvoMode === mode;
                const b = document.createElement("button");
                b.type = "button";
                b.style.cssText = [
                  "flex:1;padding:3px 4px;border-radius:2px;font-size:9px;font-weight:700;",
                  `font-family:${font};letter-spacing:0.08em;text-transform:uppercase;cursor:pointer;`,
                  `border:1px solid ${active ? color : borderDim};`,
                  `background:${active ? bg : "rgba(0,0,0,0.2)"};`,
                  `color:${active ? color : textDim};`,
                ].join("");
                b.textContent = (active ? "◈ " : "◇ ") + label;
                b.title = mode === "area"
                  ? `${modeLabel} — Area: primary target hit; same damage can be applied to additional nearby ships after the roll (1 momentum / 1 threat each)`
                  : `${modeLabel} — Spread: reduces Devastating Attack cost from 2 → 1 momentum`;
                b.addEventListener("click", () => {
                  state.weaponContext.salvoMode = mode;
                  renderSalvoButtons();
                });
                salvoRow.appendChild(b);
              });
            };
            renderSalvoButtons();
          } else {
            // Not a salvo/array weapon — hide the row if it exists
            if (salvoRow) salvoRow.style.display = "none";
          }

          // ── Opposed-task detection + "Request Defense Roll" button ──────
          // Synchronously check whether the selected/targeted ship has an
          // active defense (Evasive Action, Defensive Fire, or Cover).
          // If so, inject a dedicated "Request Defense Roll" button into the
          // side panel and disable the dialog's Roll button.  The request
          // button is a plain DOM button — fully under our control — so there
          // is no race with DialogV2's button handling.
          (() => {
            // Resolve target canvas token — prefer dropdown selection,
            // fall back to Foundry's current user targets.
            let defTargetToken = null;
            const _tgtActorId = state.selectedTargetId ?? null;
            if (_tgtActorId) {
              defTargetToken = canvas.tokens?.placeables
                .find(t => t.actor?.id === _tgtActorId) ?? null;
            }
            if (!defTargetToken) {
              defTargetToken = Array.from(game.user.targets ?? [])[0] ?? null;
            }

            // Read defence flags directly — synchronous, no async needed.
            let defMode = null;
            state._pointDefenseActive = false;
            if (defTargetToken) {
              defMode = defTargetToken.document?.getFlag(MODULE, "defenseMode") ?? null;
              if (!defMode && defTargetToken.document?.getFlag(MODULE, "coverActive")) {
                defMode = "cover";
              }
              const pointDefenseOperational = !!(
                state.weaponContext?.isTorpedo
                && hasPointDefenseSystem(defTargetToken.actor)
                && Math.max(0, Number(defTargetToken.actor?.system?.systems?.weapons?.breaches ?? 0) || 0) === 0
                && !defTargetToken.document?.getFlag(MODULE, "_warpActive")
              );
              state._pointDefenseActive = pointDefenseOperational;
              if (!defMode && pointDefenseOperational) defMode = "point-defense";
            }
            if (state.groundMode && !state.weaponContext) {
              defMode = null;
            }

            // Store on state so other handlers can check it cheaply.
            state._opposedTaskPending = defMode ?? null;

            const defLabel = defMode === "evasive-action" ? "Evasive Action"
              : defMode === "defensive-fire" ? "Defensive Fire"
              : defMode === "point-defense" ? "Point Defense"
              : defMode === "cover" ? "Cover"
              : null;
            // Locate the side panel and the dialog Roll button
            const panelEl = el.querySelector("#sta2e-combat-task-panel");
            const rollBtn = el.closest(".app, [data-appid]")
              ?.querySelector?.('[data-action="roll"]')
              ?? el.querySelector('[data-action="roll"]');

            // Remove any previously-injected request button
            el.querySelector("#sta2e-request-defense-btn")?.remove();

            if (defLabel && panelEl) {
              // Disable the Roll button — attacker must not roll yet
              if (rollBtn) {
                rollBtn.disabled = true;
                rollBtn.style.opacity = "0.4";
                rollBtn.style.cursor  = "not-allowed";
              }

              // Build and inject the "Request Defense Roll" button into the panel
              const reqBtn = document.createElement("button");
              reqBtn.id   = "sta2e-request-defense-btn";
              reqBtn.type = "button";
              reqBtn.style.cssText = [
                "width:100%;margin-top:6px;padding:6px 8px;",
                `background:rgba(255,153,0,0.12);`,
                `border:1px solid ${LC.primary};border-radius:2px;`,
                `color:${LC.primary};font-family:${LC.font};`,
                "font-size:10px;font-weight:700;letter-spacing:0.06em;",
                "text-transform:uppercase;cursor:pointer;",
              ].join("");
              reqBtn.innerHTML =
                `Request Defense Roll — ${defLabel}`;

              // Click: sync DOM → state so ship/system/dept selections are
              // captured, then post the defense chat card + store pending task.
              reqBtn.addEventListener("click", async () => {
                reqBtn.disabled      = true;
                reqBtn.textContent   = "⏳ Waiting for defender…";
                reqBtn.style.opacity = "0.6";
                // Pull current form values into state before snapshotting —
                // this captures the ship assist checkbox, system, and dept
                // dropdowns the player has selected.
                _readSetupInputs(state, el, _shipDataRef.systems, _shipDataRef.depts);
                await checkOpposedTaskForTokens_postCard(defMode, state, token, actor);
                // Close the dialog — roller reopens when the defender confirms
                try { dialog?.close({ force: true }); } catch { }
              });

              panelEl.appendChild(reqBtn);

            } else {
              // No active defense — re-enable the Roll button
              if (rollBtn) {
                rollBtn.disabled = false;
                rollBtn.style.opacity = "";
                rollBtn.style.cursor  = "";
              }
            }
          })();
        });
      });
    }
  }, 50);
}

// ── Targeting Solution die reroll wiring ──────────────────────────────────────
// Only active when hasTargetingSolution is true and the one free reroll hasn't
// been used yet. Per STA 2e rules, Targeting Solution grants ONE free reroll
// of any single die — this is the only legitimate per-die reroll in the system.

async function _spendImmediateRerollCost(state, label = "reroll") {
  const actor = state.actorId ? game.actors.get(state.actorId) : null;
  const resourceProfile = _rollResourceProfile(state, actor);
  const pool = resourceProfile.usesPlayerPayment ? resourceProfile.momentumPool : "threat";
  const poolLabel = pool === "threat" ? "Threat" : pool === "alliedNpcMomentum" ? "Allied Momentum" : "Momentum";
  const current = readPool(pool);
  if (current < 1) {
    ui.notifications.warn(`STA2e Toolkit: Not enough ${poolLabel} for ${label}.`);
    return false;
  }
  return adjustPool(pool, -1, {
    source: "diceRoller",
    actor,
    token: canvas.tokens?.placeables.find(t => t.actor?.id === state.actorId) ?? null,
  });
}

async function _sufferRollerStress(state) {
  const stressActorId = state.officer?.id ?? state.actorId ?? null;
  const actor = stressActorId ? game.actors.get(stressActorId) : null;
  if (!actor?.system?.stress) {
    ui.notifications.warn(`${actor?.name ?? "Actor"} has no Stress track.`);
    return false;
  }
  const stressMode = game.settings.get("sta2e-toolkit", "stressMode") ?? "countdown";
  const current = Number(actor.system.stress.value ?? 0);
  const max = Number(actor.system.stress.max ?? 0);
  if (stressMode === "countup") {
    if (max > 0 && current >= max) {
      ui.notifications.warn(`${actor.name} cannot suffer more Stress.`);
      return false;
    }
    await actor.update({ "system.stress.value": max > 0 ? Math.min(max, current + 1) : current + 1 });
    return true;
  }
  if (current <= 0) {
    ui.notifications.warn(`${actor.name} has no Stress available.`);
    return false;
  }
  await actor.update({ "system.stress.value": Math.max(0, current - 1) });
  return true;
}

function _wireDiePips(state, dialog, openDialog) {
  setTimeout(() => {
    const el = dialog.element ?? document.querySelector(".app.dialog-v2");
    if (!el) return;

    // ── Arm button toggle — each button sets/clears state.activeRerollAbility ──
    el.querySelectorAll(".reroll-arm-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const ability = btn.dataset.ability;
        // Toggle: clicking the active button again disarms it
        state.activeRerollAbility = state.activeRerollAbility === ability ? null : ability;
        openDialog();
      });
    });

    // ── Navigator — spend 1 Momentum to ignore a complication (Repeatable) ────
    // Not an arm-then-click-a-die ability: the complication is a total, not a
    // particular die, so this pays immediately and bumps the ignored counter that
    // rollComplicationTotal subtracts. _spendImmediateRerollCost resolves the
    // right pool (Momentum / Threat / Allied) and returns false on an empty one,
    // so a failed payment leaves the complication standing.
    el.querySelectorAll(".navigator-ignore-compl-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (rollComplicationTotal(state) <= 0) return;
        const paid = await _spendImmediateRerollCost(state, "the Navigator complication buy-off");
        if (!paid) return;
        state.navigatorComplicationsIgnored = (state.navigatorComplicationsIgnored ?? 0) + 1;
        openDialog();
      });
    });

    el.querySelectorAll(".sta2e-die-pip").forEach(pip => {
      pip.addEventListener("click", async () => {
        const poolKey = pip.dataset.pool;
        const idx = parseInt(pip.dataset.index);

        // Crew die — TS / CS (direct click), or armed talent/ability button
        if (poolKey === "crew") {
          // Panel-based ability (detReroll) blocks pip clicks while armed
          if (state.activeRerollAbility === "detReroll") return;

          const tsReady = state.hasTargetingSolution && state.tsChoice !== "system" && !state.tsRerollUsed;
          const csReady = state.hasCalibratesensors && !state.csRerollUsed;
          const aimReady = (state.aimRerolls ?? 0) > (state.aimRerollsUsed ?? 0);
          const armed = state.activeRerollAbility; // "talent"|"advisor"|"system"|"shipTalent" or null
          if (!tsReady && !csReady && !aimReady && !armed) return;

          if (armed === "chiefEngineer") {
            const paid = await _spendImmediateRerollCost(state, "Chief Engineer reroll");
            if (!paid) return;
          } else if (armed === "adaptAndExcel") {
            const stressed = await _sufferRollerStress(state);
            if (!stressed) return;
          }

          const [newDie] = rollPool(1, state.crewTarget, state.compThresh ?? 20, state.crewCritThresh);
          state.crewDice[idx] = newDie;

          if (tsReady) {
            state.tsRerollUsed = true;
          } else if (csReady) {
            state.csRerollUsed = true;
          } else if (aimReady) {
            state.aimRerollsUsed = (state.aimRerollsUsed ?? 0) + 1;
          } else {
            // Consume the armed talent reroll
            const usedKey = {
              talent: "talentRerollUsed",
              advisor: "advisorRerollUsed",
              testingTheory: "testingTheoryRerollUsed",
              system: "systemRerollUsed",
              shipTalent: "shipTalentRerollUsed",
              chiefEngineer: "chiefEngineerRerollUsed",
              adaptAndExcel: "adaptAndExcelRerollUsed",
              genericReroll: "genericRerollUsed"
            }[armed];
            if (usedKey) state[usedKey] = true;
            state.activeRerollAbility = null;
          }

          await dsnShowPool([newDie]);
          openDialog();
          return;
        }

        // Ship die — Rapid-Fire Torpedo Launcher reroll (one use)
        if (poolKey === "ship") {
          if (!state.hasRapidFireTorpedo || state.rfRerollUsed) return;
          const [newDie] = rollPool(1, state.shipTarget, state.compThresh ?? 20, state.shipCritThresh);
          state.shipDice[idx] = newDie;
          state.rfRerollUsed = true;
          await dsnShowPool([newDie]);
          openDialog();
          return;
        }
      });
    });

    // ── Chief of Staff — named assist die pip rerolls ─────────────────────────
    // Active when hasChiefOfStaff is true (Medicine station) and at least one assist
    // die has not yet been rerolled. Each named assist die pip is independently clickable.
    el.querySelectorAll(".sta2e-die-pip[data-pool='named-assist']").forEach(pip => {
      pip.addEventListener("click", async () => {
        const idx = parseInt(pip.dataset.index);
        if (!state.hasChiefOfStaff || state.assistRerollsUsed[idx]) return;

        const ao = state.assistOfficers?.[idx];
        const aoAttr = ao?.stats ? (ao.stats.attributes[ao.attrKey] ?? 9) : 9;
        const aoDisc = ao?.stats ? (ao.stats.disciplines[ao.discKey] ?? 2) : 2;
        const aoTgt = ao?.stats ? aoAttr + aoDisc : state.crewTarget;
        let aoCrit = 1;
        if (ao?.hasDedicatedFocus) aoCrit = Math.min(20, Math.max(1, aoDisc * 2));
        else if (ao?.hasFocus) aoCrit = Math.max(1, aoDisc);

        const previous = state.namedAssistDice[idx] ?? {};
        const [newDie] = rollPool(1, aoTgt, state.compThresh ?? 20, aoCrit);
        state.namedAssistDice[idx] = {
          ...newDie,
          officerName: previous.officerName ?? ao?.name ?? null,
          assistActorId: previous.assistActorId ?? ao?.actorId ?? null,
          attrKey: previous.attrKey ?? ao?.attrKey ?? null,
          discKey: previous.discKey ?? ao?.discKey ?? null,
        };
        state.assistRerollsUsed[idx] = true;

        await dsnShowPool([newDie]);
        openDialog();
      });
    });

    // ── Technical Expertise — one die from either crew or ship pool ───────────
    // Post-roll radio-button panel. GM selects one die then clicks "Reroll Selected Die".
    if (state.hasTechExpertise && !state.techExpertiseUsed) {
      const teBtn = el.querySelector("#te-reroll-btn");
      const teRbs = el.querySelectorAll(".te-die-rb");
      if (teBtn && teRbs.length) {
        teRbs.forEach(rb => rb.addEventListener("change", () => {
          teBtn.disabled = false;
          teBtn.style.opacity = "1";
          teBtn.style.cursor = "pointer";
        }));
        teBtn.addEventListener("click", async () => {
          const selected = el.querySelector(".te-die-rb:checked");
          if (!selected) return;
          const [pool, idxStr] = selected.value.split(":");
          const idx = parseInt(idxStr);

          if (pool === "crew") {
            const [nd] = rollPool(1, state.crewTarget, state.compThresh ?? 20, state.crewCritThresh);
            state.crewDice[idx] = nd;
            await dsnShowPool([nd]);
          } else {
            const [nd] = rollPool(1, state.shipTarget, state.compThresh ?? 20, state.shipCritThresh);
            state.shipDice[idx] = nd;
            await dsnShowPool([nd]);
          }
          state.techExpertiseUsed = true;
          openDialog();
        });
      }
    }

    // ── Determination Reroll panel ────────────────────────────────────────────
    // Shows when detReroll is armed — GM selects dice via checkboxes, then confirms.
    if (state.activeRerollAbility === "detReroll" && !state.detRerollUsed) {
      const detBtn = el.querySelector("#det-reroll-btn");
      const detCheckboxes = el.querySelectorAll(".det-die-cb");

      if (detBtn && detCheckboxes.length) {
        const updateBtn = () => {
          const n = Array.from(detCheckboxes).filter(c => c.checked).length;
          detBtn.textContent = `Reroll Selected (${n})`;
          detBtn.disabled = n === 0;
          detBtn.style.opacity = n > 0 ? "1" : "0.4";
          detBtn.style.cursor = n > 0 ? "pointer" : "default";
        };
        detCheckboxes.forEach(cb => cb.addEventListener("change", updateBtn));

        detBtn.addEventListener("click", async () => {
          const selected = Array.from(detCheckboxes)
            .filter(c => c.checked)
            .map(c => parseInt(c.value));
          if (!selected.length) return;

          const newDice = selected.map(() =>
            rollPool(1, state.crewTarget, state.compThresh ?? 20, state.crewCritThresh)[0]
          );
          selected.forEach((dieIdx, i) => { state.crewDice[dieIdx] = newDice[i]; });
          state.detRerollUsed = true;
          state.activeRerollAbility = null;

          await dsnShowPool(newDice);
          openDialog();
        });
      }
    }
  }, 80);
}

// ─────────────────────────────────────────────────────────────────────────────
// Player Roller — thin wrapper around openNpcRoller for player-ship task rolls
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Open the dice roller for a player-ship task roll.
 * Identical to openNpcRoller but suppresses NPC-crew concepts:
 *   • No generic crew-assist checkbox (PC assists come through Named Assist Officers)
 *   • crewQuality forced to null (officer is always set — the PC at the station)
 * All other features — talent detection, Available Rerolls panel, ship assist die,
 * Attack Pattern, TE panel, etc. — work exactly the same as for NPC ships.
 * @param {Actor}  actor   The ship actor (systems, breach data, etc.).
 * @param {Token}  token   Canvas token.
 * @param {object} options Same options as openNpcRoller; officer = PC at the station.
 */
export async function openPlayerRoller(actor, token, options = {}) {
  // Ground NPCs route through openPlayerRoller but must not use playerMode
  // (playerMode gives momentum access; ground NPCs spend Threat, not Momentum).
  const isGroundNpc = options.groundIsNpc ?? false;
  return openNpcRoller(actor, token, {
    ...options,
    playerMode: !isGroundNpc,
    crewQuality: null,   // no NPC crew quality on a player ship
  });
}
