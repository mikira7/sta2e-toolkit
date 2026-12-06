// Run: node tests/planet-plant-life.mjs
// The controls themselves are checked in tests/planet-recipe-form-browser.html.
import assert from "node:assert/strict";
import { hostStarClassFor, hostStarFromSpectral, normalizeHostStar, plantColor, PLANT_COLORS, HOST_STAR_CLASSES } from "../scripts/planet-plant-life.js";
import { normalizePlanetRecipe, renderPlanetPixels } from "../scripts/planet-generator.js";

// Spectral types as the star system sheet stores them.
assert.equal(hostStarFromSpectral("G"), "G");
assert.equal(hostStarFromSpectral("k"), "K");
assert.equal(hostStarFromSpectral("White Dwarf"), "D");
assert.equal(hostStarFromSpectral("T-Tauri"), "K");
assert.equal(hostStarFromSpectral("L"), "L");
assert.equal(hostStarFromSpectral("Y"), "L");
assert.equal(hostStarFromSpectral(""), "");
assert.equal(normalizeHostStar("z"), "");
assert.ok(Object.keys(PLANT_COLORS).every(key => key in HOST_STAR_CLASSES));

// G keeps the palette's green; others move most of the way to their colour.
assert.equal(plantColor("G", "#344b2d"), "#344b2d");
assert.notEqual(plantColor("M", "#344b2d"), "#344b2d");
assert.equal(plantColor("M", "not a colour"), "not a colour");

// The recipe: opt-in, living worlds only, custom colours win, and palette
// recipes keep exactly their old JSON (so no saved art is marked out of date).
const base = { style: "terrestrial", seed: "plants" };
const palette = normalizePlanetRecipe(base);
assert.ok(!("plantLife" in palette) && !("hostStar" in palette));
assert.deepEqual(normalizePlanetRecipe({ ...base, plantLife: "palette", hostStar: "M" }), palette);
const red = normalizePlanetRecipe({ ...base, plantLife: "star", hostStar: "M" });
assert.equal(red.plantLife, "star");
assert.equal(red.hostStar, "M");
assert.equal(red.colors.surfaceLow, plantColor("M", palette.colors.surfaceLow));
assert.deepEqual({ ...red.colors, surfaceLow: 0 }, { ...palette.colors, surfaceLow: 0 }, "only the vegetation colour moves");
assert.equal(normalizePlanetRecipe({ ...base, plantLife: "star" }).hostStar, "G");
assert.ok(!("plantLife" in normalizePlanetRecipe({ style: "desert", seed: "x", plantLife: "star", hostStar: "M" })));
assert.equal(normalizePlanetRecipe({ ...base, plantLife: "star", hostStar: "M", customColors: true, colors: { surfaceLow: "#00ff00" } }).colors.surfaceLow, "#00ff00");
// Normalizing twice changes nothing (packs and the form normalize repeatedly).
assert.deepEqual(normalizePlanetRecipe(red), red);

// It shows: an M-star world renders differently from the palette one.
const a = renderPlanetPixels(base, 64, {}), b = renderPlanetPixels({ ...base, plantLife: "star", hostStar: "M" }, 64, {});
let changed = 0;
for (let i = 0; i < a.pixels.length; i += 4) if (Math.abs(a.pixels[i] - b.pixels[i]) + Math.abs(a.pixels[i + 1] - b.pixels[i + 1]) + Math.abs(a.pixels[i + 2] - b.pixels[i + 2]) > 6) changed++;
assert.ok(changed > 30, `changed ${changed}`);

// The host star in a system: the star a world's orbit node names; under a
// barycentre the brightest star there; with no node, the primary.
const data = {
  stars: [{ id: "a", spectralType: "M" }, { id: "b", spectralType: "K" }, { id: "c", spectralType: "F" }],
  orbitalNodes: [
    { id: "star-a", type: "star", starId: "a" },
    { id: "bary-1", type: "barycenter" },
    { id: "star-b", type: "star", starId: "b", parentId: "bary-1" },
    { id: "star-c", type: "star", starId: "c", parentId: "bary-1" },
  ],
};
assert.equal(hostStarClassFor(data, { orbitParentNodeId: "star-b" }), "K");
assert.equal(hostStarClassFor(data, { orbitParentNodeId: "bary-1" }), "F");
assert.equal(hostStarClassFor(data, {}), "M");
assert.equal(hostStarClassFor(data, { orbitParentNodeId: "missing" }), "F", "an unknown node falls back to the brightest star");
assert.equal(hostStarClassFor({ stars: [], orbitalNodes: [] }, {}), "");

console.log("planet-plant-life: ok");
