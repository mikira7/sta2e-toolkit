/**
 * sta2e-toolkit | planet-studio.js
 * Planet Studio: design procedural planets on a turning 3D view and paint
 * their surfaces. `mountPlanetStudio(host, source)` builds the whole studio
 * inside `host`; the Foundry window (planet-studio-app.js) and the dev page
 * (tools/planet-studio/) are thin shells around it. No Foundry globals here.
 *
 * A source says where the bodies come from:
 *   { mode: "pack" | "system", name, bodies: [{ id, name, type, recipe, image? }],
 *     persist?(pack)        pack mode: keep a draft (the dev page: localStorage)
 *     applyBody?(body)      system mode: save this body's art to the actor;
 *                           returns the new image path }
 * Pack mode can add, remove and rename bodies. System mode works on the
 * system's own bodies: an import matches them by name, and Apply saves art.
 *
 * Things it rests on:
 *  - The controls are the in-game dialog's own (planet-recipe-form.js), the
 *    live view the GPU renderer (planet-bake.js + planet-gl.js).
 *  - A bake is only redone when a field the bake reads changes (bakeKey drops
 *    the lighting/view fields), so the sun angle, glow and rings redraw at once.
 *  - Turning (yaw) is preview only: saved art always faces forward.
 *  - Stars and asteroids have CPU-only materials, drawn on a 2D canvas laid
 *    over the WebGL one; they do not turn and cannot be painted.
 *  - Painting re-bakes only the tiles near the strokes (tilesTouching), in
 *    place on the last full bake, one batch at a time; painted height also
 *    gets a full bake once painting pauses, because rivers re-route globally.
 *  - Everything is looked up inside `host` (data-ps attributes, per-mount
 *    radio names), so two studios never touch each other.
 */
import { normalizePlanetRecipe, renderPlanetPixelsAsync } from "./planet-generator.js";
import { bakeKey, bakePlanet, bakePlanetProgressive, tilesTouching, bakeWorkersAvailable } from "./planet-bake.js";
import { PlanetGlRenderer, planetGlAvailable, planetGpuFaceSize, planetViewParams } from "./planet-gl.js";
import { PAINT_LAYERS, paintLayers, paintFromLayers, paintDab } from "./planet-paint.js";
import { planetRecipeFormHtml, wirePlanetRecipeForm, randomPlanetSeed } from "./planet-recipe-form.js";
import { makePlanetPack, parsePlanetPack } from "./planet-pack.js";

const LIVE_SIZE = 720;
const CPU_ONLY = new Set(["star", "asteroid"]);
let mounts = 0;

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function studioHtml(uid, system) {
  return `
<header class="ps-bar">
  <h2>${system ? "Planet Studio — <span data-ps=\"packLabel\"></span>" : "Planet Studio"}</h2>
  ${system ? "" : `<label class="ps-pack-name">Pack <input data-ps="packName" maxlength="80"></label>`}
  <span class="ps-spacer"></span>
  <button type="button" data-ps="importPack">Import pack…</button>
  <input type="file" data-ps="importFile" accept=".json,application/json" hidden>
  <button type="button" data-ps="exportPack">Export pack</button>
  ${system ? `<button type="button" data-ps="applyAll" class="ps-primary">Apply all changed</button>` : ""}
</header>
<div class="ps-main">
  <aside class="ps-bodies" aria-label="Bodies">
    <div class="ps-section-head">Bodies ${system ? "" : `<button type="button" data-ps="addBody" title="Add a body">+ Add</button>`}</div>
    <ol data-ps="bodyList" class="ps-body-list"></ol>
    <p class="ps-hint">${system
      ? "Changes stay in the studio until you Apply them. A dot marks a body whose design is not saved yet, including bodies with no procedural art."
      : "A pack holds any number of bodies. Open a star system and use its Planet Studio button to apply them, or Import recipe in a body's Procedural Body dialog."}</p>
  </aside>
  <section class="ps-stage" aria-label="Preview">
    <div class="ps-tools">
      <label>View <select data-ps="view"><option value="portrait">Information (side)</option><option value="scene">Scene map (tilted)</option><option value="ring">Polar</option></select></label>
      <label>Ring layer <select data-ps="ringLayer"><option value="all">All</option><option value="back">Back</option><option value="front">Front</option></select></label>
      <label>Detail <select data-ps="quality"><option value="512">Draft (512)</option><option value="1024" selected>Fine (1024)</option><option value="2048">Export (2048)</option></select></label>
      <button type="button" data-ps="resetView" title="Face the planet forward, as saved art does">Reset view</button>
    </div>
    <div class="ps-paint" role="group" aria-label="Painting">
      <div class="ps-seg" role="radiogroup" aria-label="Mouse mode">
        <label><input type="radio" name="mode-${uid}" data-ps-mode value="turn" checked> Turn</label>
        <label><input type="radio" name="mode-${uid}" data-ps-mode value="paint"> Paint</label>
      </div>
      <label>Layer <select data-ps="paintLayer"></select></label>
      <div class="ps-seg" role="radiogroup" aria-label="Brush direction">
        <label><input type="radio" name="sign-${uid}" data-ps-sign value="1" checked> <span data-ps="signPlus">Raise</span></label>
        <label><input type="radio" name="sign-${uid}" data-ps-sign value="-1"> <span data-ps="signMinus">Lower</span></label>
      </div>
      <label>Size <input data-ps="brushSize" type="range" min="2" max="60" value="14"><output data-ps="brushSizeOut"></output></label>
      <label>Strength <input data-ps="brushStrength" type="range" min="5" max="100" value="40"><output data-ps="brushStrengthOut"></output></label>
      <label>Softness <input data-ps="brushSoftness" type="range" min="0" max="100" value="60"><output data-ps="brushSoftnessOut"></output></label>
      <button type="button" data-ps="clearLayer">Clear layer</button>
      <p class="ps-hint" data-ps="paintHint"></p>
    </div>
    <div class="ps-canvas-wrap">
      <canvas data-ps="live" width="${LIVE_SIZE}" height="${LIVE_SIZE}" aria-label="Planet preview. Drag to turn it; right-drag or shift-drag to move the sun."></canvas>
      <div class="ps-status" data-ps="status" role="status" aria-live="polite"></div>
    </div>
    <p class="ps-hint">Turn mode: drag to turn the planet; right-drag (or Shift-drag) changes the sun angle. Paint mode: drag to paint; right-drag turns; hold Alt to paint the other way. Stars and asteroids are drawn on the CPU, do not turn and cannot be painted.</p>
    <div class="ps-tools">
      <label>Image size <select data-ps="imageSize"><option>1024</option><option selected>2048</option><option>4096</option></select></label>
      <button type="button" data-ps="exportImage">Save image</button>
    </div>
  </section>
  <section class="ps-controls" aria-label="Planet controls">
    <div class="ps-body-fields">
      <label>Name <input data-ps="bodyName" maxlength="80" ${system ? "readonly" : ""}></label>
      <label>Type <input data-ps="bodyType" maxlength="80" placeholder="e.g. Class-M, Gas Giant" ${system ? "readonly" : ""}></label>
      ${system
        ? `<button type="button" data-ps="applyBody" class="ps-primary">Apply to this body</button><button type="button" data-ps="revertBody">Revert</button>`
        : `<button type="button" data-ps="removeBody" class="ps-danger">Remove body</button>`}
    </div>
    <div data-ps="form" class="sta2e-planet-generator"></div>
  </section>
</div>`;
}

/**
 * Builds the studio inside `host`. Returns { destroy, state } — call destroy
 * when the host goes away, to stop bakes and release the WebGL context.
 */
export function mountPlanetStudio(host, source) {
  const uid = ++mounts;
  const system = source.mode === "system";
  host.classList.add("sta2e-planet-studio");
  host.innerHTML = studioHtml(uid, system);
  const $ = name => host.querySelector(`[data-ps="${name}"]`);
  const status = text => { $("status").textContent = text; };

  // ---- state -----------------------------------------------------------------
  const prepare = body => {
    const recipe = normalizePlanetRecipe(body.recipe ?? {}, body);
    // A system body with no procedural art yet has no saved design: it counts as changed.
    const saved = system && !body.procedural ? "" : JSON.stringify(recipe);
    return { id: String(body.id), name: String(body.name ?? "Body"), type: String(body.type ?? ""), recipe, image: body.image ?? "", saved, ref: body.ref, hostStar: String(body.hostStar ?? "") };
  };
  const newBody = n => prepare({ id: `body${Date.now().toString(36)}${n}`, name: `Body ${n}`, recipe: { style: "terrestrial", seed: randomPlanetSeed() } });
  const state = { name: source.name ?? "Planet pack", bodies: (source.bodies ?? []).map(prepare), selected: 0, yaw: 0 };
  if (!state.bodies.length) state.bodies.push(newBody(1));
  const current = () => state.bodies[state.selected];
  const changed = body => JSON.stringify(body.recipe) !== body.saved;
  const thumbs = new Map();
  // Painting state, declared before the form, which fires its first change while it is wired.
  let working = null, paintChanged = false, layerReady = false;
  let dirtyCaps = [], partialBusy = false, heightPainted = false, fullTimer = null;
  let drag = null, dragging = false, destroyed = false;
  const persist = () => { if (!system) source.persist?.({ name: state.name, bodies: state.bodies }); };

  // ---- rendering -------------------------------------------------------------
  const liveCanvas = $("live");
  const cpuCanvas = document.createElement("canvas");
  cpuCanvas.width = cpuCanvas.height = LIVE_SIZE;
  cpuCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none";
  const overlay = document.createElement("canvas");
  overlay.width = overlay.height = LIVE_SIZE;
  overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  liveCanvas.after(cpuCanvas, overlay);

  let gpu = null;
  try { if (planetGlAvailable()) gpu = new PlanetGlRenderer(liveCanvas); } catch (error) { console.warn("sta2e-toolkit | Planet Studio: WebGL failed", error); }
  let bakeAbort = null, liveKey = null, pendingKey = null, cpuJob = 0;
  let liveBake = null;  // the last full bake on the GPU; partial paint bakes rewrite it in place
  const viewOptions = () => ({ view: $("view").value, ringLayer: $("ringLayer").value });

  // Two stacked layers, and only one is ever in use: the WebGL canvas (planets)
  // and a 2D canvas over it (stars and asteroids). The WebGL canvas keeps its
  // last frame, so whichever one is not in use must be blanked, or the previous
  // body shows through under the next one.
  const clearCpu = () => { cpuCanvas.getContext("2d").clearRect(0, 0, LIVE_SIZE, LIVE_SIZE); cpuCanvas.style.display = "none"; };
  const clearGpu = () => { try { gpu?.clear(); } catch { /* context lost */ } };

  function draw() {
    const recipe = current().recipe;
    if (destroyed || !gpu || CPU_ONLY.has(recipe.style) || !liveKey) return;
    gpu.draw(recipe, LIVE_SIZE, { ...viewOptions(), yaw: state.yaw });
  }

  /** Bakes when the bake-relevant recipe changed; otherwise just redraws. */
  async function refresh() {
    const recipe = current().recipe;
    if (!gpu || CPU_ONLY.has(recipe.style)) return drawCpu(recipe);
    // Leaving a CPU-drawn body: drop its picture, and any render of it still running.
    cpuJob++;
    clearCpu();
    const quality = Number($("quality").value);
    const key = bakeKey(recipe, quality);
    // Same bake, or the same one still sharpening: the lighting just redraws.
    if (key === liveKey || key === pendingKey) return draw();
    bakeAbort?.abort();
    const controller = bakeAbort = new AbortController();
    pendingKey = key;
    const started = performance.now();
    try {
      const bake = await bakePlanetProgressive(recipe, {
        faceSize: quality, previewSize: 256, signal: controller.signal,
        onPreview: preview => { if (destroyed) return; gpu.upload(preview); liveKey = "preview"; draw(); },
        onProgress: value => status(value < .15 ? "Baking preview…" : `Sharpening ${Math.round(value * 100)}%`),
      });
      if (controller.signal.aborted || destroyed) return;
      gpu.upload(bake); liveKey = key; liveBake = bake; draw();
      status(`Baked at ${quality} in ${((performance.now() - started) / 1000).toFixed(1)} s${state.yaw ? " · turned (saved art faces forward)" : ""}`);
    } catch (error) {
      if (error.name !== "AbortError") { status(`Bake failed: ${error.message}`); console.error(error); }
    } finally {
      if (pendingKey === key && bakeAbort === controller) pendingKey = null;
    }
  }

  async function drawCpu(recipe) {
    bakeAbort?.abort(); liveKey = null; pendingKey = null; liveBake = null;
    const job = ++cpuJob;
    clearGpu();
    cpuCanvas.getContext("2d").clearRect(0, 0, LIVE_SIZE, LIVE_SIZE);
    cpuCanvas.style.display = "block";
    status(gpu ? "Stars and asteroids are drawn on the CPU…" : "WebGL is unavailable; drawing on the CPU…");
    const rendered = await renderPlanetPixelsAsync(recipe, LIVE_SIZE, viewOptions());
    if (job !== cpuJob || destroyed) return;
    cpuCanvas.getContext("2d").putImageData(new ImageData(rendered.pixels, rendered.width, rendered.height), 0, 0);
    status(gpu ? "Drawn on the CPU (stars and asteroids do not turn)" : "Drawn on the CPU");
  }

  // Thumbnails: a body's own saved art until it changes, then a small CPU render.
  let thumbTimer = null;
  function scheduleThumb(body) {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => makeThumb(body).then(renderList), 400);
  }
  async function makeThumb(body) {
    const rendered = await renderPlanetPixelsAsync(body.recipe, 64, { view: "portrait" });
    const c = document.createElement("canvas"); c.width = c.height = 64;
    c.getContext("2d").putImageData(new ImageData(rendered.pixels, 64, 64), 0, 0);
    thumbs.set(body.id, c.toDataURL());
  }
  const thumbFor = body => thumbs.get(body.id) ?? (!changed(body) && body.image ? body.image : "");

  // ---- body list -------------------------------------------------------------
  function renderList() {
    if (destroyed) return;
    $("bodyList").replaceChildren(...state.bodies.map((body, i) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-current", String(i === state.selected));
      const src = thumbFor(body);
      const img = src ? Object.assign(document.createElement("img"), { src, alt: "" }) : Object.assign(document.createElement("span"), { className: "ps-thumb" });
      const text = document.createElement("span"); text.className = "ps-body-text";
      text.append(Object.assign(document.createElement("span"), { textContent: `${body.name}${system && changed(body) ? " •" : ""}` }),
        Object.assign(document.createElement("small"), { textContent: body.type || body.recipe.style }));
      button.append(img, text);
      button.addEventListener("click", () => select(i));
      li.append(button);
      return li;
    }));
    if (!system) $("removeBody").disabled = state.bodies.length < 2;
    else {
      $("applyBody").disabled = !changed(current());
      $("revertBody").disabled = !changed(current()) || !current().saved;
      $("applyAll").disabled = !state.bodies.some(changed);
    }
  }

  function select(index) {
    const changedBody = index !== state.selected;
    state.selected = Math.max(0, Math.min(index, state.bodies.length - 1));
    state.yaw = 0;
    if (changedBody || !liveKey) {
      // A different body: blank both layers now rather than leave the last one
      // up until the new bake or render arrives, and stop what was in flight.
      bakeAbort?.abort(); cpuJob++;
      liveKey = null; pendingKey = null; liveBake = null;
      clearGpu(); clearCpu();
      status("");
    }
    const body = current();
    $("bodyName").value = body.name;
    $("bodyType").value = body.type;
    working = null;
    form.setRecipe(body.recipe);
    // A palette recipe has no host star; start the control on the system's (or a Sun-like star).
    if (!body.recipe.hostStar) formRoot.querySelector('[name="hostStar"]').value = body.hostStar || "G";
    renderList();
    updatePaintUi();
  }

  // ---- the controls ----------------------------------------------------------
  const formRoot = $("form");
  formRoot.innerHTML = planetRecipeFormHtml(current().recipe);
  const form = wirePlanetRecipeForm(formRoot, {
    initial: current().recipe,
    // No one body: the studio moves between them, and every recipe it loads is already normalized.
    body: {},
    randomSeed: source.randomSeed ?? randomPlanetSeed,
    onChange: recipe => {
      const body = current();
      if (!body || destroyed) return;
      body.recipe = recipe;
      persist();
      scheduleThumb(body);
      if (paintChanged) { paintChanged = false; paintUpdate(); }
      else refresh();
      if (layerReady) { updatePaintUi(); renderList(); }
    },
  });

  if (!system) {
    $("bodyName").addEventListener("input", event => { current().name = event.currentTarget.value || "Unnamed"; persist(); renderList(); });
    $("bodyType").addEventListener("input", event => { current().type = event.currentTarget.value; persist(); renderList(); });
    $("packName").value = state.name;
    $("packName").addEventListener("input", event => { state.name = event.currentTarget.value || "Planet pack"; persist(); });
    $("addBody").addEventListener("click", () => {
      state.bodies.push(newBody(state.bodies.length + 1));
      select(state.bodies.length - 1);
    });
    $("removeBody").addEventListener("click", () => {
      if (state.bodies.length < 2 || !confirm(`Remove ${current().name} from the pack?`)) return;
      state.bodies.splice(state.selected, 1);
      persist();
      select(Math.min(state.selected, state.bodies.length - 1));
    });
  } else {
    $("packLabel").textContent = state.name;
    const apply = async bodies => {
      for (const body of bodies) {
        status(`Saving ${body.name}…`);
        const image = await source.applyBody(body);
        body.saved = JSON.stringify(body.recipe);
        if (image) { body.image = image; thumbs.delete(body.id); }
      }
      renderList();
      status(bodies.length === 1 ? `Applied ${bodies[0].name}` : `Applied ${bodies.length} bodies`);
    };
    const guarded = run => async () => {
      for (const id of ["applyBody", "applyAll", "revertBody"]) $(id).disabled = true;
      try { await run(); } catch (error) { status(`Apply failed: ${error.message}`); console.error(error); }
      finally { renderList(); }
    };
    $("applyBody").addEventListener("click", guarded(() => apply([current()])));
    $("applyAll").addEventListener("click", guarded(async () => {
      const bodies = state.bodies.filter(changed);
      if (bodies.length > 2 && !(await (source.confirm ?? (text => confirm(text)))(`Generate and save artwork for ${bodies.length} bodies? Each takes a while.`))) return;
      await apply(bodies);
    }));
    $("revertBody").addEventListener("click", () => {
      const body = current();
      if (!body.saved) return;
      body.recipe = JSON.parse(body.saved);
      thumbs.delete(body.id);
      select(state.selected);
    });
  }
  for (const name of ["view", "ringLayer"]) $(name).addEventListener("change", () => (CPU_ONLY.has(current().recipe.style) || !gpu ? drawCpu(current().recipe) : draw()));
  $("quality").addEventListener("change", () => { liveKey = null; refresh(); });
  $("resetView").addEventListener("click", () => { state.yaw = 0; draw(); status(""); });

  // ---- painting ----------------------------------------------------------------
  const paintMode = () => host.querySelector("[data-ps-mode]:checked").value === "paint";
  const layerSelect = $("paintLayer");
  layerSelect.innerHTML = Object.entries(PAINT_LAYERS).map(([key, layer]) => `<option value="${key}">${escapeHtml(layer.label)}</option>`).join("");
  const brush = () => ({
    layer: layerSelect.value,
    sign: Number(host.querySelector("[data-ps-sign]:checked").value),
    radius: Number($("brushSize").value) * Math.PI / 180,
    strength: Number($("brushStrength").value) / 100,
    softness: Number($("brushSoftness").value) / 100,
  });
  /** Why the chosen layer cannot be painted on this body, or "". */
  function paintable(recipe = current().recipe) {
    if (CPU_ONLY.has(recipe.style)) return "Stars and asteroids cannot be painted.";
    if (!gpu) return "Painting needs WebGL.";
    const layer = layerSelect.value;
    if (["gas", "greenhouse"].includes(recipe.style)) return "Gas and dense-atmosphere worlds have no surface to paint.";
    if (layer === "arid" && !["terrestrial", "ocean"].includes(recipe.style)) return "Dry / lush only changes Class M and ocean worlds.";
    if (layer === "clouds" && !(recipe.clouds > 0)) return "Cloud painting needs Cloud cover above 0.";
    return "";
  }
  function updatePaintUi() {
    const info = PAINT_LAYERS[layerSelect.value];
    $("signPlus").textContent = info.plus; $("signMinus").textContent = info.minus;
    for (const name of ["brushSize", "brushStrength", "brushSoftness"]) $(`${name}Out`).textContent = name === "brushSize" ? `${$(name).value}°` : `${$(name).value}%`;
    const blocked = paintable();
    $("paintHint").textContent = blocked || info.hint;
    $("clearLayer").disabled = !current().recipe.paint?.layers?.[layerSelect.value];
    host.classList.toggle("ps-painting", paintMode() && !blocked);
  }
  layerReady = true;
  for (const el of [layerSelect, $("brushSize"), $("brushStrength"), $("brushSoftness"), ...host.querySelectorAll("[data-ps-mode], [data-ps-sign]")])
    el.addEventListener(el.type === "range" ? "input" : "change", updatePaintUi);

  /** The body-frame point under the pointer (null off the globe), the inverse of the shader's mapping. */
  function pickSurface(event) {
    const rect = liveCanvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width * LIVE_SIZE, py = (event.clientY - rect.top) / rect.height * LIVE_SIZE;
    const p = planetViewParams(current().recipe, LIVE_SIZE, { ...viewOptions(), yaw: state.yaw });
    const x = (px - p.centerX) / p.radius, y = (py - p.centerY) / p.radius, d2 = x * x + y * y;
    if (d2 > 1) return { px, py, radiusPx: p.radius, point: null };
    const z = Math.sqrt(1 - d2);
    const s = [x, -y * p.sin + z * p.cos, y * p.cos + z * p.sin];
    // The same yaw the shader applies to its sample point.
    const c = Math.cos(state.yaw), n = Math.sin(state.yaw);
    return { px, py, radiusPx: p.radius, point: [c * s[0] + n * s[2], s[1], -n * s[0] + c * s[2]] };
  }
  function drawCursor(hit) {
    const ctx = overlay.getContext("2d");
    ctx.clearRect(0, 0, LIVE_SIZE, LIVE_SIZE);
    if (!hit || !paintMode() || paintable()) return;
    ctx.strokeStyle = "rgba(240,160,64,.9)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(hit.px, hit.py, Math.max(3, Math.sin(Math.min(Math.PI / 2, brush().radius)) * hit.radiusPx), 0, Math.PI * 2); ctx.stroke();
  }
  let lastDab = null;
  function dab(point, invert = false) {
    const b = brush();
    // Dabs a quarter of a brush apart, so a slow drag does not pile paint up.
    if (lastDab && lastDab[0] * point[0] + lastDab[1] * point[1] + lastDab[2] * point[2] > Math.cos(b.radius * .25)) return;
    lastDab = point;
    working ??= paintLayers(current().recipe.paint);
    paintDab(working[b.layer], point, b.radius, b.sign * (invert ? -1 : 1) * b.strength * .2, b.softness);
    dirtyCaps.push({ center: point, radius: b.radius });
    if (b.layer === "height") heightPainted = true;
    commitPaint();
  }
  /** Writes the working layers into the recipe; the form's onChange then re-bakes the dirty tiles. */
  function commitPaint() {
    if (partialBusy) return;  // paintUpdate picks the rest up when it finishes
    paintChanged = true;
    form.setCarried({ paint: paintFromLayers(working) ?? undefined });
  }
  function scheduleFullBake() {
    clearTimeout(fullTimer);
    fullTimer = setTimeout(() => { if (!partialBusy && !dragging && !destroyed) { heightPainted = false; liveKey = null; refresh(); } }, 2500);
  }
  async function paintUpdate() {
    const recipe = current().recipe, quality = Number($("quality").value);
    if (!liveBake || liveBake.faceSize !== quality) { dirtyCaps = []; return refresh(); }
    const caps = dirtyCaps; dirtyCaps = [];
    if (!caps.length) return;
    partialBusy = true;
    const tiles = tilesTouching(quality, caps);
    const started = performance.now();
    try {
      await bakePlanet(recipe, { faceSize: quality, base: liveBake, tiles });
      if (destroyed) return;
      gpu.updateTiles(liveBake, tiles);
      liveKey = liveBake.key; draw();
      status(`Painted · ${tiles.length} tiles re-baked in ${Math.round(performance.now() - started)} ms`);
    } catch (error) { if (error.name !== "AbortError") { status(`Paint bake failed: ${error.message}`); console.error(error); } }
    finally { partialBusy = false; }
    if (dirtyCaps.length) commitPaint();
    // Rivers follow painted height across the whole world: re-bake it all once painting pauses.
    else if (heightPainted && !dragging) scheduleFullBake();
  }
  $("clearLayer").addEventListener("click", () => {
    working ??= paintLayers(current().recipe.paint);
    working[layerSelect.value].fill(0);
    liveKey = null;
    form.setCarried({ paint: paintFromLayers(working) ?? undefined });
    status(`Cleared ${PAINT_LAYERS[layerSelect.value].label}`);
  });

  // ---- turning, the sun and the brush ----------------------------------------
  liveCanvas.addEventListener("contextmenu", event => event.preventDefault());
  liveCanvas.addEventListener("pointerdown", event => {
    const right = event.button === 2;
    const kind = paintMode() ? (right ? "turn" : paintable() ? null : "paint") : (right || event.shiftKey ? "sun" : "turn");
    if (!kind) return;
    drag = { x: event.clientX, kind };
    dragging = true;
    liveCanvas.setPointerCapture(event.pointerId);
    if (kind === "paint") {
      // A full bake still running would land without this stroke; drop it.
      if (pendingKey) { bakeAbort?.abort(); pendingKey = null; }
      clearTimeout(fullTimer);
      lastDab = null;
      const hit = pickSurface(event);
      if (hit.point) dab(hit.point, event.altKey);
    }
  });
  liveCanvas.addEventListener("pointermove", event => {
    const hit = pickSurface(event);
    drawCursor(hit);
    if (!drag) return;
    const dx = event.clientX - drag.x;
    drag.x = event.clientX;
    if (drag.kind === "paint") { if (hit.point) dab(hit.point, event.altKey); }
    else if (drag.kind === "sun") {
      // The sun angle is a saved recipe field, so it goes through the control.
      const input = formRoot.querySelector('[name="phaseAngle"]');
      if (input.disabled) return;
      input.value = Math.max(0, Math.min(180, Number(input.value) + dx * .5));
      form.refresh();
    } else {
      state.yaw += dx * .01;
      draw();
    }
  });
  liveCanvas.addEventListener("pointerleave", () => drawCursor(null));
  liveCanvas.addEventListener("pointerup", () => {
    const painted = drag?.kind === "paint";
    drag = null; dragging = false;
    if (painted && heightPainted && !partialBusy && !dirtyCaps.length) scheduleFullBake();
  });

  // ---- import and export -------------------------------------------------------
  const download = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const fileSafe = text => String(text).trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-|-$/g, "") || "planet";

  $("exportPack").addEventListener("click", () => {
    const data = makePlanetPack(state.bodies, { name: state.name });
    download(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `${fileSafe(state.name)}.json`);
  });
  $("importPack").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", async event => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      const parsed = parsePlanetPack(await file.text());
      if (system) {
        // A system keeps its own bodies: imported recipes land on the ones whose names match.
        let matched = 0;
        for (const entry of parsed.bodies) {
          const body = state.bodies.find(b => b.name.trim().toLowerCase() === entry.name.trim().toLowerCase());
          if (!body) continue;
          body.recipe = normalizePlanetRecipe(entry.recipe, body);
          thumbs.delete(body.id);
          matched++;
        }
        select(state.selected);
        for (const body of state.bodies.filter(changed)) makeThumb(body).then(renderList);
        status(matched ? `Imported ${matched} of ${parsed.bodies.length} bodies by name; Apply to save them` : "No body names in that pack match this system.");
      } else {
        state.name = parsed.name;
        state.bodies = parsed.bodies.map(prepare);
        $("packName").value = state.name;
        thumbs.clear();
        persist();
        select(0);
        for (const body of state.bodies) makeThumb(body).then(renderList);
        status(`Imported ${state.bodies.length} bod${state.bodies.length === 1 ? "y" : "ies"} from ${file.name}`);
      }
    } catch (error) { status(error.message); }
  });

  $("exportImage").addEventListener("click", async () => {
    const recipe = current().recipe, size = Number($("imageSize").value), opts = viewOptions();
    const button = $("exportImage");
    button.disabled = true;
    try {
      let rendered;
      const face = gpu ? planetGpuFaceSize(recipe, size, opts) : null;
      if (face) {
        status(`Baking at ${face} for a ${size} image…`);
        const bake = await bakePlanet(recipe, { faceSize: face, onProgress: v => status(`Baking for the image ${Math.round(v * 100)}%`) });
        const off = new PlanetGlRenderer();
        try { off.upload(bake); rendered = off.render(recipe, size, opts); } finally { off.dispose(); }
      } else {
        rendered = await renderPlanetPixelsAsync(recipe, size, { ...opts, onProgress: v => status(`Drawing on the CPU ${Math.round(v * 100)}%`) });
      }
      const c = document.createElement("canvas"); c.width = rendered.width; c.height = rendered.height;
      c.getContext("2d").putImageData(new ImageData(rendered.pixels, rendered.width, rendered.height), 0, 0);
      const blob = await new Promise(resolve => c.toBlob(resolve, "image/webp", .95));
      download(blob, `${fileSafe(current().name)}-${opts.view}${opts.ringLayer !== "all" ? `-${opts.ringLayer}` : ""}.webp`);
      status(`Saved a ${size} ${face ? "GPU" : "CPU"} image`);
    } catch (error) { status(`Image failed: ${error.message}`); console.error(error); }
    finally { button.disabled = false; }
  });

  // ---- start -----------------------------------------------------------------
  select(0);
  // Without bake workers (a host that refuses them) every bake runs on this
  // thread: say so, and keep the live view at Draft so it stays usable.
  bakeWorkersAvailable().then(ok => {
    if (ok || destroyed) return;
    $("quality").value = "512";
    $("quality").querySelector('option[value="2048"]').disabled = true;
    liveKey = null; refresh();
    host.querySelector(".ps-bodies .ps-hint").textContent = "This server will not start background bake workers, so the studio bakes on the main thread at Draft detail. Saved art uses the CPU renderer.";
  });
  // Thumbnails for every body without usable art (all of a pack; a system's
  // bodies with no procedural art yet), one at a time so the window stays responsive.
  (async () => {
    for (const body of state.bodies) {
      if (destroyed) return;
      if (thumbFor(body)) continue;
      try { await makeThumb(body); renderList(); } catch (error) { console.warn("sta2e-toolkit | Planet Studio thumbnail failed", error); }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  })();

  return {
    state,
    hasUnapplied: () => system && state.bodies.some(changed),
    /** For tests: drive the studio without a mouse. */
    debug: { get liveBake() { return liveBake; }, form, select, refresh, dab, pickSurface },
    destroy() {
      destroyed = true;
      bakeAbort?.abort();
      clearTimeout(fullTimer); clearTimeout(thumbTimer);
      gpu?.dispose();
      gpu = null;
    },
  };
}
