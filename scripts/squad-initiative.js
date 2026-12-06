/**
 * sta2e-toolkit | squad-initiative.js
 *
 * A squad takes one place in the combat tracker. Every member acts on that one
 * turn, so the tracker holds one combatant per squad, named after the type and
 * its size ("Jem'Hadar Soldier Squad (4)", "Bird-of-Prey Squadron (3)").
 *
 * Three ways in, one idempotent pass:
 *   - `preCreateCombatant` refuses a member whose squad already has a combatant
 *     in that combat (and the second of two members added in one batch);
 *   - `syncSquadCombatants(scene)` keeps one combatant per squad: duplicates
 *     deleted, the name and size kept current, and the combatant moved to a
 *     living member when the one it pointed at is dead or gone. The active GM
 *     runs it after a combatant is added, a token is deleted, a member's
 *     conditions change or a combatant is marked defeated;
 *   - forming, leaving and disbanding (squad-hud.js) call it too, and leaving
 *     gives the tokens that left their own combatant back.
 *
 * The keeper carries the combatant flag `squadId`, so a squad is still found
 * after the token its combatant pointed at was deleted. A token that has left
 * its squad wins over that flag: its combatant is an ordinary one again.
 */

import { isActiveGM } from "./gm-authority.js";
import {
  SQUAD_FLAG, squadRulesOn, squadIdOf, getSquadMembers, isOutOfAction, baseActorIdOf, squadKindOf,
} from "./squad.js";

const MODULE = "sta2e-toolkit";

/** An update removing one key, in v14's operator form (the "-=" prefix is deprecated). */
function _unset(path) {
  const Del = foundry.data.operators?.ForcedDeletion;
  if (Del) return { [path]: new Del() };
  const i = path.lastIndexOf(".");
  return { [`${path.slice(0, i)}.-=${path.slice(i + 1)}`]: null };
}

function _sceneToken(combatant) {
  if (combatant.token) return combatant.token;
  const scene = game.scenes?.get(combatant.sceneId);
  return scene?.tokens?.get(combatant.tokenId) ?? null;
}

/** Which squad a combatant stands for, or null. */
function _combatantSquadId(combatant) {
  const token = _sceneToken(combatant);
  if (token) return squadIdOf(token);
  return combatant.getFlag?.(MODULE, "squadId") ?? null;
}

/** Combats with a combatant on this scene. */
function _combatsOn(scene) {
  return Array.from(game.combats ?? []).filter(c =>
    c.scene?.id === scene.id || c.combatants.some(cb => cb.sceneId === scene.id));
}

/** Every token on the scene carrying this squad id, living or not. */
function _allWithSquad(scene, id) {
  return (scene?.tokens?.contents ?? []).filter(t => squadIdOf(t) === id);
}

/** "Jem'Hadar Soldier Squad (4)". */
export function squadCombatantName(tokenDoc, size) {
  const base = game.actors?.get(baseActorIdOf(tokenDoc))?.name ?? tokenDoc?.name ?? "Squad";
  const word = squadKindOf(tokenDoc?.actor) === "ship" ? "Squadron" : "Squad";
  return `${base} ${word} (${size})`;
}

// ── refusing duplicates ─────────────────────────────────────────────────────

// combatId|squadId taken earlier in the same batch; cleared next tick.
const _batch = new Set();

function _onPreCreateCombatant(combatant, data) {
  if (!squadRulesOn()) return;
  const combat = combatant.parent;
  const token = _sceneToken(combatant)
    ?? game.scenes?.get(data?.sceneId)?.tokens?.get(data?.tokenId) ?? null;
  const id = token ? squadIdOf(token) : null;
  if (!combat || !id) return;
  const key = `${combat.id}|${id}`;
  const taken = _batch.has(key) || combat.combatants.some(cb => _combatantSquadId(cb) === id);
  if (taken) return false;
  _batch.add(key);
  setTimeout(() => _batch.delete(key), 0);
}

// ── keeping one combatant per squad ─────────────────────────────────────────

/**
 * One combatant per squad in every combat on this scene, named for the squad.
 * Active GM only; safe to call any number of times.
 */
export async function syncSquadCombatants(scene = canvas?.scene) {
  if (!scene || !isActiveGM()) return;
  for (const combat of _combatsOn(scene)) {
    const groups = new Map();
    for (const cb of combat.combatants) {
      const token = _sceneToken(cb);
      const id = _combatantSquadId(cb);
      if (!id) {
        // Left its squad: an ordinary combatant again.
        if (token && cb.getFlag?.(MODULE, "squadId")) {
          await cb.update({ name: token.name, ..._unset(`flags.${MODULE}.squadId`) }).catch(() => {});
        }
        continue;
      }
      if (cb.sceneId && cb.sceneId !== scene.id) continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(cb);
    }

    for (const [id, list] of groups) {
      const tokens = _allWithSquad(scene, id);
      const living = tokens.length ? getSquadMembers(tokens.find(t => !isOutOfAction(t)) ?? tokens[0]) : [];
      // Keep the combatant whose token is still in the fight, earliest in turn order.
      const order = combat.turns ?? [];
      const rank = cb => { const i = order.indexOf(cb); return i < 0 ? Infinity : i; };
      const sorted = [...list].sort((a, b) => {
        const aLive = living.some(t => t.id === a.tokenId) ? 0 : 1;
        const bLive = living.some(t => t.id === b.tokenId) ? 0 : 1;
        return aLive - bLive || rank(a) - rank(b);
      });
      const keeper = sorted[0];
      const extras = sorted.slice(1).map(cb => cb.id);
      if (extras.length) {
        await combat.deleteEmbeddedDocuments("Combatant", extras).catch(err =>
          console.warn("STA2e Toolkit | squad combatant cleanup failed:", err));
      }

      const update = {};
      let target = _sceneToken(keeper);
      if ((!target || isOutOfAction(target)) && living.length) {
        target = living[0];
        Object.assign(update, { tokenId: target.id, actorId: target.actorId, sceneId: scene.id, defeated: false });
      }
      if (!target) continue;
      const size = living.length;
      const name = size >= 2 ? squadCombatantName(target, size) : target.name;
      if (keeper.name !== name) update.name = name;
      if (keeper.getFlag?.(MODULE, "squadId") !== id) update[`flags.${MODULE}.squadId`] = id;
      if (Object.keys(update).length) {
        await keeper.update(update).catch(err =>
          console.warn("STA2e Toolkit | squad combatant update failed:", err));
      }
    }
  }
}

/**
 * Before tokens leave a squad: note every combat the squad is in, so the ones
 * leaving (and what is left of the squad) get a combatant of their own after.
 * @returns {() => Promise<void>} call after the flags are removed
 */
export function prepareSquadLeave(tokens) {
  const docs = Array.from(tokens ?? []).map(t => t?.document ?? t).filter(Boolean);
  const scene = docs[0]?.parent;
  if (!scene) return async () => {};
  const ids = new Set(docs.map(squadIdOf).filter(Boolean));
  const combats = _combatsOn(scene).filter(c => c.combatants.some(cb => ids.has(_combatantSquadId(cb))));
  const squadTokens = [...ids].flatMap(id => _allWithSquad(scene, id));
  const hidden = new Map(combats.map(c => [c.id,
    c.combatants.find(cb => ids.has(_combatantSquadId(cb)))?.hidden ?? false]));
  return async () => {
    if (!game.user.isGM) return;
    for (const combat of combats) {
      const create = [];
      const seen = new Set();
      for (const t of squadTokens) {
        if (isOutOfAction(t)) continue;
        const id = squadIdOf(t);
        if (combat.combatants.some(cb => cb.tokenId === t.id)) { if (id) seen.add(id); continue; }
        if (id) {
          // Still in a squad: one combatant for what is left of it.
          if (seen.has(id) || combat.combatants.some(cb => _combatantSquadId(cb) === id)) continue;
          seen.add(id);
        }
        create.push({ tokenId: t.id, sceneId: scene.id, actorId: t.actorId, hidden: hidden.get(combat.id) });
      }
      if (create.length) {
        await combat.createEmbeddedDocuments("Combatant", create).catch(err =>
          console.warn("STA2e Toolkit | re-adding squad members to combat failed:", err));
      }
    }
    await syncSquadCombatants(scene);
  };
}

// ── hooks ───────────────────────────────────────────────────────────────────

const _pending = new Map();
function _queueSync(scene) {
  if (!scene || !squadRulesOn() || !isActiveGM()) return;
  clearTimeout(_pending.get(scene.id));
  _pending.set(scene.id, setTimeout(() => {
    _pending.delete(scene.id);
    syncSquadCombatants(scene).catch(err => console.warn("STA2e Toolkit | squad combat sync failed:", err));
  }, 150));
}

function _sceneOfCombatant(cb) {
  return game.scenes?.get(cb.sceneId) ?? cb.parent?.scene ?? null;
}

export function registerSquadInitiative() {
  Hooks.on("preCreateCombatant", _onPreCreateCombatant);
  Hooks.on("createCombatant", cb => {
    if (_combatantSquadId(cb)) _queueSync(_sceneOfCombatant(cb));
  });
  Hooks.on("updateCombatant", (cb, changed) => {
    if ("defeated" in (changed ?? {}) && _combatantSquadId(cb)) _queueSync(_sceneOfCombatant(cb));
  });
  Hooks.on("deleteToken", doc => {
    if (squadIdOf(doc)) _queueSync(doc.parent);
  });
  Hooks.on("updateToken", (doc, changed) => {
    const f = changed?.flags?.[MODULE];
    if (!f) return;
    const memberChange = ["conditions", "shipStatus", "squadDefeated", "-=squadDefeated"].some(k => k in f);
    if ((memberChange && squadIdOf(doc)) || (SQUAD_FLAG in f) || (`-=${SQUAD_FLAG}` in f)) _queueSync(doc.parent);
  });
  // A member's dead / unconscious status is an ActiveEffect on its actor.
  const onEffect = effect => {
    const actor = effect?.parent;
    if (!actor || actor.documentName !== "Actor") return;
    const docs = actor.token ? [actor.token] : actor.getActiveTokens?.(false, true) ?? [];
    for (const doc of docs) if (squadIdOf(doc)) _queueSync(doc.parent);
  };
  Hooks.on("createActiveEffect", onEffect);
  Hooks.on("deleteActiveEffect", onEffect);
}
