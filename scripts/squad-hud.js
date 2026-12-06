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
