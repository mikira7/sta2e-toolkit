/**
 * sta2e-toolkit | squad-tasks.js
 *
 * Combat tasks a squad takes together. Attacks and movement have their own
 * homes (squad.js, squad-volley.js, ship-card-movement.js); this file is the
 * rest:
 *
 *  - SHARED STATE. One `updateToken` hook, on the active GM, copies the flags
 *    in SQUAD_SHARED_FLAGS (Targeting Solution, Calibrate Weapons / Sensors,
 *    armed weapons, the defence mode, rerouted power) and the shared
 *    conditions (Attack Pattern) from whichever member changed to every other
 *    member. It sits on the flags rather than on the tasks, so every path that
 *    sets or spends one — the HUD, the roller, the opposed pipeline, a badge
 *    click — keeps the squad in step without knowing about squads.
 *  - FAN-OUT. Tasks that also draw something or change each ship's own track
 *    (cloak, Warp Flee, Modulate Shields, Prepare's shields, Prone, Guard)
 *    call `squadPeerTokens` / `runForSquad` at their own call sites.
 *
 * Damage control is deliberately not shared: each ship repairs its own breaches.
 */

import { squadRulesOn, squadIdOf, baseActorIdOf, getSquadMembers, SQUAD_FLAG } from "./squad.js";
import { squadSharedSync, touchedFlagKeys, SQUAD_UNSET, FOLLOW_STEP_MS } from "./squad-data.js";
import { isActiveGM } from "./gm-authority.js";

const MODULE = "sta2e-toolkit";

function _doc(tokenOrDoc) {
  return tokenOrDoc?.document ?? tokenOrDoc ?? null;
}

/**
 * The other members of this token's squad that can still act, as canvas
 * Tokens the current user may update. Empty when the token is in no squad,
 * the rule is off, or the token is not on the viewed scene.
 */
export function squadPeerTokens(tokenOrDoc) {
  if (!squadRulesOn()) return [];
  const doc = _doc(tokenOrDoc);
  if (!doc || !squadIdOf(doc)) return [];
  return getSquadMembers(doc)
    .filter(d => d.id !== doc.id && d.isOwner)
    .map(d => canvas?.tokens?.get?.(d.id))
    .filter(Boolean);
}

/** Every other token in this squad on its scene, down or not. */
function _allPeerDocs(doc) {
  const id = squadIdOf(doc);
  if (!id) return [];
  const base = baseActorIdOf(doc);
  return (doc.parent?.tokens?.contents ?? [])
    .filter(t => t.id !== doc.id && squadIdOf(t) === id && baseActorIdOf(t) === base);
}

/** The squad's one combatant in the active combat (squad-initiative.js keeps one). */
export function squadCombatantFor(tokenOrDoc, combat = game.combat) {
  const doc = _doc(tokenOrDoc);
  const id = squadIdOf(doc);
  if (!id || !combat) return null;
  return combat.combatants.find(c =>
    c.getFlag?.(MODULE, "squadId") === id || squadIdOf(c.token) === id) ?? null;
}

/**
 * Run a per-token sequence for the leader and, staggered FOLLOW_STEP_MS
 * apart, for each other member that `want(peer)` accepts. Members run with
 * `{follower: true}` so they can stay silent and post no card.
 * @param {Token} token
 * @param {(tok: Token, opts: {follower: boolean}) => Promise} runOne
 * @param {{want?: (tok: Token) => boolean}} [opts]
 * @returns {Promise<Token[]>} the members that followed
 */
export async function runForSquad(token, runOne, { want = () => true } = {}) {
  let peers = [];
  try { peers = squadPeerTokens(token).filter(want); } catch (err) {
    console.warn("STA2e Toolkit | squad fan-out skipped:", err);
  }
  const runs = [runOne(token, { follower: false })];
  peers.forEach((peer, i) => {
    runs.push((async () => {
      await new Promise(r => setTimeout(r, (i + 1) * FOLLOW_STEP_MS));
      if (!peer.document?.parent?.tokens?.get?.(peer.id)) return;
      await runOne(peer, { follower: true });
    })().catch(err => console.warn(`STA2e Toolkit | squad member ${peer.name} failed:`, err)));
  });
  await Promise.all(runs);
  return peers;
}

/** An update removing one key, in v14's operator form. */
function _unset(path) {
  const Del = foundry.data.operators?.ForcedDeletion;
  if (Del) return { [path]: new Del() };
  const i = path.lastIndexOf(".");
  return { [`${path.slice(0, i)}.-=${path.slice(i + 1)}`]: null };
}

async function _mirror(doc, changes, options) {
  if (options?.sta2eSquadMirror) return;
  if (!isActiveGM() || !squadRulesOn() || !squadIdOf(doc)) return;
  const touched = touchedFlagKeys(changes?.flags?.[MODULE]);
  if (!touched.length || touched.includes(SQUAD_FLAG)) return;
  const sourceFlags = doc.flags?.[MODULE] ?? {};
  const updates = [];
  for (const peer of _allPeerDocs(doc)) {
    const sync = squadSharedSync(touched, sourceFlags, peer.flags?.[MODULE] ?? {});
    if (!sync) continue;
    const u = { _id: peer.id };
    for (const [key, value] of Object.entries(sync)) {
      if (value === SQUAD_UNSET) Object.assign(u, _unset(`flags.${MODULE}.${key}`));
      else u[`flags.${MODULE}.${key}`] = value;
    }
    updates.push(u);
  }
  if (!updates.length) return;
  try {
    await doc.parent.updateEmbeddedDocuments("Token", updates, { sta2eSquadMirror: true });
  } catch (err) {
    console.warn("STA2e Toolkit | squad shared-state sync failed:", err);
  }
}

export function registerSquadTasks() {
  Hooks.on("updateToken", (doc, changes, options) => { _mirror(doc, changes, options); });
}
