/**
 * sta2e-toolkit | momentum-spend.js
 *
 * Multi-bucket momentum/threat spending panel for combat chat cards.
 * Tracks floating momentum (overflow from the triggering roll), bonus
 * momentum (manual input + auto from the Intense / Patient species
 * abilities and other talents), Versatile
 * X bonus momentum (ship weapons), and the shared pool — and auto-deducts
 * in that order when the user spends on Extra Damage, Devastating Attack,
 * Secondary Target, or Persistent Rounds.
 *
 * Trait creation is deliberately NOT a row here — it lives on the Momentum
 * Overflow Tracker card (`momentum-tracker.js`), which actually builds the
 * trait rather than just charging for it.
 *
 * Plumbed in via:
 *   - Damage-card builders stamp `flags.sta2e-toolkit.spendContext` on the
 *     ChatMessage carrying { floatingMomentum, qualities, scope,
 *     attackerIsNpc, attackerActorId, attackerTokenId, intenseTalentBonus,
 *     chiefTacticalOfficer }.
 *   - The `renderChatMessageHTML` hook in `wireSpendPanels` injects the
 *     panel UI above the existing damage controls.
 *   - The Apply Damage button consumes the spend before invoking
 *     CombatHUD.applyDamage.
 */

import { getLcTokens } from "./lcars-theme.js";
import { tosifyBodyHtml, tngBodyHtml, entBodyHtml, klingonBodyHtml, romulanBodyHtml } from "./chat-card-frame.js";
import {
  readPool as _readPool,
  poolLimit as _poolLimit,
  setPool as _setPool,
} from "./pool-service.js";

const MODULE = "sta2e-toolkit";

// ─── Pool R/W (shared with npc-roller) ───────────────────────────────────────

export function readPool(key) {
  return _readPool(key);
}
export function poolLimit(key) {
  return _poolLimit(key);
}
export async function writePool(key, v, options = {}) {
  return _setPool(key, v, { source: "toolkit", ...options });
}

// ─── Species ability detection (Intense / Patient) ───────────────────────────

/**
 * Item-name normaliser shared by every species-ability check here.
 * Mirrors `normalizeTalentName` in npc-roller.js — kept local rather than
 * imported because npc-roller.js already imports this module.
 */
function normalizeTalentName(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

function actorHasNamedAbility(actor, names) {
  if (!actor?.items) return false;
  for (const item of actor.items) {
    if (names.includes(normalizeTalentName(item.name))) return true;
  }
  return false;
}

const INTENSE_TALENT_NAMES = [
  "intense",
  "intense (andorian)",
  "intense (andorian species ability)",
  "intense (species ability)",
];

const PATIENT_TALENT_NAMES = [
  "patient",
  "patient (trill)",
  "patient (trill species ability)",
  "patient (species ability)",
];

export function actorHasIntenseTalent(actor) {
  return actorHasNamedAbility(actor, INTENSE_TALENT_NAMES);
}

export function actorHasPatientTalent(actor) {
  return actorHasNamedAbility(actor, PATIENT_TALENT_NAMES);
}

const THREAT_SLOT_TYPES = new Set(["threat", "poolThreat", "personalThreat"]);
const MOMENTUM_SLOT_TYPES = new Set(["momentum"]);

/**
 * Extra d20s actually PAID for by the coins sitting in `slots`.
 *
 * Extra-d20 cost is cumulative: 1 / 3 / 6 coins for the 1st / 2nd / 3rd extra
 * die (0 / 2 / 5 when the first extra die is free). The free die is NOT counted
 * here — no resource bought it.
 *
 * The thresholds live in `extraDieThresholds` below; keep that in lockstep with
 * `_calcDiceFromSlots` (npc-roller.js) and its reverse map in the quick-fill
 * slider.
 *
 * @param {Array<string|null>} slots - Payment slot array; nulls are empty slots.
 * @param {boolean} hasFreeExtraDie
 * @returns {number} 0-3
 */
export function paidExtraDiceFromSlots(slots = [], hasFreeExtraDie = false) {
  const filled = (Array.isArray(slots) ? slots : []).filter(s => s != null).length;
  return extraDieThresholds(hasFreeExtraDie).reduce((n, t) => n + (filled >= t ? 1 : 0), 0);
}

/**
 * Cumulative coin cost of the 1st / 2nd / 3rd PAID extra d20.
 *
 * Sole owner of the table inside this module — `paidExtraDiceFromSlots` and
 * `momentumFundedExtraDice` both read it here. Keep in lockstep with
 * `_calcDiceFromSlots` and the quick-fill `coinsFor` map (npc-roller.js).
 */
function extraDieThresholds(hasFreeExtraDie = false) {
  return hasFreeExtraDie ? [2, 5] : [1, 3, 6];
}

/**
 * Extra d20s whose own cost segment contains at least one Momentum coin.
 *
 * Because the cost is cumulative, each purchased die owns a contiguous run of
 * payment slots — die 1 costs slot 0, die 2 costs slots 1-2, die 3 costs slots
 * 3-5 (or 0-1 / 2-4 when the first extra die is free). A die counts only when
 * a Momentum coin sits in ITS run, so a mixed payment prorates:
 *
 *   [M][M M][T T T]  → 2   (3 Momentum + 3 Threat buys 3 dice, 2 of them Momentum-funded)
 *   [M][M M][M T T]  → 3   (4 Momentum + 2 Threat buys 3 dice, all 3 Momentum-funded)
 *
 * Slots are compacted first so sparse placement can't shift the segments.
 *
 * @param {Array<string|null>} slots
 * @param {boolean} hasFreeExtraDie
 * @returns {number} 0-3
 */
export function momentumFundedExtraDice(slots = [], hasFreeExtraDie = false) {
  const coins = (Array.isArray(slots) ? slots : []).filter(s => s != null);
  let count = 0;
  let start = 0;
  for (const threshold of extraDieThresholds(hasFreeExtraDie)) {
    if (coins.length < threshold) break;
    if (coins.slice(start, threshold).some(s => MOMENTUM_SLOT_TYPES.has(s))) count++;
    start = threshold;
  }
  return count;
}

/**
 * Andorian Intense species ability: on a successful task, bonus Momentum equals
 * the number of extra d20s purchased — not the number of coins spent — provided
 * at least one Threat coin funded the purchase. Momentum may cover the rest of
 * the cost without reducing the bonus (e.g. 2 Threat + 1 Momentum buys the 2nd
 * extra die and still grants 2). The bonus may not be saved to the pool.
 *
 * @param {object}  ctx
 * @param {Array}   ctx.slots - state.paymentSlots / payload.paymentSlots.
 * @param {boolean} ctx.hasFreeExtraDie
 * @param {boolean} ctx.passed - Task succeeded.
 * @param {Actor|null} ctx.actor - The Actor document to test for the talent.
 * @returns {number} 0-3
 */
export function intenseBonusMomentum({ slots = [], hasFreeExtraDie = false, passed = false, actor = null } = {}) {
  if (!passed || !actor || !actorHasIntenseTalent(actor)) return 0;
  const list = Array.isArray(slots) ? slots : [];
  if (!list.some(s => THREAT_SLOT_TYPES.has(s))) return 0;
  return paidExtraDiceFromSlots(list, hasFreeExtraDie);
}

/**
 * Trill Patient species ability: on a successful task, bonus Momentum equals
 * the number of extra d20s that Momentum actually paid for. Unlike Intense
 * this PRORATES — a Threat-funded die in the same purchase does not count.
 * The bonus may not be saved to the pool.
 *
 * @param {object}  ctx
 * @param {Array}   ctx.slots - state.paymentSlots / payload.paymentSlots.
 * @param {boolean} ctx.hasFreeExtraDie
 * @param {boolean} ctx.passed - Task succeeded.
 * @param {Actor|null} ctx.actor - The Actor document to test for the ability.
 * @returns {number} 0-3
 */
export function patientBonusMomentum({ slots = [], hasFreeExtraDie = false, passed = false, actor = null } = {}) {
  if (!passed || !actor || !actorHasPatientTalent(actor)) return 0;
  return momentumFundedExtraDice(slots, hasFreeExtraDie);
}

/**
 * Total non-bankable bonus Momentum from extra-d20 species abilities.
 *
 * This is the entry point every roll path should call — never Intense or
 * Patient alone. A mixed-heritage actor carrying both abilities can pay with
 * both currencies and satisfy each trigger, so the sum is capped at the number
 * of extra d20s actually purchased: the bonus can never exceed the dice bought.
 *
 * @param {object}  ctx - Same shape as intenseBonusMomentum / patientBonusMomentum.
 * @returns {number} 0-3
 */
export function speciesExtraDieBonusMomentum({ slots = [], hasFreeExtraDie = false, passed = false, actor = null } = {}) {
  const ctx = { slots, hasFreeExtraDie, passed, actor };
  const total = intenseBonusMomentum(ctx) + patientBonusMomentum(ctx);
  if (total <= 0) return 0;
  return Math.min(paidExtraDiceFromSlots(slots, hasFreeExtraDie), total);
}

// ─── Spend-context construction ──────────────────────────────────────────────

/**
 * Build the spendContext flag payload for a damage card.
 * @param {object} ctx
 * @param {number} ctx.floatingMomentum - Overflow successes from the triggering roll.
 * @param {object} ctx.qualities - Weapon qualities relevant to spend rules.
 * @param {"ship"|"ground"} ctx.scope
 * @param {boolean} ctx.attackerIsNpc - NPC attackers spend Threat by default.
 * @param {string|null} [ctx.attackerActorId]
 * @param {string|null} [ctx.attackerTokenId]
 * @param {number} [ctx.intenseTalentBonus] - Pre-computed Andorian Intense bonus.
 * @param {boolean} [ctx.chiefTacticalOfficer] - Attacker's Tactical officer has the
 *   Chief Tactical Officer role ability: −1 to the bonus-damage cost. Kept at the
 *   top level rather than inside `qualities` because it is an officer ability, not
 *   a weapon quality.
 */
export function makeSpendContext({
  floatingMomentum = 0,
  qualities = {},
  scope = "ship",
  attackerIsNpc = false,
  attackerActorId = null,
  attackerTokenId = null,
  intenseTalentBonus = 0,
  trackerMessageId = null,
  momentumPool = null,
  chiefTacticalOfficer = false,
} = {}) {
  return {
    floatingMomentum: Math.max(0, floatingMomentum | 0),
    qualities: {
      intense:   !!qualities.intense,
      area:      !!qualities.area,
      spread:    !!qualities.spread,
      piercing:  !!qualities.piercing,
      depleting: !!qualities.depleting,
      persistent: !!qualities.persistent,
      versatile: Math.max(0, (qualities.versatile | 0) || 0),
      isShip:    scope === "ship",
    },
    scope,
    attackerIsNpc: !!attackerIsNpc,
    attackerActorId: attackerActorId ?? null,
    attackerTokenId: attackerTokenId ?? null,
    intenseTalentBonus: Math.max(0, intenseTalentBonus | 0),
    trackerMessageId: trackerMessageId ?? null,
    // Keep "momentum" as well as "alliedNpcMomentum": an allied NPC flagged to
    // draw on the player's pool resolves to "momentum", and flattening that to
    // null made the fallbacks below re-derive from attackerIsNpc and bill
    // Threat. "threat" still normalizes to null — that's the non-allied default.
    momentumPool: (momentumPool === "alliedNpcMomentum" || momentumPool === "momentum")
      ? momentumPool
      : null,
    chiefTacticalOfficer: !!chiefTacticalOfficer,
  };
}

/**
 * Read live `{ float, bonus, versatile, pool, messageId }` from a tracker
 * chat message. If `messageId` is null, falls back to the most-recent active
 * tracker for `attackerActorId`. Returns zeros if no tracker is found.
 */
export function readTrackerState(messageId, attackerActorId = null) {
  let msg = messageId ? (game.messages?.get?.(messageId) ?? null) : null;
  if (!msg && attackerActorId) {
    // Fallback: find the most-recent un-dismissed tracker for the attacker.
    // Needed for player-driven attacks where the tracker is created via
    // socket round-trip and the originating client never had the message ID.
    const msgs = game.messages?.contents ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const t = msgs[i].getFlag(MODULE, "overflowTracker");
      if (!t || t.ownerActorId !== attackerActorId) continue;
      if ((t.float | 0) <= 0 && (t.bonus | 0) <= 0 && (t.versatile | 0) <= 0) continue;
      msg = msgs[i];
      break;
    }
  }
  if (!msg) return { float: 0, bonus: 0, versatile: 0, pool: null, messageId: null };
  const t = msg.getFlag(MODULE, "overflowTracker");
  if (!t) return { float: 0, bonus: 0, versatile: 0, pool: null, messageId: null };
  return {
    float:     Math.max(0, t.float | 0),
    bonus:     Math.max(0, t.bonus | 0),
    versatile: Math.max(0, t.versatile | 0),
    pool:      t.pool ?? null,
    messageId: msg.id,
  };
}

// ─── Cost rules ──────────────────────────────────────────────────────────────

/**
 * Momentum per point of bonus damage. Intense and Depleting each halve the
 * base cost; Chief Tactical Officer takes another 1 off. The two do not stack
 * and the cost never drops below 1 — a free point of damage is never correct.
 */
function extraDamageCost(qualities, hasChiefTactical = false) {
  const base = (qualities.depleting || qualities.intense) ? 1 : 2;
  return (hasChiefTactical && qualities.isShip) ? Math.max(1, base - 1) : base;
}
function devastatingCost(qualities) { return qualities.spread ? 1 : 2; }
const SECONDARY_TARGET_COST = 1;
const PERSISTENT_ROUND_COST = 1;

// ─── Panel HTML ──────────────────────────────────────────────────────────────

function getLC() {
  try { return getLcTokens() ?? {}; } catch { return {}; }
}

function lcars() {
  const LC = getLC();
  return {
    bg:        LC.bg        ?? "#000",
    panel:     LC.panel     ?? "#111",
    border:    LC.border    ?? "#ff9900",
    borderDim: LC.borderDim ?? "#664400",
    text:      LC.text      ?? "#ffcc66",
    textDim:   LC.textDim   ?? "#aa7700",
    textBright:LC.textBright?? "#ffe9b8",
    primary:   LC.primary   ?? "#ff9900",
    secondary: LC.secondary ?? "#cc88ff",
    tertiary:  LC.tertiary  ?? "#ffcc66",
    green:     LC.green     ?? "#66ff99",
    red:       LC.red       ?? "#ff5555",
    yellow:    LC.yellow    ?? "#ffcc44",
    font:      LC.font      ?? "var(--font-primary)",
  };
}

/**
 * Build the spend panel HTML for a single damage card target.
 * Inserted above the existing `.sta2e-damage-controls` block.
 *
 * Encodes spendContext into a data attribute so the wire-up handler can
 * mutate the sibling `sta2e-extra-damage` input + payload on apply.
 */
function buildSpendPanelHtml(spendCtx, targetTokenId, { isSecondaryAreaTarget = false } = {}) {
  const LC = lcars();
  const q = spendCtx.qualities;
  // Area: 1 Momentum per target beyond the first. Ground attacks damage every
  // token the attacker targeted, so each target row past the first carries its
  // own Area cost — pay only for the ones you actually apply. Ship attacks
  // never reach this (their spend context hardcodes `area: false`); secondary
  // ships are picked on the card and charged by _applyAreaSecondaryTargets.
  const areaSecondaryCost = (q.area && isSecondaryAreaTarget) ? SECONDARY_TARGET_COST : 0;
  const showPersistent  = q.isShip && q.persistent;
  const hasChiefTactical = !!spendCtx.chiefTacticalOfficer && q.isShip;
  const extraCost = extraDamageCost(q, hasChiefTactical);
  const groundMax = !q.isShip ? 2 : null;

  // Any resolved momentumPool means an allied NPC with a designated pool, so the
  // Momentum side is the default even though the attacker is an NPC.
  const sourceDefault = spendCtx.momentumPool ? "momentum" : (spendCtx.attackerIsNpc ? "threat" : "momentum");
  const momentumLabel = spendCtx.momentumPool === "alliedNpcMomentum" ? "ALLY" : "MOM";

  // Live tracker state — try by explicit messageId first, then fall back to
  // most-recent active tracker for the attacker (handles player-driven
  // attacks where socket round-trip leaves the original messageId unknown).
  const tracker = readTrackerState(spendCtx.trackerMessageId, spendCtx.attackerActorId);
  const floating = tracker.float || spendCtx.floatingMomentum || 0;
  const intenseBonus = tracker.bonus || spendCtx.intenseTalentBonus || 0;
  const versatile = tracker.versatile || q.versatile || 0;

  // Compact data blob for the wire-up
  const dataBlob = encodeURIComponent(JSON.stringify({
    ctx: spendCtx,
    targetTokenId,
    sourceDefault,
    extraCost,
    areaSecondaryCost,
    persistentCost: PERSISTENT_ROUND_COST,
    groundMax,
  }));

  const labelStyle = `font-size:9px;color:${LC.textDim};text-transform:uppercase;letter-spacing:0.08em;font-family:${LC.font};`;
  const chipStyle = (active) => `display:inline-block;padding:1px 5px;border:1px solid ${active ? LC.primary : LC.borderDim};border-radius:2px;color:${active ? LC.primary : LC.textDim};background:${active ? "rgba(255,153,0,0.08)" : "transparent"};font-size:9px;font-family:${LC.font};letter-spacing:0.06em;`;
  const inputStyle = `width:38px;padding:1px 3px;background:${LC.bg};border:1px solid ${LC.border};border-radius:2px;color:${LC.text};font-size:11px;text-align:center;font-family:${LC.font};`;

  const rowBase = (key, label, costLabel, max = null, visible = true) => `
    <div class="sta2e-spend-row" data-key="${key}" style="display:${visible ? "flex" : "none"};align-items:center;gap:4px;margin-top:2px;">
      <label style="${labelStyle}flex:1;">${label}</label>
      <span style="${labelStyle}">${costLabel}</span>
      <input class="sta2e-spend-input" data-key="${key}" type="number" min="0" ${max !== null ? `max="${max}"` : ""} value="0" style="${inputStyle}"/>
    </div>`;

  // Bonus damage gets a slider instead of a number box — its ceiling is what
  // the crew can actually pay for, recomputed live in `recomputeSpend`.
  const stepStyle = `width:20px;padding:0;line-height:16px;background:rgba(255,153,0,0.10);border:1px solid ${LC.border};border-radius:2px;color:${LC.primary};font-size:12px;font-weight:700;cursor:pointer;font-family:${LC.font};`;
  const rowSlider = (key, label, costLabel) => `
    <div class="sta2e-spend-row sta2e-spend-row-slider" data-key="${key}" style="margin-top:3px;">
      <div style="display:flex;align-items:center;gap:4px;">
        <label style="${labelStyle}flex:1;">${label}</label>
        <span class="sta2e-spend-cost-label" style="${labelStyle}">${costLabel}</span>
      </div>
      <div style="display:flex;align-items:center;gap:5px;margin-top:2px;">
        <button type="button" class="sta2e-spend-step" data-key="${key}" data-delta="-1" style="${stepStyle}">−</button>
        <input class="sta2e-spend-slider" data-key="${key}" type="range" min="0" max="0" step="1" value="0"
          style="flex:1;min-width:60px;accent-color:${LC.primary};cursor:pointer;"/>
        <button type="button" class="sta2e-spend-step" data-key="${key}" data-delta="1" style="${stepStyle}">+</button>
        <strong class="sta2e-spend-slider-val" style="min-width:14px;text-align:center;font-size:12px;color:${LC.tertiary};font-family:${LC.font};">0</strong>
      </div>
      <div class="sta2e-spend-slider-readout" style="${labelStyle}margin-top:2px;">COST 0 · TOTAL —</div>
    </div>`;

  return `
  <div class="sta2e-spend-panel" data-spend="${dataBlob}" style="margin-top:5px;padding:5px 6px;border:1px solid ${LC.borderDim};border-radius:2px;background:rgba(255,153,0,0.03);">
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px;align-items:center;">
      <span style="${labelStyle}">SPEND:</span>
      <span class="sta2e-spend-chip" data-bucket="floating" style="${chipStyle(floating > 0)}" title="Floating Momentum — overflow that didn't fit in the pool. Spend on this action or it's lost.">FLOAT <strong class="sta2e-spend-chip-val sta2e-spend-float-val">${floating}</strong></span>
      <span class="sta2e-spend-chip" data-bucket="pool" data-source="momentum" style="${chipStyle(false)}" title="${spendCtx.momentumPool === "alliedNpcMomentum" ? "Allied NPC Momentum pool" : "Group Momentum pool"}">${momentumLabel} <strong class="sta2e-spend-pool-mom">${readPool(spendCtx.momentumPool ?? "momentum")}</strong></span>
      <span class="sta2e-spend-chip" data-bucket="pool" data-source="threat" style="${chipStyle(false)}" title="Threat pool">THR <strong class="sta2e-spend-pool-thr">${readPool("threat")}</strong></span>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px;align-items:center;">
      <span class="sta2e-spend-chip" data-bucket="bonus" style="${chipStyle(intenseBonus > 0)}" title="Bonus momentum (e.g. talents, advantages, species abilities such as Andorian Intense or Trill Patient). Cannot be saved to pool. Edits sync to the Overflow Tracker.">BONUS <input class="sta2e-spend-bonus-input" type="number" min="0" value="${intenseBonus}" style="${inputStyle}width:36px;margin-left:3px;"/></span>
      ${versatile > 0 ? `<span class="sta2e-spend-chip" data-bucket="versatile" style="${chipStyle(true)}" title="Versatile X bonus momentum — only Extra Damage or Devastating Attack.">VERSATILE <strong class="sta2e-spend-chip-val">${versatile}</strong></span>` : ""}
      ${hasChiefTactical ? `<span class="sta2e-spend-chip" data-bucket="cto" style="${chipStyle(true)}" title="Chief Tactical Officer — bonus damage costs 1 less Momentum. Does not stack with Intense or Depleting, and never drops below 1.">CTO −1</span>` : ""}
    </div>
    <div class="sta2e-spend-row sta2e-spend-row-fixed" data-key="areaSecondary"
      style="display:none;align-items:center;gap:4px;margin-top:2px;"
      title="Area: ${SECONDARY_TARGET_COST} ${sourceDefault === "threat" ? "Threat" : "Momentum"} for each target beyond the first. Charged when this damage is applied.">
      <label class="sta2e-spend-area-label" style="${labelStyle}flex:1;">Secondary Target (Area)</label>
      <span style="${labelStyle}">${SECONDARY_TARGET_COST} each</span>
      <strong class="sta2e-spend-area-cost" style="min-width:38px;text-align:center;font-size:11px;color:${LC.primary};font-family:${LC.font};">0</strong>
    </div>
    <div class="sta2e-spend-row sta2e-spend-row-fixed" data-key="squadExtra"
      style="display:none;align-items:center;gap:4px;margin-top:2px;"
      title="Attacking a squad: 2 ${sourceDefault === "threat" ? "Threat" : "Momentum"} for each more member hit (1 with Area). Charged when this damage is applied.">
      <label class="sta2e-spend-squad-label" style="${labelStyle}flex:1;">Squad Member Hit</label>
      <strong class="sta2e-spend-squad-cost" style="min-width:38px;text-align:center;font-size:11px;color:${LC.primary};font-family:${LC.font};">0</strong>
    </div>
    ${rowSlider("extraDamage", `Extra Damage Die${groundMax ? ` (max ${groundMax})` : ""}`, `${extraCost}/die`)}
    ${rowBase("persistent",   `Persistent Rounds`,                                           `${PERSISTENT_ROUND_COST}/round`, 3, showPersistent)}
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px;gap:6px;flex-wrap:wrap;">
      <div style="display:flex;gap:6px;align-items:center;">
        <label style="${labelStyle}">Source:</label>
        <label style="font-size:10px;color:${LC.text};font-family:${LC.font};cursor:pointer;">
          <input type="radio" name="sta2e-spend-src-${targetTokenId}" class="sta2e-spend-source" value="momentum" ${sourceDefault === "momentum" ? "checked" : ""}/> Momentum
        </label>
        <label style="font-size:10px;color:${LC.text};font-family:${LC.font};cursor:pointer;">
          <input type="radio" name="sta2e-spend-src-${targetTokenId}" class="sta2e-spend-source" value="threat" ${sourceDefault === "threat" ? "checked" : ""}/> Threat
        </label>
      </div>
      <div class="sta2e-spend-tally" style="${labelStyle}">F:0 · B:0 · V:0 · P:0</div>
    </div>
  </div>`;
}

// ─── Wire-up ─────────────────────────────────────────────────────────────────

function recomputeSpend(panelEl) {
  const blob = JSON.parse(decodeURIComponent(panelEl.dataset.spend));
  const ctx = blob.ctx;
  const q = ctx.qualities;

  const getQty = (key) => {
    const inp = panelEl.querySelector(`.sta2e-spend-input[data-key="${key}"], .sta2e-spend-slider[data-key="${key}"]`);
    return Math.max(0, parseInt(inp?.value ?? "0") || 0);
  };
  const bonusInput = panelEl.querySelector(".sta2e-spend-bonus-input");
  const bonusAvail = Math.max(0, parseInt(bonusInput?.value ?? "0") || 0);

  // Live tracker state — re-read each recompute so chips reflect any
  // decrements from other spend events on the same tracker. Falls back to
  // actor-id lookup if the explicit messageId was unknown at card-build time.
  const tracker = readTrackerState(ctx.trackerMessageId, ctx.attackerActorId);
  const floatAvail = tracker.float || ctx.floatingMomentum || 0;
  const bonusFromTracker = tracker.bonus || 0;
  const versatileAvail = tracker.versatile || ctx.qualities.versatile || 0;
  // Bonus input may have been edited up from the tracker's seed value.
  const bonusAvailEffective = Math.max(bonusAvail, bonusFromTracker);

  const sourceChoice = panelEl.querySelector(".sta2e-spend-source:checked")?.value ?? blob.sourceDefault;
  const source = sourceChoice === "momentum" ? (ctx.momentumPool ?? "momentum") : sourceChoice;
  const poolAvail = readPool(source);

  // ── Bonus-damage slider ceiling ────────────────────────────────────────────
  // The slider can never be dragged past what the crew can actually pay for,
  // which is what makes the Chief Tactical Officer spend "repeatable up to
  // available Momentum". Versatile only funds bonus damage; the other rows
  // draw on the general buckets first, so they shrink the ceiling.
  // Fixed, non-negotiable costs compete with the slider for the same buckets.
  const areaSecondaryCost = areaSecondaryCostFor(panelEl, blob, q);
  const squad = squadExtraCostFor(panelEl);
  const otherCost = areaSecondaryCost
                  + squad.cost
                  + getQty("persistent") * blob.persistentCost;

  const squadRow = panelEl.querySelector('.sta2e-spend-row[data-key="squadExtra"]');
  if (squadRow) {
    squadRow.style.display = squad.cost > 0 ? "flex" : "none";
    const costEl = squadRow.querySelector(".sta2e-spend-squad-cost");
    if (costEl) costEl.textContent = String(squad.cost);
    const labelEl = squadRow.querySelector(".sta2e-spend-squad-label");
    if (labelEl) labelEl.textContent = squad.count > 1 ? `Squad Members Hit × ${squad.count}` : "Squad Member Hit";
  }

  // Reflect the Area cost in the panel so it is never a hidden charge.
  const areaRow = panelEl.querySelector('.sta2e-spend-row[data-key="areaSecondary"]');
  if (areaRow) {
    areaRow.style.display = areaSecondaryCost > 0 ? "flex" : "none";
    const costEl = areaRow.querySelector(".sta2e-spend-area-cost");
    if (costEl) costEl.textContent = String(areaSecondaryCost);
    const labelEl = areaRow.querySelector(".sta2e-spend-area-label");
    if (labelEl) {
      labelEl.textContent = areaSecondaryCost > 1
        ? `Secondary Targets (Area) × ${areaSecondaryCost / SECONDARY_TARGET_COST}`
        : "Secondary Target (Area)";
    }
  }
  const generalAvail = floatAvail + bonusAvailEffective + poolAvail;
  const affordableFor = versatileAvail + Math.max(0, generalAvail - otherCost);
  let sliderMax = Math.floor(affordableFor / Math.max(1, blob.extraCost));
  if (blob.groundMax !== null) sliderMax = Math.min(blob.groundMax, sliderMax);

  const slider = panelEl.querySelector('.sta2e-spend-slider[data-key="extraDamage"]');
  if (slider) {
    slider.max = String(sliderMax);
    // Clamp down when the ceiling drops (source switched, bonus lowered,
    // another row bought). The browser does not do this for us.
    if ((parseInt(slider.value) || 0) > sliderMax) slider.value = String(sliderMax);
  }

  // Per-spend cost & versatile-eligibility. `areaSecondary` is a fixed 1 for
  // every target past the first on an Area attack — no quantity to choose.
  const spends = [
    { key: "extraDamage",   qty: getQty("extraDamage"), cost: blob.extraCost,      versatileOk: true },
    { key: "areaSecondary", qty: areaSecondaryCost > 0 ? 1 : 0, cost: areaSecondaryCost, versatileOk: false },
    { key: "squadExtra",    qty: squad.cost > 0 ? 1 : 0,        cost: squad.cost,        versatileOk: false },
    { key: "persistent",    qty: getQty("persistent"),  cost: blob.persistentCost, versatileOk: false },
  ];

  let needVersatile = 0;
  let needGeneral = 0;
  for (const s of spends) {
    const total = s.qty * s.cost;
    if (s.versatileOk) needVersatile += total;
    else                needGeneral  += total;
  }

  // Consume order: versatile (eligible only) → tracker float → bonus → pool
  let versatileUsed = Math.min(versatileAvail, needVersatile);
  let remainingVersatileNeed = needVersatile - versatileUsed;
  let remaining = remainingVersatileNeed + needGeneral;

  const floatingUsed = Math.min(floatAvail, remaining);
  remaining -= floatingUsed;

  const bonusUsed = Math.min(bonusAvailEffective, remaining);
  remaining -= bonusUsed;

  const poolUsed = Math.min(poolAvail, remaining);
  remaining -= poolUsed;

  // Update FLOAT chip display so users see live tracker state
  const floatChipVal = panelEl.querySelector(".sta2e-spend-float-val");
  if (floatChipVal) floatChipVal.textContent = String(floatAvail);

  // ── Slider readout: cost only. The card's own Extra/Total boxes show what
  // the target ends up taking, so repeating it here would just duplicate it.
  const extraDice = spends.find(s => s.key === "extraDamage").qty;
  const sliderVal = panelEl.querySelector(".sta2e-spend-slider-val");
  if (sliderVal) sliderVal.textContent = String(extraDice);
  const readout = panelEl.querySelector(".sta2e-spend-slider-readout");
  if (readout) {
    const poolWord = source === "threat" ? "THREAT" : (ctx.momentumPool === "alliedNpcMomentum" ? "ALLY MOM" : "MOM");
    readout.textContent = `COST ${extraDice * blob.extraCost} ${poolWord}`;
  }

  const tally = panelEl.querySelector(".sta2e-spend-tally");
  if (tally) {
    const insufficient = remaining > 0;
    tally.textContent = `F:${floatingUsed} · B:${bonusUsed} · V:${versatileUsed} · P:${poolUsed}${insufficient ? ` · NEED ${remaining}` : ""}`;
    tally.style.color = insufficient ? (getLC().red ?? "#ff5555") : (getLC().textDim ?? "#aa7700");
  }

  // Tracker pool fallback: if no tracker was found, derive pool from the
  // attacker's side (NPC=threat, PC=momentum) so floating spends still
  // deduct from the correct world pool.
  const trackerPool = tracker.pool ?? (ctx.attackerIsNpc && !ctx.momentumPool ? "threat" : (ctx.momentumPool ?? "momentum"));

  return {
    spends,
    versatileUsed,
    floatingUsed,
    bonusUsed,
    poolUsed,
    source,
    trackerMessageId: tracker.messageId ?? ctx.trackerMessageId ?? null,
    trackerPool,
    // Bonus draw is decremented from the tracker only up to the seeded amount;
    // any spent over the seed came from the user's manual top-up (no tracker).
    bonusFromTrackerSpent: Math.min(bonusUsed, bonusFromTracker),
    insufficient: remaining > 0,
    extraDice,
    areaSecondaryCost,
    squadExtraCost: squad.cost,
    persistentRounds: spends.find(s => s.key === "persistent").qty,
  };
}

/** The damage-card controls block this panel was injected above. */
function siblingControls(panelEl) {
  return panelEl.parentElement?.querySelector(".sta2e-damage-controls, .sta2e-ground-controls, .sta2e-object-controls") ?? null;
}

/**
 * Momentum owed for Area secondary targets on this row — 1 each.
 *
 * Both scopes carry a live checkbox list of additional targets in the primary's
 * zone, so the ticked count is read from the DOM rather than the spend context:
 * it changes after the card was built.
 *
 * Ground adds a second, non-overlapping source. Every token the attacker
 * targeted directly already has its own damage row, and each row past the first
 * owes a flat 1 fixed at panel-build time. Those tokens are excluded from the
 * picker (see `_getGroundAreaSecondaryTargets`), so the two never double-bill
 * the same character and simply sum.
 */
function areaSecondaryCostFor(panelEl, blob, qualities) {
  const controls = siblingControls(panelEl);
  const checked = controls?.querySelectorAll(".sta2e-main-area-target:checked, .sta2e-ground-area-target:checked").length ?? 0;
  const picked = checked * SECONDARY_TARGET_COST;
  if (qualities.isShip) return picked;
  return picked + Math.max(0, Number(blob.areaSecondaryCost) || 0);
}

/**
 * Momentum owed for squad members the hit is carried on to: each ticked
 * `.sta2e-squad-hit` box costs its own `data-cost` (2, or 1 with Area). A
 * member also ticked in the Area list is hit (and paid) once, there.
 */
function squadExtraCostFor(panelEl) {
  const controls = siblingControls(panelEl);
  if (!controls) return { cost: 0, count: 0 };
  const area = new Set(Array.from(controls.querySelectorAll(".sta2e-main-area-target:checked, .sta2e-ground-area-target:checked"))
    .map(inp => inp.value));
  let cost = 0, count = 0;
  controls.querySelectorAll(".sta2e-squad-hit:checked").forEach(inp => {
    if (area.has(inp.value)) return;
    count++;
    cost += Math.max(1, Number(inp.dataset.cost) || 2);
  });
  return { cost, count };
}

/**
 * Wire the spend panel inside an already-rendered chat message.
 * Called from the renderChatMessageHTML hook.
 */
export function wireSpendPanel(html) {
  const panels = html.querySelectorAll(".sta2e-spend-panel");
  if (!panels.length) return;

  panels.forEach(panel => {
    if (panel.dataset.wired === "1") return;
    panel.dataset.wired = "1";

    // Stop drag/click bubbling on inputs/labels (chat messages eat input)
    panel.querySelectorAll("input,label,button,.sta2e-spend-chip").forEach(el => {
      el.addEventListener("mousedown", e => e.stopPropagation());
      el.addEventListener("click",     e => e.stopPropagation());
    });

    const update = () => {
      const result = recomputeSpend(panel);
      // Sync the legacy adjustment input below us so existing payload logic
      // still applies the bonus to finalDamage / potency.
      // Ship damage card → `.sta2e-damage-controls` + `.sta2e-extra-damage` + `.sta2e-apply-damage`
      // Ground damage card → `.sta2e-ground-controls` + `.sta2e-ground-adj` + `.sta2e-apply-injury`
      const controls = siblingControls(panel);
      const extraInput = controls?.querySelector(".sta2e-extra-damage, .sta2e-ground-adj, .sta2e-object-adj");
      const applyBtn = controls?.querySelector(".sta2e-apply-damage, .sta2e-apply-injury, .sta2e-apply-object");
      if (extraInput) {
        // Extra dice + devastating (Devastating ≈ +Vicious 1 / High Yield equivalent).
        // For ship Devastating we set the highYield flag on the payload; the die
        // count itself stays at extraDice. For ground we treat Devastating as +X
        // damage equal to the weapon's stress severity bump — handled at apply.
        const newExtra = result.extraDice;
        if (extraInput.value !== String(newExtra)) {
          extraInput.value = String(newExtra);
          extraInput.dispatchEvent(new Event("input", { bubbles: false }));
        }
      }
      // Stash latest spend result on the apply button so click handler can read it.
      if (applyBtn) applyBtn.dataset.spendResult = encodeURIComponent(JSON.stringify(result));
      // Disable apply if insufficient
      if (applyBtn) {
        if (result.insufficient) {
          applyBtn.dataset.spendBlocked = "1";
          applyBtn.style.outline = `1px dashed ${lcars().red}`;
        } else {
          delete applyBtn.dataset.spendBlocked;
          applyBtn.style.outline = "";
        }
      }
    };

    // Sync the user-edited BONUS value back to the linked Momentum Overflow
    // Tracker so subsequent spends (Devastating Attack button, other actions
    // sharing the tracker) see the full bonus pool.
    const syncBonusToTracker = () => {
      try {
        const blob = JSON.parse(decodeURIComponent(panel.dataset.spend));
        const ctx = blob.ctx;
        const bonusInput = panel.querySelector(".sta2e-spend-bonus-input");
        const newBonus = Math.max(0, parseInt(bonusInput?.value ?? "0") || 0);
        const trackerLive = readTrackerState(ctx.trackerMessageId, ctx.attackerActorId);
        const targetId = trackerLive.messageId ?? ctx.trackerMessageId;
        if (!targetId) return;            // no tracker to sync to
        if (newBonus === trackerLive.bonus) return;
        if (game.user.isGM) {
          import("./momentum-tracker.js").then(mod =>
            mod.setTrackerBucket(targetId, { bonus: newBonus })
          ).catch(err => console.warn("STA2e Toolkit | setTrackerBucket error:", err));
        } else {
          game.socket.emit("module.sta2e-toolkit", {
            action: "setOverflowTrackerBucket",
            messageId: targetId,
            bonus: newBonus,
          });
        }
      } catch (err) { console.warn("STA2e Toolkit | syncBonusToTracker error:", err); }
    };

    // Bonus input → also push to tracker (debounced via change event)
    const bonusInput = panel.querySelector(".sta2e-spend-bonus-input");
    if (bonusInput) {
      bonusInput.addEventListener("change", syncBonusToTracker);
      bonusInput.addEventListener("blur",   syncBonusToTracker);
    }

    panel.querySelectorAll(".sta2e-spend-input,.sta2e-spend-slider,.sta2e-spend-bonus-input,.sta2e-spend-source")
      .forEach(el => {
        el.addEventListener("input",  update);
        el.addEventListener("change", update);
      });

    // −/+ buttons nudge the slider. recomputeSpend re-derives and enforces the
    // ceiling on every update, so clamping here only avoids a visible overshoot.
    panel.querySelectorAll(".sta2e-spend-step").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = panel.querySelector(`.sta2e-spend-slider[data-key="${btn.dataset.key}"]`);
        if (!target) return;
        // Refresh the ceiling first — pool/tracker state may have moved since
        // the card rendered, and a stale max of 0 would swallow the click.
        update();
        const delta = parseInt(btn.dataset.delta) || 0;
        const max = parseInt(target.max) || 0;
        target.value = String(Math.max(0, Math.min(max, (parseInt(target.value) || 0) + delta)));
        update();
      });
    });

    // Ship Area: the secondary-ship checkboxes live on the card, not in this
    // panel, but they drive a real Momentum cost — so the panel has to recompute
    // when they change. Spread/Area toggles clear the list, so watch them too.
    siblingControls(panel)
      ?.querySelectorAll(".sta2e-main-area-target, .sta2e-main-area-enabled, .sta2e-main-spread-enabled, .sta2e-squad-hit")
      .forEach(el => el.addEventListener("change", update));

    update();
  });
}

/**
 * Consume the spend recorded on an Apply Damage button before the damage is
 * applied. Returns true if the spend was consumed (or there was nothing to
 * spend); false if it was blocked due to insufficient pool.
 *
 * Players cannot write the world pool directly — for PC threat-generation
 * and PC momentum-spend, we route through a socket so the GM applies it.
 */
export async function consumeSpendForApply(btn) {
  const raw = btn?.dataset?.spendResult;
  if (!raw) return true;
  let result;
  try { result = JSON.parse(decodeURIComponent(raw)); }
  catch { return true; }

  if (result.insufficient) {
    ui.notifications?.warn("Insufficient Momentum/Threat for selected spends.");
    return false;
  }

  const {
    floatingUsed = 0,
    bonusUsed = 0,
    bonusFromTrackerSpent = 0,
    versatileUsed = 0,
    poolUsed = 0,
    source = "momentum",
    trackerMessageId = null,
    trackerPool = null,
  } = result;
  const totalSpent = floatingUsed + bonusUsed + versatileUsed + poolUsed;
  if (totalSpent === 0) return true;

  // Float in the tracker is overflow that didn't fit in the pool — spending it
  // does NOT decrement the pool (it was never banked there). It only decrements
  // the tracker card.

  // Decrement the tracker card by floatingUsed (float bucket),
  // bonusFromTrackerSpent (bonus bucket), and versatileUsed (versatile bucket).
  if (trackerMessageId && (floatingUsed > 0 || bonusFromTrackerSpent > 0 || versatileUsed > 0)) {
    if (game.user.isGM) {
      const mod = await import("./momentum-tracker.js");
      await mod.decrementTracker(trackerMessageId, {
        float: floatingUsed,
        bonus: bonusFromTrackerSpent,
        versatile: versatileUsed,
      });
    } else {
      game.socket.emit("module.sta2e-toolkit", {
        action: "decrementOverflowTracker",
        messageId: trackerMessageId,
        float: floatingUsed,
        bonus: bonusFromTrackerSpent,
        versatile: versatileUsed,
      });
    }
  }

  // Pool deduction from the user-selected source (typically the player's
  // momentum or NPC's threat pool, when tracker float was exhausted).
  if (poolUsed > 0) {
    const cur = readPool(source);
    await writePool(source, cur - poolUsed);
  }

  // Versatile + bonus over the tracker seed are ephemeral — no persistence.
  return true;
}

/**
 * Convenience helper for callers that want to add the panel to an existing
 * damage-card HTML string. Looks for `.sta2e-damage-controls` and prepends
 * the panel above it.
 *
 * Generally easier to just stamp `spendContext` flag on the ChatMessage and
 * let `injectSpendPanels` do its work at render time.
 */
export function injectSpendPanelInline(html, spendCtx, targetTokenId) {
  if (!spendCtx || !html) return html;
  const panel = buildSpendPanelHtml(spendCtx, targetTokenId);
  return html.replace(
    /(<div class="sta2e-damage-controls")/,
    `${panel}$1`
  );
}

/**
 * Run on every rendered chat message. If the message carries a
 * spendContext flag, inject a spend panel above each damage-controls block.
 */
export function injectSpendPanels(message, html) {
  const flags = message?.flags?.[MODULE];
  if (!flags) return;
  const spendCtx = flags.spendContext;
  if (!spendCtx) return;
  // Only GMs see/use spend panels (matches existing apply-damage gating).
  // Players can still see existing controls if shown elsewhere; the spend
  // panel is GM-only because spending the world pool requires GM perms.
  // Exception: if the actor is owned by the player and this is a player-
  // initiated PC attack, allow the player to drive the panel and route the
  // pool write via socket.
  const isOwnedAttacker = spendCtx.attackerActorId
    ? (game.actors.get(spendCtx.attackerActorId)?.testUserPermission?.(game.user, "OWNER") ?? false)
    : false;
  if (!game.user.isGM && !isOwnedAttacker) return;

  const controlsList = html.querySelectorAll(".sta2e-damage-controls, .sta2e-ground-controls, .sta2e-object-controls");
  if (!controlsList.length) return;

  controlsList.forEach((controls, idx) => {
    if (controls.previousElementSibling?.classList?.contains("sta2e-spend-panel")) return;
    let targetTokenId = null;
    try {
      const inp = controls.querySelector(".sta2e-extra-damage, .sta2e-ground-adj, .sta2e-object-adj");
      const basePayload = inp?.dataset?.basePayload;
      if (basePayload) targetTokenId = JSON.parse(decodeURIComponent(basePayload))?.tokenId ?? null;
    } catch { /* ignore */ }
    // Every target row past the first is a secondary Area target and carries
    // the 1-per-extra-target Area cost.
    const rowSpendCtx = controls.classList.contains("sta2e-object-controls")
      ? { ...spendCtx, qualities: { ...spendCtx.qualities, persistent: false } }
      : spendCtx;
    const panelHtml = buildSpendPanelHtml(rowSpendCtx, targetTokenId ?? `idx${idx}`, {
      isSecondaryAreaTarget: idx > 0,
    });
    // The panel arrives after the card's frame was built, so a TOS (or TNG, ENT, Klingon, Romulan) card's body
    // pass never saw it; run the same pass here so it matches the card.
    const inTosCard = !!controls.closest(".sta2e-chat-card--tos");
    const inTngCard = !!controls.closest(".sta2e-chat-card--tng");
    const inEntCard = !!controls.closest(".sta2e-chat-card--ent");
    const inKlingonCard = !!controls.closest(".sta2e-chat-card--klingon");
    const inRomulanCard = !!controls.closest(".sta2e-chat-card--romulan");
    controls.insertAdjacentHTML("beforebegin", inTosCard ? tosifyBodyHtml(panelHtml)
      : inTngCard ? tngBodyHtml(panelHtml)
      : inEntCard ? entBodyHtml(panelHtml)
      : inKlingonCard ? klingonBodyHtml(panelHtml)
      : inRomulanCard ? romulanBodyHtml(panelHtml) : panelHtml);
  });

  wireSpendPanel(html);
}

/**
 * Register hooks. Call once during the `init` (or `ready`) hook from main.js.
 */
export function registerMomentumSpend() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    try { injectSpendPanels(message, html); }
    catch (err) { console.error("STA2e Toolkit | injectSpendPanels error:", err); }
  });

  // Wrap existing Apply Damage click so consumeSpendForApply runs first.
  // Done by listening to clicks in capture phase on the same selector.
  document.addEventListener("click", async (ev) => {
    const btn = ev.target?.closest?.(".sta2e-apply-damage, .sta2e-apply-injury");
    if (!btn) return;
    if (btn.dataset.spendConsumed === "1") return;
    if (!btn.dataset.spendResult) return; // no panel on this card
    if (btn.dataset.spendBlocked === "1") {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ui.notifications?.warn("Insufficient Momentum/Threat — adjust spend before applying.");
      return;
    }
    btn.dataset.spendConsumed = "1";
    try { await consumeSpendForApply(btn); }
    catch (err) { console.error("STA2e Toolkit | consumeSpendForApply error:", err); }
  }, true);
}
