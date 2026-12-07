/**
 * sta2e-toolkit | spawn-queue.js
 *
 * The drag-actors-in-here queue shared by the spawn window's LCARS tabs.
 *
 * Lifted out of transporter.js when the Q tab arrived wanting exactly the same
 * widget. Everything is scoped to a container element and addressed by class,
 * never by element id — the spawn window keeps every tab mounted at once, so
 * two queues with the same ids would be a live collision.
 *
 * Markup uses the shared `.sw-*` class names from styles/spawn-window.css, so
 * one stylesheet serves every tab that uses this widget.
 *
 * Entry shape (the queue is a plain array the caller owns and mutates in
 * place — the drop wiring and every row's buttons close over that array):
 *   { id, actorId, actor, name, img, isLinked, isWildcard, wildcardPath, quantity,
 *     squad, cloak }
 *
 * Two presets ride on an entry, each a toggle key on its row:
 *   • `squad` — the copies of that entry arrive as one squad (the token flag
 *     `squad`, one random id per entry). Offered only while the optional squad
 *     rule is on, for an unlinked actor that can join one (`squadKindOf`), and
 *     only counts with two or more copies. One entry is one squad because a
 *     squad must come from one base actor.
 *   • `cloak` — the ship arrives already cloaked. Offered only where the queue
 *     was built with `{cloak: true}` (the Ships tab) and the actor has a
 *     cloaking device. The tab does the cloaking; this only records the choice.
 * Both are read back as `squadId` / `cloak` on each `expandQueue` item and
 * written into token data by `applySpawnPresets`.
 */

import { SQUAD_FLAG, squadKindOf, squadRulesOn } from "./squad.js";
import { hasCloakingDevice } from "./combat/combat-definitions.js";

/** Per-actor copy limit. There is no *total* cap here; tabs impose their own. */
export const MAX_PER_ACTOR = 20;

const MODULE = "sta2e-toolkit";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));

// ── Markup ────────────────────────────────────────────────────────────────────

/**
 * The drop zone and its (initially empty) list. `cloak` offers the Cloak preset
 * on rows whose actor has a cloaking device; it is stamped on the zone so every
 * later render of the rows can see it without being passed it.
 */
export function buildQueueHTML({ hint = "⟡ Drag tokens or actors from sidebar ⟡", cloak = false } = {}) {
  return `
    <div class="sw-drop-zone"${cloak ? ` data-cloak="1"` : ""}>
      <div class="sw-drop-hint">${esc(hint)}</div>
      <div class="sw-token-list"></div>
    </div>`;
}

// ── Presets ───────────────────────────────────────────────────────────────────

/** Can this entry be preset as a squad? */
export function canPresetSquad(entry) {
  return !entry.isLinked && squadRulesOn() && !!squadKindOf(entry.actor);
}

/** Can this entry be preset to arrive cloaked? */
export function canPresetCloak(entry) {
  return hasCloakingDevice(entry.actor);
}

/**
 * Write an item's presets into the token data about to be created: the squad
 * flag, and `hidden` for a ship arriving cloaked (so no player ever sees it
 * appear). The cloak itself — status, shields — is the caller's, after creation.
 */
export function applySpawnPresets(data, item) {
  if (item?.squadId) foundry.utils.setProperty(data, `flags.${MODULE}.${SQUAD_FLAG}`, item.squadId);
  if (item?.cloak) data.hidden = true;
  return data;
}

function _toggleKey(label, title, on, onChange) {
  const key = document.createElement("span");
  key.className = `sw-row-toggle${on ? " is-on" : ""}`;
  key.textContent = label;
  key.title = title;
  key.addEventListener("click", () => {
    const next = !key.classList.contains("is-on");
    key.classList.toggle("is-on", next);
    onChange(next);
  });
  return key;
}

// ── Rows ──────────────────────────────────────────────────────────────────────

function buildQueueItem(entry, queue, container) {
  const offerCloak = container.closest(".sw-drop-zone")?.dataset.cloak === "1";
  const item = document.createElement("div");
  item.className = "sw-token-item";
  item.dataset.id = entry.id;

  const img = document.createElement("img");
  img.src = entry.img;
  item.appendChild(img);

  const name = document.createElement("span");
  name.className   = "sw-token-name";
  name.textContent = entry.name;
  item.appendChild(name);

  const badge = document.createElement("span");
  badge.className = `sw-token-badge ${entry.isLinked ? "is-linked" : "is-wildcard"}`;
  badge.textContent = entry.isLinked ? "LINKED" : (entry.isWildcard ? "WILD" : "UNLINK");
  item.appendChild(badge);

  // Presets. The squad key dims while there is only one copy, since a squad of
  // one is no squad; the choice is kept, so raising the count brings it back.
  let squadKey = null;
  if (canPresetSquad(entry)) {
    const kind = squadKindOf(entry.actor) === "ship" ? "squadron" : "squad";
    squadKey = _toggleKey(kind === "squadron" ? "SQDN" : "SQUAD",
      `The copies of ${entry.name} arrive as one ${kind} (needs 2 or more).`,
      !!entry.squad, on => { entry.squad = on; });
    squadKey.classList.toggle("is-dim", entry.quantity < 2);
    item.appendChild(squadKey);
  } else {
    entry.squad = false;
  }
  if (offerCloak && canPresetCloak(entry)) {
    item.appendChild(_toggleKey("CLOAK",
      `${entry.name} arrives with its cloaking device engaged — hidden, shields down, no warp flash.`,
      !!entry.cloak, on => { entry.cloak = on; }));
  } else {
    entry.cloak = false;
  }
  const dimSquad = () => squadKey?.classList.toggle("is-dim", entry.quantity < 2);

  // A linked actor has exactly one token by definition, so no quantity control.
  if (!entry.isLinked) {
    const qCtrl = document.createElement("div");
    qCtrl.className = "sw-quantity-ctrl";
    const minus = document.createElement("span");
    minus.className   = "sw-qty-btn";
    minus.textContent = "−";
    const display = document.createElement("span");
    display.className   = "sw-qty-display";
    display.textContent = entry.quantity;
    const plus = document.createElement("span");
    plus.className   = "sw-qty-btn";
    plus.textContent = "+";
    minus.addEventListener("click", () => {
      if (entry.quantity > 1) { entry.quantity--; display.textContent = entry.quantity; dimSquad(); }
    });
    plus.addEventListener("click", () => {
      if (entry.quantity < MAX_PER_ACTOR) { entry.quantity++; display.textContent = entry.quantity; dimSquad(); }
      else ui.notifications.warn(`Maximum ${MAX_PER_ACTOR} copies per actor.`);
    });
    qCtrl.append(minus, display, plus);
    item.appendChild(qCtrl);
  }

  const remove = document.createElement("span");
  remove.className   = "sw-remove-btn";
  remove.textContent = "✕";
  remove.addEventListener("click", () => {
    const i = queue.findIndex(t => t.id === entry.id);
    if (i >= 0) queue.splice(i, 1);
    item.remove();
  });
  item.appendChild(remove);

  container.appendChild(item);
}

// ── Rendering ─────────────────────────────────────────────────────────────────

/**
 * Redraw the list from the array, dropping anyone whose actor has been deleted
 * since — a queue outlives the window, so a stale entry would blow up mid-spawn.
 *
 * Entries are spliced out in place rather than filtered into a new array,
 * because the drop wiring closes over this exact array.
 */
export function renderQueue(scope, queue) {
  const list = scope?.querySelector(".sw-token-list");
  if (!list) return;

  let dropped = 0;
  for (let i = queue.length - 1; i >= 0; i--) {
    if (!game.actors.get(queue[i].actorId)) { queue.splice(i, 1); dropped++; }
  }
  if (dropped) ui.notifications.warn(`Removed ${dropped} deleted actor(s) from the queue.`);

  list.innerHTML = "";
  for (const entry of queue) buildQueueItem(entry, queue, list);
}

/** How many tokens the queue will actually create. */
export function queueTotal(queue) {
  return queue.reduce((sum, e) => sum + (e.isLinked ? 1 : e.quantity), 0);
}

/**
 * The squad id this entry's copies will share, or null — a fresh id per call,
 * so spawning the same queue twice makes two squads. Re-checks the rule, since
 * the setting may have been turned off while the queue sat there.
 */
export function entrySquadId(entry, count = entry.isLinked ? 1 : entry.quantity) {
  return entry.squad && count >= 2 && canPresetSquad(entry) ? foundry.utils.randomID() : null;
}

/** Flatten to one entry per token, numbering the copies and carrying the presets. */
export function expandQueue(queue) {
  const out = [];
  for (const entry of queue) {
    const count = entry.isLinked ? 1 : entry.quantity;
    const squadId = entrySquadId(entry, count);
    const cloak = !!entry.cloak && canPresetCloak(entry);
    for (let i = 0; i < count; i++) {
      out.push({ ...entry, squadId, cloak, displayName: count > 1 ? `${entry.name} ${i + 1}` : entry.name });
    }
  }
  return out;
}

// ── Drop wiring ───────────────────────────────────────────────────────────────

/** Resolve an Actor from a Foundry drag payload, or null. */
async function actorFromDrop(data) {
  if (data?.type === "Token") {
    return (canvas.tokens.get(data.tokenId) ?? canvas.tokens.get(data.id))?.actor ?? null;
  }
  if (data?.type === "Actor") {
    return (await fromUuid(data.uuid)) ?? game.actors.get(data.id) ?? null;
  }
  return null;
}

export function wireQueue(scope, queue) {
  const dropZone = scope?.querySelector(".sw-drop-zone");
  const list     = scope?.querySelector(".sw-token-list");
  if (!dropZone || !list) return;

  dropZone.addEventListener("dragover", e => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", async e => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");

    let data;
    try { data = JSON.parse(e.dataTransfer.getData("text/plain")); } catch { return; }

    const actor = await actorFromDrop(data);
    if (!actor) { ui.notifications.warn("Could not resolve an actor from that drop."); return; }
    if (queue.some(t => t.actorId === actor.id)) {
      ui.notifications.warn(`${actor.name} is already in the queue.`);
      return;
    }

    const proto  = actor.prototypeToken;
    const isWild = proto?.randomImg ?? false;
    const entry = {
      // Random suffix as well as the timestamp: two drops inside the same
      // millisecond would otherwise share an id, and removal is keyed on it.
      id:           `drop_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      actorId:      actor.id,
      actor,
      name:         actor.name,
      img:          proto?.texture?.src ?? proto?.img ?? actor.img ?? "icons/svg/mystery-man.svg",
      isLinked:     proto?.actorLink ?? false,
      isWildcard:   isWild,
      wildcardPath: isWild ? (proto?.texture?.src ?? proto?.img) : null,
      quantity:     1,
      squad:        false,
      cloak:        false,
    };

    queue.push(entry);
    buildQueueItem(entry, queue, list);
  });
}
