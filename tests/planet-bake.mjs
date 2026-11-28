// Run: node tests/planet-bake.mjs
// The GPU look itself is checked in tests/planet-gl-browser.html (served from
// the module root), which renders CPU and GPU side by side.
import assert from "node:assert/strict";
import { createPlanetSurfaceSampler } from "../scripts/planet-generator.js";
import { bakePlanetSync, bakeFaceStrip, cubeDirection, tangentFrame, PROBE_COS, PROBE_SIN, BAKE_LAYERS } from "../scripts/planet-bake.js";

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

// Barren worlds carry crater normals.
const moon = bakePlanetSync({ style: "barren", seed: "moon", craterDensity: 70 }, 16);
assert.ok(moon.meta.craters && moon.layers.relief.some(f => f.some((v, i) => i % 4 >= 2 && Math.abs(v - 128) > 2)));

console.log("planet-bake: ok");
