// Run: node tests/planet-bake.mjs
// The GPU look itself is checked in tests/planet-gl-browser.html (served from
// the module root), which renders CPU and GPU side by side.
import assert from "node:assert/strict";
import { createPlanetSurfaceSampler } from "../scripts/planet-generator.js";
import { renderPlanetArt, renderPlanetPixelsAsync } from "../scripts/planet-generator.js";
import { planetGpuFaceSize } from "../scripts/planet-gl.js";
import { bakeKey, BAKE_IGNORED_FIELDS, bakePlanet, bakePlanetProgressive, bakePlanetSync, bakeFaceStrip, cubeDirection, tangentFrame, PROBE_COS, PROBE_SIN, BAKE_LAYERS } from "../scripts/planet-bake.js";

// Cube faces: GL order and orientation, every direction unit length, and the
// six face centres on the six axes.
const centres = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
for (let face = 0; face < 6; face++) {
  assert.deepEqual(cubeDirection(face, 0, 0).map(v => Math.round(v) + 0), centres[face]);
  for (const [sc, tc] of [[-1, -1], [1, -1], [.3, .7], [1, 1]]) assert.ok(Math.abs(Math.hypot(...cubeDirection(face, sc, tc)) - 1) < 1e-12);
}
// GL's convention, spot-checked: +X face, s grows toward -z and t toward -y.
assert.ok(cubeDirection(0, .5, 0)[2] < 0 && cubeDirection(0, 0, .5)[1] < 0);
// +Y face: t grows toward +z.
assert.ok(cubeDirection(2, 0, .5)[2] > 0);

// Tangent frame is orthonormal and tangent everywhere, poles included.
for (const p of [[0, 1, 0], [0, -1, 0], [.6, .8, 0], [.36, .48, .8], [-1, 0, 0]]) {
  const { e, n } = tangentFrame(...p);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  assert.ok(Math.abs(dot(e, p)) < 1e-9 && Math.abs(dot(n, p)) < 1e-9 && Math.abs(dot(e, n)) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...e) - 1) < 1e-9 && Math.abs(Math.hypot(...n) - 1) < 1e-9);
}

// The bake's surface layer is the CPU sampler's own colour with the sun overhead.
const recipe = { style: "terrestrial", seed: "bake-test", cities: true, rivers: 60, clouds: 50, mountains: 60 };
const N = 32;
const sampler = createPlanetSurfaceSampler(recipe);
const strip = bakeFaceStrip(recipe, N, 4, 10, 12);
for (const [i, j] of [[3, 10], [17, 11], [30, 10]]) {
  const [x, y, z] = cubeDirection(4, (i + .5) / N * 2 - 1, (j + .5) / N * 2 - 1);
  const s = sampler.sample(x, y, z, { x, y, z }, 2 / N, 2 / N);
  const o = ((j - 10) * N + i) * 4;
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(strip.layers.surface[o + k] - Math.round(Math.max(0, Math.min(255, s.color[k])))) <= 1);
}

// Relief linearity: for a sun at another azimuth and elevation, the baked
// slopes predict the sampler's own brightness change.
const lum = c => c[0] + c[1] + c[2];
let predicted = 0, total = 0;
for (let k = 0; k < 400; k++) {
  const face = k % 6, sc = Math.sin(k * 12.9898) * .9, tc = Math.cos(k * 78.233) * .9;
  const [x, y, z] = cubeDirection(face, sc, tc);
  const { e, n } = tangentFrame(x, y, z);
  const over = sampler.sample(x, y, z, { x, y, z }, .01, .01);
  if (over.wet) continue;
  const probe = d => sampler.sample(x, y, z, { x: PROBE_COS * x + PROBE_SIN * d[0], y: PROBE_COS * y + PROBE_SIN * d[1], z: PROBE_COS * z + PROBE_SIN * d[2] }, .01, .01);
  const lf = s => s.ground?.mountainShadow ?? 1;
  const ratio = s => lum(s.color) / lum(over.color) * lf(s) / lf(over);
  const se = (ratio(probe(e)) - 1) / PROBE_SIN, sn = (ratio(probe(n)) - 1) / PROBE_SIN;
  const angle = k * .7, c = .8, h = Math.sqrt(1 - c * c);
  const a = h * Math.cos(angle), b = h * Math.sin(angle);
  const L = { x: c * x + a * e[0] + b * n[0], y: c * y + a * e[1] + b * n[1], z: c * z + a * e[2] + b * n[2] };
  const actual = ratio(sampler.sample(x, y, z, L, .01, .01)) - 1;
  const guess = a * se + b * sn;
  if (Math.abs(actual) > .01) { total++; if (Math.abs(guess - actual) < Math.max(.03, Math.abs(actual) * .5)) predicted++; }
}
assert.ok(total > 50 && predicted / total > .8, `relief prediction ${predicted}/${total}`);

// A whole bake: six faces of five layers, the right size, with land relief,
// clouds and city lights present for this recipe.
const bake = bakePlanetSync(recipe, 16);
assert.deepEqual(Object.keys(bake.layers), BAKE_LAYERS);
for (const name of BAKE_LAYERS) assert.equal(bake.layers[name].length, 6), bake.layers[name].forEach(f => assert.equal(f.length, 16 * 16 * 4));
assert.ok(bake.meta.clouds && bake.meta.cities && !bake.meta.craters);
assert.ok(bake.layers.clouds.some(f => f.some((v, i) => i % 4 === 3 && v > 0)));
assert.ok(bake.layers.relief.some(f => f.some((v, i) => i % 4 < 2 && Math.abs(v - 128) > 4)));

// Shadow layer: each material's occluder lands in its 16-bit height, with
// a strength where it casts, and a cloud deck height for the cast shadow.
const shadowStats = b => {
  let height = 0, weighted = 0, deck = 0;
  for (const f of b.layers.shadow) for (let i = 0; i < f.length; i += 4) {
    height = Math.max(height, f[i] * 256 + f[i + 1]);
    if (f[i + 2] > 0) weighted++;
    deck = Math.max(deck, f[i + 3]);
  }
  return { height, weighted, deck };
};
assert.equal(bake.meta.shadows, "mountain");
assert.ok(bake.meta.castGain > 0);
const terrestrialShadow = shadowStats(bake);
assert.ok(terrestrialShadow.height > 0 && terrestrialShadow.height < 65535 && terrestrialShadow.weighted > 0 && terrestrialShadow.deck > 0);
for (const [style, kind] of [["gas", "gas"], ["greenhouse", "greenhouse"]]) {
  const b = bakePlanetSync({ style, seed: "shade" }, 16);
  assert.equal(b.meta.shadows, kind);
  const stats = shadowStats(b);
  assert.ok(stats.height > 0 && stats.height < 65535 && stats.weighted > 0 && stats.deck === 0, style);
}
// Open water casts no ridge shadow onto itself.
const sea = bakePlanetSync({ style: "ocean", seed: "flat", mountains: 60 }, 16);
const seaSampler = createPlanetSurfaceSampler({ style: "ocean", seed: "flat", mountains: 60 });
for (let face = 0; face < 6; face++) for (let k = 0; k < 16 * 16; k += 7) {
  const i = k % 16, j = Math.floor(k / 16);
  const [x, y, z] = cubeDirection(face, (i + .5) / 8 - 1, (j + .5) / 8 - 1);
  if (seaSampler.sample(x, y, z, { x, y, z }, .125, .125).wet) assert.equal(sea.layers.shadow[face][k * 4 + 2], 0);
}

// Barren worlds carry crater normals.
const moon = bakePlanetSync({ style: "barren", seed: "moon", craterDensity: 70 }, 16);
assert.ok(moon.meta.craters && moon.layers.relief.some(f => f.some((v, i) => i % 4 >= 2 && Math.abs(v - 128) > 2)));

// Several suns at once give exactly what one sun at a time gives (the CPU
// renderer goes through the single-sun path), and the overhead shortcut only
// drops slopes that vanish anyway.
for (const r of [recipe, { style: "volcanic", seed: "io", texture: "calderas" }, { style: "barren", seed: "moon", craterDensity: 70 }, { style: "desert", seed: "dune", mountains: 80 }]) {
  const sp = createPlanetSurfaceSampler(r);
  for (let k = 0; k < 60; k++) {
    const [x, y, z] = cubeDirection(k % 6, Math.sin(k * 3.1) * .9, Math.cos(k * 1.7) * .9);
    const { e } = tangentFrame(x, y, z);
    const lights = [{ x: .7 * x + .714 * e[0], y: .7 * y + .714 * e[1], z: .7 * z + .714 * e[2] }, { x: .2, y: -.5, z: .84 }];
    const many = sp.sampleProbes(x, y, z, lights, .01, .01);
    lights.forEach((L, i) => assert.deepEqual(many[i], sp.sample(x, y, z, L, .01, .01)));
    const fast = sp.sampleProbes(x, y, z, [{ x, y, z, overhead: true }], .01, .01)[0];
    const slow = sp.sample(x, y, z, { x, y, z }, .01, .01);
    fast.color.forEach((v, i) => assert.ok(Math.abs(v - slow.color[i]) < 1e-6, `overhead shortcut ${r.style}`));
  }
}

// Without Worker (node), bakePlanet runs on the main thread: same bytes as the
// sync bake, any power-of-two face, cancellable, and progressive in two stages.
const queued = await bakePlanet(recipe, { faceSize: 16 });
assert.equal(queued.faceSize, 16);
for (const name of BAKE_LAYERS) for (let f = 0; f < 6; f++) assert.deepEqual(queued.layers[name][f], bake.layers[name][f]);
const controller = new AbortController();
const cancelled = bakePlanet(recipe, { faceSize: 64, signal: controller.signal });
controller.abort();
await assert.rejects(cancelled, error => error.name === "AbortError");
const stages = [];
const full = await bakePlanetProgressive(recipe, { faceSize: 32, previewSize: 16, onPreview: b => stages.push(b.faceSize), onProgress: v => stages.push(v) });
assert.equal(full.faceSize, 32);
assert.equal(stages.find(v => v === 16), 16);
const fractions = stages.filter(v => v !== 16);
assert.ok(fractions.every((v, i) => i === 0 || v >= fractions[i - 1]) && fractions.at(-1) === 1);

// Fields the bake ignores really do not change it, so the cache key may drop them.
{
  const base = { style: "gas", seed: "keys", rings: true };
  const other = { ...base, phaseAngle: 80, nightBrightness: 30, atmosphereGlow: 70, atmosphereColor: "#ff0000", axialTilt: 60, resolution: 4096, rings: false, ringStyle: "dusty", ringDensity: 20, ringColor: "#00ff00" };
  assert.deepEqual(Object.keys(other).filter(k => !(k in base) || other[k] !== base[k]).sort(), [...BAKE_IGNORED_FIELDS].sort());
  assert.equal(bakeKey(base, 16), bakeKey(other, 16));
  assert.notEqual(bakeKey(base, 16), bakeKey({ ...base, seed: "other" }, 16));
  for (const r of [base, { style: "terrestrial", seed: "keys", clouds: 50, cities: true }]) {
    const a = bakePlanetSync(r, 16), b = bakePlanetSync({ ...r, ...other, style: r.style, seed: r.seed }, 16);
    for (const name of BAKE_LAYERS) for (let f = 0; f < 6; f++) assert.deepEqual(a.layers[name][f], b.layers[name][f], `${r.style} ${name}`);
  }
}

// Which renders the GPU takes: whole globes up to 4K, not stars or asteroids,
// not orbital crops too close for a 2048 bake.
assert.equal(planetGpuFaceSize({ style: "terrestrial", seed: "a" }, 1024), 1024);
assert.equal(planetGpuFaceSize({ style: "terrestrial", seed: "a" }, 4096), 2048);
assert.equal(planetGpuFaceSize({ style: "gas", seed: "a", rings: true }, 1024), 512);
assert.equal(planetGpuFaceSize({ style: "star", seed: "a" }, 1024), null);
assert.equal(planetGpuFaceSize({ style: "asteroid", seed: "a" }, 1024), null);
assert.equal(planetGpuFaceSize({ style: "terrestrial", seed: "a" }, 2048, { view: "scene", viewport: { width: 2048, height: 1024, radius: 10000, cx: 1024, cy: 10400 } }), null);

// Without the setting (or with it but no WebGL, as under node) art is drawn on the CPU, unchanged.
for (const setting of [undefined, "gpu"]) {
  globalThis.game = setting ? { settings: { get: () => setting } } : undefined;
  const art = await renderPlanetArt({ style: "ice", seed: "fallback" }, 64, {});
  const direct = await renderPlanetPixelsAsync({ style: "ice", seed: "fallback" }, 64, {});
  assert.equal(art.renderer, "cpu");
  assert.deepEqual(art.rendered.pixels, direct.pixels);
}
delete globalThis.game;

console.log("planet-bake: ok");
