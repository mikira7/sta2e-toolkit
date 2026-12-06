/** Seeded, local planet textures. No image packs or external service required. */
import { createGasGiantMaterial, createRingMaterial, ringPlanetShadow, ringSurfaceTransmission, isIceGiantTexture, RING_BODY_SCALE, RING_STYLES } from "./gas-giant-material.js";
import { proceduralBodyDefaults, STELLAR_TEXTURES, STELLAR_COLORS } from "./procedural-body-types.js";
import { celestialPixelRows } from "./celestial-materials.js";
import { createGreenhouseClouds, createPlanetIce, createPlanetWeather, PLANET_CLOUD_STYLES } from "./planet-weather.js";
import { createPlanetGeology } from "./planet-geology.js";
import { createSolidSurfaceMaterial } from "./planet-surface-material.js";
import { createBarrenCraters } from "./planet-craters.js";
import { createPlanetCities, PLANET_CITY_STYLES } from "./planet-cities.js";
import { planetLightDirection, planetIllumination } from "./planet-lighting.js";
import { createPlanetCrust, PLANET_CRUST_TYPES } from "./planet-crust.js";
import { createPlanetOcean } from "./planet-oceans.js";
import { buildRiverBasins, lakeCoverage } from "./planet-river-basins.js";
import { createPlanetRenderProgress } from "./planet-render-progress.js";
import { normalizePaint, createPaintSampler, PAINT_HEIGHT_SCALE } from "./planet-paint.js";
import { normalizeHostStar, plantColor } from "./planet-plant-life.js";
export { PLANET_CLASS_DEFAULTS, proceduralBodyDefaults } from "./procedural-body-types.js";
export const PLANET_STYLES = {
  terrestrial: "Terrestrial", ocean: "Ocean", desert: "Desert",
  ice: "Ice", barren: "Barren", volcanic: "Volcanic", gas: "Gas giant",
  primordial: "Primordial", greenhouse: "Dense atmosphere", asteroid: "Asteroid / moonlet", star: "Star / brown dwarf",
};
const VERSION = 43;
export const PLANET_RESOLUTIONS = [1024, 2048, 4096];
export const PLANET_TEXTURES = {
  terrestrial: { continental: "Continents", archipelago: "Archipelagos", supercontinent: "Supercontinents", seasonal: "Variable / seasonal ice" },
  ocean: { archipelago: "Island chains", continental: "Scattered continents" },
  desert: { dunes: "Sand dunes", badlands: "Rocky badlands", salt: "Salt flats" },
  gas: { banded: "Cloud bands", turbulent: "Turbulent storms", smooth: "Soft bands", "ice-hazy": "Ice giant — hazy", "ice-stormy": "Ice giant — stormy", hot: "Hot Jupiter / plasma clouds" },
  ice: { glacial: "Glaciers", fractured: "Fractured ice", cratered: "Cratered ice" },
  barren: { cratered: "Cratered", rocky: "Rocky highlands", frozen: "Rogue / frozen rock" },
  volcanic: { fissures: "Lava fissures", calderas: "Lava fields" },
  primordial: { magma: "Geoplastic / molten crust", crust: "Primordial / cooling crust", developing: "Developing / early oceans" },
  greenhouse: { venus: "Reducing / Venus-like clouds", toxic: "Demon / Venus-like toxic clouds" },
  asteroid: { silicate: "Silicate rock", carbonaceous: "Dark carbonaceous rock", metallic: "Metal-rich rock", icy: "Icy rubble" },
  star: STELLAR_TEXTURES,
};
export const PLANET_COLOR_LABELS = {
  surfaceLow: "Lowlands / dark bands", surfaceHigh: "Highlands / light bands",
  rock: "Exposed rock", mineral: "Mineral deposits",
  ocean: "Water", cloud: "Clouds", ice: "Ice / snow", city: "City lights",
};
const palette = (label, surfaceLow, surfaceHigh, ocean = "#247aa6", cloud = "#edf2f8", ice = "#dce9ef", city = "#ffc56b") =>
  ({ label, colors: { surfaceLow, surfaceHigh, rock: surfaceLow, mineral: surfaceHigh, ocean, cloud, ice, city } });
const mineralPalette = (label, soil, dust, rock, mineral) => {
  const entry = palette(label, soil, dust);
  return { ...entry, colors: { ...entry.colors, rock, mineral }, mineralVariation: 75 };
};
const gasPalette = (label, gasColors, hot = false) => ({
  ...palette(label, gasColors[0], gasColors.at(-1), "#247aa6", gasColors.at(-1)), gasColors, hot,
});
const livingPalettes = {
  natural: palette("Blue oceans / green land", "#344b2d", "#b6a079", "#195580"),
  emerald: palette("Green oceans / ochre land", "#807147", "#ccb990", "#219b73"),
  amethyst: palette("Purple oceans / green land", "#42552e", "#a69e72", "#8146b8"),
  alien: palette("Teal oceans / violet land", "#63416f", "#c19daf", "#218d9a", "#ebddf2"),
};
export const PLANET_PALETTES = {
  terrestrial: livingPalettes, ocean: livingPalettes,
  gas: {
    gold: gasPalette("Golden cream / copper / pearl", ["#483e39", "#925c3e", "#c19162", "#e0bf83", "#b9b6aa", "#f3e4cb"]),
    azure: gasPalette("Navy / teal / cyan / ice", ["#172c56", "#36508c", "#287e92", "#65b6be", "#9bbace", "#d5edf0"]),
    violet: gasPalette("Indigo / violet / rose / lavender", ["#302647", "#594478", "#925c98", "#c692a8", "#b3a7d9", "#ebe0f3"]),
    jade: gasPalette("Forest / jade / gold / mint", ["#233e3b", "#38685a", "#819468", "#c6b178", "#99c6aa", "#e1e8bd"]),
    rose: gasPalette("Burgundy / rose / apricot / cream", ["#432a3c", "#814251", "#b57479", "#dea78f", "#c9b6ad", "#f4dec7"]),
    peacock: gasPalette("Peacock: indigo / teal / jade / gold", ["#292c62", "#53549a", "#298b99", "#76b7a5", "#d5b770", "#eee1b5"]),
    opal: gasPalette("Opal: violet / blue / pink / pearl", ["#444663", "#7f79ac", "#7cbbc9", "#c9a0bd", "#e0c6a9", "#edf0dc"]),
    ember: gasPalette("Ember: crimson / orange / gold / white", ["#240d21", "#731d32", "#c63922", "#f97526", "#ffc455", "#fff3c1"], true),
    plasma: gasPalette("Plasma: indigo / violet / magenta / blue", ["#140e3c", "#42227f", "#963dae", "#db5db6", "#76c5f8", "#e6f8ff"], true),
    stellar: gasPalette("Stellar: wine / copper / amber / ivory", ["#30122b", "#823343", "#c66c3d", "#edb757", "#ffe2a4", "#fff9e5"], true),
    uranus: { ...gasPalette("Uranus-inspired pale cyan", ["#689899", "#80adae", "#94bcba", "#a5c9c5", "#b9d6cf", "#d5e5dd"]), ice: true },
    neptune: { ...gasPalette("Neptune-inspired blue-green", ["#477887", "#608f9f", "#78a7b3", "#8cb8bf", "#acd0d2", "#dce9e6"]), ice: true },
    coldTeal: { ...gasPalette("Cold teal / pearl", ["#517b80", "#709e9f", "#8bb6b2", "#a4c8c1", "#c0dbd1", "#e0eae0"]), ice: true },
  },
  desert: {
    ochre: palette("Ochre sands", "#895026", "#e0b77d"),
    red: palette("Rust red", "#823323", "#d27f4b"),
    ivory: palette("Ivory sands", "#a39b80", "#eee8c8", "#367c79"),
    charcoal: palette("Black sands", "#31313a", "#8d8996", "#57689c"),
    violet: palette("Mauve sands", "#6a426f", "#c0a1b0", "#359780"),
    mars: mineralPalette("Mars: rust / tan dust / basalt / pale minerals", "#854f36", "#cba27d", "#514f49", "#dfd0b4"),
    mesa: mineralPalette("Mesa: terracotta / sandstone / charcoal / cream", "#925439", "#dab17d", "#54504b", "#e9dbc1"),
    mineral: mineralPalette("Mineral desert: ochre / sand / slate / chalk", "#987d4c", "#c8b992", "#56676b", "#dedbd1"),
  },
  ice: {
    blue: palette("Blue ice", "#648caa", "#e1eff3"),
    white: palette("White ice", "#8c999f", "#f3f3ea"),
    pink: palette("Rose ice", "#986e98", "#edd0e1", "#703e9a", "#f5e5ed", "#f0d7e7"),
  },
  barren: {
    grey: palette("Grey rock", "#555451", "#b1aaa0"),
    copper: palette("Copper rock", "#773f2d", "#c58e66"),
    basalt: palette("Dark basalt", "#272a30", "#7c8791"),
    frozen: palette("Frozen rock / blue-grey frost", "#262a36", "#86939e"),
    lunar: mineralPalette("Lunar: grey regolith / basalt / pale ejecta", "#74716a", "#b2aa9a", "#41454a", "#d7d3c6"),
    iron: mineralPalette("Iron-rich: copper / ash / dark rock / cream", "#8f543d", "#afa493", "#44464a", "#d5c9b3"),
    mineral: mineralPalette("Mineral rock: umber / grey / slate / pale veins", "#776449", "#b6afa0", "#526668", "#dfd7c4"),
  },
  volcanic: {
    basalt: palette("Basalt / orange lava", "#242329", "#86533b", "#ed620e"),
    sulfur: palette("Sulfur / yellow lava", "#5a4d2d", "#d2b746", "#f4c825"),
    obsidian: palette("Obsidian / red lava", "#22202e", "#724954", "#e33c25"),
  },
  primordial: {
    molten: palette("Molten orange / dark crust", "#271d23", "#765244", "#fb8d22", "#c5a28b"),
    cooling: palette("Cooling basalt / steam", "#302e32", "#977e64", "#426f7b", "#d6c9b6"),
    young: palette("Young oceans / mineral continents", "#534b37", "#b19e6b", "#3e8190", "#e1d8c1"),
  },
  greenhouse: {
    venus: palette("Sulfur cream / ochre", "#997640", "#e5c995", "#bd7435", "#f6e5c0"),
    demon: palette("Demon crimson / ominous clouds", "#210910", "#a12b27", "#e46122", "#8e353c"),
    inferno: palette("Inferno black / blood red", "#12080d", "#741b21", "#d94c20", "#ac3929"),
    sulfur: palette("Copper / sulfur clouds", "#583041", "#c58845", "#eb8b31", "#d7ba7b"),
    toxic: palette("Toxic olive / amber", "#525136", "#b0af65", "#cbb536", "#dddbab"),
  },
  asteroid: {
    stone: palette("Silicate grey / ochre", "#3e3a36", "#a79c8b"),
    carbon: palette("Carbonaceous charcoal", "#1f2024", "#575653"),
    metal: palette("Iron / nickel", "#46434a", "#bcb1a0"),
    frost: palette("Icy rubble", "#626e79", "#d7dfe0"),
  },
  star: { spectral: palette("Spectral-type colors", "#bb6e21", "#ffe8a3") },
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t, 0, 1));

export function planetSeedHash(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function normalizePlanetRecipe(raw = {}, body = {}) {
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = {}; } }
  raw ??= {};
  const inferred = proceduralBodyDefaults(body);
  if (!raw.style || raw.style === inferred.style) raw = { ...inferred, ...raw };
  const cls = String(body.type ?? "").match(/Class-([A-Z])/i)?.[1]?.toUpperCase();
  const style = inferred.style;
  const number = (v, fallback) => v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? fallback : clamp(Number(v), 0, 100);
  const selectedStyle = Object.hasOwn(PLANET_STYLES, raw.style) ? raw.style : style;
  const seed = String(raw.seed ?? body.id ?? "planet").slice(0, 128) || "planet";
  const textureKeys = Object.keys(PLANET_TEXTURES[selectedStyle]);
  const texture = textureKeys.includes(raw.texture) ? raw.texture : selectedStyle === "star" ? "G" : textureKeys[0];
  const palettes = PLANET_PALETTES[selectedStyle];
  const paletteKey = raw.palette === "seeded" || Object.hasOwn(palettes, raw.palette) ? raw.palette
    : ["terrestrial", "ocean"].includes(selectedStyle) ? "natural"
      : selectedStyle === "star" ? "spectral"
        : selectedStyle === "primordial" ? { magma: "molten", crust: "cooling", developing: "young" }[texture]
          : selectedStyle === "greenhouse" ? texture === "toxic" ? "demon" : "venus"
            : selectedStyle === "asteroid" ? { silicate: "stone", carbonaceous: "carbon", metallic: "metal", icy: "frost" }[texture] : "seeded";
  const paletteKeys = Object.keys(palettes).filter(key => selectedStyle !== "gas"
    || (raw.texture === "hot" ? palettes[key].hot : isIceGiantTexture(raw.texture) ? palettes[key].ice : !palettes[key].hot && !palettes[key].ice));
  const chosenPalette = palettes[paletteKey === "seeded" ? paletteKeys[planetSeedHash(`palette:${seed}`) % paletteKeys.length] : paletteKey];
  let colors = chosenPalette.colors;
  if (selectedStyle === "star") {
    const stellarColors = STELLAR_COLORS[texture];
    colors = { ...colors, surfaceLow: stellarColors[0], surfaceHigh: stellarColors[1], cloud: stellarColors[1] };
  }
  const customColors = raw.customColors === true;
  const gas = selectedStyle === "gas";
  const validHex = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  let gasColors = chosenPalette.gasColors ?? [];
  if (gas && customColors) {
    const customRamp = Array.isArray(raw.gasColors) ? raw.gasColors.slice(0, 8).filter(validHex).map(value => value.toLowerCase()) : [];
    if (customRamp.length >= 3) gasColors = customRamp;
    else if (validHex(raw.colors?.surfaceLow) && validHex(raw.colors?.surfaceHigh)) {
      // Preserve the intent of older two-color custom recipes on upgrade.
      const low = [1, 3, 5].map(i => parseInt(raw.colors.surfaceLow.slice(i, i + 2), 16));
      const high = [1, 3, 5].map(i => parseInt(raw.colors.surfaceHigh.slice(i, i + 2), 16));
      gasColors = [0, .5, 1].map(t => `#${mix(low, high, t).map(v => Math.round(v).toString(16).padStart(2, "0")).join("")}`);
    }
  }
  const noSurface = ["gas", "star", "asteroid", "greenhouse"].includes(selectedStyle);
  const hotSurface = ["volcanic", "primordial"].includes(selectedStyle);
  // Plant life under the host star (planet-plant-life.js): opt-in, living worlds only.
  const plantLife = raw.plantLife === "star" && ["terrestrial", "ocean"].includes(selectedStyle) ? "star" : "palette";
  const hostStar = plantLife === "star" ? normalizeHostStar(raw.hostStar) || "G" : "";
  const defaultWater = selectedStyle === "ocean" ? 92 : selectedStyle === "terrestrial" ? 62 : selectedStyle === "primordial" ? (raw.texture === "developing" ? 45 : raw.texture === "crust" ? 5 : 0) : cls === "K" ? 3 : 0;
  return {
    version: VERSION,
    seed,
    style: selectedStyle,
    texture,
    palette: paletteKey,
    customColors,
    mineralVariation: ["desert", "barren"].includes(selectedStyle) ? number(raw.mineralVariation, chosenPalette.mineralVariation ?? 0) : 0,
    gasColors,
    hotGlow: number(raw.hotGlow, 65),
    gasCloudRelief: gas ? number(raw.gasCloudRelief, 70) : 0,
    envelopeRelief: selectedStyle === "greenhouse" ? number(raw.envelopeRelief, 75) : 0,
    envelopeStorms: selectedStyle === "greenhouse" ? number(raw.envelopeStorms, texture === "toxic" ? 70 : 35) : 0,
    stellarLuminosity: String(raw.stellarLuminosity ?? body.luminosityType ?? "V").slice(0, 8),
    stellarDetail: selectedStyle === "star" ? number(raw.stellarDetail, 75) : 0,
    stellarFlares: number(raw.stellarFlares, texture === "T-Tauri" ? 70 : ["L", "T", "Y", "White Dwarf"].includes(texture) ? 0 : 35),
    stellarGlow: number(raw.stellarGlow, texture === "T-Tauri" ? 65 : ["L", "T", "Y"].includes(texture) ? 8 : 35),
    lensFlare: number(raw.lensFlare, 12),
    colors: Object.fromEntries(Object.keys(PLANET_COLOR_LABELS).map(key => [key,
      customColors && /^#[0-9a-f]{6}$/i.test(raw.colors?.[key]) ? raw.colors[key].toLowerCase()
        : key === "surfaceLow" && plantLife === "star" ? plantColor(hostStar, colors[key]) : colors[key]])),
    // Older dry-world recipes stored an unused 62% water value. Do not turn
    // those planets into oceans when migrating to the renderer that uses it.
    water: noSurface ? 0 : number(Number(raw.version) < 3 && !["terrestrial", "ocean"].includes(selectedStyle) ? undefined : raw.water, defaultWater),
    mountains: noSurface ? 0 : number(raw.mountains, selectedStyle === "ice" ? 70 : 55),
    biomeDetail: ["terrestrial", "ocean"].includes(selectedStyle) ? number(raw.biomeDetail, 65) : 0,
    desertDetail: selectedStyle === "desert" ? number(raw.desertDetail, 70) : 0,
    volcanicDetail: hotSurface ? number(raw.volcanicDetail, 75) : 0,
    lavaGlow: hotSurface ? number(raw.lavaGlow, 75) : 0,
    lavaBasins: hotSurface ? number(raw.lavaBasins, 45) : 0,
    superVolcanoes: hotSurface ? number(raw.superVolcanoes, 35) : 0,
    toxicClouds: hotSurface ? number(raw.toxicClouds, 65) : 0,
    oceanShading: noSurface ? 0 : number(raw.oceanShading, 80),
    mountainShadows: ["terrestrial", "ocean", "desert", "volcanic", "primordial"].includes(selectedStyle) ? number(raw.mountainShadows, 70) : 0,
    crustPlates: noSurface ? "none" : Object.hasOwn(PLANET_CRUST_TYPES, raw.crustPlates) ? raw.crustPlates : ["terrestrial", "ocean"].includes(selectedStyle) ? "auto" : "none",
    craterDensity: ["desert", "barren", "ice"].includes(selectedStyle) ? number(raw.craterDensity, ["cratered", "frozen"].includes(texture) ? 50 : 0) : 0,
    fissureDensity: ["desert", "barren", "ice"].includes(selectedStyle) ? number(raw.fissureDensity, selectedStyle === "ice" ? texture === "fractured" ? 70 : 25 : 0) : 0,
    canyons: noSurface ? 0 : number(raw.canyons, hotSurface ? 40 : 0),
    impactBasins: noSurface ? 0 : number(raw.impactBasins, 0),
    shieldVolcanoes: noSurface ? 0 : number(raw.shieldVolcanoes, hotSurface ? 55 : 0),
    lavaBeds: ["desert", "barren", "volcanic", "primordial"].includes(selectedStyle) ? number(raw.lavaBeds, hotSurface ? 40 : 0) : 0,
    giantImpactBasin: ["desert", "barren"].includes(selectedStyle) ? number(raw.giantImpactBasin, 0) : 0,
    rivers: noSurface ? 0 : number(raw.rivers, ["terrestrial", "ocean"].includes(selectedStyle) ? 45 : cls === "K" ? 12 : 0),
    riverBasins: ["terrestrial", "ocean"].includes(selectedStyle) ? number(raw.riverBasins, 55) : 0,
    cities: noSurface ? 0 : number(raw.cities, 0),
    cityStyle: Object.hasOwn(PLANET_CITY_STYLES, raw.cityStyle) ? raw.cityStyle : "auto",
    citySize: number(raw.citySize, 55),
    phaseAngle: raw.phaseAngle === undefined || raw.phaseAngle === null || raw.phaseAngle === "" || !Number.isFinite(Number(raw.phaseAngle)) ? 65 : clamp(Number(raw.phaseAngle), 0, 180),
    atmosphereGlow: ["star", "asteroid"].includes(selectedStyle) ? 0 : number(raw.atmosphereGlow,
      { terrestrial: 55, ocean: 55, desert: 25, ice: 20, barren: 0, volcanic: 30, primordial: 35, greenhouse: 40, gas: 40 }[selectedStyle] ?? 0),
    atmosphereColor: validHex(raw.atmosphereColor) ? raw.atmosphereColor.toLowerCase()
      : { terrestrial: "#5bafff", ocean: "#5bafff", desert: "#d7a46b", ice: "#9bbce1", barren: "#b5a99e" }[selectedStyle]
        ?? (hotSurface ? colors.ocean : colors.cloud),
    nightBrightness: Math.min(20, number(raw.nightBrightness, 2)),
    iceCoverage: noSurface ? 0 : selectedStyle === "ice" ? 100 : number(raw.iceCoverage, texture === "seasonal" ? 48 : texture === "frozen" ? 35 : ["terrestrial", "ocean"].includes(selectedStyle) ? 8 : 0),
    cloudStyle: Object.hasOwn(PLANET_CLOUD_STYLES, raw.cloudStyle) ? raw.cloudStyle : "mixed",
    cloudThickness: noSurface ? 0 : number(raw.cloudThickness, 60),
    cloudRelief: noSurface ? 0 : number(raw.cloudRelief, 70),
    storminess: noSurface ? 0 : number(raw.storminess, ["terrestrial", "ocean"].includes(selectedStyle) ? 35 : 20),
    hurricanes: noSurface ? 0 : Math.min(8, Math.floor(number(raw.hurricanes, ["terrestrial", "ocean"].includes(selectedStyle) ? 1 : 0))),
    clouds: selectedStyle === "greenhouse" ? 100 : ["star", "asteroid"].includes(selectedStyle) ? 0 : number(raw.clouds, ["terrestrial", "ocean"].includes(selectedStyle) ? 42 : hotSurface ? 25 : 0),
    rings: ["star", "asteroid"].includes(selectedStyle) ? false : typeof raw.rings === "boolean" ? raw.rings : String(body.rings).toLowerCase() === "yes",
    ringStyle: Object.hasOwn(RING_STYLES, raw.ringStyle) ? raw.ringStyle : "icy",
    ringDensity: number(raw.ringDensity, 85),
    ringColor: /^#[0-9a-f]{6}$/i.test(raw.ringColor) ? raw.ringColor.toLowerCase()
      : raw.ringStyle === "dusty" ? "#84745e" : raw.ringStyle === "narrow" ? "#a8aaa5" : "#cbbfa6",
    axialTilt: raw.axialTilt === undefined || !Number.isFinite(Number(raw.axialTilt)) ? 23.5 : clamp(Number(raw.axialTilt), 0, 180),
    resolution: PLANET_RESOLUTIONS.includes(Number(raw.resolution)) ? Number(raw.resolution) : 2048,
    // Hand-painted layers (planet-paint.js). Present only when something is
    // painted, so an unpainted recipe's JSON and file names never change.
    ...(paintFor(raw, selectedStyle) ? { paint: paintFor(raw, selectedStyle) } : {}),
    // Present only when chosen, like paint, so palette recipes keep their JSON.
    ...(plantLife === "star" ? { plantLife, hostStar } : {}),
  };
}

const paintFor = (raw, style) => ["star", "asteroid"].includes(style) ? null : normalizePaint(raw.paint);

function noiseFactory(seed) {
  const hash = (x, y, z) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1442695041) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const smooth = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const u = smooth(x - ix), v = smooth(y - iy), w = smooth(z - iz);
    return lerp(
      lerp(lerp(hash(ix, iy, iz), hash(ix + 1, iy, iz), u), lerp(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), u), v),
      lerp(lerp(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), u), lerp(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), u), v), w);
  };
}

/** Convert a visible sphere point into the planet's fixed surface coordinates.
 * The information portrait looks from 20 degrees above the equator. Scene
 * cameras look down the orbital normal, offset from the pole by axial tilt.
 */
export function planetSurfacePoint(x, y, z, inclination) {
  return { x, y: -y * Math.sin(inclination) + z * Math.cos(inclination),
    z: y * Math.cos(inclination) + z * Math.sin(inclination) };
}

const terrainCache = new Map();

/** View-independent elevations and downhill drainage shared by both textures. */
export function createPlanetTerrain(recipe) {
  const r = normalizePlanetRecipe(recipe);
  const paint = createPaintSampler(r.paint);
  const key = JSON.stringify([r.seed, r.style, r.texture, r.water, r.rivers, r.canyons, r.impactBasins, r.shieldVolcanoes, r.lavaBeds, r.lavaBasins, r.superVolcanoes, r.giantImpactBasin, r.crustPlates, paint?.key ?? ""]);
  if (terrainCache.has(key)) return terrainCache.get(key);
  const noise = noiseFactory(planetSeedHash(r.seed));
  const fbm = (x, y, z, octaves = 6) => {
    let value = 0, amplitude = .5, total = 0;
    for (let octave = 0; octave < octaves; octave++) {
      value += noise(x, y, z) * amplitude;
      total += amplitude;
      x = x * 2.03 + 13.1; y = y * 2.03 + 7.7; z = z * 2.03 + 5.3;
      amplitude *= .48;
    }
    return value / total;
  };
  const scale = { archipelago: 6, supercontinent: 1.8, badlands: 4.8, dunes: 2.6, rocky: 5, fractured: 4.5 }[r.texture] ?? 3.2;
  const warp = r.texture === "smooth" ? .3 : r.texture === "turbulent" ? 2 : 1.2;
  const living = ["terrestrial", "ocean"].includes(r.style);
  const crust = createPlanetCrust(r, noise);
  const continent = (x, y, z) => fbm(
    x * scale + (noise(x * 2 + 91, y * 2 + 41, z * 2 + 13) - .5) * warp + 11,
    y * scale + (noise(x * 2 + 17, y * 2 + 71, z * 2 + 53) - .5) * warp + 19,
    z * scale + (noise(x * 2 + 43, y * 2 + 11, z * 2 + 89) - .5) * warp + 7);
  // Fine, warped erosion cuts bays and headlands into the large continental
  // masses. All fields are spherical, so drainage and both cameras agree.
  const unplatedElevation = living ? (x, y, z) => {
    const bend = (noise(x * 9 + 47, y * 9 + 23, z * 9 + 81) - .5) * 2;
    return continent(x, y, z) + (fbm(x * 58 + bend + 19, y * 58 + 37, z * 58 - bend + 71, 3) - .5) * .035;
  } : continent;
  const baseElevation = crust ? (x, y, z) => unplatedElevation(x, y, z) + crust.sample(x, y, z).delta : unplatedElevation;
  const mountainAt = (x, y, z, peaksOnly = false) => {
    const belt = noise(x * 3.7 + 51, y * 3.7 + 17, z * 3.7 + 83);
    const province = clamp(1 - Math.abs(belt - .51) / .13, 0, 1) ** 2;
    const bend = (noise(x * 7 + 31, y * 7 + 89, z * 7 + 11) - .5) * 3;
    const ridge = 1 - Math.abs(fbm(x * 38 + bend + 13, y * 38 + 71, z * 38 + bend + 43, 4) * 2 - 1);
    const boundary = crust && crust.mode !== "stagnant" ? crust.sample(x, y, z).mountain : null;
    if ((!living && !["desert", "volcanic", "primordial"].includes(r.style)) || peaksOnly) return boundary === null ? province * ridge ** 5 : clamp(province * .30 + boundary * 1.8, 0, 1) * ridge ** 5;
    // Broad shoulders and foothills surround the existing seeded ridge cores.
    // This field affects surface materials, not coastlines or river routing.
    const shoulder = clamp((.19 - Math.abs(belt - .51)) / .165, 0, 1);
    const range = shoulder * shoulder * (3 - 2 * shoulder);
    const foothills = fbm(x * 12 + bend * .35 + 97, y * 12 + 29, z * 12 - bend * .35 + 61, 3);
    const relief = .22 + foothills * .30 + ridge ** 3 * .30 + ridge ** 5 * .18;
    return boundary === null ? range * relief : clamp(range * .30 + boundary * 1.8, 0, 1) * relief;
  };
  const geology = createPlanetGeology(r, noise);
  const surfaceAt = (x, y, z) => {
    const landform = geology?.sample(x, y, z);
    const base = baseElevation(x, y, z);
    return { elevation: landform ? base + (.5 - base) * landform.flatten + landform.delta : base, landform };
  };
  const unpaintedElevation = geology ? (x, y, z) => surfaceAt(x, y, z).elevation : baseElevation;
  // Painted height rides on top of everything else. Sea level and the ice line
  // are calibrated on the unpainted world, so raising land lifts it out of the
  // sea instead of the sea rising to keep its share.
  const paintHeight = paint?.height;
  const elevation = paintHeight ? (x, y, z) => unpaintedElevation(x, y, z) + paintHeight(x, y, z) * PAINT_HEIGHT_SCALE : unpaintedElevation;
  // Calibrate the sea level over the whole sphere. Even 3% water then has
  // actual basins, rather than a fixed threshold which may yield no water.
  let seaLevel = r.water === 100 ? 2 : -1;
  let oceanWaterline = seaLevel, oceanDepthRange = .20;
  if (r.water > 0) {
    const samples = Array.from({ length: 2048 }, (_, i) => {
      const y = 1 - (i + .5) / 1024;
      const radius = Math.sqrt(1 - y * y), angle = i * Math.PI * (3 - Math.sqrt(5));
      return unpaintedElevation(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    }).sort((a, b) => a - b);
    if (r.water < 100) seaLevel = samples[Math.floor(r.water / 100 * (samples.length - 1))];
    oceanWaterline = r.water === 100 ? samples.at(-1) + .015 : seaLevel;
    const floor = samples[Math.floor((r.water / 100) * samples.length * .05)];
    oceanDepthRange = Math.max(.055, oceanWaterline - floor);
  }
  const drainage = r.rivers > 0 && r.water > 0 && r.water < 100
    ? buildDrainage(elevation, seaLevel, r.rivers) : null;
  const paintedSurfaceAt = paintHeight ? (x, y, z) => {
    const surface = surfaceAt(x, y, z);
    return { ...surface, elevation: surface.elevation + paintHeight(x, y, z) * PAINT_HEIGHT_SCALE };
  } : surfaceAt;
  const terrain = { noise, fbm, elevation, unpaintedElevation, paint, surfaceAt: paintedSurfaceAt, mountainAt, geology, crust, seaLevel, oceanWaterline, oceanDepthRange, drainage,
    mountainPeakAt: (x, y, z) => mountainAt(x, y, z, true),
    riverAt: (x, y, z) => drainage ? riverCoverage(drainage, x, y, z).channel : 0,
    riverSample: (x, y, z, footprint = 0) => drainage ? riverCoverage(drainage, x, y, z, footprint) : { channel: 0, floodplain: 0, lake: 0 } };
  if (terrainCache.size >= 4) terrainCache.delete(terrainCache.keys().next().value);
  terrainCache.set(key, terrain);
  return terrain;
}

function buildDrainage(elevation, sea, density) {
  const width = 192, height = 96, count = width * height;
  const heights = new Float32Array(count), flow = new Float32Array(count).fill(1);
  const next = new Int32Array(count).fill(-1), dx = new Int8Array(count), dy = new Int8Array(count);
  for (let y = 0; y < height; y++) {
    const lat = (.5 - (y + .5) / height) * Math.PI, radius = Math.cos(lat);
    for (let x = 0; x < width; x++) {
      const lon = ((x + .5) / width - .5) * Math.PI * 2;
      heights[y * width + x] = elevation(Math.cos(lon) * radius, Math.sin(lat), Math.sin(lon) * radius);
    }
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (heights[i] <= sea) continue;
    const longitudeScale = Math.max(.05, Math.cos((.5 - (y + .5) / height) * Math.PI));
    let steepest = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if ((!ox && !oy) || y + oy < 0 || y + oy >= height) continue;
      const j = (y + oy) * width + (x + ox + width) % width;
      const slope = (heights[i] - heights[j]) / Math.hypot(ox * longitudeScale, oy);
      if (slope > steepest) { steepest = slope; next[i] = j; dx[i] = ox; dy[i] = oy; }
    }
  }
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => heights[b] - heights[a]);
  for (const i of order) if (next[i] >= 0) flow[next[i]] += flow[i];
  const drainage = { width, height, heights, flow, next, dx, dy, threshold: 100 - density * .85 };
  return Object.assign(drainage, buildRiverBasins(drainage, sea, order));
}

function riverCoverage(d, x, y, z, footprint = 0) {
  const gx = (Math.atan2(z, x) / (Math.PI * 2) + .5) * d.width - .5;
  const gy = (.5 - Math.asin(clamp(y, -1, 1)) / Math.PI) * d.height - .5;
  let coverage = 0, floodplain = 0;
  const longitudeScale = Math.max(.05, Math.sqrt(Math.max(0, 1 - y * y)));
  const filter = Math.max(.035, Math.min(.45, footprint * d.height / Math.PI * .5));
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const cx = Math.round(gx) + ox, cy = Math.round(gy) + oy;
    if (cy < 0 || cy >= d.height) continue;
    const i = cy * d.width + (cx + d.width) % d.width;
    if (d.next[i] < 0 || d.flow[i] < d.threshold) continue;
    const px = gx - cx, py = gy - cy;
    const t = clamp((px * d.dx[i] * longitudeScale ** 2 + py * d.dy[i]) / ((d.dx[i] * longitudeScale) ** 2 + d.dy[i] ** 2), 0, 1);
    const distance = Math.hypot((px - t * d.dx[i]) * longitudeScale, py - t * d.dy[i]);
    const accumulated = Math.max(0, Math.log2(d.flow[i] / d.threshold));
    const width = Math.min(.28, .07 + accumulated * .034);
    coverage = Math.max(coverage, clamp((width + filter - distance) / (2 * filter), 0, 1) * Math.min(1, width / filter));
    const valleyWidth = .26 + Math.min(.42, accumulated * .08);
    const valley = clamp(1 - distance / valleyWidth, 0, 1);
    floodplain = Math.max(floodplain, valley * valley * Math.min(1, .35 + accumulated * .18));
  }
  return { channel: coverage, floodplain, lake: lakeCoverage(d, gx, gy) };
}

const rgb = hex => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));

/**
 * `ringLayer` splits a ringed body for 2.5D scenes: "back" is the globe plus
 * the far half of the ring plane, "front" only the near half (ringZ > 0) over
 * transparency. Front composited over back is exactly "all".
 *
 * `viewport` renders a width x height crop of a globe `radius` output pixels
 * across, centred at (cx, cy) — which may lie off the image — so an orbital
 * scene can show a limb or a ring band far larger than a whole-disc texture.
 * `view: "ring"` looks straight down the pole onto a face-on ring plane.
 */
/**
 * Everything a globe pixel needs before it is lit: the surface colour (with
 * any light-dependent relief the materials shade in themselves), water, ice,
 * emission and the cloud sample, at a body-frame point. Shared by the CPU
 * renderer below and by planet-bake.js, which probes it with several light
 * directions to recover the relief as data the GPU can relight.
 * `footprint` is the sample's angular size (material antialiasing);
 * `riverFootprint` the river filter width.
 */
export function createPlanetSurfaceSampler(recipe) {
  const r = normalizePlanetRecipe(recipe);
  const terrain = createPlanetTerrain(r);
  const { noise, fbm, seaLevel: sea, paint } = terrain;
  // Painted ice and city lights (planet-paint.js) wrap their generators, so
  // everything built on them (city placement, hurricanes) sees the paint.
  const baseIce = createPlanetIce(r, terrain);
  const ice = paint?.ice ? { sample: (x, y, z, elevation) => clamp(baseIce.sample(x, y, z, elevation) + paint.ice(x, y, z), 0, 1) } : baseIce;
  const baseCities = createPlanetCities(r, terrain, ice);
  const cities = paint?.cities ? {
    ...(baseCities ?? {}),
    sample(x, y, z, elevation, frozen, lightDot, footprint) {
      const own = baseCities ? baseCities.sample(x, y, z, elevation, frozen, lightDot, footprint) : 0;
      const painted = paint.cities(x, y, z);
      if (painted <= 0 || (elevation < sea && frozen <= .5)) return own;
      const t = clamp((lightDot + .10) / .25, 0, 1), night = 1 - t * t * (3 - 2 * t);
      // Streets and blocks as the organic layout draws them, at the painted density.
      const streets = Math.pow(clamp((noise(x * 320 + 7, y * 320 + 3, z * 320 + 11) - .5) * 2, 0, 1), 3);
      const blocks = noise(x * 60 + 23, y * 60 + 71, z * 60 + 5);
      return Math.max(own, clamp(painted * 1.3, 0, 1) * (.25 + streets * 3 + blocks * .4) * night * 1.4);
    },
  } : baseCities;
  const weather = !["gas", "greenhouse"].includes(r.style) && r.clouds > 0 ? createPlanetWeather(r, terrain, ice) : null;
  const cloudShadowPerAlpha = r.cloudThickness / 100 * .3;
  const colors = Object.fromEntries(Object.entries(r.colors).map(([key, value]) => [key, rgb(value)]));
  const habitable = ["terrestrial", "ocean"].includes(r.style);
  const hotSurface = ["volcanic", "primordial"].includes(r.style);
  const ocean = createPlanetOcean(r, terrain, colors);
  const shallowWater = mix(colors.ocean, colors.ice, .12);
  const envelope = r.style === "greenhouse";
  const gas = r.style === "gas" ? createGasGiantMaterial(r, terrain, colors) : null;
  const greenhouse = envelope ? createGreenhouseClouds(r, terrain, colors) : null;
  const groundMaterial = gas || envelope ? null : createSolidSurfaceMaterial(r, terrain, colors);
  const barrenCraters = r.style === "barren" && r.craterDensity > 0 ? createBarrenCraters(r, terrain) : null;
  // Density adds impacts to the same seeded layout, without moving existing
  // craters or rerolling the underlying terrain. Legacy cratered textures use 50.
  const craters = Array.from({ length: barrenCraters ? 0 : Math.round(r.craterDensity * 2) }, (_, i) => {
    const angle = noise(i, 91, 37) * Math.PI * 2;
    const y = noise(i, 83, 61) * 2 - 1;
    const distance = Math.sqrt(1 - y * y);
    const radius = .012 + noise(i, 53, 47) ** 3 * .16;
    return { x: Math.cos(angle) * distance, y, z: Math.sin(angle) * distance, radius, radius2: (radius * 1.2) ** 2 };
  });
  // Only consider craters intersecting the sample's octant, including edges.
  const craterBins = Array.from({ length: 8 }, (_, octant) => craters.filter(c =>
    [c.x, c.y, c.z].every((v, axis) => (octant & (1 << axis) ? v : -v) >= -c.radius * 1.2)));
  // One point lit by several suns. Everything that does not depend on the sun
  // (terrain, ground colour fields, rivers, ocean, ice) is evaluated once and
  // shaded per sun; the bake probes three suns this way. sample() is one sun.
  const sampleProbes = (sx, sy, sz, lights, footprint, riverFootprint) => {
    const surface = gas || envelope ? null : terrain.surfaceAt(sx, sy, sz);
    const n = surface?.elevation ?? .5;
    const fine = gas || envelope ? .5 : .5 + (fbm(sx * 24 + 5, sy * 24 + 9, sz * 24 + 3, 3) - .5) * (1 - (surface?.landform?.flatten ?? 0) * .9);
    const wet = r.style !== "gas" && n < sea;
    const prepared = !gas && !envelope && !wet ? groundMaterial.prepare(sx, sy, sz, n, fine, surface.landform, footprint) : null;
    const river = r.style !== "gas" && !wet && terrain.drainage ? terrain.riverSample(sx, sy, sz, riverFootprint) : null;
    const oceanColor = wet ? ocean.sample(n).color : null;
    const iceCover = ice.sample(sx, sy, sz, n);
    const paintedCloud = paint?.clouds ? paint.clouds(sx, sy, sz) : 0;
    const octant = (sx >= 0 ? 1 : 0) | (sy >= 0 ? 2 : 0) | (sz >= 0 ? 4 : 0);
    return lights.map(bodyLight => {
      let color = [0, 0, 0];
      let gasEmission = null, gasShade = 1, lava = 0, ground = null, impact = null;
      if (r.style === "gas") {
        const surface = gas.sampleSurface(sx, sy, sz, bodyLight, footprint);
        color = surface.color;
        gasEmission = surface.emission;
        gasShade = surface.shade;
      } else if (envelope) {
        const deck = greenhouse.sampleSurface(sx, sy, sz, bodyLight, footprint);
        color = deck.color;
        gasShade = deck.shade;
      } else if (!wet) {
        ground = groundMaterial.shadeFor(prepared, bodyLight);
        color = ground.color.map(v => v * ground.shade);
        lava = ground.lava;
        if (barrenCraters) {
          impact = barrenCraters.sample(sx, sy, sz, bodyLight, footprint);
          const visible = 1 - (surface.landform?.giantBasin ?? 0) * .88;
          const normal = sx * bodyLight.x + sy * bodyLight.y + sz * bodyLight.z;
          impact = { ...impact, coverage: impact.coverage * visible, albedo: 1 + (impact.albedo - 1) * visible,
            normalLight: normal + (impact.normalLight - normal) * visible, shadow: 1 + (impact.shadow - 1) * visible };
          color = ground.color.map(v => v * (ground.shade + (1 - ground.shade) * impact.coverage * .55) * impact.albedo);
        }
      }
      for (const crater of craterBins[octant]) {
        const dx = sx - crater.x, dy = sy - crater.y, dz = sz - crater.z;
        const distance2 = dx * dx + dy * dy + dz * dz;
        if (distance2 >= crater.radius2) continue;
        const distance = Math.sqrt(distance2) / crater.radius;
        const rim = Math.exp(-(((distance - 1) * 10) ** 2));
        const bowl = distance < 1 ? (1 - distance * distance) ** 2 : 0;
        const slope = (distance < 1 ? distance * (1 - distance * distance) : 0) - 14 * (distance - 1) * rim;
        const towardLight = (dx * bodyLight.x + dy * bodyLight.y + dz * bodyLight.z) / Math.max(.001, crater.radius * distance);
        // Lit and shaded bowl walls replace the uniformly bright circular
        // outline. Dusty ejecta tint the rim without making it luminous.
        const visible = 1 - Math.max(surface?.landform?.giantBasin ?? 0, surface?.landform?.lavaBed ?? 0) * .88;
        const craterShade = 1 + (clamp(1 - bowl * .10 - towardLight * slope * .55, .6, 1.3) - 1) * visible;
        color = mix(color, colors.surfaceHigh, rim * .045 * visible).map(v => v * craterShade);
      }
      if (river) {
        const basinStrength = r.riverBasins / 100;
        // Vegetated alluvium surrounds channels; closed sinks collect lakes.
        const alluvium = mix(colors.surfaceLow, colors.surfaceHigh, .20);
        color = mix(color, alluvium, river.floodplain * basinStrength * .55);
        color = mix(color, shallowWater, Math.max(river.channel * .90, river.lake * basinStrength * .95));
      }
      if (wet) color = oceanColor;
      // Solid ice textures already have their own fractures/craters. Mixed
      // biomes get a separate snow and sea-ice layer over their terrain.
      if (iceCover && r.style !== "ice") color = mix(color, colors.ice.map(v => v * (.98 + (fine - .5) * .04) * (ground?.shade ?? 1)), iceCover);
      let cloud = weather?.sample(sx, sy, sz, bodyLight, footprint);
      if (cloud && paintedCloud) {
        const alpha = clamp(cloud.alpha + paintedCloud, 0, 1);
        cloud = { ...cloud, alpha, shadow: clamp(cloud.shadow + (alpha - cloud.alpha) * cloudShadowPerAlpha, 0, 1) };
      }
      return { color, n, wet, ground, impact, gasEmission, gasShade, lava, iceCover, cloud, cloudCover: cloud?.alpha ?? 0 };
    });
  };
  const sample = (sx, sy, sz, bodyLight, footprint, riverFootprint) => sampleProbes(sx, sy, sz, [bodyLight], footprint, riverFootprint)[0];
  return { r, terrain, ice, cities, weather, colors, habitable, hotSurface, envelope, gas, greenhouse, groundMaterial, barrenCraters, noise, fbm, sea, sample, sampleProbes };
}

function* planetPixelRows(recipe, requestedSize, { view = "portrait", lightDirection = 0, ringLayer = "all", viewport = null } = {}) {
  const r = normalizePlanetRecipe(recipe);
  const size = clamp(Math.round(Number(requestedSize) || 512), 32, 4096);
  if (["star", "asteroid"].includes(r.style)) return yield* celestialPixelRows(r, size, createPlanetTerrain(r), { view, lightDirection });
  const width = viewport ? clamp(Math.round(Number(viewport.width) || size), 32, 4096) : size;
  const height = viewport ? clamp(Math.round(Number(viewport.height) || size), 32, 4096) : size;
  const frontOnly = ringLayer === "front", backOnly = ringLayer === "back";
  const pixels = new Uint8ClampedArray(width * height * 4);
  const sampler = createPlanetSurfaceSampler(r);
  const { cities, colors, habitable, hotSurface, envelope, gas, noise } = sampler;
  const inclination = (view === "ring" ? 0 : view === "scene" ? r.axialTilt : 70) * Math.PI / 180;
  const sin = Math.sin(inclination), cos = Math.cos(inclination);
  const bodyScale = r.rings ? RING_BODY_SCALE : 1;
  // Outer ring radius in output pixels; the default whole-disc view keeps its
  // original expressions so cached textures stay byte-identical.
  const ringUnit = viewport ? Math.max(1, Number(viewport.radius) || size * .48 * bodyScale) / bodyScale : size * .48;
  const ringAspect = Math.max(Math.abs(cos), 1 / ringUnit);
  const radius = viewport ? ringUnit * bodyScale : size * .48 * bodyScale;
  const centerX = viewport ? Number(viewport.cx) || 0 : size / 2;
  const centerY = viewport ? Number(viewport.cy) || 0 : size / 2;
  const transmissionFootprint = viewport ? .96 / ringUnit : 2 / size;
  const atmosphere = habitable || r.style === "gas" || envelope || r.clouds > 0 || r.atmosphereGlow > 0;
  const baseLight = planetLightDirection(r);
  const lightAngle = (Number(lightDirection) || 0) * Math.PI / 180;
  const sourceLight = { x: -baseLight.y * Math.sin(lightAngle), y: baseLight.y * Math.cos(lightAngle), z: baseLight.z };
  const bodyLight = planetSurfacePoint(sourceLight.x, sourceLight.y, sourceLight.z, inclination);
  const halfLength = Math.hypot(sourceLight.x, sourceLight.y, sourceLight.z + 1);
  const halfLight = halfLength > 1e-6 ? [sourceLight.x / halfLength, sourceLight.y / halfLength, (sourceLight.z + 1) / halfLength] : [0, 0, 0];
  const rings = r.rings ? createRingMaterial(r, noise) : null;
  const hazeColor = gas || envelope || hotSurface ? mix(colors.surfaceHigh, colors.cloud, .45) : [53, 115, 193];
  const glowColor = rgb(r.atmosphereColor), glowStrength = r.atmosphereGlow / 100;
  const glowAt = (x, y, d) => {
    const incidence = (sourceLight.x * x + sourceLight.y * y) / Math.max(d, .001) + sourceLight.z * .15;
    const sunlight = Math.max(0, incidence) ** .55;
    return glowStrength * (r.nightBrightness / 100 + (1 - r.nightBrightness / 100) * sunlight);
  };
  const incidence = -sin * sourceLight.y + cos * sourceLight.z;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const x = (px + .5 - centerX) / radius, y = (py + .5 - centerY) / radius;
      const d2 = x * x + y * y;
      const i = (py * width + px) * 4;
      let color = [0, 0, 0], alpha = 0;
      if (frontOnly) {
        // The near ring arc alone; the globe and its halo live in the back layer.
      } else if (d2 <= 1) {
        const z = Math.sqrt(1 - d2);
        // Rotate the sampling coordinates, leaving screen-space light fixed.
        const sx = x, sy = -y * sin + z * cos, sz = y * cos + z * sin;
        const footprint = 1 / (radius * Math.max(.15, z));
        const sampled = sampler.sample(sx, sy, sz, bodyLight, footprint, transmissionFootprint);
        color = sampled.color;
        const { n, wet, ground, impact, gasEmission, gasShade, lava, iceCover, cloud, cloudCover } = sampled;
        // Light faces the top of the texture, independently of the planet's pole.
        const lightDot = sourceLight.x * x + sourceLight.y * y + sourceLight.z * z;
        const light = planetIllumination(r, lightDot, z);
        // Impact normals and rim shadows replace the smooth sphere's direct
        // illumination; the night-side ambient floor is never amplified.
        const ambient = r.nightBrightness / 100;
        const directLight = impact && lightDot > 0
          ? ambient + (1 - ambient) * Math.max(0, impact.normalLight) ** .85 * impact.shadow : light;
        // Mountain relief affects direct sunlight, preserving the ambient floor.
        const surfaceLight = ambient + (directLight - ambient) * (wet ? 1 : ground?.mountainShadow ?? 1) * gasShade;
        const ringTransmission = rings ? ringSurfaceTransmission(rings, x * bodyScale, y * bodyScale, z * bodyScale, sin, cos, transmissionFootprint, sourceLight) : 1;
        const cloudTransmission = 1 - (cloud?.shadow ?? 0) * Math.max(0, lightDot);
        color = color.map(v => v * (ambient + (surfaceLight - ambient) * cloudTransmission) * (.12 + .88 * ringTransmission));
        if (habitable && wet && lightDot > 0) {
          // A rough water surface spreads the sun's reflection into a soft
          // glint. Fresnel reflectance strengthens it at grazing angles;
          // sea ice, clouds and ring shadows occlude it like the surface.
          const alignment = Math.max(0, x * halfLight[0] + y * halfLight[1] + z * halfLight[2]);
          const fresnel = .025 + .975 * (1 - Math.max(0, sourceLight.x * halfLight[0] + sourceLight.y * halfLight[1] + sourceLight.z * halfLight[2])) ** 5;
          const glint = alignment ** 180 * fresnel * 5 * Math.sqrt(lightDot) * (1 - iceCover) * ringTransmission * (1 - (cloud?.shadow ?? 0));
          color = color.map((v, k) => v + [255, 241, 215][k] * glint);
        }
        // Thermal glow remains visible in shadow; screen blending retains
        // color and cloud detail instead of clipping bright channels to white.
        if (gasEmission) color = color.map((v, k) => v + (255 - v) * gasEmission[k] / 255);
        if (!wet && ground?.lavaEmission) {
          color = color.map((v, k) => v + (255 - v) * ground.lavaEmission[k] / 255 * (1 - iceCover));
        } else if (lava && !wet) {
          color = color.map((v, k) => Math.min(255, v + [255, 105, 22][k] * lava * .4 * (1 - iceCover)));
        }
        if (r.texture === "frozen") color = color.map(v => v * .65);
        if (cities && lightDot < .15) {
          const emission = cities.sample(sx, sy, sz, n, iceCover, lightDot, 1 / (radius * Math.max(.15, z)));
          color = color.map((v, k) => Math.min(255, v + colors.city[k] * emission));
        }
        if (cloudCover) color = mix(color, (cloud.color ?? colors.cloud).map(v => v * cloud.shade * light * (.12 + .88 * ringTransmission)), cloudCover);
        if (atmosphere) {
          const air = habitable ? .025 + .38 * Math.pow(1 - z, 3) : Math.pow(1 - z, 3) * (gas ? .18 : .4);
          color = mix(color, hazeColor.map(v => v * light), air);
          if (glowStrength) {
            const limb = Math.exp(-(((1 - Math.sqrt(d2)) / .035) ** 2));
            const glow = glowAt(x, y, Math.sqrt(d2)) * limb * .72;
            color = color.map((v, k) => v + (255 - v) * glowColor[k] / 255 * glow);
          }
        }
        alpha = clamp((1 - Math.sqrt(d2)) * radius, 0, 1);
        if (glowStrength && alpha < 1) {
          const under = glowAt(x, y, Math.sqrt(d2)) * .8;
          const combined = alpha + under * (1 - alpha);
          if (combined > 0) color = color.map((v, k) => (v * alpha + glowColor[k] * under * (1 - alpha)) / combined);
          alpha = combined;
        }
      } else if (atmosphere && d2 < (glowStrength ? 1.03 ** 2 : 1.045)) {
        color = gas || envelope || hotSurface ? hazeColor : [73, 145, 222];
        const limbLight = r.nightBrightness / 100 + (1 - r.nightBrightness / 100) * Math.max(0, (sourceLight.x * x + sourceLight.y * y) / Math.sqrt(d2));
        alpha = (1 - (d2 - 1) / .045) * (gas || envelope ? .08 : .28) * limbLight;
        alpha = Math.max(0, alpha);
        if (glowStrength) {
          const distance = Math.sqrt(d2) - 1;
          const glow = glowAt(x, y, Math.sqrt(d2)) * Math.exp(-distance / .013) * clamp((.030 - distance) / .030, 0, 1) * .8;
          const combined = alpha + glow * (1 - alpha);
          if (combined > 0) color = color.map((v, k) => (v * alpha + glowColor[k] * glow * (1 - alpha)) / combined);
          alpha = combined;
        }
      }
      // Project the equatorial ring plane using the same axis as the surface.
      if (rings) {
        const rx = (px + .5 - centerX) / ringUnit;
        const screenY = (py + .5 - centerY) / ringUnit;
        const ry = screenY / ringAspect;
        const rr = Math.hypot(rx, ry);
        // A minimum pixel-thick projection gives edge-on rings finite coverage.
        const ringZ = ry * sin * (cos < 0 ? -1 : 1);
        const sphereZ = Math.sqrt(Math.max(0, bodyScale ** 2 - rx * rx - screenY * screenY));
        const layerOk = frontOnly ? ringZ > 0 : backOnly ? ringZ <= 0 : true;
        if (layerOk && rr > .60 && rr < 1.01 && (d2 > 1 || ringZ > sphereZ)) {
          const footprint = .5 * Math.hypot(rx / rr, ry / (rr * ringAspect)) / ringUnit;
          const tau = rings.opticalDepth(rr, footprint);
          if (tau > 0) {
            const ringAlpha = 1 - Math.exp(-tau / Math.max(.10, Math.abs(cos)));
            const a = ringAlpha + alpha * (1 - ringAlpha);
            const illumination = (.30 + .70 * Math.sqrt(Math.abs(incidence))) * (incidence * cos < 0 ? .52 : 1);
            const shadow = ringPlanetShadow(rx, screenY, ringZ, bodyScale, sourceLight);
            const ring = rings.colorAt(rr).map(v => v * illumination * shadow);
            color = color.map((v, k) => (ring[k] * ringAlpha + v * alpha * (1 - ringAlpha)) / a);
            alpha = a;
          }
        }
      }
      pixels[i] = color[0]; pixels[i + 1] = color[1]; pixels[i + 2] = color[2]; pixels[i + 3] = alpha * 255;
    }
    // High-resolution rendering can cooperate with the UI, eight rows at a time.
    if (py % 8 === 7) yield (py + 1) / height;
  }
  return { width, height, pixels };
}

/**
 * The radial band of a ring that actually reads on screen, as fractions of the
 * outer ring radius. The material is laid out from 0.61 to 1.0, but its faint
 * inner rim and outer strand barely show, and a dusty or thin ring may cover
 * only a slice of that. Measured from the same optical depth the renderer uses,
 * at its own `scene` inclination, keeping the band where coverage reaches a
 * useful fraction of the ring's densest part.
 */
export function ringVisibleExtent(recipe) {
  const r = normalizePlanetRecipe(recipe);
  if (!r.rings) return null;
  const material = createRingMaterial(r, createPlanetTerrain(r).noise);
  const slant = Math.max(.10, Math.abs(Math.cos(r.axialTilt * Math.PI / 180)));
  const steps = 820, from = .6, to = 1.01;
  const samples = Array.from({ length: steps + 1 }, (_, i) => {
    const radius = from + (to - from) * i / steps;
    return [radius, 1 - Math.exp(-material.opticalDepth(radius, .002) / slant)];
  });
  const peak = Math.max(...samples.map(([, alpha]) => alpha));
  if (!(peak > 0)) return null;
  const threshold = Math.min(.2, peak * .35);
  const visible = samples.filter(([, alpha]) => alpha >= threshold).map(([radius]) => radius);
  return { inner: Math.min(...visible), outer: Math.min(1, Math.max(...visible)) };
}

/** Pure synchronous renderer for previews and regression tests. */
export function renderPlanetPixels(recipe, requestedSize = 512, options = {}) {
  const rows = planetPixelRows(recipe, requestedSize, options);
  let step;
  do { step = rows.next(); } while (!step.done);
  return step.value;
}

export async function renderPlanetPixelsAsync(recipe, requestedSize = 512, options = {}) {
  const rows = planetPixelRows(recipe, requestedSize, options);
  let step, progress = 0;
  options.onProgress?.(0);
  // Paint the progress display before terrain preparation and the first rows.
  if (options.onProgress) await new Promise(resolve => setTimeout(resolve, 0));
  while (!(step = rows.next()).done) {
    progress = Math.max(progress, clamp(Number(step.value) || 0, 0, 1));
    options.onProgress?.(progress);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  options.onProgress?.(1);
  return step.value;
}

function pixelsToCanvas(rendered) {
  const canvas = document.createElement("canvas");
  canvas.width = rendered.width;
  canvas.height = rendered.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas rendering is unavailable.");
  context.putImageData(new ImageData(rendered.pixels, rendered.width, rendered.height), 0, 0);
  return canvas;
}

export function isProceduralPlanet(body) {
  return !!body?.procedural && String(body?.image ?? "").includes("sta2e-procedural-");
}

export function proceduralSceneImageIsCurrent(body) {
  if (!isProceduralPlanet(body) || !body.sceneImage || body.sceneImageSource !== body.image) return false;
  const recipe = normalizePlanetRecipe(body.procedural, body);
  const hash = planetSeedHash(JSON.stringify(recipe)).toString(16);
  if (!body.sceneImage.endsWith(`-${hash}-scene.webp`)) return false;
  // Ringed scene art predating the 2.5D split has no front layer; regenerate once.
  return !recipe.rings || String(body.sceneRingFront ?? "").endsWith(`-${hash}-scene-ring.webp`);
}

/** A separately supplied portrait invalidates its old procedural map texture. */
export function planetSceneImage(body) {
  return String(body?.sceneImage && body.sceneImageSource === body.image ? body.sceneImage : body?.image ?? "").trim();
}

/**
 * The near ring arc, drawn over tokens, for a body whose scene image is the
 * matching back layer. Empty for unringed, custom or pre-split art, which is
 * then shown as a single tile exactly as before.
 */
export function planetSceneRingFront(body) {
  const front = String(body?.sceneRingFront ?? "").trim();
  const back = String(body?.sceneImage ?? "");
  if (!front || !back || body.sceneImageSource !== body.image) return "";
  return front === back.replace(/-scene.webp$/, "-scene-ring.webp") ? front : "";
}

/** Old configured composites use 68%; new wider rings leave a 54% globe. */
export function planetSceneBodyScale(body) {
  if (body?.sceneImage && body.sceneImageSource === body.image && Number(body.sceneBodyScale) > 0) return clamp(Number(body.sceneBodyScale), .3, 1);
  if (String(body?.rings).trim().toLowerCase() !== "yes") return 1;
  if (isProceduralPlanet(body)) {
    try { if (JSON.parse(body.procedural).version >= 4) return RING_BODY_SCALE; } catch { /* Legacy custom art. */ }
  }
  return .68;
}

/** Whether the world asks for the GPU renderer (setting `planetRenderer`). */
export function useGpuPlanetRenderer() {
  try { return game.settings.get("sta2e-toolkit", "planetRenderer") === "gpu"; } catch { return false; }
}

/**
 * Renders planet art for saving with the world's renderer. The GPU path
 * (planet-gl.js, loaded on demand so this module stays free of it) declines
 * stars, asteroids and views too close for its bake, and any failure falls
 * back here; `renderer` says which one drew it.
 */
export async function renderPlanetArt(recipe, size, options = {}) {
  if (useGpuPlanetRenderer()) {
    try {
      const gl = await import("./planet-gl.js");
      const { bakeWorkersAvailable } = await import("./planet-bake.js");
      // Without bake workers a full bake runs on the main thread for minutes; the CPU renderer is faster then.
      if (gl.planetGlAvailable() && gl.planetGpuFaceSize(recipe, size, options) && await bakeWorkersAvailable())
        return { rendered: await gl.renderPlanetPixelsGL(recipe, size, options), renderer: "gpu" };
    } catch (error) {
      console.warn("sta2e-toolkit | GPU planet renderer failed; drawing on the CPU instead.", error);
    }
  }
  return { rendered: await renderPlanetPixelsAsync(recipe, size, options), renderer: "cpu" };
}

/** Render with `options` and upload as `<stem>-<tag>.webp`; returns the stored path. */
async function uploadProceduralRender(body, actorId, normalized, tag, options, onProgress = () => {}) {
  const safe = value => String(value).replace(/[^A-Za-z0-9_-]/g, "");
  if (!safe(actorId) || !safe(body.id)) throw new Error("A saved system and body are required.");
  const hash = planetSeedHash(JSON.stringify(normalized)).toString(16);
  const FP = foundry.applications.apps.FilePicker.implementation;
  const dir = `worlds/${game.world.id}/sta2e-procedural-planets`;
  try { await FP.createDirectory("data", dir); } catch { /* Upload reports inaccessible directories. */ }
  const { rendered, renderer } = await renderPlanetArt(normalized, normalized.resolution, { ...options, onProgress: value => onProgress(value * .90, "Rendering") });
  // Immutable recipe filenames preserve art in scenes already created from a
  // prior seed. GPU art gets its own name, so switching renderer never
  // overwrites (or serves a cached copy of) the other one's file; the hash
  // stays last, which is what proceduralSceneImageIsCurrent matches.
  const stem = `sta2e-procedural-${safe(actorId)}-${safe(body.id)}${renderer === "gpu" ? "-gpu" : ""}-${hash}`;
  const canvas = pixelsToCanvas(rendered);
  onProgress(.90, "Encoding");
  let blob;
  try { blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", .98)); }
  finally { canvas.width = canvas.height = 0; }
  if (!blob) throw new Error("Could not encode the body image.");
  onProgress(.95, "Uploading");
  const result = await FP.upload("data", dir, new File([blob], `${stem}-${safe(tag)}.webp`, { type: "image/webp" }), {}, { notify: false });
  if (!result?.path) throw new Error("Artwork upload failed. Check the world's file upload permissions.");
  onProgress(1, "Saved");
  return result.path;
}

export async function saveProceduralPlanetImage(body, actorId, recipe, { sceneOnly = false } = {}) {
  if (!game.user?.isGM) throw new Error("Only the GM can generate body artwork.");
  const normalized = normalizePlanetRecipe(recipe, body);
  const progress = createPlanetRenderProgress(`Generating ${body.name || body.role || "planet"}`);
  const total = (sceneOnly ? 1 : 2) + (normalized.rings ? 1 : 0);
  let completed = 0;
  const uploadView = async (tag, options) => {
    const label = { portrait: "Information view", scene: "Scene view", "scene-ring": "Front ring layer" }[tag];
    const path = await uploadProceduralRender(body, actorId, normalized, tag, options,
      (value, stage) => progress.update((completed + value) / total * 100, `${stage}: ${label} (${completed + 1}/${total})`));
    completed++; return path;
  };
  try {
    const image = sceneOnly ? body.image : await uploadView("portrait", { view: "portrait" });
    // A ringed scene view is split so the near arc can be drawn over tokens.
    const sceneImage = await uploadView("scene", { view: "scene", ringLayer: normalized.rings ? "back" : "all" });
    const sceneRingFront = normalized.rings ? await uploadView("scene-ring", { view: "scene", ringLayer: "front" }) : "";
    const result = {
      ...(sceneOnly ? {} : { image, procedural: JSON.stringify(normalized), rings: normalized.rings ? "Yes" : "No" }),
      sceneImage, sceneImageSource: image, sceneRingFront,
      sceneBodyScale: normalized.style === "star" ? .72 : normalized.style === "asteroid" ? .85 : normalized.rings ? RING_BODY_SCALE : 1,
    };
    progress.complete(); return result;
  } catch (error) { progress.fail(); throw error; }
}

/**
 * A cropped close-up of a procedural body for an orbital scene layout — see
 * the `viewport` option of planetPixelRows. `tag` names the layout, so each
 * layout keeps its own immutable file per recipe.
 */
export async function saveProceduralViewCrop(body, actorId, recipe, { view = "scene", viewport, tag }) {
  if (!game.user?.isGM) throw new Error("Only the GM can generate body artwork.");
  const normalized = normalizePlanetRecipe(recipe, body);
  const progress = createPlanetRenderProgress(`Generating ${body.name || body.role || "planet"} — ${tag}`);
  try {
    const path = await uploadProceduralRender(body, actorId, normalized, tag, { view, viewport },
      (value, stage) => progress.update(value * 100, `${stage}: orbital view`));
    progress.complete(); return path;
  } catch (error) { progress.fail(); throw error; }
}

// The Procedural Body dialog (promptProceduralPlanet) is retired: the star
// system sheet's palette buttons open Planet Studio (planet-studio-app.js) on
// the body, which saves through saveProceduralPlanetImage above.
