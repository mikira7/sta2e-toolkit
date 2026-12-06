/**
 * sta2e-toolkit | squad-hud.js
 *
 * The Squad section of the Token HUD toolkit menu (token-toolkit-hud.js):
 * form a squad from the selected tokens, show who is in this token's squad,
 * take tokens out, or break it up. Offered only while the optional squad rule
 * (`squadRules`) is on, and only on tokens that can join one — a minor NPC or
 * an NPC ship. The menu itself is GM-only.
 *
 * Like the Q section it reads the selection when the HUD's token is part of
 * it, so selecting four Bird-of-Prey tokens and right-clicking one forms the
 * squadron of four.
 */

import { buildHudItem } from "./token-hud-util.js";
import {
  squadRulesOn, squadKindOf, squadIdOf, getSquadMembers,
  formSquad, leaveSquad, disbandSquad,
} from "./squad.js";
import { syncSquadCombatants, prepareSquadLeave } from "./squad-initiative.js";
import { SQUAD_FORMATIONS, planSquadFormation, bearingToRotation } from "./squad-formation.js";
import { isSceneHeadingLocked } from "./scene-warp.js";

const FORMATION_GLIDE_MS = 900;
/** How long a ship takes to come round to its new heading once it has stopped. */
const FORMATION_TURN_MS = 700;

/**
 * Put the squad into a formation: plan it (squad-formation.js) and glide every
 * member that moves into its slot in one update. Ships turn to the formation's
 * heading (or to face the target when surrounding it); ground NPCs only move,
 * and nothing turns while Scene Warp holds the formation heading.
 */
async function _applyFormation(token, formation) {
  const living = getSquadMembers(token).map(d => canvas.tokens?.get(d.id)).filter(Boolean);
  if (living.length < 2) { ui.notifications.warn("A formation needs at least two members still in the fight."); return; }
  const grid = canvas.grid?.size ?? 100;
  const info = t => ({ id: t.id, center: t.center, rotation: t.document.rotation ?? 0, size: Math.max(t.w, t.h) });
  const [lead, ...rest] = living;
  let target = null;
  if (formation === "surround") {
    const targets = Array.from(game.user.targets ?? []).filter(t => !living.some(m => m.id === t.id));
    if (targets.length !== 1) { ui.notifications.warn("Target exactly one token for the squad to surround."); return; }
    target = { center: targets[0].center, size: Math.max(targets[0].w, targets[0].h) };
  }
  const plan = planSquadFormation(formation, { leader: info(lead), members: rest.map(info), target, gridSize: grid });
  if (!plan.ok) { ui.notifications.warn(plan.reason); return; }
  const turn = squadKindOf(lead.actor) === "ship" && !isSceneHeadingLocked();
  const scene = lead.document.parent ?? canvas.scene;
  // Ships turn onto their course, glide there, then turn to their place's
  // facing once stopped — three updates, each waited out.
  // Sent together, Foundry runs the turn over the same short glide, so a ship
  // swung round almost instantly at the start of its move.
  const moves = plan.moves.map(m => {
    const t = canvas.tokens.get(m.id);
    return { _id: m.id, x: m.center.x - t.w / 2, y: m.center.y - t.h / 2 };
  }).filter(u => {
    const d = scene.tokens.get(u._id);
    return Math.abs((d?.x ?? 0) - u.x) > 0.5 || Math.abs((d?.y ?? 0) - u.y) > 0.5;
  });
  // A ship turns onto its line of travel before it sets off.
  if (turn && moves.length) {
    const headings = moves.map(u => {
      const d = scene.tokens.get(u._id);
      const bearing = Math.atan2(u.y - d.y, u.x - d.x);
      return { _id: u._id, rotation: bearingToRotation(bearing) };
    }).filter(u => _turnBy(scene.tokens.get(u._id)?.rotation, u.rotation) > 0.5);
    if (headings.length) {
      await scene.updateEmbeddedDocuments("Token", headings, {
        animate: true, animation: { duration: FORMATION_TURN_MS, easing: "easeInOutCosine" },
      });
      await _glideDone([], FORMATION_TURN_MS);
    }
  }
  if (moves.length) {
    await scene.updateEmbeddedDocuments("Token", moves, {
      animate: true, animation: { duration: FORMATION_GLIDE_MS, easing: "easeInOutCosine" },
    });
    await _glideDone(moves.map(u => canvas.tokens?.get(u._id)), FORMATION_GLIDE_MS);
  }
  if (!turn) return;
  const turns = plan.moves
    .filter(m => {
      const d = scene.tokens.get(m.id);
      return d && _turnBy(d.rotation, m.rotation) > 0.5;
    })
    .map(m => ({ _id: m.id, rotation: m.rotation }));
  if (!turns.length) return;
  await scene.updateEmbeddedDocuments("Token", turns, {
    animate: true, animation: { duration: FORMATION_TURN_MS, easing: "easeInOutCosine" },
  });
}

/** Degrees between two rotations, the short way round. */
function _turnBy(from, to) {
  return Math.abs(((((to - (from ?? 0)) % 360) + 540) % 360) - 180);
}

/** Wait until these tokens have finished gliding (or the glide time has passed). */
async function _glideDone(tokens, ms) {
  const timer = new Promise(r => setTimeout(r, ms + 80));
  const anims = tokens.map(t => t?.movementAnimationPromise).filter(p => p?.then);
  await Promise.race([Promise.all([timer, ...anims]), new Promise(r => setTimeout(r, ms + 1500))]);
}

function _selection(token) {
  const controlled = canvas.tokens?.controlled ?? [];
  return controlled.some(t => t.id === token.id) ? controlled : [token];
}

function _noun(kind, n) {
  if (kind === "ship") return n === 1 ? "ship" : "ships";
  return n === 1 ? "NPC" : "NPCs";
}

function _buildRows(host) {
  const token = host.token;
  const kind = squadKindOf(token.actor);
  const rows = [];
  const selected = _selection(token);
  const inSquad = !!squadIdOf(token);
  const members = inSquad ? getSquadMembers(token) : [];
  const squadWord = kind === "ship" ? "Squadron" : "Squad";

  if (inSquad) {
    const info = document.createElement("div");
    info.className = "sta2e-hud-item sta2e-hud-note";
    info.style.cssText = "cursor:default;opacity:0.85;font-size:11px;white-space:normal;";
    info.textContent = `${squadWord} of ${members.length}: ${members.map(m => m.name).join(", ")}`;
    rows.push(info);
  }

  if (selected.length >= 2) {
    rows.push(buildHudItem({
      icon: "fas fa-people-group",
      label: `Form ${squadWord} (${selected.length})`,
      tooltip: `Make the ${selected.length} selected tokens one ${squadWord.toLowerCase()} — all must be the same type`,
    }, async () => {
      const res = await formSquad(selected);
      if (!res.ok) { ui.notifications.warn(res.reason); return; }
      ui.notifications.info(`${squadWord} formed: ${selected.length} ${_noun(res.kind, selected.length)}.`);
      // One place in the combat tracker for the whole squad.
      await syncSquadCombatants(token.document?.parent ?? canvas.scene);
      host.rebuild();
    }));
  } else if (!inSquad) {
    const hint = document.createElement("div");
    hint.className = "sta2e-hud-item sta2e-hud-note";
    hint.style.cssText = "cursor:default;opacity:0.75;font-size:11px;white-space:normal;";
    hint.textContent = `Select two or more of the same ${kind === "ship" ? "ship" : "minor NPC"} to form a ${squadWord.toLowerCase()}.`;
    rows.push(hint);
  }

  if (inSquad && members.length >= 2) {
    const head = document.createElement("div");
    head.className = "sta2e-hud-item sta2e-hud-note";
    head.style.cssText = "cursor:default;opacity:0.75;font-size:11px;";
    head.textContent = `Formation — on ${members[0].name}`;
    rows.push(head);
    for (const [id, f] of Object.entries(SQUAD_FORMATIONS)) {
      rows.push(buildHudItem({
        icon: f.icon,
        label: f.label,
        tooltip: id === "surround"
          ? "Ring your one targeted token, every member facing it"
          : `${f.label}, led by ${members[0].name} where it stands and on its heading`,
      }, async () => {
        try { await _applyFormation(token, id); }
        catch (err) { console.error("STA2e Toolkit | squad formation failed:", err); ui.notifications.error("Formation failed — see the console."); }
      }));
    }
  }

  if (inSquad) {
    const leaving = selected.filter(t => squadIdOf(t));
    rows.push(buildHudItem({
      icon: "fas fa-user-minus",
      label: leaving.length > 1 ? `Leave ${squadWord} (${leaving.length})` : `Leave ${squadWord}`,
      tooltip: "Take the selected tokens out of their squad",
    }, async () => {
      const after = prepareSquadLeave(leaving);
      await leaveSquad(leaving);
      await after();
      host.rebuild();
    }));
    rows.push(buildHudItem({
      icon: "fas fa-people-arrows",
      label: `Disband ${squadWord}`,
      tooltip: "Break the whole squad up",
      danger: true,
    }, async () => {
      const after = prepareSquadLeave(members.length ? members : [token]);
      const n = await disbandSquad(token);
      await after();
      ui.notifications.info(`${squadWord} disbanded (${n} tokens).`);
      host.rebuild();
    }));
  }

  return rows;
}

/** @see token-toolkit-hud.js for the section descriptor contract. */
export const SQUAD_SECTION = {
  id: "squad",
  label: "Squad",
  icon: "fas fa-people-group",
  tooltip: "Squad — group minor NPCs or NPC ships of one type to attack as one",
  available: (token) => squadRulesOn() && !!squadKindOf(token?.actor),
  build: _buildRows,
};
