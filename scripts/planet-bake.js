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
 * What the probes do NOT recover: shadows cast at low sun (mountain, crater
 * and cloud-deck occlusion), which are not linear. The GPU side will march a
 * height channel for those later.
 *
 * Layers (each six RGBA8 faces, GL cube-face order +X -X +Y -Y +Z -Z):
 *   surface      rgb colour with the sun overhead, a = glint mask (open water)
 *   relief       r,g surface slopes east/north (±1), b,a crater normal tilt (±2)
 *   emission     rgb screen-blended glow (lava, plasma), a = city lights at night (/4)
 *   clouds       rgb cloud colour, a = cover
 *   cloudRelief  r,g cloud slopes (±1), b = cloud shadow, a = overhead shade / 2
 *
 * Pure JS with no DOM or Foundry use, so it runs in a Web Worker
 * (planet-bake-worker.js) and under node for tests.
 */
import { createPlanetSurfaceSampler, normalizePlanetRecipe } from "./planet-generator.js";

export const BAKE_LAYERS = ["surface", "relief", "emission", "clouds", "cloudRelief"];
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

export function bakeKey(recipe, faceSize) {
  return `${faceSize}:${JSON.stringify(normalizePlanetRecipe(recipe))}`;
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
 * Bakes rows [rowStart, rowEnd) of one face into five RGBA8 strips.
 * Returns { face, rowStart, rowEnd, layers: { surface: Uint8Array, ... } }.
 */
export function bakeFaceStrip(recipe, faceSize, face, rowStart = 0, rowEnd = faceSize) {
  const sampler = samplerFor(recipe);
  const { r, cities, habitable, colors } = sampler;
  const N = faceSize, rows = rowEnd - rowStart;
  const layers = Object.fromEntries(BAKE_LAYERS.map(name => [name, new Uint8Array(N * rows * 4)]));
  const { surface, relief, emission, clouds, cloudRelief } = layers;
  const footprint = 2 / N;
  const c = PROBE_COS, h = PROBE_SIN;
  const lava = [255, 105, 22];
  for (let j = rowStart; j < rowEnd; j++) {
    const tc = (j + .5) / N * 2 - 1;
    for (let i = 0; i < N; i++) {
      const sc = (i + .5) / N * 2 - 1;
      const [x, y, z] = cubeDirection(face, sc, tc);
      const { e, n } = tangentFrame(x, y, z);
      const over = { x, y, z };
      const east = { x: c * x + h * e[0], y: c * y + h * e[1], z: c * z + h * e[2] };
      const north = { x: c * x + h * n[0], y: c * y + h * n[1], z: c * z + h * n[2] };
      const s0 = sampler.sample(x, y, z, over, footprint, footprint);
      const se = sampler.sample(x, y, z, east, footprint, footprint);
      const sn = sampler.sample(x, y, z, north, footprint, footprint);
      const o = ((j - rowStart) * N + i) * 4;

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
    }
  }
  return { face, rowStart, rowEnd, layers };
}

function emptyBake(recipe, faceSize) {
  const r = normalizePlanetRecipe(recipe);
  const sampler = samplerFor(r);
  return {
    faceSize, key: bakeKey(r, faceSize),
    meta: { style: r.style, craters: !!sampler.barrenCraters, clouds: !!sampler.weather, cities: !!sampler.cities },
    layers: Object.fromEntries(BAKE_LAYERS.map(name => [name, Array.from({ length: 6 }, () => new Uint8Array(faceSize * faceSize * 4))])),
  };
}

function placeStrip(bake, strip) {
  const N = bake.faceSize;
  for (const name of BAKE_LAYERS) bake.layers[name][strip.face].set(strip.layers[name], strip.rowStart * N * 4);
}

/** Synchronous whole bake, for tests and environments without workers. */
export function bakePlanetSync(recipe, faceSize = 256) {
  const bake = emptyBake(recipe, faceSize);
  for (let face = 0; face < 6; face++) placeStrip(bake, bakeFaceStrip(recipe, faceSize, face));
  return bake;
}

/**
 * Bakes across a pool of module workers (falls back to the main thread with
 * yields when Worker is unavailable). Strips are a sixteenth of a face, so a
 * pool of any size stays busy until the end.
 */
export async function bakePlanet(recipe, { faceSize = 512, onProgress, workers } = {}) {
  const r = normalizePlanetRecipe(recipe);
  const N = BAKE_FACE_SIZES.includes(faceSize) ? faceSize : 512;
  const bake = emptyBake(r, N);
  const strips = Math.min(16, N / 16);
  const jobs = [];
  for (let face = 0; face < 6; face++) for (let s = 0; s < strips; s++)
    jobs.push({ face, rowStart: s * N / strips, rowEnd: (s + 1) * N / strips });
  let done = 0;
  const report = () => onProgress?.(done / jobs.length);
  report();
  const canWork = typeof Worker === "function" && typeof URL === "function";
  const count = canWork ? Math.max(1, Math.min(workers ?? ((globalThis.navigator?.hardwareConcurrency ?? 4) - 1), 12)) : 0;
  if (!count) {
    for (const job of jobs) {
      placeStrip(bake, bakeFaceStrip(r, N, job.face, job.rowStart, job.rowEnd));
      done++; report();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return bake;
  }
  const url = new URL("./planet-bake-worker.js", import.meta.url);
  const pool = Array.from({ length: Math.min(count, jobs.length) }, () => new Worker(url, { type: "module" }));
  try {
    let next = 0;
    await Promise.all(pool.map(worker => new Promise((resolve, reject) => {
      const take = () => {
        if (next >= jobs.length) return resolve();
        const job = jobs[next++];
        worker.postMessage({ recipe: r, faceSize: N, ...job });
      };
      worker.onmessage = ({ data }) => {
        if (data.error) return reject(new Error(data.error));
        placeStrip(bake, data);
        done++; report();
        take();
      };
      worker.onerror = event => reject(event.error ?? new Error(event.message || "Planet bake worker failed"));
      take();
    })));
  } finally {
    for (const worker of pool) worker.terminate();
  }
  return bake;
}
