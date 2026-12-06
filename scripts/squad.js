/**
 * sta2e-toolkit | squad.js
 *
 * Squads built from separate tokens: several minor NPCs, or NPC ships, of the
 * same type acting as one (the optional squad rule, world setting
 * `squadRules`). The rules are in squad-data.js; this file is the Foundry side
 * — which tokens are in a squad, who can take part in an attack, and forming
 * and breaking one up.
 *
 * Membership is the token flag `squad` (a random id). Every member must come
 * from the same base actor, which is what "the same type" means: unlinked
 * tokens dragged from one sidebar entry. A token renamed by the wildcard namer
 * or an Appearances look still counts, since the base actor does not change.
 *
 * The single-actor Squad / Squadron traits are the system's version of the
 * same rule and keep working; `getSquadAttack` answers for both, so a hit adds
 * the same bonus whichever way the squad was made.
 */

import { checkSquadGroup, squadAttackBonus, squadBonusLabel } from "./squad-data.js";
import { isShipActor } from "./scene-warp.js";
import { hasCondition } from "./token-conditions.js";

const MODULE = "sta2e-toolkit";
export const SQUAD_FLAG = "squad";
/** Token flag: Defeated to cancel a complication — no longer counted in its squad. */
export const SQUAD_DEFEATED_FLAG = "squadDefeated";

export function squadRulesOn() {
  try { return !!game.settings.get(MODULE, "squadRules"); } catch { return false; }
}

function _doc(tokenOrDoc) {
  return tokenOrDoc?.document ?? tokenOrDoc ?? null;
}

/**
 * Which kind of squad this actor can join, or null.
 * Ground: a minor NPC (`system.npcType === "minor"`). Ship: an NPC ship.
 * Nothing a player owns can join.
 */
export function squadKindOf(actor) {
  if (!actor || actor.hasPlayerOwner) return null;
  if (isShipActor(actor)) return "ship";
  if (actor.type === "character" && actor.system?.npcType === "minor") return "ground";
  return null;
}

/** The sidebar actor a token was made from. */
export function baseActorIdOf(tokenOrDoc) {
  const doc = _doc(tokenOrDoc);
  return doc?.actorId ?? doc?.actor?.id ?? null;
}

export function squadIdOf(tokenOrDoc) {
  return _doc(tokenOrDoc)?.getFlag?.(MODULE, SQUAD_FLAG) ?? null;
}

/**
 * A member that is down under the normal rules does not roll or add to the
 * squad: a ground NPC Incapacitated (stunned), Dying, Dead or unconscious; a
 * ship Disabled or Destroyed (the Combat HUD's `shipStatus` flag, or the
 * condition of the same name); anything marked defeated in the tracker.
 */
export function isOutOfAction(tokenOrDoc) {
  const doc = _doc(tokenOrDoc);
  if (!doc) return true;
  if (doc.getFlag?.(MODULE, SQUAD_DEFEATED_FLAG)) return true;
  if (["dead", "dying", "stun", "disabled", "destroyed"].some(c => hasCondition(doc, c))) return true;
  // Read the TOKEN's flag only, as CombatHUD.getShipStatus does for any ship
  // with a token. An unlinked token's synthetic actor inherits the base actor's
  // flags, so a status left on the sidebar actor (a ship destroyed in an earlier
  // fight) would otherwise mark every copy dropped from it as down.
  const shipStatus = doc.getFlag?.(MODULE, "shipStatus");
  if (shipStatus === "disabled" || shipStatus === "destroyed") return true;
  const statuses = doc.actor?.statuses;
  if (statuses?.has?.("dead") || statuses?.has?.("defeated") || statuses?.has?.("unconscious")) return true;
  if (doc.combatant?.defeated) return true;
  return false;
}

/**
 * Every member of this token's squad on its scene that can still act, this
 * token first. Empty when the token is in no squad. Members that stopped
 * matching (another actor, a player took ownership) are left out.
 */
export function getSquadMembers(tokenOrDoc) {
  const doc = _doc(tokenOrDoc);
  const id = squadIdOf(doc);
  if (!doc || !id) return [];
  const base = baseActorIdOf(doc);
  const kind = squadKindOf(doc.actor);
  const scene = doc.parent;
  const members = (scene?.tokens?.contents ?? Array.from(scene?.tokens ?? []))
    .filter(t => t.id !== doc.id
      && squadIdOf(t) === id
      && baseActorIdOf(t) === base
      && squadKindOf(t.actor) === kind
      && !isOutOfAction(t));
  return isOutOfAction(doc) ? members : [doc, ...members];
}

/** Size of a single-actor Squad / Squadron trait (0 = none). */
export function squadTraitSize(actor) {
  if (!actor?.items) return 0;
  const names = [
    game.i18n.localize("sta.actor.character.squad"),
    game.i18n.localize("sta.actor.starship.squadron"),
  ];
  const trait = actor.items.find(i => i.type === "trait" && names.includes(i.name));
  return Math.max(0, Number(trait?.system?.quantity) || 0);
}

/**
 * Who takes part in a roll by `token`'s squad, and what it adds.
 *
 * Every member that is not down takes part: the leader rolls 2d20 and each
 * other member adds one assist die at the leader's stats. A member that is down
 * (`isOutOfAction`) neither rolls nor adds to the hit bonus. Weapons and range
 * do not matter — the members act through the leader. A downed leader makes no
 * squad roll at all.
 *
 * Falls back to the single-actor ground Squad trait. A ship's Squadron trait
 * is left to the Combat HUD's damage breakdown, which already adds it.
 *
 * @param {Token|TokenDocument} token  the attacker (the leader)
 * @param {{weapon?: Item, weaponName?: string, targets?: Token[]}} opts
 * @returns {{kind, size, bonus, label, memberTokenIds, source}|null}
 */
export function getSquadAttack(token, { weapon = null, weaponName = null, targets = [] } = {}) {
  if (!squadRulesOn()) return null;
  const doc = _doc(token);
  const actor = doc?.actor;
  const kind = squadKindOf(actor);
  if (!doc || !kind) return null;

  if (squadIdOf(doc)) {
    if (isOutOfAction(doc)) return null;
    const members = getSquadMembers(doc);
    if (members.length < 2) return null;
    const size = members.length;
    const bonus = squadAttackBonus(size, kind);
    return {
      kind, size, bonus,
      label: squadBonusLabel(kind, bonus),
      memberTokenIds: members.map(m => m.id),
      source: "tokens",
    };
  }

  if (kind === "ground") {
    const size = squadTraitSize(actor);
    if (size >= 2) {
      const bonus = squadAttackBonus(size, kind);
      return { kind, size, bonus, label: squadBonusLabel(kind, bonus), memberTokenIds: [doc.id], source: "trait" };
    }
  }
  return null;
}

/**
 * The other members a hit on this token can be carried on to (attacking a
 * squad: 2 Momentum each, 1 with Area). Empty when the token is in no squad or
 * the optional rule is off. `excludeIds`: tokens already hit directly.
 * @returns {TokenDocument[]}
 */
export function squadExtraHitCandidates(targetToken, excludeIds = []) {
  if (!squadRulesOn()) return [];
  const doc = _doc(targetToken);
  const skip = new Set([doc?.id, ...excludeIds].filter(Boolean));
  return getSquadMembers(doc).filter(m => !skip.has(m.id));
}

/**
 * Members an attacking squad may Defeat to cancel a complication, the leader
 * left out (it is the one rolling). `squad` is a stored squad attack
 * (`weaponContext.squad`); its first member is the leader. Only a squad of
 * tokens has members to lose.
 * @returns {{uuid: string, name: string}[]}
 */
export function squadDefeatCandidates(squad, scene = globalThis.canvas?.scene) {
  if (!squadRulesOn() || squad?.source !== "tokens") return [];
  const ids = Array.from(squad.memberTokenIds ?? []);
  const get = id => scene?.tokens?.get?.(id) ?? null;
  const leader = get(ids[0]);
  const pool = leader
    ? getSquadMembers(leader).filter(m => m.id !== leader.id)
    : ids.slice(1).map(get).filter(t => t && !isOutOfAction(t));
  return pool.map(t => ({ uuid: t.uuid, name: t.name }));
}

/**
 * A member Defeated to cancel a complication: flag it so the squad stops
 * counting it — no die, no share of the hit bonus, off the tracker count. Its
 * conditions are left alone: whether it is Stunned, Killed, Disabled or
 * Destroyed is the GM's call with the usual tools, and any of those already
 * counts as down. Leaving or re-forming a squad clears the flag.
 */
export async function defeatSquadMember(tokenOrDoc) {
  const doc = _doc(tokenOrDoc);
  if (!doc || isOutOfAction(doc)) return false;
  await doc.setFlag(MODULE, SQUAD_DEFEATED_FLAG, true);
  return true;
}

/** Extra Severity / Damage a stored squad (from a weapon context) adds. */
export function squadBonusFor(squad, kind) {
  if (!squad || squad.active === false) return 0;
  if (kind && squad.kind !== kind) return 0;
  return Math.max(0, Number(squad.bonus) || 0);
}

/**
 * Make these tokens one squad. GM only (token flags on NPC tokens).
 * @returns {Promise<{ok: boolean, reason?: string, id?: string}>}
 */
export async function formSquad(tokens) {
  const docs = Array.from(tokens ?? []).map(_doc).filter(Boolean);
  const check = checkSquadGroup(docs.map(d => ({
    name: d.name,
    baseActorId: baseActorIdOf(d),
    kind: squadKindOf(d.actor),
  })));
  if (!check.ok) return check;
  if (new Set(docs.map(d => d.parent?.id)).size > 1) {
    return { ok: false, reason: "Every member of a squad must be on the same scene." };
  }
  const id = foundry.utils.randomID();
  const scene = docs[0].parent;
  await scene.updateEmbeddedDocuments("Token",
    docs.map(d => ({ _id: d.id, [`flags.${MODULE}.${SQUAD_FLAG}`]: id,
      ...(d.getFlag?.(MODULE, SQUAD_DEFEATED_FLAG) ? _unset(`flags.${MODULE}.${SQUAD_DEFEATED_FLAG}`) : {}) })));
  return { ok: true, id, kind: check.kind };
}

/** An update removing one key, in v14's operator form (the "-=" prefix is deprecated). */
function _unset(path) {
  const Del = foundry.data.operators?.ForcedDeletion;
  if (Del) return { [path]: new Del() };
  const i = path.lastIndexOf(".");
  return { [`${path.slice(0, i)}.-=${path.slice(i + 1)}`]: null };
}

/** Take these tokens out of whatever squad they are in. */
export async function leaveSquad(tokens) {
  const docs = Array.from(tokens ?? []).map(_doc).filter(d => d && squadIdOf(d));
  const byScene = new Map();
  for (const d of docs) {
    if (!byScene.has(d.parent)) byScene.set(d.parent, []);
    byScene.get(d.parent).push({ _id: d.id, ..._unset(`flags.${MODULE}.${SQUAD_FLAG}`),
      ...(d.getFlag?.(MODULE, SQUAD_DEFEATED_FLAG) ? _unset(`flags.${MODULE}.${SQUAD_DEFEATED_FLAG}`) : {}) });
  }
  for (const [scene, updates] of byScene) {
    await scene.updateEmbeddedDocuments("Token", updates);
  }
  return docs.length;
}

/** Break up the whole squad this token belongs to, every member on its scene. */
export async function disbandSquad(tokenOrDoc) {
  const doc = _doc(tokenOrDoc);
  const id = squadIdOf(doc);
  if (!id) return 0;
  const all = (doc.parent?.tokens?.contents ?? []).filter(t => squadIdOf(t) === id);
  return leaveSquad(all);
}
