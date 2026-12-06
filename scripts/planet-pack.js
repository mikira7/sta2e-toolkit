/**
 * sta2e-toolkit | planet-pack.js
 * The file the Planet Studio (tools/planet-studio/) exports and the in-game
 * planet dialog imports: a list of named bodies, each with its recipe. A
 * recipe reproduces the artwork exactly (same seed, same controls), so a pack
 * stays a few kilobytes however many bodies it holds.
 *
 *   { format: "sta2e-planet-pack", version: 1, exported: <ISO date>,
 *     name: "<pack name>", bodies: [{ id, name, type, recipe }] }
 *
 * A leaf with no imports: recipes are stored as given and normalized by
 * whoever applies them, so a newer recipe version still loads.
 */
export const PLANET_PACK_FORMAT = "sta2e-planet-pack";
export const PLANET_PACK_VERSION = 1;

export function makePlanetPack(bodies, { name = "Planet pack" } = {}) {
  return {
    format: PLANET_PACK_FORMAT, version: PLANET_PACK_VERSION, exported: new Date().toISOString(), name: String(name),
    bodies: bodies.map((body, i) => ({
      id: String(body.id ?? `body${i + 1}`), name: String(body.name ?? `Body ${i + 1}`),
      type: String(body.type ?? ""), recipe: body.recipe ?? {},
    })),
  };
}

const looksLikeRecipe = value => value && typeof value === "object" && !Array.isArray(value) && typeof value.style === "string";

/**
 * Reads a pack, a bare recipe, or an array of recipes / bodies, from text or
 * an already parsed value. Returns { name, bodies: [{ id, name, type, recipe }] };
 * throws when nothing in it is a recipe.
 */
export function parsePlanetPack(input) {
  let data = input;
  if (typeof input === "string") {
    try { data = JSON.parse(input); } catch { throw new Error("That file is not valid JSON."); }
  }
  let name = "Imported planets", list;
  if (data?.format === PLANET_PACK_FORMAT) {
    if (Number(data.version) > PLANET_PACK_VERSION) throw new Error(`This pack was made by a newer version (format ${data.version}).`);
    name = String(data.name ?? name);
    list = Array.isArray(data.bodies) ? data.bodies : [];
  } else if (Array.isArray(data)) list = data;
  else list = [data];
  const bodies = list.map((entry, i) => {
    const recipe = looksLikeRecipe(entry?.recipe) ? entry.recipe : looksLikeRecipe(entry) ? entry : null;
    if (!recipe) return null;
    return { id: String(entry.id ?? `body${i + 1}`), name: String(entry.name ?? recipe.seed ?? `Body ${i + 1}`), type: String(entry.type ?? ""), recipe };
  }).filter(Boolean);
  if (!bodies.length) throw new Error("No planet recipes were found in that file.");
  return { name, bodies };
}
