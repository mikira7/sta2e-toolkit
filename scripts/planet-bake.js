/**
 * sta2e-toolkit | planet-bake.js
 * Bakes a procedural planet into a cube-sphere texture set the GPU renderer
 * (planet-gl.js) can light from any sun direction and view from any angle.
 *
 * The materials in planet-*.js shade their own relief: they step a short way
 * toward the sun and compare heights. That shading is a directional
 * derivative, so it is linear in the sun's horizontal direction. Each texel is
 * therefore sampled three times through the CPU renderer's own sampler
 * (createPlanetSurfaceSampler): once with the sun overhead, which gives the
 * unrelieved colour, and once each with the sun tilted east and north, whose
 * brightness ratios are the relief slopes. The GPU recombines them for any
 * sun as `1 + a * slopeEast + b * slopeNorth`, where (a, b) is the sun's
 * horizontal part in the texel's frame. No material had to change, so the
 * baked look follows the CPU renderer as the materials improve.
 *
 * What the probes do NOT recover is shadow cast at low sun, which is not
 * linear. For that the bake stores the heights the materials themselves march
 * over (mountain ridges, gas and greenhouse cloud tops, the cloud deck), and the
 * shader traces toward the sun with the materials' own distances and
 * thresholds. Crater-floor shadows on barren worlds are not traced yet.
 *
 * Layers (each six RGBA8 faces, GL cube-face order +X -X +Y -Y +Z -Z):
 *   surface      rgb colour with the sun overhead, a = glint mask (open water)
 *   relief       r,g surface slopes east/north (±1), b,a crater normal tilt (±2)
 *   emission     rgb screen-blended glow (lava, plasma), a = city lights at night (/4)
 *   clouds       rgb cloud colour, a = cover
 *   cloudRelief  r,g cloud slopes (±1), b = cloud shadow, a = overhead shade / 2
 *   shadow       r,g occluder height (16-bit, / SHADOW_HEIGHT_SCALE), b = shadow
 *                strength here, a = cloud deck height (/ CLOUD_HEIGHT_SCALE)
 *
 * Pure JS with no DOM or Foundry use, so it runs in a Web Worker
 * (planet-bake-worker.js) and under node for tests.
 */
import { createPlanetSurfaceSampler, normalizePlanetRecipe } from "./planet-generator.js";

export const BAKE_LAYERS = ["surface", "relief", "emission", "clouds", "cloudRelief", "shadow"];
export const SHADOW_HEIGHT_SCALE = .05;
export const CLOUD_HEIGHT_SCALE = .02;
export const BAKE_FACE_SIZES = [256, 512, 1024, 2048];
/** Sun elevation for the two tilted probes: incidence 0.7 sits above every
 * material's low-sun shadow threshold (0.65 / 0.7), so the tilted samples carry
 * facing slope only, and its smooth fades are fully open. */
export const PROBE_COS = .7;
export const PROBE_SIN = Math.sqrt(1 - PROBE_COS * PROBE_COS);

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const byte = v => Math.round(clamp(v) * 255);

/** Unit direction for a texel of a GL cube face; sc, tc in [-1, 1]. */
export function cubeDirection(face, sc, tc) {
  let x, y, z;
  switch (face) {
    case 0: x = 1; y = -tc; z = -sc; break;
    case 1: x = -1; y = -tc; z = sc; break;
    case 2: x = sc; y = 1; z = tc; break;
    case 3: x = sc; y = -1; z = -tc; break;
    case 4: x = sc; y = -tc; z = 1; break;
    default: x = -sc; y = -tc; z = -1; break;
  }
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** The tangent frame both the bake and the shader use; east is undefined only
 * within 1e-4 of a pole, where a fixed axis stands in. */
export function tangentFrame(x, y, z) {
  const l = Math.hypot(z, x);
  const e = l > 1e-4 ? [z / l, 0, -x / l] : [1, 0, 0];
  const n = [y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]];
  return { e, n };
}

/** Recipe fields only the renderer reads (sun, ambient, glow, view, output
 * size, rings); a change to them reuses the bake. Keep in step with the
 * materials: a field a material starts reading must leave this list. */
export const BAKE_IGNORED_FIELDS = ["phaseAngle", "nightBrightness", "atmosphereGlow", "atmosphereColor", "axialTilt", "resolution", "rings", "ringStyle", "ringDensity", "ringColor"];

export function bakeKey(recipe, faceSize) {
  const r = { ...normalizePlanetRecipe(recipe) };
  for (const field of BAKE_IGNORED_FIELDS) delete r[field];
  return `${faceSize}:${JSON.stringify(r)}`;
}

const samplerCache = new Map();
function samplerFor(recipe) {
  const key = JSON.stringify(normalizePlanetRecipe(recipe));
  let sampler = samplerCache.get(key);
  if (!sampler) {
    sampler = createPlanetSurfaceSampler(recipe);
    if (samplerCache.size >= 2) samplerCache.delete(samplerCache.keys().next().value);
    samplerCache.set(key, sampler);
  }
  return sampler;
}

const luminance = c => c[0] + c[1] + c[2];
const lightFactor = s => (s.wet ? 1 : s.ground?.mountainShadow ?? 1) * s.gasShade;

/**
 * Bakes rows [rowStart, rowEnd) x columns [colStart, colEnd) of one face.
 * Returns { face, rowStart, rowEnd, colStart, colEnd, layers: { surface: Uint8Array, ... } },
 * each layer the tile's texels row by row.
 */
export function bakeFaceStrip(recipe, faceSize, face, rowStart = 0, rowEnd = faceSize, colStart = 0, colEnd = faceSize) {
  const sampler = samplerFor(recipe);
  const { r, cities, habitable, colors } = sampler;
  const N = faceSize, rows = rowEnd - rowStart, cols = colEnd - colStart;
  const layers = Object.fromEntries(BAKE_LAYERS.map(name => [name, new Uint8Array(cols * rows * 4)]));
  const { surface, relief, emission, clouds, cloudRelief, shadow } = layers;
  const ridges = sampler.groundMaterial?.mountainLighting;
  const footprint = 2 / N;
  const c = PROBE_COS, h = PROBE_SIN;
  const lava = [255, 105, 22];
  for (let j = rowStart; j < rowEnd; j++) {
    const tc = (j + .5) / N * 2 - 1;
    for (let i = colStart; i < colEnd; i++) {
      const sc = (i + .5) / N * 2 - 1;
      const [x, y, z] = cubeDirection(face, sc, tc);
      const { e, n } = tangentFrame(x, y, z);
      // Overhead, every slope is zero, so the ground skips its neighbour lookups.
      const over = { x, y, z, overhead: true };
      const east = { x: c * x + h * e[0], y: c * y + h * e[1], z: c * z + h * e[2] };
      const north = { x: c * x + h * n[0], y: c * y + h * n[1], z: c * z + h * n[2] };
      const [s0, se, sn] = sampler.sampleProbes(x, y, z, [over, east, north], footprint, footprint);
      const o = ((j - rowStart) * cols + (i - colStart)) * 4;

      // Surface colour and the open-water glint mask.
      const base = s0.color;
      surface[o] = byte(base[0] / 255); surface[o + 1] = byte(base[1] / 255); surface[o + 2] = byte(base[2] / 255);
      surface[o + 3] = habitable && s0.wet ? byte(1 - s0.iceCover) : 0;

      // Relief slopes: brightness ratio of each tilted probe to the overhead one.
      const l0 = luminance(base) + 1e-3, f0 = lightFactor(s0) || 1;
      const ratio = s => (luminance(s.color) + 1e-3) / l0 * lightFactor(s) / f0;
      relief[o] = byte(.5 + (ratio(se) - 1) / h * .5);
      relief[o + 1] = byte(.5 + (ratio(sn) - 1) / h * .5);
      if (s0.impact) {
        // normalLight = (L·p) N0 - L_t·slope, so the tilt along each axis is
        // (c N0 - NL_probe) / h.
        const n0 = s0.impact.normalLight;
        relief[o + 2] = byte(.5 + (c * n0 - se.impact.normalLight) / h * .25);
        relief[o + 3] = byte(.5 + (c * n0 - sn.impact.normalLight) / h * .25);
      } else { relief[o + 2] = 128; relief[o + 3] = 128; }

      // Emission, screen-blended on the GPU; a hot fallback is folded in too.
      let glow = [0, 0, 0];
      if (s0.gasEmission) glow = s0.gasEmission.map(v => v / 255);
      else if (!s0.wet && s0.ground?.lavaEmission) glow = s0.ground.lavaEmission.map(v => v / 255 * (1 - s0.iceCover));
      else if (s0.lava && !s0.wet) glow = lava.map(v => v * s0.lava * .4 * (1 - s0.iceCover) / 255);
      emission[o] = byte(glow[0]); emission[o + 1] = byte(glow[1]); emission[o + 2] = byte(glow[2]);
      // City lights at full night; the shader applies the terminator fade.
      emission[o + 3] = cities ? byte(cities.sample(x, y, z, s0.n, s0.iceCover, -1, footprint) / 4) : 0;

      // Clouds.
      const cloud = s0.cloud;
      if (cloud && cloud.alpha > 0) {
        const tint = cloud.color ?? colors.cloud;
        clouds[o] = byte(tint[0] / 255); clouds[o + 1] = byte(tint[1] / 255); clouds[o + 2] = byte(tint[2] / 255);
        clouds[o + 3] = byte(cloud.alpha);
        const shade0 = cloud.shade || 1;
        cloudRelief[o] = byte(.5 + ((se.cloud.shade / shade0) - 1) / h * .5);
        cloudRelief[o + 1] = byte(.5 + ((sn.cloud.shade / shade0) - 1) / h * .5);
        cloudRelief[o + 2] = byte(cloud.shadow);
        cloudRelief[o + 3] = byte(shade0 / 2);
      } else {
        cloudRelief[o] = 128; cloudRelief[o + 1] = 128;
        cloudRelief[o + 2] = byte(cloud?.shadow ?? 0); cloudRelief[o + 3] = 128;
      }

      // Occluder height and the shadow strength it throws here.
      let height = 0, weight = 0;
      if (sampler.gas) { height = sampler.gas.heightAt(x, y, z); weight = sampler.gas.shadowGain; }
      else if (sampler.greenhouse) { height = sampler.greenhouse.heightAt(x, y, z, footprint); weight = sampler.greenhouse.shadowGain; }
      else if (ridges) {
        const occluder = ridges.occluder(x, y, z, s0.n, s0.ground?.shadowMountain ?? 0);
        height = occluder.height;
        weight = s0.wet ? 0 : occluder.weight;
      }
      const q = Math.round(clamp(height / SHADOW_HEIGHT_SCALE) * 65535);
      shadow[o] = q >> 8; shadow[o + 1] = q & 255;
      shadow[o + 2] = byte(weight);
      shadow[o + 3] = sampler.weather ? byte(sampler.weather.deckHeight(x, y, z) / CLOUD_HEIGHT_SCALE) : 0;
    }
  }
  return { face, rowStart, rowEnd, colStart, colEnd, layers };
}

function emptyMeta(r) {
  const sampler = samplerFor(r);
  return { style: r.style, craters: !!sampler.barrenCraters, clouds: !!sampler.weather, cities: !!sampler.cities,
    shadows: sampler.gas ? "gas" : sampler.greenhouse ? "greenhouse" : sampler.groundMaterial?.mountainLighting ? "mountain" : null,
    castGain: sampler.weather?.castGain ?? 0 };
}

function emptyBake(recipe, faceSize) {
  const r = normalizePlanetRecipe(recipe);
  return {
    faceSize, key: bakeKey(r, faceSize),
    meta: emptyMeta(r),
    layers: Object.fromEntries(BAKE_LAYERS.map(name => [name, Array.from({ length: 6 }, () => new Uint8Array(faceSize * faceSize * 4))])),
  };
}

function placeStrip(bake, strip) {
  const N = bake.faceSize, colStart = strip.colStart ?? 0, cols = (strip.colEnd ?? N) - colStart;
  for (const name of BAKE_LAYERS) {
    const target = bake.layers[name][strip.face], source = strip.layers[name];
    if (cols === N) { target.set(source, strip.rowStart * N * 4); continue; }
    for (let row = 0; row < strip.rowEnd - strip.rowStart; row++)
      target.set(source.subarray(row * cols * 4, (row + 1) * cols * 4), ((strip.rowStart + row) * N + colStart) * 4);
  }
}

/** Tile edge for partial bakes, in texels. */
export const BAKE_TILE = 32;
/**
 * The tiles of a faceSize bake within reach of some caps ({center: unit
 * vector, radius: radians}), for a partial re-bake after painting. The margin
 * covers what a texel reads around itself: relief probes, shadow marches (up
 * to 0.04 rad) and the paint grid's own interpolation.
 */
export function tilesTouching(faceSize, caps, margin = .06) {
  const N = faceSize, T = Math.min(BAKE_TILE, N), tiles = [];
  const stride = Math.max(1, T / 4);
  const reach = caps.map(cap => ({ c: cap.center, cos: Math.cos(Math.min(Math.PI, cap.radius + margin + stride * 2 / N * 1.5)) }));
  for (let face = 0; face < 6; face++) for (let r0 = 0; r0 < N; r0 += T) for (let c0 = 0; c0 < N; c0 += T) {
    let hit = false;
    for (let j = r0; j <= r0 + T && !hit; j += stride) for (let i = c0; i <= c0 + T && !hit; i += stride) {
      const p = cubeDirection(face, Math.min(N, i) / N * 2 - 1, Math.min(N, j) / N * 2 - 1);
      hit = reach.some(({ c, cos }) => p[0] * c[0] + p[1] * c[1] + p[2] * c[2] > cos);
    }
    if (hit) tiles.push({ face, rowStart: r0, rowEnd: Math.min(N, r0 + T), colStart: c0, colEnd: Math.min(N, c0 + T) });
  }
  return tiles;
}

/** Synchronous whole bake, for tests and environments without workers. */
export function bakePlanetSync(recipe, faceSize = 256) {
  const bake = emptyBake(recipe, faceSize);
  for (let face = 0; face < 6; face++) placeStrip(bake, bakeFaceStrip(recipe, faceSize, face));
  return bake;
}

// One pool of module workers for every bake, kept for a while after the last
// one so a preview followed by its full bake (or a studio session) does not
// pay for worker start-up and sampler set-up again.
const POOL_IDLE_MS = 30000;
// Leave a core for the page; past ~24 the strips run out before the pool is warm.
const MAX_WORKERS = 24;
let pool = [], poolTimer = null, queue = Promise.resolve();
let workerUrl = null, workersProbe = null;
/**
 * A worker script must come from the page's own origin. The Forge (and any
 * CDN host) serves module files from another one, so there the worker is
 * started from a same-origin blob that imports the real script, which needs
 * only CORS on the module files.
 */
function workerScriptUrl() {
  if (workerUrl) return workerUrl;
  const url = new URL("./planet-bake-worker.js", import.meta.url);
  const page = globalThis.location?.origin;
  workerUrl = page && page !== "null" && url.origin !== page
    ? URL.createObjectURL(new Blob([`import ${JSON.stringify(url.href)};`], { type: "text/javascript" }))
    : url;
  return workerUrl;
}
/**
 * Whether bake workers can start here at all, found once by baking one tiny
 * strip. False means bakes run on the main thread, which is far too slow for
 * saved art: renderPlanetArt then draws on the CPU instead.
 */
export function bakeWorkersAvailable() {
  if (typeof Worker !== "function" || typeof URL !== "function") return Promise.resolve(false);
  workersProbe ??= new Promise(resolve => {
    let worker;
    const finish = ok => { clearTimeout(timer); try { worker?.terminate(); } catch { /* gone */ } resolve(ok); };
    const timer = setTimeout(() => finish(false), 15000);
    try { worker = new Worker(workerScriptUrl(), { type: "module" }); }
    catch (error) { console.warn("sta2e-toolkit | Planet bake workers cannot start here; baking on the main thread.", error); return finish(false); }
    worker.onmessage = ({ data }) => {
      if (data?.error) console.warn("sta2e-toolkit | Planet bake worker failed its first bake.", data.error);
      finish(!data?.error);
    };
    worker.onerror = event => { console.warn("sta2e-toolkit | Planet bake workers cannot load here; baking on the main thread.", event.message ?? event); event.preventDefault?.(); finish(false); };
    worker.postMessage({ id: -1, recipe: { style: "barren", seed: "probe" }, faceSize: 16, face: 0, rowStart: 0, rowEnd: 1 });
  });
  return workersProbe;
}
function workerPool(count) {
  clearTimeout(poolTimer);
  while (pool.length < count) pool.push(new Worker(workerScriptUrl(), { type: "module" }));
  return pool.slice(0, count);
}
function releasePool() {
  clearTimeout(poolTimer);
  poolTimer = setTimeout(() => { for (const worker of pool) worker.terminate(); pool = []; }, POOL_IDLE_MS);
}
function discardPool() {
  for (const worker of pool) worker.terminate();
  pool = [];
}
const abortError = () => Object.assign(new Error("Planet bake cancelled"), { name: "AbortError" });

/**
 * Bakes across the shared worker pool (falls back to the main thread with
 * yields when Worker is unavailable). Strips are 8-16 rows, so a pool of any
 * size stays busy to the end. Bakes run one at a time; an
 * aborted `signal` stops handing out strips, lets the ones in flight land,
 * and rejects with an AbortError.
 */
export function bakePlanet(recipe, options = {}) {
  const run = queue.then(() => runBake(recipe, options));
  queue = run.catch(() => {});
  return run;
}

async function runBake(recipe, { faceSize = 512, onProgress, workers, signal, base = null, tiles = null } = {}) {
  if (signal?.aborted) throw abortError();
  const r = normalizePlanetRecipe(recipe);
  // Any power of two from 16 to 2048 (mipmapped cube faces must be one).
  const N = Number.isInteger(Math.log2(faceSize)) && faceSize >= 16 && faceSize <= 2048 ? faceSize : 512;
  // A partial bake rewrites the tiles of an existing bake in place.
  const partial = !!(base && tiles && base.faceSize === N);
  const bake = partial ? Object.assign(base, { key: bakeKey(r, N), meta: emptyMeta(r) }) : emptyBake(r, N);
  // Short strips (8-16 rows) keep a pool of any size busy to the end and let
  // a cancelled bake settle within one strip, well under a second.
  const strips = N / Math.max(8, N / 128);
  const jobs = partial ? tiles.map(tile => ({ ...tile })) : [];
  if (!partial) for (let face = 0; face < 6; face++) for (let s = 0; s < strips; s++)
    jobs.push({ face, rowStart: s * N / strips, rowEnd: (s + 1) * N / strips });
  let done = 0;
  const report = () => onProgress?.(done / jobs.length);
  report();
  const wanted = workers ?? ((globalThis.navigator?.hardwareConcurrency ?? 4) - 1);
  const count = wanted > 0 && await bakeWorkersAvailable() ? Math.max(1, Math.min(wanted, MAX_WORKERS)) : 0;
  if (!count) {
    for (const job of jobs) {
      if (signal?.aborted) throw abortError();
      placeStrip(bake, bakeFaceStrip(r, N, job.face, job.rowStart, job.rowEnd, job.colStart, job.colEnd));
      done++; report();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return bake;
  }
  const busy = workerPool(Math.min(count, jobs.length));
  let next = 0, failed = false;
  try {
    await Promise.all(busy.map(worker => new Promise((resolve, reject) => {
      const take = () => {
        if (next >= jobs.length || signal?.aborted || failed) return resolve();
        const job = jobs[next++];
        worker.postMessage({ recipe: r, faceSize: N, ...job });
      };
      worker.onmessage = ({ data }) => {
        if (data.error) { failed = true; return reject(new Error(data.error)); }
        placeStrip(bake, data);
        done++; report();
        take();
      };
      worker.onerror = event => { failed = true; reject(event.error ?? new Error(event.message || "Planet bake worker failed")); };
      take();
    })));
  } catch (error) {
    // A worker that threw may be mid-strip; start the next bake on fresh ones.
    discardPool();
    throw error;
  } finally {
    for (const worker of busy) { worker.onmessage = null; worker.onerror = null; }
    if (pool.length) releasePool();
  }
  if (signal?.aborted) throw abortError();
  return bake;
}

/**
 * A quick low-resolution bake first (`onPreview(bake)`), then the full one.
 * Returns the full bake. Progress runs 0..0.15 for the preview and 0.15..1
 * for the rest, about their cost ratio at 1024.
 */
export async function bakePlanetProgressive(recipe, { faceSize = 1024, previewSize = 256, onPreview, onProgress, signal, workers } = {}) {
  if (faceSize <= previewSize) return bakePlanet(recipe, { faceSize, onProgress, signal, workers });
  const share = .15;
  const preview = await bakePlanet(recipe, { faceSize: previewSize, signal, workers, onProgress: value => onProgress?.(value * share) });
  onPreview?.(preview);
  return bakePlanet(recipe, { faceSize, signal, workers, onProgress: value => onProgress?.(share + value * (1 - share)) });
}
