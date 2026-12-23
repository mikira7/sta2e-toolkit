/**
 * sta2e-toolkit | anomaly-transit.js
 *
 * Going through a Spatial Anomaly. Three ways in, one way of travelling:
 *
 *   • a token that flies into the eye, when the behavior's At the Eye setting
 *     teleports or holds it (`moveToken`, active GM only);
 *   • Send Selected on the Spatial Anomalies panel, which flies the tokens in;
 *   • the spawn window, or the panel's Bring Out, for whoever is being held.
 *
 * A token shrinks and fades into the throat, then either comes out of another
 * anomaly (or lands in a plain Region), or is kept in the world setting
 * `anomalyHold`. **A held token is its WHOLE token data**, not an actor id as
 * the transporter's buffer keeps: a ship comes back with its shields, damage,
 * conditions and flags, linked or not.
 *
 * Everything is ordinary document updates, so nothing here needs a socket. While
 * a token is small and faded its real alpha and scale are in its own flag
 * `anomalyTransit`; if the GM's client goes away half-way, the active GM puts
 * them back on the next `ready`, so a ship is never left invisible.
 *
 * Our own moves carry the option `sta2eAnomalyTransit`, which is what keeps the
 * far mouth from swallowing a ship that is coming out of it.
 */

import { isActiveGM } from "./gm-authority.js";
import { isShipActor, isSceneHeadingLocked } from "./scene-warp.js";
import { towBox } from "./tractor-tow.js";
import { anomalyGeometry, flareAnomaly, readAnomalyConfig } from "./anomaly-vfx.js";
import { ANOMALY_TYPE, isAnomalyOpen, sceneAnomalies, setAnomalyOpen } from "./spatial-anomaly-behavior.js";
import { eyeOf, exitHeading, exitPoints, inEye, pathEntersEye, throatPoint } from "./anomaly-eye.js";
import { pickDestination } from "./random-teleport-pick.js";
import { resolveDestinations, usersToPull, TELEPORT_WEIGHT_FLAG } from "./random-teleport-behavior.js";
import { addBufferGroup, buildBufferHTML, getBufferGroups, makeBufferGroup, removeBufferGroup, wireBufferButtons } from "./spawn-buffer.js";
import { swPanel } from "./spawn-chrome.js";
import { pickSpawnCentres } from "./spawn-picker.js";
import { getSceneRegion, parseLocation } from "./spawn-regions.js";

const MODULE = "sta2e-toolkit";
export const HOLD_SETTING = "anomalyHold";
const FLAG = "anomalyTransit";

const SWALLOW_MS = 650, EMERGE_MS = 1100, STAGGER_MS = 300, SMALL = 0.15;
const _sleep = ms => new Promise(r => setTimeout(r, ms));
const _busy = new Set();          // token uuids and held group ids on their way
const _crossed = new Map();       // token uuid → behavior uuid, mid scripted move

const _alive = doc => doc?.parent?.tokens?.get(doc.id) === doc;
const _grid = scene => scene?.grid?.size || 100;
const _box = doc => towBox(doc, { gridSize: _grid(doc.parent) });
const _centre = doc => { const b = _box(doc); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
const _bearingRotation = rad => rad * 180 / Math.PI - 90;      // ship art faces south at 0

/** An update of ours: walls do not stop it, and no mouth takes the token again. */
const _opts = (extra = {}) => ({ sta2eAnomalyTransit: true, constrainOptions: { ignoreWalls: true, ignoreCost: true }, ...extra });
const _glide = (ms, extra) => _opts({ animate: true, animation: { duration: ms }, ...extra });

function _place(behavior) {
  const cfg = readAnomalyConfig(behavior), geo = anomalyGeometry(behavior.parent, cfg);
  return geo ? { cfg, geo, throat: throatPoint(geo, cfg) } : null;
}

/** Every enabled anomaly in the world, as { behavior, label } — for the pickers. */
export function listAnomalies() {
  const out = [];
  for (const scene of game.scenes ?? []) {
    for (const b of sceneAnomalies(scene)) {
      if (!b.disabled) out.push({ behavior: b, scene, label: `${b.name || b.parent.name || "Anomaly"} — ${scene.name}` });
    }
  }
  return out;
}

const _anomalyOn = region => [...(region?.behaviors ?? [])].find(b => b.type === ANOMALY_TYPE && !b.disabled) ?? null;

/**
 * Open a mouth for the time a transit takes. Resolves once it is wide enough,
 * to a function that shuts it again if it was shut before.
 */
async function _openFor(behavior, docs) {
  // Hidden (cloaked) ships go through unannounced.
  if (isAnomalyOpen(behavior) || docs.every(d => d.hidden)) return () => {};
  const cfg = readAnomalyConfig(behavior);
  await setAnomalyOpen(behavior, true);
  await _sleep(cfg.aperture.openTime * 800);
  // Opens for Ships and Stay Open shut it themselves.
  return () => { if (!cfg.approach && !(cfg.stayOpen > 0)) setAnomalyOpen(behavior, false).catch(console.error); };
}

// ── In ──────────────────────────────────────────────────────────────────────

/** Turn to the eye and fly to it. */
async function _flyIn(doc, { geo }) {
  const from = _centre(doc), dx = geo.cx - from.x, dy = geo.cy - from.y;
  const dist = Math.hypot(dx, dy), grid = _grid(doc.parent);
  if (dist < grid * 0.25) return;
  if (isShipActor(doc.actor) && !isSceneHeadingLocked(doc.parent)) {
    await doc.update({ rotation: _bearingRotation(Math.atan2(dy, dx)) }, _glide(450));
    await _sleep(450);
  }
  const ms = Math.max(700, Math.min(4500, dist / grid * 220)), b = _box(doc);
  await doc.update({ x: geo.cx - b.w / 2, y: geo.cy - b.h / 2 }, _glide(ms, { sta2eScriptedMove: true }));
  await _sleep(ms);
}

/** Shrink and fade away, down the throat unless it is still flying. */
async function _swallow(doc, behavior, { throat }) {
  const src = doc._source, look = { alpha: src.alpha ?? 1, sx: src.texture?.scaleX ?? 1, sy: src.texture?.scaleY ?? 1, at: Date.now() };
  const b = _box(doc);
  // A move made now would queue behind the slide still playing.
  const pull = doc.object?.movementAnimationPromise ? {} : { x: throat.x - b.w / 2, y: throat.y - b.h / 2 };
  await doc.update({
    ...pull, alpha: 0, "texture.scaleX": look.sx * SMALL, "texture.scaleY": look.sy * SMALL, [`flags.${MODULE}.${FLAG}`]: look,
  }, _glide(SWALLOW_MS, { sta2eScriptedMove: true, sta2eAnomalyFlare: behavior.uuid }));
  await _sleep(SWALLOW_MS);
  const moving = doc.object?.movementAnimationPromise;
  if (moving) await Promise.race([moving, _sleep(8000)]);
}

const _lookOf = doc => doc.getFlag?.(MODULE, FLAG) ?? null;
const _lookUpdate = look => (look ? { alpha: look.alpha, "texture.scaleX": look.sx, "texture.scaleY": look.sy } : {});

/** Put a token's own size and opacity back. */
async function _restoreLook(doc, extra = {}, options = _opts({ animate: false })) {
  const look = _lookOf(doc);
  if (!look) return;
  await doc.update({ ..._lookUpdate(look), ...extra }, options);
  await doc.unsetFlag(MODULE, FLAG);
}

/** The whole token, as it was before it went in. */
function _heldData(doc) {
  const data = doc.toObject(), look = _lookOf(doc);
  if (look) {
    data.alpha = look.alpha;
    Object.assign(data.texture, { scaleX: look.sx, scaleY: look.sy });
    delete data.flags[MODULE][FLAG];
  }
  return data;
}

// ── Out ─────────────────────────────────────────────────────────────────────

/** Where these ships come out of an anomaly: heading, and a centre each. */
function _exits(behavior, sizes) {
  const { cfg, geo } = _place(behavior), rect = behavior.parent.parent.dimensions.sceneRect;
  const heading = exitHeading(geo, cfg, rect);
  return { heading, centres: exitPoints(geo, heading, sizes, rect) };
}

/** Centre points just outside an anomaly's mouth, for the spawn window's tabs. */
export function anomalyCentres(regionId, items) {
  const behavior = _anomalyOn(getSceneRegion(regionId));
  if (!behavior || !_place(behavior)) return null;
  return _exits(behavior, items.map(i => 2 * Math.max(i.halfW ?? 50, i.halfH ?? 50))).centres;
}

/**
 * Tokens waiting small and faded on the mouth's scene fly out of it. Never
 * throws: they exist by now, so at worst they appear where they are.
 */
async function _emerge(behavior, docs) {
  try { await _flyOut(behavior, docs); }
  catch (err) {
    console.error("STA2e Toolkit | Spatial Anomaly: could not fly them out", err);
    for (const d of docs) if (_alive(d)) await _restoreLook(d).catch(() => {});
  }
}

async function _flyOut(behavior, docs) {
  const { throat } = _place(behavior), scene = behavior.parent.parent;
  const { heading, centres } = _exits(behavior, docs.map(d => Math.max(_box(d).w, _box(d).h)));
  const turn = !isSceneHeadingLocked(scene);
  await scene.updateEmbeddedDocuments("Token", docs.map(d => {
    const b = _box(d);
    return { _id: d.id, x: throat.x - b.w / 2, y: throat.y - b.h / 2, action: "displace",
      ...(turn && isShipActor(d.actor) ? { rotation: _bearingRotation(heading) } : {}) };
  }), _opts({ animate: false, sta2eScriptedMove: true }));
  await Promise.all(docs.map(async (doc, i) => {
    await _sleep(i * STAGGER_MS);
    if (!_alive(doc)) return;
    const b = _box(doc);
    let to = { x: centres[i].x - b.w / 2, y: centres[i].y - b.h / 2 };
    try { const s = doc.getSnappedPosition?.(to); if (Number.isFinite(s?.x)) to = { x: s.x, y: s.y }; } catch { /* gridless */ }
    // Not flagged as scripted: zone logic runs once, where it stops.
    await _restoreLook(doc, to, _glide(EMERGE_MS, { sta2eAnomalyFlare: behavior.uuid }));
    await _sleep(EMERGE_MS);
  }));
}

/** Move swallowed tokens into a Region and bring them out of its anomaly, if it has one. */
async function _deliver(docs, region, { user, follow }) {
  const scene = region.parent, from = docs[0].parent, far = _anomalyOn(region);
  const level = [...(region._source?.levels ?? region.levels ?? [])][0] ?? scene.levels?.contents?.[0]?.id;
  const map = await region.teleportTokens(docs, {
    placement: far ? "center" : "random", snap: !far, pan: false, ...(level ? { level } : {}),
  });
  const landed = docs.map(d => map?.get?.(d) ?? d);
  if (scene !== from) {
    const view = { level, controlledTokens: [] };
    const pulled = new Set(docs.flatMap(d => usersToPull(d, user, game.user)));
    if (pulled.size) scene.pullUsers([...pulled], view);
    if (follow) await scene.view(view);
    if (pulled.size) await _sleep(1500);                 // let them load before the ships come out
  }
  if (far) {
    const shut = await _openFor(far, landed);
    try { await _emerge(far, landed); } finally { shut(); }
  } else {
    await Promise.all(landed.map(d => _restoreLook(d, {}, _glide(600))));
  }
  return landed;
}

// ── Holding ─────────────────────────────────────────────────────────────────

let _writes = Promise.resolve();
/** One write to the setting at a time: ships arriving together must not overwrite each other. */
const _queued = fn => (_writes = _writes.catch(() => {}).then(fn));

async function _hold(docs, behavior) {
  const entries = docs.map(d => ({ actorId: d.actorId, name: d.name, data: _heldData(d) }));
  const label = behavior.name || behavior.parent?.name || "Anomaly";
  // Stored before anything is deleted, so a failure cannot lose a ship.
  await _queued(() => addBufferGroup(HOLD_SETTING, makeBufferGroup(label, entries)));
  await docs[0].parent.deleteEmbeddedDocuments("Token", docs.map(d => d.id));
  ui.notifications.info(`${entries.map(e => e.name).join(", ")} held inside ${label}. Bring them out from the Spatial Anomalies panel or the spawn window.`);
}

/** Create tokens on the viewed scene, small and faded, ready to come out. */
async function _createFaded(datas, centreOf) {
  const scene = canvas.scene, taken = new Set(scene.tokens.map(t => t.id)), size = _grid(scene);
  const level = canvas.level?.id ?? scene.levels?.contents?.[0]?.id;
  const rows = datas.map((raw, i) => {
    const data = foundry.utils.deepClone(raw), c = centreOf(i);
    const look = { alpha: data.alpha ?? 1, sx: data.texture?.scaleX ?? 1, sy: data.texture?.scaleY ?? 1, at: Date.now() };
    if (!data._id || taken.has(data._id)) data._id = foundry.utils.randomID();
    taken.add(data._id);
    for (const k of ["_regions", "_movementHistory"]) delete data[k];
    if (level) data.level = level; else delete data.level;
    data.x = Math.round(c.x - (data.width ?? 1) * size / 2);
    data.y = Math.round(c.y - (data.height ?? 1) * size / 2);
    data.alpha = 0;
    data.texture = { ...data.texture, scaleX: look.sx * SMALL, scaleY: look.sy * SMALL };
    data.flags = { ...data.flags, [MODULE]: { ...data.flags?.[MODULE], [FLAG]: look } };
    return data;
  });
  const made = await scene.createEmbeddedDocuments("Token", rows, { keepId: true });
  await _sleep(50);                                      // let the canvas draw them
  return made;
}

/**
 * Create tokens from data and fly them out of an anomaly on the viewed scene.
 * @returns {Promise<TokenDocument[]>}
 */
export async function bringThrough(regionId, datas) {
  const behavior = _anomalyOn(getSceneRegion(regionId));
  const at = behavior && _place(behavior);
  if (!at) { ui.notifications.warn("That anomaly is not on this scene any more."); return []; }
  const shut = await _openFor(behavior, datas);
  try {
    const docs = await _createFaded(datas, () => at.throat);
    await _emerge(behavior, docs);
    return docs;
  } finally { shut(); }
}

/**
 * Bring a held group back, on the viewed scene.
 * @param {object} group      From the `anomalyHold` setting.
 * @param {object} [where]    `location` (a Spawn Location value), `pattern`, `spacing`.
 * @returns {Promise<boolean>} False leaves the group held.
 */
export async function restoreHeld(group, { location = "canvas", pattern = "line", spacing = 200 } = {}) {
  if (!game.user.isGM || _busy.has(group.groupId)) return false;
  _busy.add(group.groupId);
  try {
    const gone = group.entries.filter(e => !game.actors.get(e.actorId));
    if (gone.length) {
      // Kept, not dropped: this is the only copy of the token.
      ui.notifications.error(`${gone.map(e => e.name).join(", ")}: the actor no longer exists, so this group cannot be brought out.`);
      return false;
    }
    const datas = group.entries.map(e => e.data);
    const site = parseLocation(location);
    if (site.kind === "anomaly") return (await bringThrough(site.id, datas)).length > 0;

    const size = _grid(canvas.scene);
    const items = datas.map(d => {
      const halfW = (d.width ?? 1) * size / 2, halfH = (d.height ?? 1) * size / 2;
      return { halfW, halfH, displayName: d.name, radius: Math.max(halfW, halfH, 25) * 0.9 };
    });
    const centres = await pickSpawnCentres(items, { pattern, spacing, location, verb: `BRING OUT · ${group.label}`, noun: "token" });
    if (!centres) return false;
    const docs = await _createFaded(datas, i => centres[i] ?? centres[0]);
    await Promise.all(docs.map(d => _restoreLook(d, {}, _glide(600))));
    return true;
  } finally { _busy.delete(group.groupId); }
}

/** Panel shortcut: a held group out of one of this scene's anomalies. */
export async function bringOutHeld(groupId, behavior) {
  const group = (await getBufferGroups(HOLD_SETTING)).find(g => g.groupId === groupId);
  if (!group || !(await restoreHeld(group, { location: `anomaly:${behavior.parent.id}` }))) return false;
  await _queued(() => removeBufferGroup(HOLD_SETTING, groupId));
  return true;
}

// ── Through ─────────────────────────────────────────────────────────────────

/**
 * Send tokens through an anomaly. GM only; also on `game.sta2eToolkit`.
 * @param {RegionBehavior|string} behaviorOrUuid
 * @param {(Token|TokenDocument)[]} tokens     On the anomaly's own scene.
 * @param {object} [options]
 * @param {RegionDocument|string|null} [options.destination]  Null holds them.
 * @param {boolean} [options.flyIn]    False when they are at the eye already.
 * @param {boolean} [options.follow]   Take this client's view to the far scene.
 * @returns {Promise<boolean>}
 */
export async function sendThroughAnomaly(behaviorOrUuid, tokens, {
  destination = null, flyIn = true, follow = true, user = game.user,
} = {}) {
  if (!game.user.isGM) { ui.notifications.warn("Only a GM can send tokens through an anomaly."); return false; }
  const behavior = typeof behaviorOrUuid === "string" ? await fromUuid(behaviorOrUuid) : behaviorOrUuid;
  const region = typeof destination === "string" ? await fromUuid(destination) : destination;
  if (behavior?.type !== ANOMALY_TYPE || (destination && region?.documentName !== "Region")) {
    ui.notifications.warn("That anomaly or destination no longer exists.");
    return false;
  }
  const docs = tokens.map(t => t?.document ?? t)
    .filter(d => _alive(d) && d.parent === behavior.parent?.parent && !_busy.has(d.uuid));
  if (!docs.length) return false;
  const at = _place(behavior);
  if (!at) return false;

  const uuids = docs.map(d => d.uuid);                 // a deleted document may lose its own
  uuids.forEach(u => _busy.add(u));
  let shut = () => {};
  try {
    if (flyIn) shut = await _openFor(behavior, docs);
    await Promise.all(docs.map(async (d, i) => {
      await _sleep(i * STAGGER_MS);
      if (flyIn && _alive(d)) await _flyIn(d, at);
      if (_alive(d)) await _swallow(d, behavior, at);
    }));
    const left = docs.filter(_alive);
    if (!left.length) return false;
    if (region) await _deliver(left, region, { user, follow });
    else await _hold(left, behavior);
    return true;
  } catch (err) {
    console.error("STA2e Toolkit | Spatial Anomaly transit failed", err);
    ui.notifications.error("The transit failed — see the console. Nobody was lost.");
    for (const d of docs) if (_alive(d)) await _restoreLook(d).catch(() => {});
    return false;
  } finally {
    uuids.forEach(u => _busy.delete(u));
    shut();
  }
}

// ── Flying into the eye (active GM only) ────────────────────────────────────

/** Resolves once the token is drawn in the eye, or its move is over. */
async function _seenInEye(doc, eye) {
  const until = Date.now() + 20000;
  while (Date.now() < until && _alive(doc)) {
    const o = doc.object;
    if (!o?.movementAnimationPromise || document.hidden || inEye(eye, o.center)) return;
    await _sleep(40);
  }
}

async function _capture(behavior, doc, user) {
  if (_busy.has(doc.uuid)) return;
  const uuid = doc.uuid;
  _busy.add(uuid);
  try {
    const { geo, cfg } = _place(behavior);
    await _seenInEye(doc, eyeOf(geo, cfg, _grid(doc.parent)));
  } finally { _busy.delete(uuid); }
  // Asked now, not when the move was written: the mouth may open as it nears.
  if (!_alive(doc) || behavior.disabled || !isAnomalyOpen(behavior)) return;
  const s = behavior.system;
  let destination = null;
  if (s.transit === "teleport") {
    const region = pickDestination(resolveDestinations(s.destinations, behavior), {
      weightOf: r => r.getFlag(MODULE, TELEPORT_WEIGHT_FLAG),
    });
    if (!region) { ui.notifications.warn(`${behavior.parent.name}: no destination is set, so ${doc.name} stays here.`); return; }
    destination = region;
  }
  await sendThroughAnomaly(behavior, [doc], { destination, flyIn: false, user, follow: user === game.user && doc.parent.isView });
}

const _takes = (behavior, doc) => ["teleport", "hold"].includes(behavior.system.transit) && !behavior.disabled
  && (behavior.system.transitWho === "all" || isShipActor(doc.actor));

function _onMoveToken(doc, movement, operation, user) {
  if (!isActiveGM() || operation?.sta2eAnomalyTransit) return;
  const passed = movement?.passed?.waypoints ?? [];
  if (!passed.length || passed.at(-1).action === "displace") { _crossed.delete(doc.uuid); return; }
  const b = _box(doc), mid = p => ({ x: p.x + b.w / 2, y: p.y + b.h / 2 });
  const points = [movement.origin, ...passed].map(mid);
  let hit = null;
  for (const behavior of sceneAnomalies(doc.parent)) {
    if (!_takes(behavior, doc)) continue;
    const at = _place(behavior);
    if (!at) continue;
    if (pathEntersEye(eyeOf(at.geo, at.cfg, _grid(doc.parent)), points)) { hit = behavior; break; }
    // Impulse flies as many small moves: taken when the last one ends, if that is still at the mouth.
    if (!operation?.sta2eScriptedMove && _crossed.get(doc.uuid) === behavior.uuid
      && Math.hypot(points.at(-1).x - at.geo.cx, points.at(-1).y - at.geo.cy) <= at.geo.half) { hit = behavior; break; }
  }
  if (operation?.sta2eScriptedMove) { if (hit) _crossed.set(doc.uuid, hit.uuid); return; }
  _crossed.delete(doc.uuid);
  if (hit) _capture(hit, doc, user).catch(err => console.error("STA2e Toolkit | Spatial Anomaly transit", err));
}

/** Tokens a GM's client abandoned half-way: give them their size and opacity back. */
async function _heal() {
  if (!isActiveGM()) return;
  for (const scene of game.scenes ?? []) {
    for (const t of scene.tokens) {
      const look = _lookOf(t);
      if (look && Date.now() - look.at > 60000) await _restoreLook(t).catch(console.error);
    }
  }
}

// ── The held panel in the spawn window ──────────────────────────────────────

const _hosts = new Map();

async function _drawHeld(host) {
  const { read, api, always } = _hosts.get(host);
  const groups = await getBufferGroups(HOLD_SETTING);
  host.innerHTML = groups.length || always ? swPanel("Held in Anomalies", buildBufferHTML(groups, {
    title: "HELD", empty: "— NOBODY INSIDE —", unit: "TOKEN", icon: "◉",
  })) : "";
  wireBufferButtons(host, {
    settingKey: HOLD_SETTING, noun: "held group", refresh: () => _drawHeld(host),
    restore: group => api.hideWhile(() => restoreHeld(group, read())),
  });
}

/**
 * Add the held list to the end of a spawn tab's right column. Mount it after the
 * tab has wired its own buffer: both use the same button classes.
 * @param {object} p
 * @param {() => {location, pattern, spacing}} p.read   The tab's placement controls.
 * @param {boolean} [p.always]   Show it when nobody is held.
 */
export function mountHeldPanel(panel, { read, api, always = false }) {
  const col = panel.querySelector(".sw-col--right");
  if (!col) return;
  for (const h of _hosts.keys()) if (!h.isConnected || col.contains(h)) { _hosts.delete(h); h.remove(); }
  const host = document.createElement("div");
  col.append(host);
  _hosts.set(host, { read, api, always });
  _drawHeld(host);
}

// ── Registration ────────────────────────────────────────────────────────────

export function registerAnomalyTransit() {
  Hooks.on("moveToken", _onMoveToken);
  Hooks.on("updateToken", (doc, _changes, options) => {
    if (options?.sta2eAnomalyFlare) flareAnomaly(options.sta2eAnomalyFlare, doc);
  });
  Hooks.on("sta2eAnomalyHoldChanged", () => { for (const h of _hosts.keys()) if (h.isConnected) _drawHeld(h); });
  Hooks.once("ready", () => { _heal(); });
}
