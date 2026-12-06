/**
 * sta2e-toolkit | vn-stage.js
 *
 * The Visual Novel Stage: on a scene marked for it (Scene Config → Visual
 * Novel Stage, flag `vnMode`), a full-screen backdrop with the characters'
 * standing art over it. The art is each character's stage poses from the
 * Appearance Manager's Stage tab, for whatever look they are wearing.
 *
 * Four things it rests on:
 *
 * - **No socket.** The cast is derived on every client (vn-stage-data.js
 *   `resolveCast`) from the tokens it can see plus the GM's `vnStage` flag,
 *   so Foundry's own document sync is the only transport, and a player who
 *   joins mid-scene sees the same stage.
 * - **A DOM overlay sibling to `#board`**, the Q screen flash's host: above
 *   every canvas layer, below Foundry's UI, `pointer-events: none`. It covers
 *   the viewport at any zoom, which is the point of a VN backdrop.
 * - **The backdrop is the VIEWED LEVEL's** (`canvas.level.background`), so a
 *   v14 scene with several levels is several locations. A level change redraws
 *   the canvas, so `canvasReady` is the only hook it needs. Tokens on another
 *   level are off stage for the same reason.
 * - **Reconciled by key, never rebuilt.** A newcomer fades in, a leaver fades
 *   out, a move slides, and a pose or look change crossfades two images. Every
 *   trigger is coalesced into one sync per animation frame, since a token drag
 *   updates many times a second.
 */

import { MODULE, STATE_FLAG, readLibrary, normalizeState, stageFor, pickPose } from "./appearance-data.js";
import { MODE_FLAG, STAGE_FLAG, normalizeMode, normalizeStageState, resolveCast } from "./vn-stage-data.js";

const ROOT_ID  = "sta2e-vn-stage";
const FADE_MS  = 450;

const _isVideo = (p) => /\.(webm|mp4|m4v|ogv)$/i.test(String(p ?? ""));

// ── Reading the scene ────────────────────────────────────────────────────────

export function vnModeOf(scene) {
  try { return normalizeMode(scene?.getFlag(MODULE, MODE_FLAG)); } catch { return normalizeMode(null); }
}

export function vnStageOf(scene) {
  try { return normalizeStageState(scene?.getFlag(MODULE, STAGE_FLAG)); } catch { return normalizeStageState(null); }
}

export function isVnScene(scene = canvas?.scene) {
  return !!scene && vnModeOf(scene).enabled;
}

/** The world actor behind a token (its library lives there). */
function _baseActor(td) {
  return td?.baseActor ?? game.actors?.get(td?.actorId) ?? null;
}

/** Characters stand on stage; anything else only if it was given poses. */
function _belongsOnStage(actor) {
  if (!actor) return false;
  if (actor.type === "character") return true;
  const lib = readLibrary(actor);
  return !!(lib.baseStage || lib.looks.some(l => l.stage));
}

/** Tokens on the viewed level that this client may see on stage. */
function _stageTokens(scene) {
  const levelId = canvas?.level?.id ?? null;
  const out = [];
  for (const td of scene?.tokens ?? []) {
    const lvl = td._source?.level;
    if (levelId && lvl && lvl !== levelId) continue;
    if (td.hidden && !game.user.isGM) continue;
    if (!_belongsOnStage(_baseActor(td))) continue;
    out.push({ id: td.id, actorId: td.actorId, x: td._source?.x ?? td.x ?? 0 });
  }
  return out;
}

/**
 * What one cast member shows: their stage pose for the look they wear, or
 * their current portrait when they have no stage art.
 */
export function figureFor(scene, entry) {
  const td = entry.tokenId ? scene?.tokens?.get(entry.tokenId) : null;
  const actor = td ? _baseActor(td) : game.actors?.get(entry.actorId);
  if (!actor) return null;
  const lib = readLibrary(actor);
  // Linked figures keep their state on the actor, unlinked ones on the token.
  const stateDoc = td && !td.actorLink ? td : actor;
  let state = null;
  try { state = normalizeState(stateDoc.getFlag(MODULE, STATE_FLAG)); } catch { state = normalizeState(null); }
  const stage = stageFor(lib, state);
  const pose = pickPose(stage, entry.pose);
  const name = td?.name || actor.name;
  if (pose) {
    return { name, actor, token: td, stage, pose, src: pose.src,
      scale: pose.scale, offsetX: pose.offsetX, offsetY: pose.offsetY, flip: pose.flip !== entry.flip, fallback: false };
  }
  const portrait = (td && !td.actorLink ? td.delta?.img : null) || td?.actor?.img || actor.img;
  if (!portrait) return null;
  return { name, actor, token: td, stage: null, pose: null, src: portrait,
    scale: 0.75, offsetX: 0, offsetY: 0.08, flip: entry.flip, fallback: true };
}

/** The cast of the viewed scene, each with what it shows — for the GM panel too. */
export function describeCast(scene = canvas?.scene) {
  if (!scene) return [];
  const mode = vnModeOf(scene);
  const state = vnStageOf(scene);
  return resolveCast({ tokens: _stageTokens(scene), state, followTokens: mode.followTokens })
    .map(e => ({ ...e, figure: figureFor(scene, e), hiddenToken: !!(e.tokenId && scene.tokens.get(e.tokenId)?.hidden) }))
    .filter(e => e.figure);
}

/** The backdrop: the GM's override, the scene's custom image, or the viewed level's. */
function _background(scene, mode, state) {
  if (mode.showMap) return { src: "", color: "transparent" };
  const level = canvas?.level ?? scene?.initialLevel ?? null;
  const color = level?.background?.color ?? scene?.background?.color ?? "#000000";
  if (state.background) return { src: state.background, color };
  if (mode.background === "custom" && mode.customBackground) return { src: mode.customBackground, color };
  let src = level?.background?.src ?? "";
  if (!src) {
    for (const l of scene?.levels ?? []) { if (l?.background?.src) { src = l.background.src; break; } }
  }
  return { src: src || scene?.background?.src || "", color };
}

// ── DOM ──────────────────────────────────────────────────────────────────────

function _host() {
  const board = document.getElementById("board");
  const parent = board?.parentElement;
  if (!parent) return null;
  let positioned = false;
  try { positioned = getComputedStyle(parent).position !== "static"; } catch { /**/ }
  return { parent, board, positioned };
}

function _root(create) {
  let el = document.getElementById(ROOT_ID);
  if (el || !create) return el;
  const host = _host();
  if (!host) return null;
  el = document.createElement("div");
  el.id = ROOT_ID;
  el.className = "sta2e-vn-stage";
  el.innerHTML = `<div class="sta2e-vn-bg"></div><div class="sta2e-vn-cast"></div>`;
  if (!host.positioned) {
    const r = host.board.getBoundingClientRect();
    el.classList.add("is-fixed");
    Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  host.parent.appendChild(el);
  void el.offsetWidth;
  el.classList.add("is-shown");
  return el;
}

function _media(src) {
  if (_isVideo(src)) {
    const v = document.createElement("video");
    Object.assign(v, { src, muted: true, loop: true, autoplay: true, playsInline: true });
    return v;
  }
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  return img;
}

/**
 * Crossfade `box` to `src`: the new layer fades in over the old, which is
 * removed once covered. Waits for the image to decode so it never flashes
 * empty. A newer swap supersedes one still loading.
 */
async function _swap(box, src) {
  if (box.dataset.src === (src || "")) return;
  box.dataset.src = src || "";
  const token = (Number(box.dataset.gen) || 0) + 1;
  box.dataset.gen = String(token);
  const old = [...box.children];
  if (!src) {
    for (const o of old) { o.classList.remove("is-on"); setTimeout(() => o.remove(), FADE_MS); }
    return;
  }
  const el = _media(src);
  el.classList.add("sta2e-vn-layer");
  try { if (el.decode) await el.decode(); } catch { /* broken art still swaps */ }
  if (box.dataset.gen !== String(token) || !box.isConnected) return;
  box.appendChild(el);
  void el.offsetWidth;
  el.classList.add("is-on");
  for (const o of old) { setTimeout(() => o.remove(), FADE_MS); }
}

function _place(el, entry, fig) {
  el.style.setProperty("--vn-pos", entry.x);
  el.style.setProperty("--vn-x", fig.offsetX);
  el.style.setProperty("--vn-y", fig.offsetY);
  el.style.setProperty("--vn-s", fig.scale);
  el.style.setProperty("--vn-flip", fig.flip ? -1 : 1);
}

// ── Sync ─────────────────────────────────────────────────────────────────────

let _queued = false;

/** Coalesce every trigger in a frame into one sync. */
export function queueVnSync() {
  if (_queued) return;
  _queued = true;
  requestAnimationFrame(() => { _queued = false; try { syncVnStage(); } catch (err) { console.warn("STA2e Toolkit | VN stage sync failed", err); } });
}

export function removeVnStage({ immediate = false } = {}) {
  const el = document.getElementById(ROOT_ID);
  if (!el) return;
  if (immediate) { el.remove(); return; }
  el.classList.remove("is-shown");
  el.id = "";
  setTimeout(() => el.remove(), FADE_MS);
}

export function syncVnStage() {
  const scene = canvas?.ready ? canvas.scene : null;
  if (!scene || !isVnScene(scene)) { removeVnStage(); return; }
  const root = _root(true);
  if (!root) return;
  const mode = vnModeOf(scene);
  const state = vnStageOf(scene);

  root.dataset.fit = mode.fit;
  root.classList.toggle("is-map", mode.showMap);
  const bg = _background(scene, mode, state);
  const bgBox = root.querySelector(".sta2e-vn-bg");
  bgBox.style.backgroundColor = bg.color;
  _swap(bgBox, bg.src);

  const castBox = root.querySelector(".sta2e-vn-cast");
  const cast = describeCast(scene);
  const want = new Set(cast.map(e => e.key));
  for (const el of [...castBox.children]) {
    if (el.classList.contains("is-leaving") || want.has(el.dataset.key)) continue;
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), FADE_MS);
  }
  cast.forEach((entry, i) => {
    let el = [...castBox.children].find(c => c.dataset.key === entry.key && !c.classList.contains("is-leaving"));
    const fresh = !el;
    if (fresh) {
      el = document.createElement("div");
      el.className = "sta2e-vn-figure is-entering";
      el.dataset.key = entry.key;
      el.innerHTML = `<div class="sta2e-vn-art"></div>`;
      castBox.appendChild(el);
    }
    _place(el, entry, entry.figure);
    // Later entries stand in front; the GM sees hidden tokens faded.
    el.style.zIndex = String(i + 1);
    el.classList.toggle("is-gm-hidden", entry.hiddenToken);
    el.classList.toggle("is-portrait", entry.figure.fallback);
    el.dataset.name = entry.figure.name;
    _swap(el.querySelector(".sta2e-vn-art"), entry.figure.src);
    if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("is-entering")));
  });
}

// ── Hooks ────────────────────────────────────────────────────────────────────

/** Whether a document update touched anything the stage reads. */
function _touches(changes, keys) {
  return keys.some(k => foundry.utils.hasProperty(changes, k)
    || Object.keys(foundry.utils.flattenObject(changes ?? {})).some(p => p.startsWith(k) || p.includes(`-=${k.split(".").pop()}`)));
}

export function registerVnStage() {
  // Wrapped: canvasReady is a Hooks.call, which stops at a listener returning false.
  Hooks.on("canvasReady", () => { queueVnSync(); });
  Hooks.on("canvasTearDown", () => { removeVnStage({ immediate: true }); });
  Hooks.on("updateScene", (scene, changes) => {
    if (scene.id !== canvas?.scene?.id) return;
    if (_touches(changes, [`flags.${MODULE}.${MODE_FLAG}`, `flags.${MODULE}.${STAGE_FLAG}`, "levels", "background"])) queueVnSync();
  });
  const onToken = (td) => { if (td.parent?.id === canvas?.scene?.id && isVnScene()) queueVnSync(); };
  Hooks.on("createToken", onToken);
  Hooks.on("deleteToken", onToken);
  Hooks.on("updateToken", onToken);
  Hooks.on("updateActor", (actor, changes) => {
    if (!isVnScene()) return;
    if (_touches(changes, [`flags.${MODULE}`, "img", "name"])) queueVnSync();
  });
  // A resized window moves the board for the fixed-position fallback.
  window.addEventListener("resize", () => {
    const el = document.getElementById(ROOT_ID);
    if (el?.classList.contains("is-fixed")) { el.remove(); queueVnSync(); }
  });
}
