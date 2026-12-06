// Run: node tests/planet-paint.mjs
// Painting itself (brushes, picking, live partial bakes) is checked by hand in
// tools/planet-studio/; this covers the data, the generator hooks and the bake.
import assert from "node:assert/strict";
import {
  PAINT_WIDTH, PAINT_HEIGHT, PAINT_LAYERS, encodePaintLayer, decodePaintLayer, normalizePaint,
  paintFromLayers, paintLayers, paintDab, createPaintSampler,
} from "../scripts/planet-paint.js";
import { normalizePlanetRecipe, renderPlanetPixels, createPlanetTerrain } from "../scripts/planet-generator.js";
import { bakePlanet, bakePlanetSync, tilesTouching, BAKE_LAYERS } from "../scripts/planet-bake.js";

const size = PAINT_WIDTH * PAINT_HEIGHT;

// Encoding: quantized to 1/127 and back, empty layers tiny.
const values = new Float32Array(size);
for (let i = 0; i < 5000; i++) values[1000 + i] = Math.sin(i / 40) * .9;
const decoded = decodePaintLayer(encodePaintLayer(values), size);
assert.ok(values.every((v, i) => Math.abs(v - decoded[i]) <= .5 / 127 + 1e-6));
assert.ok(encodePaintLayer(new Float32Array(size)).length < 2000);
assert.equal(decodePaintLayer("!!not base64!!", 8).length, 8);

// Dabs are round in true angle, stay in [-1, 1], and work over a pole.
const layer = new Float32Array(size);
const [first, last] = paintDab(layer, [0, 0, 1], .3, 1, .5);
assert.ok(first > 0 && last < PAINT_HEIGHT - 1);
const sampler = createPaintSampler(paintFromLayers({ height: layer }));
assert.ok(sampler.height(0, 0, 1) > .99);
assert.ok(Math.abs(sampler.height(Math.sin(.15), 0, Math.cos(.15)) - sampler.height(0, Math.sin(.15), Math.cos(.15))) < .05, "round");
assert.equal(sampler.height(0, 0, -1), 0);
for (let k = 0; k < 6; k++) paintDab(layer, [0, 0, 1], .3, 1, .5);
assert.ok(layer.every(v => v <= 1 && v >= -1));
const polar = new Float32Array(size);
const [polarFirst, polarLast] = paintDab(polar, [0, 1, 0], .2, 1, .3);
assert.equal(polarFirst, 0);
assert.ok(Math.abs(polarLast - .2 / Math.PI * PAINT_HEIGHT) <= 1.5, `last row ${polarLast}`);
assert.ok(polar.subarray(0, PAINT_WIDTH).every(v => v > .99), "the whole top row is covered");

// Normalization: only painted layers kept, cached, invalid dropped.
assert.equal(normalizePaint(null), null);
assert.equal(normalizePaint({ v: 1, w: 256, h: 256, layers: { height: encodePaintLayer(layer) } }), null);
assert.equal(paintFromLayers(paintLayers(null)), null);
const paint = paintFromLayers({ ...paintLayers(null), height: layer });
assert.deepEqual(Object.keys(paint.layers), ["height"]);
assert.deepEqual(normalizePaint(paint), paint);
assert.ok(Object.keys(PAINT_LAYERS).every(key => paintLayers(paint)[key].length === size));

// The recipe carries paint only when something is painted, so unpainted
// recipes (and every file name hashed from them) are unchanged; stars drop it.
const base = { style: "terrestrial", seed: "paint-test", water: 70, clouds: 40, iceCoverage: 0 };
assert.ok(!("paint" in normalizePlanetRecipe(base)));
assert.ok(!("paint" in normalizePlanetRecipe({ ...base, paint: { v: 1, w: 512, h: 256, layers: {} } })));
assert.ok(!("paint" in normalizePlanetRecipe({ style: "star", paint })));
assert.deepEqual(normalizePlanetRecipe({ ...base, paint }).paint, paint);

// Height: raised ground at the dab, sea level and the unpainted world unchanged.
const plainTerrain = createPlanetTerrain(base), paintedTerrain = createPlanetTerrain({ ...base, paint });
assert.equal(paintedTerrain.seaLevel, plainTerrain.seaLevel);
assert.ok(paintedTerrain.elevation(0, 0, 1) > plainTerrain.elevation(0, 0, 1) + .1);
assert.equal(paintedTerrain.unpaintedElevation(0, 0, 1), plainTerrain.elevation(0, 0, 1));
assert.equal(paintedTerrain.elevation(0, 0, -1), plainTerrain.elevation(0, 0, -1));

// Every layer changes the render where painted. The scene view's polar
// orientation (axial tilt 0) faces body +y; paint there.
const centre = [0, 1, 0];
const view = { view: "ring", lightDirection: 0 };
const plain = renderPlanetPixels(base, 96, view);
const night = renderPlanetPixels({ ...base, phaseAngle: 180 }, 96, view);
for (const key of Object.keys(PAINT_LAYERS)) {
  const layers = paintLayers(null);
  paintDab(layers[key], centre, .6, key === "clouds" ? -1 : 1, .4);
  const recipe = { ...base, paint: paintFromLayers(layers) };
  const img = key === "cities" ? renderPlanetPixels({ ...recipe, phaseAngle: 180 }, 96, view) : renderPlanetPixels(recipe, 96, view);
  const ref = key === "cities" ? night : plain;
  let changed = 0;
  for (let i = 0; i < img.pixels.length; i += 4) if (Math.abs(img.pixels[i] - ref.pixels[i]) + Math.abs(img.pixels[i + 1] - ref.pixels[i + 1]) + Math.abs(img.pixels[i + 2] - ref.pixels[i + 2]) > 6) changed++;
  assert.ok(changed > 50, `${key} changed ${changed} pixels`);
}

// A partial re-bake of the tiles a stroke touches equals a full bake of the
// painted recipe (ice has no world-wide effect here: no cities, no hurricanes).
const quiet = { ...base, hurricanes: 0, cities: 0 };
const iceLayers = paintLayers(null);
paintDab(iceLayers.ice, [0, 0, 1], .25, 1, .5);
const iced = { ...quiet, paint: paintFromLayers(iceLayers) };
const N = 32;
const before = bakePlanetSync(quiet, N);
const tiles = tilesTouching(N, [{ center: [0, 0, 1], radius: .25 }]);
assert.ok(tiles.length > 0 && tiles.length < 6 * (N / Math.min(32, N)) ** 2);
assert.ok(tiles.every(t => t.face !== 5), "the far face is untouched");
const updated = await bakePlanet(iced, { faceSize: N, base: before, tiles });
assert.equal(updated, before, "rewritten in place");
const full = bakePlanetSync(iced, N);
for (const name of BAKE_LAYERS) for (let f = 0; f < 6; f++) assert.deepEqual(updated.layers[name][f], full.layers[name][f], `${name} face ${f}`);
assert.equal(updated.key, full.key);

console.log("planet-paint: ok");
