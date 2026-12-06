// Run: node tests/planet-pack.mjs
// The recipe form round trip (setRecipe then read) needs a DOM and is checked
// in tests/planet-recipe-form-browser.html, served from the module root.
import assert from "node:assert/strict";
import { makePlanetPack, parsePlanetPack, PLANET_PACK_FORMAT, PLANET_PACK_VERSION } from "../scripts/planet-pack.js";
import { normalizePlanetRecipe } from "../scripts/planet-generator.js";

const bodies = [
  { id: "a", name: "Kronos", type: "Class-D", recipe: normalizePlanetRecipe({ style: "barren", seed: "kronos" }) },
  { name: "Vulcan", recipe: { style: "desert", seed: "vulcan" } },
];
const pack = makePlanetPack(bodies, { name: "Test pack" });
assert.equal(pack.format, PLANET_PACK_FORMAT);
assert.equal(pack.version, PLANET_PACK_VERSION);
assert.equal(pack.name, "Test pack");
assert.ok(!Number.isNaN(Date.parse(pack.exported)));
assert.deepEqual(pack.bodies.map(b => [b.id, b.name, b.type]), [["a", "Kronos", "Class-D"], ["body2", "Vulcan", ""]]);

// A pack survives JSON, and its recipes are stored as given.
const back = parsePlanetPack(JSON.stringify(pack));
assert.equal(back.name, "Test pack");
assert.deepEqual(back.bodies, pack.bodies);
// Normalizing an imported recipe reproduces the original exactly.
assert.deepEqual(normalizePlanetRecipe(back.bodies[0].recipe), bodies[0].recipe);

// Also accepted: a bare recipe, an array of recipes, an array of bodies, a parsed object.
assert.equal(parsePlanetPack(JSON.stringify({ style: "gas", seed: "g" })).bodies[0].name, "g");
assert.equal(parsePlanetPack([{ style: "ice", seed: "i" }, { name: "B", recipe: { style: "ocean" } }]).bodies.length, 2);
assert.equal(parsePlanetPack(pack).bodies.length, 2);
// Entries that are not recipes are skipped; nothing usable is an error.
assert.equal(parsePlanetPack([{ style: "ice" }, { hello: 1 }, 3]).bodies.length, 1);
assert.throws(() => parsePlanetPack("{not json"), /not valid JSON/);
assert.throws(() => parsePlanetPack({ hello: 1 }), /No planet recipes/);
assert.throws(() => parsePlanetPack({ format: PLANET_PACK_FORMAT, version: 1, bodies: [] }), /No planet recipes/);
assert.throws(() => parsePlanetPack({ format: PLANET_PACK_FORMAT, version: PLANET_PACK_VERSION + 1, bodies: [{ recipe: { style: "gas" } }] }), /newer version/);

console.log("planet-pack: ok");
