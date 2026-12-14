/**
 * sta2e-toolkit | momentum-tracker.js
 *
 * Interactive overflow tracker chat card. On a successful task that generates
 * momentum (or non-bankable bonus momentum), the toolkit auto-banks the
 * `float` to the world pool and posts a tracker card mirroring the just-
 * generated `{ float, bonus }`. Downstream spend actions (damage cards,
 * future non-combat spends) decrement the tracker via socket. When both
 * buckets hit 0, the tracker auto-deletes. The GM can manually end the
 * tracker at any time (forfeits remaining bonus; float stays in pool).
 *
 * Flag namespace: `flags.sta2e-toolkit.overflowTracker = {
 *   float, bonus, pool, ownerActorId, ownerActorName, taskRollId,
 *   generatedAt, postedAtMs
 * }`
 */

import { getLcTokens } from "./lcars-theme.js";
import { lcarsChatCard } from "./chat-card-frame.js";
import { readPool, writePool, poolLimit } from "./momentum-spend.js";
import { actorHasPlanOfActionTalent } from "./trait-service.js";

const MODULE = "sta2e-toolkit";

function getLC() {
  try { return getLcTokens() ?? {}; } catch { return {}; }
}

// ─── Card HTML ───────────────────────────────────────────────────────────────

function buildTrackerCardHtml({ float, bonus, versatile = 0, pool, ownerActorName, bankedToPool = 0, weaponName = null, messageId = null }) {
  const LC = getLC();
  const bg        = LC.bg        ?? "#1a1a1a";
  const secondary = LC.secondary ?? "#cc88ff";
  const tertiary  = LC.tertiary  ?? "#ffcc66";
  const textDim   = LC.textDim   ?? "#888";
  const text      = LC.text      ?? "#ffcc66";
  const font      = LC.font      ?? "var(--font-primary)";
  const border    = LC.border    ?? "#ff9900";
  const borderDim = LC.borderDim ?? "#664400";

  const poolLabel = pool === "threat" ? "THREAT" : pool === "alliedNpcMomentum" ? "ALLIED NPC MOMENTUM" : "MOMENTUM";
  const poolIcon  = pool === "threat" ? "⚡" : "💫";
  const headerColor = pool === "threat" ? (LC.primary ?? "#ff9900") : secondary;

  const chip = (label, val, color) => `
    <div style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;
      min-width:62px;padding:4px 8px;background:rgba(0,0,0,0.35);
      border:1px solid ${color};border-radius:2px;margin-right:6px;">
      <div style="font-size:8px;color:${textDim};text-transform:uppercase;letter-spacing:0.1em;font-family:${font};">${label}</div>
      <div style="font-size:18px;font-weight:700;color:${color};font-family:${font};line-height:1;">${val}</div>
    </div>`;

  const endBtnHtml = `
    <button class="sta2e-tracker-end"
      data-message-id="${messageId ?? ""}"
      style="margin-top:6px;width:100%;padding:4px 8px;background:rgba(0,0,0,0.25);
        border:1px solid ${borderDim};border-radius:2px;cursor:pointer;
        font-family:${font};font-size:9px;font-weight:700;color:${textDim};
        letter-spacing:0.1em;text-transform:uppercase;">
      ✕ End Tracker (Forfeit Bonus)
    </button>`;
  const createTraitBtnHtml = `
    <button class="sta2e-tracker-create-trait"
      data-message-id="${messageId ?? ""}"
      style="margin-top:6px;width:100%;padding:4px 8px;background:rgba(255,153,0,0.10);
        border:1px solid ${border};border-radius:2px;cursor:pointer;
        font-family:${font};font-size:9px;font-weight:700;color:${border};
        letter-spacing:0.1em;text-transform:uppercase;">
      ✍ Create Trait (2 Momentum)
    </button>`;

  const addBonusBtnHtml = `
    <button class="sta2e-tracker-add-bonus"
      data-message-id="${messageId ?? ""}"
      style="margin-top:6px;width:100%;padding:4px 8px;background:rgba(255,204,102,0.08);
        border:1px solid ${tertiary};border-radius:2px;cursor:pointer;
        font-family:${font};font-size:9px;font-weight:700;color:${tertiary};
        letter-spacing:0.1em;text-transform:uppercase;">
      + Add Bonus Momentum
    </button>`;

  const body = `
      <div style="padding:8px 10px;">
        <div style="display:flex;align-items:center;flex-wrap:wrap;margin-bottom:5px;">
          ${chip("FLOAT", float, headerColor)}
          ${chip("BONUS", bonus, tertiary)}
          ${versatile > 0 ? chip("VERSATILE", versatile, LC.primary ?? "#ff9900") : ""}
        </div>
        <div style="font-size:9px;color:${textDim};line-height:1.5;font-family:${font};">
          ${float > 0 ? `<strong style="color:${headerColor};">Float</strong> didn't fit in the pool (cap reached) — spend on this action or it's lost.` : ""}
          ${bankedToPool > 0 ? `<br>+${bankedToPool} already banked to pool.` : ""}
          ${bonus > 0 ? `<br><span style="color:${tertiary};">Bonus</span> is non-bankable (e.g. the Intense or Patient species ability) — spend or it expires.` : ""}
          ${versatile > 0 ? `<br><span style="color:${LC.primary ?? "#ff9900"};">Versatile</span>${weaponName ? ` (${weaponName})` : ""} — spend on Extra Damage, Devastating, or Trait Creation only.` : ""}
        </div>
        ${addBonusBtnHtml}
        ${createTraitBtnHtml}
        ${endBtnHtml}
      </div>`;

  const title = `${poolIcon} ${poolLabel} OVERFLOW — ${ownerActorName ?? ""}`;
  return lcarsChatCard({
    title,
    accent: headerColor,
    body,
    rootClass: "sta2e-momentum-tracker",
    attrs: `data-pool="${pool}"`,
    legacy: () => `
    <div class="sta2e-momentum-tracker" data-pool="${pool}"
      style="background:${bg};border:2px solid ${headerColor};border-radius:3px;
      overflow:hidden;font-family:${font};">
      <div style="background:${headerColor};color:${bg};font-size:9px;font-weight:700;
        letter-spacing:0.15em;text-transform:uppercase;padding:3px 10px;">
        ${title}
      </div>${body}
    </div>`,
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function postTrackerTraitCard(message, tracker) {
  const LC = getLC();
  const actor = game.actors.get(tracker.ownerActorId) ?? null;
  const token = message.speaker?.token ? canvas?.tokens?.get(message.speaker.token) : null;
  const actorName = actor?.name ?? tracker.ownerActorName ?? "Actor";
  const planTagOption = actorHasPlanOfActionTalent(actor)
    ? `<label class="sta2e-trait-plan-option" style="display:flex;gap:8px;align-items:flex-start;padding:6px 8px;
          background:rgba(0,150,255,0.08);border:1px solid ${LC.borderDim ?? "#664400"};border-radius:2px;">
        <input class="sta2e-trait-plan-tag" type="checkbox" checked style="margin-top:2px;flex:0 0 auto;" />
        <span style="display:flex;flex-direction:column;gap:2px;">
          <strong style="font-size:10px;color:${LC.secondary ?? "#cc88ff"};letter-spacing:0.06em;text-transform:uppercase;">
            Plan / Strategy
          </strong>
          <small style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};line-height:1.35;">
            Adds the plan Source Tag for Plan of Action and Methodical Planning.
          </small>
        </span>
      </label>`
    : "";
  const poolLabel = tracker.pool === "threat" ? "Threat"
    : tracker.pool === "alliedNpcMomentum" ? "Allied NPC Momentum"
      : "Momentum";
  const payload = encodeURIComponent(JSON.stringify({
    actorId: actor?.id ?? tracker.ownerActorId ?? null,
    actorUuid: actor?.uuid ?? null,
    tokenId: token?.id ?? null,
    stationLabel: "Momentum",
    isNpc: tracker.pool === "threat",
    successes: 0,
    spendPool: null,
    spendAmount: 0,
    traitBaseCost: 2,
    trackerMessageId: message.id,
    trackerOwnerActorId: tracker.ownerActorId ?? actor?.id ?? null,
  }));

  const promptBody = `
        <div style="font-size:12px;font-weight:700;color:${LC.tertiary ?? "#ffcc66"};margin:4px 0 6px;">
          ${escapeHtml(actorName)}
        </div>
        <div style="font-size:10px;color:${LC.textDim ?? "#b9a37f"};margin-bottom:8px;">
          Costs 2 ${poolLabel}. Overflow, bonus, and versatile momentum are spent before the pool.
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px;">
          <div>
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:3px;">Trait Name</label>
            <input class="sta2e-trait-name" type="text" placeholder="e.g. Created Advantage"
              style="width:100%;padding:5px 8px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};
              border-radius:2px;color:${LC.text ?? "#f1d8a8"};font-size:12px;font-family:${LC.font ?? "var(--font-primary)"};box-sizing:border-box;" />
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;white-space:nowrap;">Potency</label>
            <input class="sta2e-trait-potency" type="number" min="1" max="5" value="1"
              style="width:60px;padding:4px 8px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};
              border-radius:2px;color:${LC.tertiary ?? "#ffcc66"};font-size:16px;font-weight:700;
              font-family:${LC.font ?? "var(--font-primary)"};text-align:center;" />
            <span class="sta2e-trait-cost" data-currency="${poolLabel}"
              style="font-size:10px;color:${LC.textDim ?? "#b9a37f"};font-family:${LC.font ?? "var(--font-primary)"};">
              (Potency 1 — no extra cost)
            </span>
          </div>
          <div style="display:grid;grid-template-columns:80px 1fr;gap:6px;align-items:center;">
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;">Scope</label>
            <select class="sta2e-trait-scope" style="padding:4px 6px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};color:${LC.text ?? "#f1d8a8"};">
              <option value="actor">Actor</option>
              ${game.user.isGM ? `<option value="scene">Scene</option>` : ""}
            </select>
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;">Actor</label>
            <div class="sta2e-trait-target-wrap" style="display:grid;grid-template-columns:1fr auto;gap:5px;align-items:center;">
              <select class="sta2e-trait-target-actor" style="padding:4px 6px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};color:${LC.text ?? "#f1d8a8"};">
                ${actor ? `<option value="${escapeHtml(actor.uuid ?? "")}" data-actor-id="${escapeHtml(actor.id ?? "")}" selected>${escapeHtml(actor.name)}</option>` : ""}
              </select>
              <button type="button" class="sta2e-trait-multi-actors"
                title="Select multiple actor recipients"
                style="padding:4px 7px;background:rgba(0,150,255,0.10);border:1px solid ${LC.secondary ?? "#cc88ff"};
                  border-radius:2px;color:${LC.secondary ?? "#cc88ff"};font-size:9px;font-weight:700;
                  letter-spacing:0.06em;text-transform:uppercase;cursor:pointer;font-family:${LC.font ?? "var(--font-primary)"};">
                Multi
              </button>
              <div class="sta2e-trait-target-summary"
                style="grid-column:1 / -1;font-size:9px;color:${LC.textDim ?? "#b9a37f"};font-family:${LC.font ?? "var(--font-primary)"};display:none;"></div>
            </div>
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;">Duration</label>
            <select class="sta2e-trait-duration" style="padding:4px 6px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};color:${LC.text ?? "#f1d8a8"};">
              <option value="scene">Scene</option>
              <option value="single-task">Single Task</option>
              <option value="persistent">Persistent</option>
            </select>
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;">Effect</label>
            <select class="sta2e-trait-effect-type" style="padding:4px 6px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};color:${LC.text ?? "#f1d8a8"};">
              <option value="note">Notes Only</option>
              <option value="difficulty">Difficulty</option>
              <option value="damage">Damage +</option>
              <option value="damage-reduce">Damage −</option>
              <option value="reroll">One-Die Reroll</option>
              <option value="bonusMomentum">Bonus Momentum</option>
              <option value="bonusThreat">Bonus Threat</option>
              <option value="complicationRange">Complication Range</option>
              <option value="possible">Possible</option>
              <option value="impossible">Impossible</option>
            </select>
          </div>
          ${planTagOption}
          <div>
            <label style="font-size:9px;color:${LC.textDim ?? "#b9a37f"};text-transform:uppercase;letter-spacing:0.08em;display:block;margin-bottom:3px;">Description</label>
            <textarea class="sta2e-trait-description" rows="2"
              style="width:100%;padding:5px 8px;background:${LC.bg ?? "#050607"};border:1px solid ${LC.border ?? "#ff9900"};
              border-radius:2px;color:${LC.text ?? "#f1d8a8"};font-size:11px;font-family:${LC.font ?? "var(--font-primary)"};box-sizing:border-box;"></textarea>
          </div>
        </div>
        <button class="sta2e-apply-trait" data-payload="${payload}"
          style="width:100%;padding:5px;background:rgba(255,153,0,0.12);border:1px solid ${LC.primary ?? "#ff9900"};
          border-radius:2px;color:${LC.primary ?? "#ff9900"};font-size:10px;font-weight:700;letter-spacing:0.08em;
          text-transform:uppercase;cursor:pointer;font-family:${LC.font ?? "var(--font-primary)"};">
          ✍ Apply Trait
        </button>`;

  await ChatMessage.create({
    flags: { [MODULE]: { traitResultCard: true } },
    speaker: ChatMessage.getSpeaker({ token: token ?? null, alias: actorName }),
    content: lcarsChatCard({
      title: "Create Trait — Momentum Spend",
      accent: LC.primary ?? "#ff9900",
      body: promptBody,
      legacy: () => `
      <div style="background:${LC.bg ?? "#050607"};border:1px solid ${LC.primary ?? "#ff9900"};border-left:4px solid ${LC.primary ?? "#ff9900"};
        border-radius:3px;padding:8px 10px;font-family:${LC.font ?? "var(--font-primary)"};">
        <div style="font-size:9px;color:${LC.primary ?? "#ff9900"};font-weight:800;letter-spacing:0.1em;text-transform:uppercase;">
          Create Trait — Momentum Spend
        </div>${promptBody}
      </div>`,
    }),
  });
}

// ─── Lifecycle ───────────────────────────────────────────────────────────────

/**
 * Create a tracker chat message and auto-bank as much momentum as fits into
 * the pool. The portion that *doesn't* fit (because the pool would exceed
 * its cap) becomes "float" — held in the tracker for the user to spend on
 * the current action. Unspent float is lost when the tracker is ended.
 *
 * @param {Actor} ownerActor       - Actor that generated the momentum.
 * @param {object} opts
 * @param {number} opts.totalGenerated - Total overflow successes from the roll.
 * @param {number} opts.bonus      - Non-bankable bonus momentum (e.g. Andorian Intense).
 * @param {"momentum"|"threat"} opts.pool
 * @param {string} [opts.taskRollId]
 * @param {Token|TokenDocument|null} [opts.speakerToken]
 * @returns {Promise<{ message: ChatMessage|null, banked: number, float: number }>}
 */
export async function createTracker(ownerActor, { totalGenerated = 0, bonus = 0, versatile = 0, weaponName = null, pool = "momentum", taskRollId = null, speakerToken = null } = {}) {
  totalGenerated = Math.max(0, totalGenerated | 0);
  bonus = Math.max(0, bonus | 0);
  versatile = Math.max(0, versatile | 0);

  // Split the generated momentum:
  //   banked → what fits into the pool (gets written immediately)
  //   float  → the overflow above the pool cap, held in the tracker for
  //            this action's spends. Lost if not spent before action end.
  let banked = 0;
  let float = 0;
  if (totalGenerated > 0) {
    const cur = readPool(pool);
    const limit = poolLimit(pool);
    banked = Math.max(0, Math.min(totalGenerated, limit - cur));
    float  = totalGenerated - banked;
    if (banked > 0) {
      await writePool(pool, cur + banked, { source: "overflow", actor: ownerActor, token: speakerToken });
    }
  }

  // No leftover float, no bonus, no versatile → nothing to track. The bank
  // notice already shows on the summary card.
  if (float === 0 && bonus === 0 && versatile === 0) {
    return { message: null, banked, float: 0 };
  }

  const trackerData = {
    float, bonus, versatile, pool,
    bankedToPool:   banked,
    weaponName:     weaponName ?? null,
    ownerActorId:   ownerActor?.id ?? null,
    ownerActorName: ownerActor?.name ?? "",
    taskRollId:     taskRollId ?? null,
    generatedAt:    Date.now(),
  };

  // Only the GM should create the actual chat message to keep authorship/flag
  // permissions consistent. Players route via socket.
  if (!game.user.isGM) {
    game.socket.emit(`module.${MODULE}`, {
      action: "createOverflowTracker",
      trackerData,
      speakerTokenId: speakerToken?.id ?? null,
    });
    return { message: null, banked, float };
  }

  const msg = await _gmCreateTracker(trackerData, speakerToken);
  return { message: msg, banked, float };
}

export async function _gmCreateTracker(trackerData, speakerToken = null) {
  // A new task roll starts a fresh overflow window. End any prior active
  // tracker for this actor+pool first, so its leftover float/bonus can't be
  // pulled alongside the new one (otherwise a spend would see both overflows).
  try {
    await endPriorTrackers(trackerData.ownerActorId, trackerData.pool);
  } catch (err) {
    console.warn("STA2e Toolkit | endPriorTrackers failed:", err);
  }

  const content = buildTrackerCardHtml({
    float: trackerData.float,
    bonus: trackerData.bonus,
    versatile: trackerData.versatile ?? 0,
    pool:  trackerData.pool,
    ownerActorName: trackerData.ownerActorName,
    bankedToPool: trackerData.bankedToPool ?? 0,
    weaponName: trackerData.weaponName ?? null,
  });
  const msg = await ChatMessage.create({
    flags: { [MODULE]: { overflowTracker: trackerData } },
    content,
    speaker: ChatMessage.getSpeaker({ token: speakerToken ?? null, alias: "STA2e Toolkit" }),
  });
  return msg;
}

/**
 * GM-only: delete every existing tracker for an actor (optionally scoped to a
 * single pool). Called when a new task roll opens a fresh overflow window so
 * stale trackers don't linger and double-count toward later spends. Leftover
 * float already lives in the pool; only the non-bankable bonus is forfeited.
 *
 * @param {string} ownerActorId
 * @param {"momentum"|"threat"|null} [pool] - If set, only ends matching-pool trackers.
 */
export async function endPriorTrackers(ownerActorId, pool = null) {
  if (!ownerActorId || !game.user.isGM) return;
  const msgs = game.messages?.contents ?? [];
  const stale = [];
  for (const m of msgs) {
    const t = m.getFlag(MODULE, "overflowTracker");
    if (!t || t.ownerActorId !== ownerActorId) continue;
    if (pool && t.pool !== pool) continue;
    stale.push(m.id);
  }
  for (const id of stale) {
    const m = game.messages.get(id);
    if (!m) continue;
    try { await m.delete(); }
    catch (err) { console.warn("STA2e Toolkit | endPriorTrackers delete failed:", err); }
  }
}

/**
 * Find the most-recent active tracker for an actor.
 * @param {string} ownerActorId
 * @returns {ChatMessage|null}
 */
export function getActiveTracker(ownerActorId) {
  if (!ownerActorId) return null;
  const msgs = game.messages?.contents ?? [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const t = msgs[i].getFlag(MODULE, "overflowTracker");
    if (!t || t.ownerActorId !== ownerActorId) continue;
    // An empty card opened by hand (openOverflowTracker) still counts, so a
    // bonus added afterwards lands on it rather than posting a second card.
    if (!t.manual && (t.float | 0) <= 0 && (t.bonus | 0) <= 0 && (t.versatile | 0) <= 0) continue;
    return msgs[i];
  }
  return null;
}

/**
 * Decrement a tracker. GM-only — players should socket to here.
 * Auto-deletes the message when both buckets hit 0.
 *
 * @param {string} messageId
 * @param {{ float?: number, bonus?: number }} delta - Positive numbers to subtract.
 */
export async function decrementTracker(messageId, { float = 0, bonus = 0, versatile = 0 } = {}) {
  if (!game.user.isGM) {
    game.socket.emit(`module.${MODULE}`, {
      action: "decrementOverflowTracker",
      messageId, float, bonus, versatile,
    });
    return;
  }
  const msg = game.messages.get(messageId);
  if (!msg) return;
  const t = msg.getFlag(MODULE, "overflowTracker");
  if (!t) return;
  const newFloat = Math.max(0, (t.float | 0) - Math.max(0, float | 0));
  const newBonus = Math.max(0, (t.bonus | 0) - Math.max(0, bonus | 0));
  const newVersatile = Math.max(0, (t.versatile | 0) - Math.max(0, versatile | 0));

  if (newFloat <= 0 && newBonus <= 0 && newVersatile <= 0) {
    try { await msg.delete(); } catch (err) { console.warn("STA2e Toolkit | tracker delete failed:", err); }
    return;
  }

  const newContent = buildTrackerCardHtml({
    float: newFloat,
    bonus: newBonus,
    versatile: newVersatile,
    pool: t.pool,
    ownerActorName: t.ownerActorName,
    bankedToPool: t.bankedToPool ?? 0,
    weaponName: t.weaponName ?? null,
  });
  await msg.update({
    [`flags.${MODULE}.overflowTracker.float`]: newFloat,
    [`flags.${MODULE}.overflowTracker.bonus`]: newBonus,
    [`flags.${MODULE}.overflowTracker.versatile`]: newVersatile,
    content: newContent,
  });
}

/**
 * Set absolute bucket values on a tracker. Used when the user manually adjusts
 * bonus momentum in a spend panel (e.g. from a talent the auto-detector missed).
 * Pass `undefined` to leave a bucket unchanged. Auto-deletes if all hit 0.
 */
export async function setTrackerBucket(messageId, { float, bonus, versatile } = {}) {
  if (!game.user.isGM) {
    game.socket.emit(`module.${MODULE}`, {
      action: "setOverflowTrackerBucket",
      messageId, float, bonus, versatile,
    });
    return;
  }
  const msg = game.messages.get(messageId);
  if (!msg) return;
  const t = msg.getFlag(MODULE, "overflowTracker");
  if (!t) return;
  const newFloat     = float     === undefined ? (t.float     | 0) : Math.max(0, float     | 0);
  const newBonus     = bonus     === undefined ? (t.bonus     | 0) : Math.max(0, bonus     | 0);
  const newVersatile = versatile === undefined ? (t.versatile | 0) : Math.max(0, versatile | 0);

  if (newFloat <= 0 && newBonus <= 0 && newVersatile <= 0) {
    try { await msg.delete(); } catch (err) { console.warn("STA2e Toolkit | tracker delete failed:", err); }
    return;
  }

  const newContent = buildTrackerCardHtml({
    float: newFloat,
    bonus: newBonus,
    versatile: newVersatile,
    pool: t.pool,
    ownerActorName: t.ownerActorName,
    bankedToPool: t.bankedToPool ?? 0,
    weaponName: t.weaponName ?? null,
  });
  await msg.update({
    [`flags.${MODULE}.overflowTracker.float`]:     newFloat,
    [`flags.${MODULE}.overflowTracker.bonus`]:     newBonus,
    [`flags.${MODULE}.overflowTracker.versatile`]: newVersatile,
    content: newContent,
  });
}

/**
 * GM-only: end (delete) a tracker. Bonus is forfeited; float remains in pool.
 */
export async function endTracker(messageId) {
  if (!game.user.isGM) {
    game.socket.emit(`module.${MODULE}`, {
      action: "endOverflowTracker",
      messageId,
    });
    return;
  }
  const msg = game.messages.get(messageId);
  if (!msg) return;
  try { await msg.delete(); } catch (err) { console.warn("STA2e Toolkit | tracker end failed:", err); }
}

// ─── Render hook ─────────────────────────────────────────────────────────────

function wireTrackerCard(message, html) {
  const tracker = message?.getFlag?.(MODULE, "overflowTracker");
  if (!tracker) return;
  const card = html.querySelector(".sta2e-momentum-tracker");
  if (!card) return;
  // Re-stamp the End button with the live messageId (initial render had no id)
  const endBtn = card.querySelector(".sta2e-tracker-end");
  if (endBtn) {
    endBtn.dataset.messageId = message.id;
    if (!game.user.isGM) {
      endBtn.style.display = "none";
    } else if (endBtn.dataset.wired !== "1") {
      endBtn.dataset.wired = "1";
      endBtn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        endBtn.disabled = true;
        endBtn.style.opacity = "0.5";
        try { await endTracker(message.id); }
        catch (err) { console.error("STA2e Toolkit | endTracker error:", err); }
      });
    }
  }
  const traitBtn = card.querySelector(".sta2e-tracker-create-trait");
  if (traitBtn) {
    traitBtn.dataset.messageId = message.id;
    if (traitBtn.dataset.wired !== "1") {
      traitBtn.dataset.wired = "1";
      traitBtn.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        traitBtn.disabled = true;
        traitBtn.style.opacity = "0.5";
        try {
          await postTrackerTraitCard(message, tracker);
        } catch (err) {
          console.error("STA2e Toolkit | tracker Create Trait error:", err);
          ui.notifications.error("STA2e Toolkit: Could not open trait creation card.");
          traitBtn.disabled = false;
          traitBtn.style.opacity = "";
        }
      });
    }
  }
}

// ─── Opening a card by hand ──────────────────────────────────────────────────

/** Scroll the chat log to a message and flash it, opening the chat tab first. */
function revealMessage(messageId) {
  try { ui.sidebar?.changeTab?.("chat", "primary"); } catch { /* older sidebar API */ }
  setTimeout(() => {
    const li = document.querySelector(`#chat .chat-message[data-message-id="${messageId}"]`)
      ?? document.querySelector(`.chat-message[data-message-id="${messageId}"]`);
    if (!li) return;
    li.scrollIntoView({ block: "center", behavior: "smooth" });
    li.animate?.([{ outline: "2px solid #ffcc66" }, { outline: "2px solid transparent" }],
      { duration: 1400, iterations: 2 });
  }, 150);
}

/**
 * Bring up an actor's Momentum Overflow card: its live card if it has one,
 * otherwise a new, empty card (marked `manual` so it is not treated as spent)
 * to put bonus Momentum on or create a trait from. Self-routes to the active
 * GM like createTracker.
 */
export async function openOverflowTracker({ ownerActorId, pool = "momentum", speakerTokenId = null } = {}) {
  const owner = ownerActorId ? game.actors.get(ownerActorId) : null;
  if (!owner) return false;
  const live = getActiveTracker(ownerActorId);
  const lt = live?.getFlag(MODULE, "overflowTracker");
  if (live && (!lt?.pool || lt.pool === pool)) { revealMessage(live.id); return true; }

  const trackerData = {
    float: 0, bonus: 0, versatile: 0, pool,
    bankedToPool: 0,
    weaponName: null,
    ownerActorId: owner.id,
    ownerActorName: owner.name ?? "",
    taskRollId: null,
    generatedAt: Date.now(),
    manual: true,
  };
  if (!game.user.isGM) {
    game.socket.emit(`module.${MODULE}`, { action: "createOverflowTracker", trackerData, speakerTokenId });
    try { ui.sidebar?.changeTab?.("chat", "primary"); } catch { /* older sidebar API */ }
    return true;
  }
  const speakerToken = speakerTokenId ? (canvas.tokens?.get(speakerTokenId) ?? null) : null;
  const msg = await _gmCreateTracker(trackerData, speakerToken);
  if (msg) revealMessage(msg.id);
  return !!msg;
}

// ─── Manual bonus Momentum ───────────────────────────────────────────────────

/**
 * Add non-bankable bonus Momentum the roller did not detect (a talent, a GM
 * ruling) to an actor's overflow tracker: the live tracker if there is one,
 * otherwise a new tracker holding just the bonus. Both writes self-route to
 * the active GM, so any user may call this.
 */
export async function addBonusMomentum({ ownerActorId, pool = "momentum", amount = 0, trackerMessageId = null, speakerTokenId = null } = {}) {
  amount = Math.max(0, amount | 0);
  if (!amount || !ownerActorId) return false;
  let msg = trackerMessageId ? game.messages.get(trackerMessageId) : null;
  if (!msg?.getFlag(MODULE, "overflowTracker")) msg = getActiveTracker(ownerActorId);
  const t = msg?.getFlag(MODULE, "overflowTracker");
  if (t && (!t.pool || t.pool === pool)) {
    await setTrackerBucket(msg.id, { bonus: (t.bonus | 0) + amount });
    return true;
  }
  const owner = game.actors.get(ownerActorId);
  if (!owner) return false;
  const speakerToken = speakerTokenId ? (canvas.tokens?.get(speakerTokenId) ?? null) : null;
  await createTracker(owner, { bonus: amount, pool, speakerToken });
  return true;
}

/** Ask how much bonus Momentum to add. Resolves to a positive integer or null. */
async function promptBonusAmount(poolWord = "Momentum") {
  const LC = getLC();
  let amount = null;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: `Add Bonus ${poolWord}` },
    content: `
      <div style="font-family:${LC.font ?? "inherit"};padding:4px 0;display:flex;flex-direction:column;gap:6px;">
        <div style="font-size:11px;line-height:1.5;">
          Bonus ${poolWord} the roller didn't add (a talent, an ability, a GM ruling).
          It can't be banked — spend it on this action or it expires.
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:11px;">
          Amount <input type="number" name="bonus" value="1" min="1" style="width:60px;" autofocus>
        </label>
      </div>`,
    buttons: [
      {
        action: "add", label: "Add", icon: "fas fa-plus", default: true,
        callback: (_ev, btn, dlg) => {
          const el = dlg.element ?? btn.closest(".app");
          amount = Math.max(0, parseInt(el?.querySelector("input[name='bonus']")?.value) || 0);
        },
      },
      { action: "cancel", label: "Cancel", icon: "fas fa-times" },
    ],
  });
  return result === "add" && amount > 0 ? amount : null;
}

/**
 * Free-standing "add bonus Momentum" prompt, for the pool widget: pick whose
 * overflow tracker takes it, the pool and the amount. Candidates are the owners
 * of recent overflow trackers (the latest first, so the usual case is one
 * click), the user's controlled tokens and their own character. The bonus goes
 * through addBonusMomentum, which tops up that actor's live tracker card or
 * posts a new one.
 */
export async function promptAddBonusMomentum() {
  const LC = getLC();
  const candidates = [];
  const seen = new Set();
  const add = (actor, note) => {
    if (!actor?.id || seen.has(actor.id)) return;
    seen.add(actor.id);
    candidates.push({ id: actor.id, label: note ? `${actor.name} — ${note}` : actor.name });
  };
  const msgs = game.messages?.contents ?? [];
  let defaultPool = null;
  for (let i = msgs.length - 1; i >= 0 && candidates.length < 6; i--) {
    const t = msgs[i].getFlag(MODULE, "overflowTracker");
    if (!t?.ownerActorId) continue;
    const live = (t.float | 0) > 0 || (t.bonus | 0) > 0 || (t.versatile | 0) > 0;
    if (!defaultPool && live) defaultPool = t.pool ?? null;
    add(game.actors.get(t.ownerActorId), live ? "open tracker" : "recent roll");
  }
  for (const tok of canvas?.tokens?.controlled ?? []) add(tok.actor ? game.actors.get(tok.actor.id) ?? tok.actor : null, "selected");
  add(game.user.character, "your character");
  if (!candidates.length) {
    ui.notifications.warn("STA2e Toolkit: No actor to give bonus Momentum to — make a roll or select a token first.");
    return false;
  }

  const pools = [["momentum", "Momentum"]];
  if (game.user.isGM) pools.push(["threat", "Threat"]);
  pools.push(["alliedNpcMomentum", "Allied NPC Momentum"]);
  const pick = defaultPool && pools.some(([k]) => k === defaultPool) ? defaultPool : "momentum";

  let choice = null;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "Add Bonus Momentum" },
    content: `
      <div style="font-family:${LC.font ?? "inherit"};padding:4px 0;display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:11px;line-height:1.5;">
          Bonus Momentum the dice roller doesn't add on its own (a talent, an ability,
          a GM ruling). It goes on that actor's Momentum Overflow card and can't be
          banked — spend it on this action or it expires.
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:11px;">
          <span style="min-width:52px;">For</span>
          <select name="owner" style="flex:1;">
            ${candidates.map(c => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join("")}
          </select>
        </label>
        <label style="display:flex;align-items:center;gap:8px;font-size:11px;">
          <span style="min-width:52px;">Pool</span>
          <select name="pool" style="flex:1;">
            ${pools.map(([k, l]) => `<option value="${k}" ${k === pick ? "selected" : ""}>${l}</option>`).join("")}
          </select>
        </label>
        <label style="display:flex;align-items:center;gap:8px;font-size:11px;">
          <span style="min-width:52px;">Amount</span>
          <input type="number" name="bonus" value="1" min="1" style="width:60px;" autofocus>
        </label>
        <div style="font-size:10px;opacity:0.75;line-height:1.4;">
          No overflow card showing? <strong>Open Card</strong> brings up this actor's card,
          or posts an empty one to work from.
        </div>
      </div>`,
    buttons: [
      {
        action: "open", label: "Open Card", icon: "fas fa-comment-dots",
        callback: (_ev, btn, dlg) => {
          const el = dlg.element ?? btn.closest(".app");
          choice = {
            ownerActorId: el?.querySelector("select[name='owner']")?.value ?? null,
            pool: el?.querySelector("select[name='pool']")?.value ?? "momentum",
            amount: 0,
          };
        },
      },
      {
        action: "add", label: "Add Bonus", icon: "fas fa-plus", default: true,
        callback: (_ev, btn, dlg) => {
          const el = dlg.element ?? btn.closest(".app");
          choice = {
            ownerActorId: el?.querySelector("select[name='owner']")?.value ?? null,
            pool: el?.querySelector("select[name='pool']")?.value ?? "momentum",
            amount: Math.max(0, parseInt(el?.querySelector("input[name='bonus']")?.value) || 0),
          };
        },
      },
      { action: "cancel", label: "Cancel", icon: "fas fa-times" },
    ],
  });
  if (result === "open" && choice?.ownerActorId) {
    return openOverflowTracker({ ownerActorId: choice.ownerActorId, pool: choice.pool });
  }
  if (result !== "add" || !choice?.ownerActorId || !choice.amount) return false;
  const ok = await addBonusMomentum(choice);
  if (ok) {
    const word = choice.pool === "threat" ? "Threat" : "Momentum";
    ui.notifications.info(`STA2e Toolkit: +${choice.amount} bonus ${word} added to ${game.actors.get(choice.ownerActorId)?.name ?? "the"} overflow tracker.`);
    try { ui.sidebar?.changeTab?.("chat", "primary"); } catch { /* older sidebar API */ }
  }
  return ok;
}

function poolWordFor(pool) {
  return pool === "threat" ? "Threat" : "Momentum";
}

function wireTrackerAddBonus(message, html) {
  const tracker = message?.getFlag?.(MODULE, "overflowTracker");
  const btn = tracker ? html.querySelector(".sta2e-tracker-add-bonus") : null;
  if (!btn || btn.dataset.wired === "1") return;
  btn.dataset.wired = "1";
  const owner = game.actors.get(tracker.ownerActorId);
  if (!game.user.isGM && !owner?.isOwner && !message.isAuthor) { btn.style.display = "none"; return; }
  btn.addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const amount = await promptBonusAmount(poolWordFor(tracker.pool));
    if (!amount) return;
    await addBonusMomentum({ ownerActorId: tracker.ownerActorId, pool: tracker.pool, amount, trackerMessageId: message.id });
  });
}

/**
 * A completed, passed task card gets an "+ Add Bonus Momentum" key under it.
 * The confirm handler stamps `bonusOwnerActorId` / `bonusPool` on the card's
 * rollData (the same owner and pool its tracker uses); older cards have
 * neither and get no key.
 */
function wireTaskCardAddBonus(message, html) {
  const rd = message?.flags?.[MODULE]?.rollData;
  if (!rd?.confirmed || !rd.confirmedPassed || !rd.bonusOwnerActorId) return;
  if (html.querySelector(".sta2e-task-add-bonus")) return;
  const owner = game.actors.get(rd.bonusOwnerActorId);
  if (!game.user.isGM && !owner?.isOwner && !message.isAuthor) return;
  const LC = getLC();
  const word = poolWordFor(rd.bonusPool);
  const host = html.querySelector(".message-content") ?? html;
  const wrap = document.createElement("div");
  wrap.style.cssText = "margin-top:4px;";
  wrap.innerHTML = `<button type="button" class="sta2e-task-add-bonus"
    style="width:100%;padding:4px 8px;background:rgba(255,204,102,0.08);
      border:1px solid ${LC.tertiary ?? "#ffcc66"};border-radius:2px;cursor:pointer;
      font-family:${LC.font ?? "inherit"};font-size:9px;font-weight:700;
      color:${LC.tertiary ?? "#ffcc66"};letter-spacing:0.1em;text-transform:uppercase;">
    + Add Bonus ${word}
  </button>`;
  // The roll banked everything (or generated nothing), so no overflow card
  // was posted: offer to open one.
  const trackerGone = !rd.trackerMessageId || !game.messages.get(rd.trackerMessageId);
  if (trackerGone) {
    wrap.style.cssText = "margin-top:4px;display:grid;grid-template-columns:1fr 1fr;gap:4px;";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "sta2e-task-open-overflow";
    open.textContent = "Open Overflow Card";
    open.style.cssText = wrap.querySelector("button").style.cssText;
    wrap.appendChild(open);
    open.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation();
      await openOverflowTracker({
        ownerActorId: rd.bonusOwnerActorId,
        pool: rd.bonusPool ?? "momentum",
        speakerTokenId: rd.tokenId ?? null,
      });
    });
  }
  host.appendChild(wrap);
  wrap.querySelector("button").addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const amount = await promptBonusAmount(word);
    if (!amount) return;
    const ok = await addBonusMomentum({
      ownerActorId: rd.bonusOwnerActorId,
      pool: rd.bonusPool ?? "momentum",
      amount,
      trackerMessageId: rd.trackerMessageId ?? null,
      speakerTokenId: rd.tokenId ?? null,
    });
    if (ok) ui.notifications.info(`STA2e Toolkit: +${amount} bonus ${word} added to the overflow tracker.`);
  });
}

export function registerMomentumTracker() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    try { wireTrackerCard(message, html); wireTrackerAddBonus(message, html); }
    catch (err) { console.error("STA2e Toolkit | wireTrackerCard error:", err); }
    try { wireTaskCardAddBonus(message, html); }
    catch (err) { console.error("STA2e Toolkit | task card bonus key error:", err); }
  });
}
