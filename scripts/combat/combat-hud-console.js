/**
 * sta2e-toolkit | combat-hud-console.js
 *
 * The console Combat HUD (docs/combat-hud-mockups.html, Concept A): the TNG
 * Bracket Console frame round a fixed-height screen, with mode tabs
 * (Stations / Systems / Status for a ship, Actions / Status for a character)
 * and a breadcrumb that drills from a station to its tasks to a task's options.
 *
 * It is a VIEW over CombatHUD and owns no rules. Every key calls the same
 * method the classic HUD's button calls:
 *  - a station task → `hud._handleQuickAction(action, station)`, carrying
 *    `actingActorId` so Command's two seats charge the right officer;
 *  - Fire › weapon › Roll Attack → `hud.triggerRingWeapon`, which clicks the
 *    classic weapon button (so every gate, prompt and roller stays one copy);
 *  - GM Hit / Miss → `hud.triggerHudHitMiss`, the Token HUD's no-roll path.
 * The Systems tab is drawn here (`systemsView`); its keys call the same
 * CombatHUD methods as the classic Shields / Systems / Breach panels, the
 * longer ones through the shared `_hud*` methods those panels now use too.
 * The Status tab is drawn here too (`statusView`), the same way, over the
 * classic Status panel's `_hud*` handlers.
 *
 * Worn under the Bracket Console themes (lcars-tng, lcars-fc) unless the client
 * setting `combatHudStyle` is "classic". Shape lives in
 * styles/combat-hud-console.css; colours arrive inline as `--k` per key.
 */

import {
  BRIDGE_STATIONS, GROUND_ACTIONS, STATION_SVG,
  hasCloakingDevice, hasFastTargetingSystems,
} from "./combat-definitions.js";
import { getCrewManifest, getStationOfficers } from "../crew-manifest.js";
import { getTurnActions, resolveTurnCombatant, initiativeEnabled } from "./initiative-order.js";
import { getCampaignLcThemeKey, isBracketTheme } from "../lcars-theme.js";
import { bracketTop, bracketBottom } from "../task-card-tng.js";
import { COMBAT_CONDITIONS, hasCondition, getDefenseMode, getConditions } from "../token-conditions.js";
import { isGearDamaged, gearDamageWords, grenadeCount } from "../gear-damage.js";
import { readPool } from "../pool-service.js";
import { hudIcon } from "./combat-hud-icons.js";

const MODULE = "sta2e-toolkit";

// ── Theme ────────────────────────────────────────────────────────────────────

/** Station key colours and the frame's own, per Bracket Console theme. */
const PALETTE = {
  "lcars-tng": {
    frame: "#f6a726", tan: "#ffcc99", peach: "#ff9966", sky: "#99ccff", lilac: "#cc99cc",
    rose: "#cc6666", green: "#48c76b", gold: "#ffcc66", red: "#d92222", yellow: "#ffef3a",
    stations: {
      command: "#cc6666", helm: "#f6a726", navigator: "#ffcc66", comms: "#ffcc99",
      operations: "#ff9966", tactical: "#cc99cc", sensors: "#9999ff", medical: "#99ccff",
    },
  },
  "lcars-fc": {
    frame: "#6a86cc", tan: "#c9a27a", peach: "#d8b48a", sky: "#b5c3e8", lilac: "#9fb2e0",
    rose: "#cf5a4e", green: "#5fbf8f", gold: "#d8b48a", red: "#d9443a", yellow: "#ffd24a",
    stations: {
      command: "#cf5a4e", helm: "#ff9c33", navigator: "#d8b48a", comms: "#c9a27a",
      operations: "#7b93d1", tactical: "#9fb2e0", sensors: "#b5c3e8", medical: "#8fb8c9",
    },
  },
};
const palette = () => PALETTE[getCampaignLcThemeKey()] ?? PALETTE["lcars-tng"];

/** True when the HUD should draw as the console. */
export function consoleHudApplies() {
  try {
    if (game.settings.get(MODULE, "combatHudStyle") === "classic") return false;
  } catch { /* setting not registered yet */ }
  return isBracketTheme(getCampaignLcThemeKey());
}

// ── Task icons ───────────────────────────────────────────────────────────────

const TASK_ICON = {
  "assist": "assist", "assist-command": "assist", "direct": "direct", "rally": "rally",
  "create-trait": "trait", "task-roll": "roll",
  "impulse": "impulse", "thrusters": "thrusters", "prepare-warp": "prepwarp", "warp": "warp",
  "attack-pattern": "pattern", "evasive-action": "evasive", "maneuver": "maneuver", "ram": "ram",
  "damage-control": "damage", "transport": "transport", "regain-power": "regain",
  "regen-shields": "regen", "reroute-power": "reroute",
  "calibrate-weapons": "calweap", "prepare": "prepare", "targeting-solution": "targeting",
  "defensive-fire": "deffire", "fire": "fire", "modulate-shields": "modulate",
  "tractor-beam": "tractor", "cloak": "cloak",
  "calibrate-sensors": "calsens", "launch-probe": "probe", "reveal": "reveal",
  "scan-for-weakness": "weakness", "sensor-sweep": "sweep",
  "override": "override", "pass": "pass", "ready": "ready",
  "ground-aim": "aim", "ground-prepare": "prepare", "ground-prone": "prone",
  "ground-interact": "interact", "ground-attack": "attack", "ground-assist": "assist",
  "ground-first-aid": "firstaid", "ground-create-advantage": "advantage",
  "ground-direct": "direct", "ground-guard": "guard", "ground-sprint": "sprint",
  "ground-task": "roll",
};

/** Tasks that need Reserve Power on a ship that keeps it. */
const NEEDS_RESERVE = new Set(["warp", "regen-shields", "reroute-power"]);

// ── Small helpers ────────────────────────────────────────────────────────────

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

/** Hover readout attributes: a title and a line of text. */
const hov = (title, text) => `data-rt="${esc(title)}" data-rs="${esc(text)}"`;

/**
 * A station glyph, worn as a mask so it takes the key's colour. The URL goes on
 * the element itself: a url() carried in a custom property resolves against the
 * stylesheet that uses it, which is styles/, not the page.
 */
const glyph = stationId => STATION_SVG[stationId]
  ? `<span class="chx-glyph" style="-webkit-mask-image:url('${STATION_SVG[stationId]}');mask-image:url('${STATION_SVG[stationId]}')"></span>` : "";

/** An item's own art on a dark tile, as the classic HUD's weapon row shows it. */
const itemArt = (src, dim = false) =>
  `<span class="chx-art${dim ? " chx-art--off" : ""}" style="background-image:url('${esc(src)}')"></span>`;

const segs = (value, max, colour) => {
  const total = Math.max(1, Math.min(14, Number(max) || 0));
  const lit   = Math.round((Math.max(0, Number(value) || 0) / Math.max(1, Number(max) || 1)) * total);
  return `<span class="chx-segs" style="--g:${colour}">${Array.from({ length: total },
    (_, i) => `<i${i < lit ? "" : ` class="off"`}></i>`).join("")}</span>`;
};

const surname = actor => String(actor?.name ?? "").trim().split(/\s+/).pop() ?? "";

const isShipActor = actor => actor?.type === "starship" || actor?.type === "spacecraft2e"
  || actor?.items?.some(i => i.type === "starshipweapon2e");

/** Command's seats, read raw: `getStationOfficers` drops the null placeholder. */
function commandSeats(actor) {
  const ids = getCrewManifest(actor)?.command ?? [];
  return {
    captain: ids[0] ? game.actors.get(ids[0]) ?? null : null,
    first:   ids[1] ? game.actors.get(ids[1]) ?? null : null,
  };
}

/**
 * The station keys the grid shows: the eight bridge stations, plus a second
 * Command key when the First Officer's seat is filled. `seatActorId` is what
 * the task keys pass on as `actingActorId`.
 */
function stationKeys(actor) {
  const seats = commandSeats(actor);
  const out = [];
  for (const station of BRIDGE_STATIONS) {
    if (station.id === "command") {
      out.push({ id: "command", station, seat: "Captain", officer: seats.captain,
        seatActorId: seats.captain?.id ?? null });
      if (seats.first) {
        out.push({ id: "command-fo", station, seat: "First Officer", officer: seats.first,
          seatActorId: seats.first.id });
      }
      continue;
    }
    out.push({ id: station.id, station, seat: null,
      officer: getStationOfficers(actor, station.id)[0] ?? null, seatActorId: null });
  }
  return out;
}

const findStationKey = (actor, id) => stationKeys(actor).find(k => k.id === id)
  ?? (id === "command-fo" ? stationKeys(actor)[0] : null);

const stationLabel = key => key.seat === "First Officer" ? "First Officer" : key.station.label;

// ── State ────────────────────────────────────────────────────────────────────

/** The console's navigation, kept on the HUD and reset when the token changes. */
function stateOf(hud) {
  const tokenId = hud._token?.id ?? null;
  if (!hud._cx || hud._cx.tokenId !== tokenId) {
    hud._cx = {
      tokenId,
      mode: null,          // "stations" | "systems" | "status" | "actions"
      st: null,            // station key id
      sub: null,           // "fire" | "ground-attack" | "wpn:<id>"
      salvo: "area",       // GM Hit's Area / Spread choice
      stun: true,          // GM Hit's Stun / Deadly choice
      scroll: {},
    };
  }
  return hud._cx;
}

// ── Turn readout ─────────────────────────────────────────────────────────────

function turnCombatant(actor, stationId = null, actingActorId = null) {
  const combat = game.combat;
  if (!combat?.started) return null;
  try {
    if (!initiativeEnabled()) return null;
    return resolveTurnCombatant(actor, combat, { stationId, actingActorId });
  } catch { return null; }
}

function turnLine(actor, stationKey, pal) {
  const combat = game.combat;
  const combatant = stationKey
    ? turnCombatant(actor, stationKey.station.id, stationKey.seatActorId)
    : (!isShipActor(actor) ? turnCombatant(actor) : null);
  if (combatant) {
    const acts = getTurnActions(combatant, combat);
    const minorLeft = (acts.minorUsed ?? 0) < (acts.minorMax ?? 1);
    const majorLeft = (acts.majorUsed ?? 0) < (acts.majorMax ?? 1);
    const k = stationKey ? pal.stations[stationKey.station.id] : pal.frame;
    return `<span class="chx-pip${minorLeft ? " on" : ""}" style="--g:${pal.tan}" ${hov("Minor Action", minorLeft ? "Not used yet this turn." : "Used this turn.")}><i></i>Minor</span>`
      + `<span class="chx-pip${majorLeft ? " on" : ""}" style="--g:${k}" ${hov("Major Action", majorLeft ? "Not used yet this turn." : "Used this turn.")}><i></i>Major</span>`;
  }
  if (combat?.started) return `<span>Round ${combat.round ?? 1}</span>`;
  return `<span>Not in combat</span>`;
}

// ── Keys ─────────────────────────────────────────────────────────────────────

/** Whether a station task is lit (in force), as the classic HUD decides it. */
function taskLit(hud, action, token, actor) {
  if (action.key === "__cloak") return actor?.statuses?.has("invisible") ?? false;
  if (action.isToggle) return hud[`_groundToggle_${action.key}`] === true;
  if (action.isTargetingSolution) return hud.constructor.hasTargetingSolution(token);
  if (action.isCalibrateWeapons)  return hud.constructor.hasCalibrateWeapons(token);
  if (action.isCalibratesensors)  return hud.constructor.hasCalibratesensors(token);
  if (action.defenseMode)         return getDefenseMode(token) === action.key;
  return action.key ? hasCondition(token, action.key) : false;
}

/** Which HUD sub-level a task opens, if it opens one rather than acting. */
const subOf = action => {
  if (action.isInfo && action.key === "ground-attack") return "ground-attack";
  if (action.isInfo && /^fire$/i.test(action.label ?? "")) return "fire";
  return null;
};

function taskKey(hud, action, { colour, minor, index, token, actor, isShip }) {
  const pal = palette();
  const sub = subOf(action);
  const iconId = sub === "fire" ? "fire" : action.key === "__cloak" ? "cloak" : TASK_ICON[action.key] ?? "roll";
  const lit = taskLit(hud, action, token, actor);
  const hasTarget = (game.user.targets?.size ?? 0) > 0;
  let off = null;
  if (action.needsTarget && !hasTarget) off = "Target a token first.";
  let warn = null;
  if (isShip && NEEDS_RESERVE.has(action.key) && !hud.constructor.hasReservePower(actor)) {
    warn = "No Reserve Power — Regain Power (Ops / Eng) restores it.";
  }
  let tip = action.tooltip ?? "";
  if (isShip && !hud.constructor.shipUsesReservePower(actor)) tip = tip.replace(/^Requires Reserve Power\.\s*/, "");
  if (sub === "fire") tip = "Choose a ship weapon and make an Attack (p.306). Torpedo attacks from player and allied ships add 1 Threat; a salvo adds 3.";
  if (sub === "ground-attack") tip = "Choose a weapon and make an attack.";
  if (action.key === "__cloak") tip = lit ? "Cloaking Device active — click to decloak (minor action)." : "Engage the cloaking device (major action, Control + Engineering, Difficulty 2).";
  const label = action.key === "ground-prone" && lit ? "Stand Up" : action.label;
  const cls = ["chx-key", minor ? "minor" : "", lit ? "lit" : "", off ? "off" : "", warn ? "warn" : ""].filter(Boolean).join(" ");
  return `<button type="button" class="${cls}" style="--k:${off ? "" : colour}" data-cx-task="${index}"${off ? " disabled" : ""}
    ${hov(label, off ? `Unavailable — ${off}` : warn ? `${warn} ${tip}` : tip)}>${hudIcon(iconId)}<span>${esc(label)}</span>${sub ? `<span class="chx-more">▸</span>` : ""}${warn ? `<span class="chx-badge" style="color:${pal.rose}">!</span>` : ""}</button>`;
}

// ── Screens ──────────────────────────────────────────────────────────────────

function stationGrid(hud, actor) {
  const pal = palette();
  const keys = stationKeys(actor);
  const manifestBtn = game.user.isGM
    ? `<button type="button" class="chx-mini" data-cx="manifest" ${hov("Crew Manifest", "GM: assign named officers to the bridge stations.")}>Manifest</button>` : "";
  const cells = keys.map(k => {
    const colour = pal.stations[k.station.id] ?? pal.frame;
    const isFo = k.seat === "First Officer";
    const who = k.officer ? k.officer.name : "NPC crew";
    const taskCount = k.station.minor.length + k.station.major.length;
    const tip = `${who} — ${taskCount} tasks${isFo ? ". Tasks taken here are credited to the First Officer." : ""}`;
    return `<button type="button" class="chx-key chx-sta${isFo ? " fo" : ""}" style="--k:${colour}" data-cx-st="${k.id}"
      ${hov(k.seat ? `Command · ${k.seat}` : k.station.label, tip)}>${glyph(k.station.id)}<span>${isFo ? "First Off." : esc(k.station.label)}</span><small>${esc(k.officer ? surname(k.officer) : "—")}</small></button>`;
  }).join("");
  return `<div class="chx-lbl"><span>Bridge stations</span>${manifestBtn}</div><div class="chx-grid4">${cells}</div>`;
}

/** The actions a station's task screen lists, in order, with the cloak key inserted. */
function stationActions(stationKey, actor, C) {
  const minor = stationKey.station.minor.filter(a => C.isActionAvailable(a, actor));
  const major = [];
  for (const a of stationKey.station.major) {
    if (!C.isActionAvailable(a, actor)) continue;
    major.push(a);
    if (stationKey.station.id === "tactical" && a.key === "modulate-shields" && hasCloakingDevice(actor)) {
      major.push({ key: "__cloak", label: "Cloak" });
    }
  }
  return { minor, major };
}

function groundActions() {
  return { minor: GROUND_ACTIONS.minor, major: GROUND_ACTIONS.major };
}

function taskScreen(hud, actions, { colour, token, actor, isShip }) {
  const pal = palette();
  const all = [...actions.minor, ...actions.major];
  hud._cxActions = all;
  let i = 0;
  const minorKeys = actions.minor.map(a => taskKey(hud, a, { colour: pal.tan, minor: true, index: i++, token, actor, isShip })).join("");
  const majorKeys = actions.major.map(a => taskKey(hud, a, { colour, minor: false, index: i++, token, actor, isShip })).join("");
  return (actions.minor.length ? `<div class="chx-lbl"><span>Minor</span></div><div class="chx-grid3">${minorKeys}</div>` : "")
    + `<div class="chx-lbl"><span>Major</span></div><div class="chx-grid3">${majorKeys}</div>`;
}

/** Targeting Solution / Calibrate Sensors benefit keys, while one is in force. */
function benefitStrip(hud, stationKey, token, actor) {
  const pal = palette();
  const C = hud.constructor;
  if (stationKey.station.id === "tactical" && C.hasTargetingSolution(token)) {
    const ts = C.getTargetingSolution(token);
    const benefit = ts?.benefit ?? null;
    const fts = hasFastTargetingSystems(actor);
    const sysChosen = benefit === "system" || benefit === "both";
    const systems = ["communications", "computers", "engines", "sensors", "structure", "weapons"];
    const rows = [];
    if (!fts) {
      rows.push(`<button type="button" class="chx-row${benefit === "reroll" ? " lit" : ""}" style="--k:${pal.lilac}" data-cx-key="ts-reroll" ${hov("Reroll a d20", "Keep the Targeting Solution's reroll for the next attack.")}>${hudIcon("roll")}<span>Reroll a d20</span></button>`);
    }
    rows.push(`<div class="chx-sys">${systems.map(s => `<button type="button" class="chx-chip${sysChosen && ts.system === s ? " lit" : ""}" style="--k:${pal.lilac}" data-cx-key="ts-system-${s}" ${hov(C.systemLabel(s), fts ? "Target this system on the next hit, with a free d20 reroll." : "Target this system on the next hit.")}>${s === "communications" ? "Comms" : esc(C.systemLabel(s))}</button>`).join("")}
      <button type="button" class="chx-chip${sysChosen && ts.system === null ? " lit" : ""}" style="--k:${pal.lilac}" data-cx-key="ts-system-random" ${hov("Roll Randomly", "Roll the system hit as normal.")}>Random</button></div>`);
    return `<div class="chx-lbl"><span>Targeting Solution${fts ? " · Fast Targeting" : ""}</span></div><div class="chx-list">${rows.join("")}</div>`;
  }
  if (stationKey.station.id === "sensors" && C.hasCalibratesensors(token)) {
    return `<div class="chx-lbl"><span>Calibrate Sensors</span></div><div class="chx-grid2">
      <button type="button" class="chx-row" style="--k:${pal.sky}" data-cx-key="cs-reroll" ${hov("Reroll a d20", "On your next Sensor Operations action.")}>${hudIcon("roll")}<span>Reroll a d20</span></button>
      <button type="button" class="chx-row" style="--k:${pal.sky}" data-cx-key="cs-ignore-trait" ${hov("Ignore a Trait", "On your next Sensor Operations action.")}>${hudIcon("trait")}<span>Ignore Trait</span></button></div>`;
  }
  return "";
}

/** Declared assists waiting on this station (GM), each with its own ✕. */
function assistBanners(hud, stationKey) {
  if (!game.user.isGM) return "";
  const td = hud._token?.document;
  const raw = (td?.getFlag(MODULE, "assistPending") ?? {})[stationKey.station.id] ?? null;
  const list = !raw ? [] : Array.isArray(raw) ? raw : typeof raw === "string" ? [{ name: raw }] : [raw];
  if (!list.length) return "";
  const pal = palette();
  return `<div class="chx-lbl"><span>Assisting this station</span></div>` + list.map((a, i) =>
    `<div class="chx-note" style="--k:${pal.sky}"><span>${esc(a.name ?? "Unknown")} assisting</span><button type="button" data-cx-unassist="${i}" ${hov("Cancel Assist", `GM: cancel ${a.name ?? "this"} assist.`)}>✕</button></div>`).join("");
}

function weaponList(hud, actor, ground) {
  const pal = palette();
  const type = ground ? "characterweapon2e" : "starshipweapon2e";
  const weapons = actor.items.filter(i => i.type === type);
  if (!weapons.length) return `<div class="chx-none">No weapons.</div>`;
  return `<div class="chx-list">${weapons.map(w => {
    const left = grenadeCount(w);
    const broken = ground && (isGearDamaged(w) || left === 0);
    const { total } = hud._weaponDamageBreakdown(w, actor);
    const stat = ground ? `Sev ${total}` : `Dmg ${total}`;
    const why = broken ? (left === 0 ? "None left." : `${gearDamageWords(w).state} — ${gearDamageWords(w).fix.toLowerCase()} before use.`) : "";
    const tip = `${hud._weaponQualityString(w) || "No qualities"} · Range ${w.system?.range ?? "?"}${left !== null ? ` · ${left} left` : ""}`;
    return `<button type="button" class="chx-row${broken ? " off" : ""}" style="--k:${broken ? "" : pal.lilac}" data-cx-go="wpn:${w.id}"
      ${hov(w.name, broken ? `Out of action — ${why}` : tip)}>${itemArt(w.img, broken)}<span>${esc(w.name)}</span><b>${broken ? (left === 0 ? "None" : gearDamageWords(w).state) : stat}</b></button>`;
  }).join("")}</div>`;
}

function weaponOptions(hud, actor, weapon, cx) {
  const pal = palette();
  const C = hud.constructor;
  const ground = weapon.type === "characterweapon2e";
  const rows = [];
  rows.push(`<button type="button" class="chx-row fill" style="--k:${pal.lilac}" data-cx-fire="roll" ${hov("Roll Attack", "Open the dice roller for this attack.")}>${hudIcon("roll")}<span>Roll Attack</span></button>`);
  if (game.user.isGM) {
    if (!ground) {
      const mode = C._shipAreaSpreadModeInfo(weapon);
      if (mode.needsMode) {
        rows.push(`<div class="chx-grid2">${["area", "spread"].map(m => `<button type="button" class="chx-chip${cx.salvo === m ? " lit" : ""}" style="--k:${pal.peach}" data-cx-salvo="${m}" ${hov(m === "area" ? "Area" : "Spread", m === "area" ? "One primary target; the same damage may spill to nearby ships." : "Devastating Attack costs 1 instead of 2.")}>${m === "area" ? "Area" : "Spread"}</button>`).join("")}</div>`);
      }
    } else {
      const stun = weapon.system?.qualities?.stun ?? false;
      const deadly = weapon.system?.qualities?.deadly ?? false;
      if (stun && deadly) {
        rows.push(`<div class="chx-grid2">${[[true, "Stun"], [false, "Deadly"]].map(([v, l]) => `<button type="button" class="chx-chip${cx.stun === v ? " lit" : ""}" style="--k:${v ? pal.sky : pal.rose}" data-cx-stun="${v ? 1 : 0}" ${hov(l, v ? "Inflict a Stun injury." : "Inflict a Deadly injury (a player character's Deadly intent adds 1 Threat).")}>${l}</button>`).join("")}</div>`);
      }
    }
    rows.push(`<button type="button" class="chx-row fill" style="--k:${pal.green}" data-cx-fire="hit" ${hov("Hit · GM", "Resolve as a hit with no roll.")}>${hudIcon("fire")}<span>Hit · GM</span><b>no roll</b></button>`);
    rows.push(`<button type="button" class="chx-row fill" style="--k:${pal.rose}" data-cx-fire="miss" ${hov("Miss · GM", "Resolve as a miss with no roll.")}>${hudIcon("pass")}<span>Miss · GM</span><b>no roll</b></button>`);
  }
  return `<div class="chx-wpn">${itemArt(weapon.img)}<div><b>${esc(weapon.name)}</b><small>${esc(hud._weaponQualityString(weapon) || "No qualities")}</small></div></div><div class="chx-list">${rows.join("")}</div>`;
}

// ── Systems tab ──────────────────────────────────────────────────────────────

const SYSTEM_KEYS = ["communications", "computers", "engines", "sensors", "structure", "weapons"];
const CREW_QUALITIES = [
  ["poor", "Poor", 0], ["basic", "Basic", 1], ["proficient", "Prof.", 2],
  ["talented", "Talent.", 3], ["exceptional", "Except.", 4],
];

/**
 * The Systems tab, drawn natively: shield bubbles with the Reserve Power lamp
 * and Shaken key, a cell per system with its breaches, then the GM's ship
 * status, repair, crew quality and warp core breach controls. Every control is
 * a `data-cx-sys` key handled in onClick, calling the same CombatHUD methods
 * the classic panels call.
 */
function systemsView(hud, actor) {
  const C = hud.constructor;
  const pal = palette();
  const gm = game.user.isGM;
  const owner = gm || actor.isOwner;
  const out = [];

  // ── Shields ──
  const sh = actor.system?.shields;
  if (sh) {
    const sv = Number(sh.value) || 0, sm = Number(sh.max) || 0;
    const lowered = C.getShieldsLowered(actor);
    const p = sm > 0 ? sv / sm : 0;
    const col = p > 0.5 ? pal.sky : p > 0.25 ? pal.yellow : pal.red;
    out.push(`<div class="chx-shd" style="--g:${col}">
      <div class="chx-shd-h">Shields <b>${sv} / ${sm}</b><span>${lowered ? "Lowered" : sm > 0 ? `${Math.round(p * 100)}%` : ""}</span></div>
      ${sm > 0 ? `<div class="chx-bubs">${Array.from({ length: sm }, (_, i) => {
        const on = i < sv, to = on ? i : i + 1;
        return `<button type="button" class="chx-bub${on ? " on" : ""}" data-cx-sys="shield" data-v="${to}"${owner ? "" : " disabled"} ${hov(`Shields ${to} / ${sm}`, owner ? "Click to set shields to this point." : "")}></button>`;
      }).join("")}</div>`
      : `<div class="chx-none">${lowered ? "Shields are lowered — raise them with Prepare, or from Status." : "No shields."}</div>`}
    </div>`);
  }

  // ── Reserve Power and Shaken ──
  const lamps = [];
  if (C.shipUsesReservePower(actor)) {
    const rsv = !!actor.system?.reservepower;
    lamps.push(`<button type="button" class="chx-lamp${rsv ? " on" : ""}" style="--k:${pal.gold}" data-cx-sys="reserve"${gm ? "" : " disabled"} ${hov("Reserve Power", (rsv ? "Available — Warp, Regen Shields and Reroute Power may spend it." : "Spent — Regain Power restores it.") + (gm ? " GM: click to toggle." : ""))}><i></i>Reserve Power<b>${rsv ? "Ready" : "Spent"}</b></button>`);
  } else {
    lamps.push(`<div class="chx-lamp on" style="--k:${pal.gold}" ${hov("Reserve Power", "This NPC ship does not track Reserve Power.")}><i></i>Reserve Power<b>NPC</b></div>`);
  }
  if (actor.system && "shaken" in actor.system) {
    const shaken = !!actor.system.shaken;
    lamps.push(`<button type="button" class="chx-shk${shaken ? " on" : ""}" style="--k:${pal.red}" data-cx-sys="shaken"${gm ? "" : " disabled"} ${hov("Shaken", (shaken ? "The ship is Shaken." : "Not Shaken.") + (gm ? " GM: click to toggle." : ""))}>Shaken</button>`);
  }
  out.push(`<div class="chx-lamps">${lamps.join("")}</div>`);

  // ── Systems ──
  const scale = actor.system?.scale ?? 1;
  const destroyAt = Math.ceil(scale / 2);
  const patchedMap = C.getPatchedBreaches(actor);
  let total = 0;
  const cells = SYSTEM_KEYS.map(key => {
    const sys = actor.system?.systems?.[key] ?? {};
    const br = sys.breaches ?? 0;
    total += br;
    const patched = Math.min(br, patchedMap[key] ?? 0);
    const live = Math.max(0, br - patched);
    const dead = br >= destroyAt;
    const label = C.systemLabel(key);
    const k = dead ? pal.red : live >= 2 ? pal.peach : live === 1 ? pal.yellow : pal.green;
    const pips = Array.from({ length: Math.max(destroyAt, br) }, (_, i) =>
      `<i class="${i < patched ? "fix" : i < br ? "hit" : ""}"></i>`).join("");
    const state = dead ? "Destroyed" : br === 0 ? "Nominal" : live === 0 ? "Patched" : `Diff +${live}`;
    const tip = dead ? `${br} of ${destroyAt} breaches — destroyed.`
      : br === 0 ? "No breaches."
      : `${br} of ${destroyAt} breaches${patched ? `, ${patched} patched` : ""}.${live ? ` Tasks using it are Difficulty +${live}.` : ""}`;
    const tags = [];
    if (C.getReroutedPower(actor, key)) {
      tags.push(`<span class="chx-tag" style="--k:${pal.gold}" ${hov("Power Rerouted", `Reserve Power rerouted to ${label}; spent on the next task using it.`)}>Rerouted${gm ? `<button type="button" data-cx-sys="unreroute" data-k="${key}">✕</button>` : ""}</span>`);
    }
    const strain = C.getPowerStrainRange(actor, key);
    if (strain > 0) {
      tags.push(`<span class="chx-tag" style="--k:${pal.peach}" ${hov("Power Strain", `Complication range +${strain} on tasks using ${label}.`)}>Strain +${strain}${gm ? `<button type="button" data-cx-sys="unstrain" data-k="${key}">✕</button>` : ""}</span>`);
    }
    const ctl = gm ? `<span class="chx-pm"><button type="button" data-cx-sys="rmbreach" data-k="${key}"${br ? "" : " disabled"} ${hov(`Remove breach · ${label}`, "GM: remove one breach.")}>−</button><button type="button" data-cx-sys="addbreach" data-k="${key}" ${hov(`Add breach · ${label}`, "GM: add one breach and resolve it.")}>+</button></span>` : "";
    return `<div class="chx-sysc${dead ? " dead" : br ? " hurt" : ""}" style="--k:${k}" ${hov(label, tip)}>
      <div class="chx-sysc-h"><span>${esc(label)}</span><b>${sys.value ?? 0}</b></div>
      <div class="chx-sysc-b"><span class="chx-brs">${pips}</span><em>${state}</em>${ctl}</div>
      ${tags.join("")}
    </div>`;
  });
  const critical = total > scale;
  out.push(`<div class="chx-lbl"><span>Systems${total ? ` · ${total} / ${scale}` : ""}</span></div>`);
  if (critical) out.push(`<div class="chx-note" style="--k:${pal.red}"><span>Critical — breaches ${total} exceed Scale ${scale}</span></div>`);
  out.push(`<div class="chx-grid2">${cells.join("")}</div>`);

  // ── Warp core breach ──
  if (C.getWarpBreachState(actor)) {
    const eng = actor.system?.departments?.engineering?.value ?? actor.system?.departments?.engineering ?? 0;
    const engines = actor.system?.systems?.engines?.value ?? 0;
    out.push(`<div class="chx-lbl" style="--chx-dim:${pal.red}"><span>Warp core breach</span></div>`);
    out.push(`<div class="chx-note" style="--k:${pal.red}"><span>Each round roll d20; over Engineering ${eng} and it explodes — Scale+1 (${scale + 1}) Piercing to every ship at Close.</span></div>`);
    if (gm) {
      out.push(`<div class="chx-list">
        <button type="button" class="chx-row fill" style="--k:${pal.red}" data-cx-sys="breachroll" ${hov("Roll Breach Check", "Roll d20 against Engineering; over it, the reactor explodes.")}>${hudIcon("roll")}<span>Roll Breach Check</span><b>d20</b></button>
        <div class="chx-grid2">
          <button type="button" class="chx-chip" style="--k:${pal.green}" data-cx-sys="stabilize" ${hov("Stabilize", `Post an Ops/Eng extended task: Progress Engines (${engines}), Difficulty 3, Daring or Control + Engineering.`)}>Stabilize</button>
          <button type="button" class="chx-chip" style="--k:${pal.peach}" data-cx-sys="eject" ${hov("Eject", "Post an Ops/Eng task: Difficulty 2, Daring + Engineering. It still rolls but cannot destroy the ship.")}>Eject</button>
        </div>
      </div>`);
    }
  }

  // ── GM: ship status, repair, crew quality ──
  if (gm) {
    const status = C.getShipStatus(actor);
    out.push(`<div class="chx-lbl"><span>Ship status</span></div>`);
    out.push(`<div class="chx-grid3">${[["active", "Active", pal.green], ["disabled", "Disabled", pal.yellow], ["destroyed", "Destroyed", pal.red]]
      .map(([k, l, c]) => `<button type="button" class="chx-chip${status === k ? " lit" : ""}" style="--k:${c}" data-cx-sys="status" data-k="${k}" ${hov(l, k === "destroyed" ? "GM: destroy the ship, with its destruction effect." : `GM: set the ship ${l.toLowerCase()}.`)}>${l}</button>`).join("")}</div>`);
    const extra = [];
    if (total > 0) extra.push(`<button type="button" class="chx-row" style="--k:${pal.green}" data-cx-sys="repair" ${hov("Repair Hull Breaches", "Open the hull repair menu.")}>${hudIcon("damage")}<span>Repair Hull Breaches</span></button>`);
    if (hud._hudHasHullDecals?.(actor)) extra.push(`<button type="button" class="chx-row" style="--k:${pal.peach}" data-cx-sys="decals" ${hov("Clear Hull Decals", "Remove the scorch decals from this ship's token.")}>${hudIcon("pass")}<span>Clear Hull Decals</span></button>`);
    if (extra.length) out.push(`<div class="chx-list chx-gap">${extra.join("")}</div>`);
    if (C.isNpcShip(actor)) {
      const q = C.getCrewQuality(actor);
      out.push(`<div class="chx-lbl"><span>NPC crew quality</span></div>`);
      out.push(`<div class="chx-grid5">${CREW_QUALITIES.map(([k, l, d]) =>
        `<button type="button" class="chx-chip${q === k ? " lit" : ""}" style="--k:${pal.tan}" data-cx-sys="crew" data-k="${k}" ${hov(`${k[0].toUpperCase()}${k.slice(1)} crew`, `Attributes ${d + 7}, departments ${d}.`)}>${l}</button>`).join("")}</div>`);
    }
  }
  return out.join("");
}

/** Run a Systems tab key. */
async function systemsAction(hud, actor, d) {
  const C = hud.constructor;
  const key = d.k;
  switch (d.cxSys) {
    case "shield":    await actor.update({ "system.shields.value": Number(d.v) }); break;
    case "reserve":   await (actor.system?.reservepower ? C.clearReservePower(actor) : C.grantReservePower(actor)); break;
    case "shaken":    await actor.update({ "system.shaken": !actor.system?.shaken, "flags.sta2e-toolkit.braceForImpact": false }); break;
    case "addbreach": await hud._hudAddBreach(actor, key); break;
    case "rmbreach":  if (!(await hud._hudRemoveBreach(actor, key))) return; break;
    case "unreroute": await C.setReroutedPower(actor, key, false); break;
    case "unstrain":  await C.clearPowerStrain(actor, key); break;
    case "status":    await hud._hudSetShipStatus(actor, key); break;
    case "repair":    await C._openRepairDialog(actor); break;
    case "decals":    if (!(await hud._hudClearHullDecals(actor))) return; break;
    case "crew":      await C.setCrewQuality(actor, key); break;
    case "breachroll": await C.rollBreachCheck(actor, hud._token); break;
    case "stabilize": await C.postReactorTask(actor, hud._token, "stabilize"); break;
    case "eject":     await C.postReactorTask(actor, hud._token, "eject"); break;
    default: return;
  }
  hud._refresh();
}

// ── Status tab ───────────────────────────────────────────────────────────────

/** The ship states the Status tab always shows, lit while in force. */
const SHIP_STATES = [
  ["armed", "Weapons Armed", "weapons", "Weapons are armed and ready to fire."],
  ["shields-down", "Shields Down", "shield", "Shields are lowered."],
  ["modulated", "Modulated", "modulate", "Resistance +2 until the next hit."],
  ["tractor", "Tractor", "tractor", ""],
  ["evasive-action", "Evasive Action", "evasive", ""],
  ["defensive-fire", "Defensive Fire", "deffire", ""],
  ["attack-pattern", "Attack Pattern", "pattern", ""],
  ["scan-for-weakness", "Scanned", "weakness", ""],
  ["cover", "Cover", "guard", ""],
];
const GROUND_STATES = [["ok", "OK", "green"], ["stun", "Stunned", "gold"], ["dying", "Dying", "red"], ["dead", "Dead", "tan"]];
const GROUND_TIP = {
  ok: "Able to act.",
  stun: "Stunned — cannot act until First Aid clears it or the scene ends.",
  dying: "Dying — dies at the end of the scene unless stabilised.",
  dead: "Dead.",
};
const DEPTS = ["command", "conn", "engineering", "security", "medicine", "science"];
const INJURY_SKIP = ["Breach:", "Power Strain:", "Dept Strain:"];

/** A status key: outlined while idle, lit while in force. */
const stateKey = (pal, { k, label, icon, lit, tip, click }) =>
  `<button type="button" class="chx-key chx-st${lit ? " lit" : " idle"}" style="--k:${pal.sky}"${click ? ` data-cx-stat="${click}" data-k="${k}"` : " disabled"} ${hov(label, tip)}>${hudIcon(icon)}<span>${esc(label)}</span></button>`;

/** A cover key's hover text. */
const coverTip = (on, isShip, gm) => (on
  ? `In cover — ranged attacks against it are Opposed Tasks (${isShip ? "Daring + Conn, assisted by Engines + Conn" : "Control + Security"}).`
  : `Not in cover.`) + (gm ? ` GM: click to ${on ? "remove" : "apply"}.` : "");

/**
 * The Status tab, drawn natively. A ship shows its states as a grid of keys,
 * lit while in force, and any department strain; a character shows Stress,
 * Protection, its condition ladder, what is in force and its injuries. Every
 * GM key is a `data-cx-stat` key handled by statusAction, calling the same
 * CombatHUD methods the classic Status panel calls.
 */
function statusView(hud, actor, isShip) {
  const C = hud.constructor;
  const pal = palette();
  const gm = game.user.isGM;
  const token = hud._token;
  const tdoc = token?.document;
  const conditions = getConditions(token);
  const defMode = getDefenseMode(token);
  const cover = !!tdoc?.getFlag(MODULE, "coverActive");
  const out = [];

  if (isShip) {
    const tractor = token ? C.getTractorBeamState(token) : null;
    const source = !!tractor?.targetTokenId;
    const known = new Set(SHIP_STATES.map(s => s[0]));
    const keys = SHIP_STATES.map(([k, label, icon, tip]) => {
      let lit = false, click = null;
      switch (k) {
        case "armed": lit = C.getWeaponsArmed(actor); break;
        case "shields-down":
          lit = C.getShieldsLowered(actor);
          tip = lit ? "Shields are lowered." : "Shields are up.";
          break;
        case "modulated": lit = C.getModulatedShields(actor); break;
        case "tractor":
          lit = !!tractor;
          label = !tractor ? "Tractor" : source ? "Tractoring" : "Tractored";
          tip = !tractor ? "No tractor beam."
            : source ? `Holding ${tractor.targetName} in a tractor beam.` : `Held in a tractor beam by ${tractor.sourceName}.`;
          if (lit && !source) return stateKey(pal, { k, label, icon, lit, tip });
          break;
        case "evasive-action":
        case "defensive-fire":
          lit = defMode === k;
          tip = COMBAT_CONDITIONS[k]?.description ?? "";
          break;
        case "cover":
          tip = coverTip(cover, true, gm);
          return stateKey(pal, { k, label, icon, lit: cover, tip, click: gm && tdoc ? "cover" : null });
        default:
          lit = conditions.includes(k);
          tip = k === "scan-for-weakness" && lit
            ? hud._hudConditionLabel(token, k) + " — " + COMBAT_CONDITIONS[k].description
            : COMBAT_CONDITIONS[k]?.description ?? "";
      }
      if (lit && gm) { click = "clear"; tip += " GM: click to clear."; }
      return stateKey(pal, { k, label, icon, lit, tip, click });
    });
    // Anything else in force the grid has no key for.
    for (const k of conditions) {
      if (known.has(k) || k === "disabled" || k === "destroyed" || !COMBAT_CONDITIONS[k]) continue;
      keys.push(stateKey(pal, { k, label: COMBAT_CONDITIONS[k].label, icon: "status", lit: true,
        tip: COMBAT_CONDITIONS[k].description + (gm ? " GM: click to clear." : ""), click: gm ? "clear" : null }));
    }
    out.push(`<div class="chx-lbl"><span>In force</span></div><div class="chx-grid3">${keys.join("")}</div>`);

    const strains = DEPTS.map(d => [d, C.getDeptStrainRange(actor, d)]).filter(([, n]) => n > 0);
    if (strains.length) {
      out.push(`<div class="chx-lbl"><span>Crew casualties</span></div>`);
      for (const [d, n] of strains) {
        const label = C.deptLabel(d);
        out.push(`<div class="chx-note" style="--k:${pal.peach}" ${hov(`${label} +${n}`, `Crew casualties — ${label} tasks have complication range +${n}.`)}><span>${esc(label)} · complication range +${n}</span>${gm ? `<button type="button" data-cx-stat="strain" data-k="${d}" ${hov(`Clear ${label}`, "GM: clear this department's strain.")}>✕</button>` : ""}</div>`);
      }
    }
    return out.join("");
  }

  // ── A character ──
  const st = actor.system?.stress;
  if (st && Number(st.max) > 0) {
    const sv = Number(st.value) || 0, sm = Number(st.max) || 0;
    const p = sv / sm;
    const countUp = (game.settings.get(MODULE, "stressMode") ?? "countdown") === "countup";
    const col = countUp ? (p <= 0.25 ? pal.green : p <= 0.6 ? pal.yellow : pal.rose)
                        : (p <= 0.25 ? pal.rose : p <= 0.6 ? pal.yellow : pal.green);
    const owner = gm || actor.isOwner;
    out.push(`<div class="chx-shd" style="--g:${col}">
      <div class="chx-shd-h">Stress <b>${sv} / ${sm}</b><span>${Math.round(p * 100)}%</span></div>
      <div class="chx-bubs">${Array.from({ length: sm }, (_, i) => {
        const on = i < sv, to = on ? i : i + 1;
        return `<button type="button" class="chx-bub${on ? " on" : ""}" data-cx-stat="stress" data-v="${to}"${owner ? "" : " disabled"} ${hov(`Stress ${to} / ${sm}`, owner ? "Click to set Stress to this point." : "")}></button>`;
      }).join("")}</div>
    </div>`);
  }
  let prot = 0;
  try { prot = C._getTargetProtection(actor, token) ?? 0; } catch { /* no protection */ }
  out.push(`<div class="chx-lamps"><div class="chx-lamp on" style="--k:${pal.tan}" ${hov("Protection", "From worn armour and gear.")}><i></i>Protection<b>${prot}</b></div></div>`);

  // Condition ladder
  const now = ["dead", "dying", "stun"].find(k => conditions.includes(k)) ?? "ok";
  out.push(`<div class="chx-lbl"><span>Condition</span></div>`);
  out.push(`<div class="chx-ladder">${GROUND_STATES.map(([k, l, c]) =>
    `<button type="button" class="${k === now ? "on" : ""}" style="--k:${pal[c]}" ${gm ? `data-cx-stat="cond" data-k="${k}"` : "disabled"} ${hov(l, GROUND_TIP[k] + (gm ? " GM: click to set." : ""))}>${l}</button>`).join("")}</div>`);
  if (gm && now !== "ok") {
    const k = {
      stun: [["aid-stun", "First Aid · Clear Stun", pal.green, "The First Aid task succeeded — removes Stunned."]],
      dying: [["aid-dying", "Stabilize", pal.green, "The First Aid task succeeded — removes Dying."],
              ["dies", "Dies", pal.rose, "No treatment received — the character dies."]],
      dead: [["clear-dead", "Clear Dead", pal.tan, "Remove Dead (a retcon, or a miracle)."]],
    }[now];
    out.push(`<div class="chx-gmrow">${k.map(([op, l, c, t]) =>
      `<button type="button" class="chx-gmk" style="--k:${c}" data-cx-stat="ground" data-k="${op}" ${hov(l, "GM: " + t)}>${op.startsWith("aid") ? hudIcon("firstaid") : ""}<span>${l}</span></button>`).join("")}</div>`);
  }

  // In force
  const chips = [];
  for (const [key, label, icon] of [["ground-aim", "Aim Ready", "aim"], ["ground-prepare", "Prepared", "prepare"], ["ground-prone", "Prone", "prone"]]) {
    const on = hud[`_groundToggle_${key}`] === true;
    chips.push(`<div class="chx-pill${on ? " on" : ""}" style="--k:${pal.sky}" ${hov(label, (on ? "In force." : "Not in force.") + " Set from the Actions tab.")}>${hudIcon(icon)}<span>${label}</span></div>`);
  }
  const guard = tdoc?.getFlag(MODULE, "guardActive");
  if (guard) {
    chips.push(`<button type="button" class="chx-pill on" style="--k:${pal.sky}"${gm ? ` data-cx-stat="unguard"` : " disabled"} ${hov("Guarded", `Guarded by ${guard.guarderName ?? "an ally"}.${gm ? " GM: click to remove." : ""}`)}>${hudIcon("guard")}<span>Guarded</span></button>`);
  }
  chips.push(`<button type="button" class="chx-pill${cover ? " on" : ""}" style="--k:${pal.sky}"${gm && tdoc ? ` data-cx-stat="cover"` : " disabled"} ${hov("In Cover", coverTip(cover, false, gm))}>${hudIcon("shield")}<span>In Cover</span>${gm ? "<sup>GM</sup>" : ""}</button>`);
  for (const k of [defMode, ...conditions]) {
    if (!k || ["stun", "dying", "dead", "disabled", "destroyed"].includes(k) || !COMBAT_CONDITIONS[k]) continue;
    chips.push(`<button type="button" class="chx-pill on" style="--k:${pal.sky}"${gm ? ` data-cx-stat="clear" data-k="${k}"` : " disabled"} ${hov(hud._hudConditionLabel(token, k), COMBAT_CONDITIONS[k].description + (gm ? " GM: click to clear." : ""))}>${hudIcon("status")}<span>${esc(COMBAT_CONDITIONS[k].label)}</span></button>`);
  }
  out.push(`<div class="chx-lbl"><span>In force</span></div><div class="chx-grid2">${chips.join("")}</div>`);

  // Injuries
  const injuries = (actor.items ?? []).filter(i => i.type === "injury" && !INJURY_SKIP.some(p => i.name.startsWith(p)));
  const treated = tdoc?.getFlag(MODULE, "treatedInjuries") ?? [];
  out.push(`<div class="chx-lbl"><span>Injuries</span></div>`);
  out.push(injuries.length ? injuries.map(inj => {
    const tr = treated.includes(inj.id);
    const pot = Math.max(1, inj.system?.quantity ?? 1);
    return `<div class="chx-inj${tr ? " tr" : ""}" style="--k:${tr ? pal.green : pal.red}" ${hov(inj.name, tr ? `Treated.${gm ? " GM: click ✕ to clear the treated mark." : ""}` : `Potency ${pot} — Difficulty +${pot} until treated.`)}><span>${esc(inj.name)}</span><small>${tr ? "✚ Treated" : `Potency ${pot}`}</small>${tr && gm ? `<button type="button" data-cx-stat="untreat" data-k="${inj.id}">✕</button>` : ""}</div>`;
  }).join("") : `<div class="chx-none">No injuries.</div>`);

  if (gm) {
    out.push(`<div class="chx-lbl"><span>GM</span></div>`);
    out.push(`<div class="chx-list"><button type="button" class="chx-row" style="--k:${pal.lilac}" data-cx-stat="beam" ${hov("Beam Out", "Open the transporter with this character selected.")}>${hudIcon("transport")}<span>Beam Out</span></button></div>`);
  }
  return out.join("");
}

/** Run a Status tab key. */
async function statusAction(hud, actor, d) {
  const C = hud.constructor;
  const token = hud._token;
  const key = d.k;
  switch (d.cxStat) {
    case "clear":
      switch (key) {
        case "armed":        await C.setWeaponsArmed(actor, false); break;
        case "shields-down": await hud._hudRestoreShields(actor); break;
        case "modulated":    await C.setModulatedShields(actor, false); break;
        case "tractor":      if (!(await hud._hudReleaseTractor(token))) return; break;
        default:             await hud._hudClearCondition(token, key);
      }
      break;
    case "cover":   await hud._hudToggleCover(token, isShipActor(actor)); break;
    case "strain":  await C.clearDeptStrain(actor, key); break;
    case "stress":  await actor.update({ "system.stress.value": Number(d.v) }); break;
    case "cond":    await hud._hudSetGroundCondition(token, key); break;
    case "ground":  await hud._hudGroundCondition(token, key); break;
    case "untreat": await hud._hudClearTreated(token, key); break;
    case "unguard": await token.document.unsetFlag(MODULE, "guardActive"); break;
    case "beam":
      token?.control?.({ releaseOthers: true });
      await game.sta2eToolkit?.openTransporter();
      return;
    default: return;
  }
  hud._refresh();
}

function crumb(parts, who, colour) {
  if (parts.length > 3) { parts = parts.slice(1); who = ""; }
  const path = parts.map((p, i) => i < parts.length - 1 ? `<em>${esc(p)}</em><em>›</em>` : `<span>${esc(p)}</span>`).join("");
  return `<div class="chx-crumb" style="--k:${colour}"><button type="button" class="chx-back" data-cx="back" ${hov("Back", "Up one level.")}>◀</button><div class="chx-path">${path}<span class="chx-who">${esc(who ?? "")}</span></div></div>`;
}

const targetName = () => {
  const t = Array.from(game.user.targets ?? [])[0];
  return t ? t.name : null;
};

// ── Render ───────────────────────────────────────────────────────────────────

/**
 * Draw the console into `hud._el`. Called from CombatHUD#_refresh in place of
 * the classic sections. Mounted classic panels are appended after the markup.
 */
export function renderConsoleHud(hud) {
  const el = hud._el;
  const token = hud._token;
  const actor = token?.actor;
  if (!el || !actor) return;
  const C = hud.constructor;
  const pal = palette();
  const cx = stateOf(hud);
  const isShip = isShipActor(actor);

  // Remember where the screen was scrolled, per view, across re-renders.
  const oldScr = el.querySelector(".chx-scr");
  if (oldScr && el.dataset.cxView) cx.scroll[el.dataset.cxView] = oldScr.scrollTop;

  const tabs = isShip
    ? [["stations", "Stations", "stations", pal.frame], ["systems", "Systems", "systems", pal.peach], ["status", "Status", "status", pal.sky]]
    : [["actions", "Actions", "stations", pal.frame], ["status", "Status", "status", pal.sky]];
  if (!tabs.some(t => t[0] === cx.mode)) { cx.mode = tabs[0][0]; cx.st = null; cx.sub = null; }

  const stationKey = isShip && cx.mode === "stations" && cx.st ? findStationKey(actor, cx.st) : null;
  if (isShip && cx.st && !stationKey) { cx.st = null; cx.sub = null; }
  const colour = stationKey ? pal.stations[stationKey.station.id] ?? pal.frame : pal.frame;
  const who = stationKey ? (stationKey.officer?.name ?? "NPC crew") : actor.name;

  let crumbHtml = "";
  let body = "";
  let mount = null;         // classic panels to append into the screen
  let readout = "";
  let view = cx.mode;

  const weapon = cx.sub?.startsWith("wpn:") ? actor.items.get(cx.sub.slice(4)) : null;
  if (cx.sub?.startsWith("wpn:") && !weapon) cx.sub = isShip ? "fire" : "ground-attack";

  if (cx.mode === "stations" && !stationKey) {
    body = stationGrid(hud, actor);
    readout = `<b>Bridge stations</b> — pick a station to see its tasks.`;
  } else if ((cx.mode === "stations" || cx.mode === "actions") && !cx.sub) {
    view = `${cx.mode}:${cx.st ?? ""}`;
    const actions = isShip ? stationActions(stationKey, actor, C) : groundActions();
    if (isShip) crumbHtml = crumb(["Bridge", stationLabel(stationKey)], who, colour);
    body = (isShip ? benefitStrip(hud, stationKey, token, actor) : "")
      + taskScreen(hud, actions, { colour, token, actor, isShip })
      + (isShip ? assistBanners(hud, stationKey) : "");
    readout = isShip
      ? `<b>${esc(stationLabel(stationKey))}</b> — ${esc(who)}. Hover a task for what it does.`
      : `<b>Actions</b> — hover a task for what it does.`;
  } else if (cx.sub === "fire" || cx.sub === "ground-attack") {
    view = `${cx.mode}:${cx.sub}`;
    const parts = isShip ? ["Bridge", stationLabel(stationKey ?? findStationKey(actor, "tactical")), "Fire"] : ["Actions", "Attack"];
    crumbHtml = crumb(parts, who, colour);
    const tn = targetName();
    body = `<div class="chx-target">${tn ? `Target <b>${esc(tn)}</b>` : "No target — target a token first."}</div>`
      + weaponList(hud, actor, !isShip);
    readout = `<b>${isShip ? "Fire" : "Attack"}</b> — pick the weapon.`;
  } else if (weapon) {
    view = `${cx.mode}:wpn`;
    const parts = isShip ? ["Bridge", "Tactical", "Fire", weapon.name] : ["Actions", "Attack", weapon.name];
    crumbHtml = crumb(parts, isShip ? who : "", colour);
    const tn = targetName();
    body = `<div class="chx-target">${tn ? `Target <b>${esc(tn)}</b>` : "No target — target a token first."}</div>`
      + weaponOptions(hud, actor, weapon, cx);
    readout = `<b>${esc(weapon.name)}</b> — roll the attack${game.user.isGM ? ", or resolve it as a hit or a miss" : ""}.`;
  } else if (cx.mode === "systems") {
    body = systemsView(hud, actor);
    readout = `<b>Systems</b> — shields, systems and breaches.`;
  } else if (cx.mode === "status") {
    body = statusView(hud, actor, isShip);
    readout = `<b>Status</b> — what is in force on ${esc(actor.name)}.`;
  }

  // A weapon waiting on Hit / Miss (an opposed attack, the NPC path) shows its
  // classic strip at the top of whatever screen is up.
  const pending = hud._pendingWeapon ? hud._buildHitMiss() : null;

  // ── Readout ──
  let read;
  if (isShip) {
    const sh = actor.system?.shields ?? { value: 0, max: 0 };
    const pct = sh.max > 0 ? sh.value / sh.max : 0;
    const shCol = pct > 0.5 ? pal.sky : pct > 0.25 ? pal.yellow : pal.rose;
    const uses = C.shipUsesReservePower(actor);
    const rsv = C.hasSpendableReservePower(actor);
    const breach = C.getWarpBreachState(actor);
    read = `<div ${hov("Shields", `${sh.value} of ${sh.max}${C.getShieldsLowered?.(actor) ? " — lowered" : ""}.`)}><span>Shield</span>${segs(sh.value, sh.max, shCol)}<b>${sh.value}</b></div>`
      + (breach
        ? `<div class="chx-breach" data-cx="breach" ${hov("Warp Core Breach", game.user.isGM ? "Breach imminent. GM: click when the reactor is contained." : "Breach imminent.")}>☢ Breach</div>`
        : uses
          ? `<div class="chx-rsv${rsv ? " on" : ""}" ${hov("Reserve Power", rsv ? "Available — Warp, Regen Shields and Reroute Power may spend it." : "Spent — Regain Power (Ops / Eng) restores it.")}><i></i>${rsv ? "Reserve" : "No Reserve"}</div>`
          : `<div class="chx-rsv on" ${hov("Reserve Power", "This NPC ship does not track Reserve Power.")}><i></i>NPC</div>`);
  } else {
    const st = actor.system?.stress;
    const npcThreat = C.isGroundNpcActor(actor) && game.user.isGM
      ? C.getNpcPersonalThreat(actor, token.document) : null;
    if (st != null) {
      const p = st.max > 0 ? st.value / st.max : 0;
      const countUp = (game.settings.get(MODULE, "stressMode") ?? "countdown") === "countup";
      const col = countUp ? (p <= 0.25 ? pal.green : p <= 0.6 ? pal.yellow : pal.rose)
                          : (p <= 0.25 ? pal.rose : p <= 0.6 ? pal.yellow : pal.green);
      read = `<div ${hov("Stress", `${st.value} of ${st.max}.`)}><span>Stress</span>${segs(st.value, st.max, col)}<b>${st.value}</b></div>`;
    } else {
      read = `<div><span>NPC</span></div>`;
    }
    read += npcThreat !== null
      ? `<div class="chx-thr"><span>Threat</span><button type="button" data-cx-thr="-1" ${hov("Spend 1 Threat", "GM: from this NPC's personal Threat.")}>−</button><b>${npcThreat}</b><button type="button" data-cx-thr="1" ${hov("Add 1 Threat", "GM: to this NPC's personal Threat.")}>+</button></div>`
      : `<div></div>`;
  }
  // An NPC (ship or character) draws on the GM's Threat; a player's side on
  // the group Momentum pool. Show only the pool this token actually spends.
  const isNpc = isShip ? C.isNpcShip(actor) : C.isGroundNpcActor(actor);
  const poolKey = isNpc ? "threat" : "momentum";
  let poolVal = NaN;
  try { poolVal = Number(readPool(poolKey)); } catch { /* no pool */ }
  const poolTag = !Number.isFinite(poolVal) ? ""
    : isNpc
      ? `<span ${hov("Threat", "The GM's Threat pool.")}>Threat <b style="color:${pal.rose}">${poolVal}</b></span>`
      : `<span ${hov("Momentum", "The players' group Momentum pool.")}>Momentum <b style="color:${pal.sky}">${poolVal}</b></span>`;
  const turn = `<div class="chx-turn">${turnLine(actor, stationKey, pal)}${poolTag}</div>`;

  // ── Header controls ──
  const sub = isShip ? (actor.system?.designation || (C.isNpcShip(actor) ? "NPC Vessel" : "")) : (actor.system?.rank || "");
  const ctl = [];
  if (isShip && game.user.isGM) {
    const npc = C.isNpcShip(actor);
    ctl.push(`<button type="button" class="chx-ctl" data-cx="npc" ${hov(npc ? "NPC Ship" : "Player Ship", npc ? "GM: click to mark as a player ship." : "GM: click to mark as an NPC ship.")}>${npc ? "NPC" : "PC"}</button>`);
  }
  ctl.push(`<button type="button" class="chx-ctl${hud._pinned ? " on" : ""}" data-cx="pin" ${hov(hud._pinned ? "Pinned" : "Pin", hud._pinned ? "The HUD stays open. Click to unpin." : "Keep the HUD open when the token is released.")}>${hud._pinned ? "◆" : "◇"}</button>`);
  ctl.push(`<button type="button" class="chx-ctl" data-cx="close" ${hov("Close", "Close the HUD.")}>✕</button>`);

  const tabsHtml = `<div class="chx-tabs">${tabs.map(t => `<button type="button" class="chx-tab${cx.mode === t[0] ? " on" : ""}" style="--k:${t[3]}" data-cx-mode="${t[0]}" ${hov(t[1], "")}>${hudIcon(t[2])}<span>${t[1]}</span></button>`).join("")}</div>`;

  // Drop the classic HUD's inline root style (border, rounded corners, its own
  // font, overflow) — inline beats the stylesheet. Keep only where it sits and
  // whether it is shown.
  if (!el.classList.contains("sta2e-chx")) {
    const { left, top, display } = el.style;
    el.style.cssText = "";
    if (left) el.style.left = left;
    if (top) el.style.top = top;
    if (display) el.style.display = display;
  }
  el.className = "sta2e-chx tbc";
  el.dataset.theme = getCampaignLcThemeKey();
  el.dataset.cxView = view;
  el.style.setProperty("--tbc-c", pal.frame);
  el.innerHTML = `
    <div class="sta2e-chud-header chx-head">${bracketTop(esc(token.name))}</div>
    <div class="chx-body">
      <div class="chx-subline"><span>${esc(sub)}</span><span class="chx-ctls">${ctl.join("")}</span></div>
      <div class="chx-read">${read}${turn}</div>
      ${tabsHtml}
      ${crumbHtml}
      <div class="chx-scr"><div class="chx-pending"></div>${body}</div>
      <div class="chx-foot" data-cx-rd>${readout}</div>
    </div>
    ${bracketBottom(game.combat?.started ? `R${game.combat.round ?? 1}` : "")}`;
  el.dataset.cxDefault = readout;

  const scr = el.querySelector(".chx-scr");
  if (pending) scr.querySelector(".chx-pending").appendChild(pending);
  for (const node of mount ?? []) if (node) scr.appendChild(node);
  scr.scrollTop = cx.scroll[view] ?? 0;

  bindOnce(hud);
}

// ── Events ───────────────────────────────────────────────────────────────────

/** One delegated listener per HUD root; the markup is replaced on every render. */
function bindOnce(hud) {
  const el = hud._el;
  if (el.dataset.cxBound) return;
  el.dataset.cxBound = "1";
  el.addEventListener("click", ev => {
    if (!el.classList.contains("sta2e-chx")) return;
    onClick(hud, ev).catch(err => console.error("STA2e Toolkit | Combat HUD console:", err));
  });
  el.addEventListener("mouseover", ev => {
    if (!el.classList.contains("sta2e-chx")) return;
    const src = ev.target.closest("[data-rt]");
    const rd = el.querySelector("[data-cx-rd]");
    if (!rd) return;
    if (!src) { rd.innerHTML = el.dataset.cxDefault ?? ""; return; }
    const t = src.dataset.rt, s = src.dataset.rs;
    rd.innerHTML = `<b>${esc(t)}</b>${s ? ` — ${esc(s)}` : ""}`;
  });
  el.addEventListener("mouseleave", () => {
    const rd = el.querySelector("[data-cx-rd]");
    if (rd && el.classList.contains("sta2e-chx")) rd.innerHTML = el.dataset.cxDefault ?? "";
  });
}

async function onClick(hud, ev) {
  const t = ev.target.closest("[data-cx],[data-cx-mode],[data-cx-st],[data-cx-task],[data-cx-key],[data-cx-go],[data-cx-fire],[data-cx-salvo],[data-cx-stun],[data-cx-thr],[data-cx-unassist],[data-cx-sys],[data-cx-stat]");
  if (!t || t.disabled) return;
  const cx = stateOf(hud);
  const token = hud._token;
  const actor = token?.actor;
  if (!actor) return;
  const C = hud.constructor;
  const d = t.dataset;
  ev.stopPropagation();

  if (d.cxMode) {
    cx.mode = d.cxMode; cx.st = null; cx.sub = null;
    return hud._refresh();
  }
  if (d.cxSt) {
    cx.st = d.cxSt; cx.sub = null;
    return hud._refresh();
  }
  if (d.cxGo) {
    cx.sub = d.cxGo;
    return hud._refresh();
  }
  if (d.cxSys) return systemsAction(hud, actor, d);
  if (d.cxStat) return statusAction(hud, actor, d);
  if (d.cxSalvo) { cx.salvo = d.cxSalvo; return hud._refresh(); }
  if (d.cxStun)  { cx.stun = d.cxStun === "1"; return hud._refresh(); }

  if (d.cx) {
    switch (d.cx) {
      case "back":
        if (cx.sub?.startsWith("wpn:")) cx.sub = isShipActor(actor) ? "fire" : "ground-attack";
        else if (cx.sub) cx.sub = null;
        else cx.st = null;
        return hud._refresh();
      case "pin":
        hud._pinned = !hud._pinned;
        localStorage.setItem("sta2e-toolkit-combat-hud-pinned", hud._pinned ? "1" : "0");
        return hud._refresh();
      case "close":
        return hud.forceClose();
      case "npc":
        return hud._buildNpcToggle(actor).click();
      case "manifest":
        return hud._buildCrewManifestBtn(actor).click();
      case "breach": {
        if (!game.user.isGM) return;
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: "Clear Breach Warning?" },
          content: `<p>Mark the reactor as <strong>stabilized or ejected</strong>? This clears the breach warning.</p>`,
        });
        if (ok) { await C.setWarpBreachState(actor, false); hud._refresh(); }
        return;
      }
    }
    return;
  }

  if (d.cxThr) {
    const td = token.document;
    const cur = C.getNpcPersonalThreat(actor, td);
    await C.setNpcPersonalThreat(actor, td, Math.max(0, cur + Number(d.cxThr)));
    return hud._refresh();
  }

  if (d.cxUnassist) {
    const stationKey = findStationKey(actor, cx.st);
    const td = token.document;
    if (!stationKey || !td) return;
    const sid = stationKey.station.id;
    const all = td.getFlag(MODULE, "assistPending") ?? {};
    const cur = Array.isArray(all[sid]) ? all[sid] : [];
    const next = cur.filter((_, i) => i !== Number(d.cxUnassist));
    if (next.length) await td.update({ [`flags.${MODULE}.assistPending.${sid}`]: next });
    else await td.update({ [`flags.${MODULE}.assistPending.-=${sid}`]: null });
    return hud._refresh();
  }

  if (d.cxKey) {
    const stationKey = findStationKey(actor, cx.st);
    const action = { key: d.cxKey, actingActorId: stationKey?.seatActorId ?? undefined };
    return hud._handleQuickAction(action, stationKey?.station ?? null);
  }

  if (d.cxTask !== undefined) {
    const action = hud._cxActions?.[Number(d.cxTask)];
    if (!action) return;
    const sub = subOf(action);
    if (sub) { cx.sub = sub; return hud._refresh(); }
    if (action.key === "__cloak") return hud._handleCloakToggle(token);
    if (!isShipActor(actor)) return hud._handleQuickAction(action, null);
    const stationKey = findStationKey(actor, cx.st);
    const acting = stationKey?.seatActorId ? { ...action, actingActorId: stationKey.seatActorId } : action;
    return hud._handleQuickAction(acting, stationKey?.station ?? null);
  }

  if (d.cxFire && cx.sub?.startsWith("wpn:")) {
    const weaponId = cx.sub.slice(4);
    const weapon = actor.items.get(weaponId);
    if (!weapon) return;
    if (d.cxFire === "roll") return hud.triggerRingWeapon(token, weaponId);
    const isHit = d.cxFire === "hit";
    const needsMode = C._shipAreaSpreadModeInfo(weapon).needsMode;
    return hud.triggerHudHitMiss(token, weaponId, isHit, {
      salvoMode: needsMode ? cx.salvo : null,
      useStun: cx.stun,
    });
  }
}

/**
 * Re-render on what the console reads but the classic HUD never watched: the
 * turn budget (combatant flags), the round, and the user's targets.
 */
export function registerConsoleHudHooks() {
  const redraw = () => {
    const hud = game.sta2eToolkit?.combatHud;
    if (!hud?._el || !hud._token || hud._el.style.display === "none") return;
    if (!hud._el.classList.contains("sta2e-chx")) return;
    try { hud._refresh(); } catch (err) { console.error("STA2e Toolkit | Combat HUD console:", err); }
  };
  let queued = false;
  const soon = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; redraw(); });
  };
  Hooks.on("updateCombatant", soon);
  Hooks.on("updateCombat", soon);
  Hooks.on("targetToken", soon);
}
