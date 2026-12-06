/**
 * sta2e-toolkit | planet-recipe-form.js
 * The procedural planet controls of Planet Studio (planet-studio.js), which
 * replaced the old Procedural Body dialog. Plain DOM and no Foundry globals, so
 * the studio also runs in its dev shell outside a world. planet-generator.js no
 * longer imports this module; keep it that way, or the two form a cycle.
 */
import {
  normalizePlanetRecipe, createPlanetTerrain, PLANET_STYLES, PLANET_TEXTURES, PLANET_PALETTES,
  PLANET_COLOR_LABELS, PLANET_RESOLUTIONS,
} from "./planet-generator.js";
import { isIceGiantTexture, RING_STYLES } from "./gas-giant-material.js";
import { PLANET_CLOUD_STYLES } from "./planet-weather.js";
import { PLANET_CITY_STYLES } from "./planet-cities.js";
import { PLANET_CRUST_TYPES } from "./planet-crust.js";
import { PLANT_LIFE_OPTIONS, HOST_STAR_CLASSES } from "./planet-plant-life.js";

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** A fresh 12-character seed, like foundry.utils.randomID. */
export function randomPlanetSeed() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(12)) ?? Array.from({ length: 12 }, () => Math.floor(Math.random() * 256));
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

/** The controls for `initial` (a normalized recipe), without previews or buttons. */
export function planetRecipeFormHtml(initial) {
  return `  <p data-celestial-help></p>
  <label>Seed <input name="seed" maxlength="128" value="${escapeHtml(initial.seed)}"></label>
  <button type="button" data-new-seed><i class="fas fa-dice"></i> New seed</button>
  <label>Appearance <select name="style">${Object.entries(PLANET_STYLES).map(([key, label]) => `<option value="${key}" ${key === initial.style ? "selected" : ""}>${label}</option>`).join("")}</select></label>
  <details open><summary>Colors and texture</summary><div class="sta2e-planet-options">
    <label>Texture <select name="texture"></select></label>
    <label>Palette <select name="palette"></select></label>
    <div data-plant-options>
      <label>Plant life <select name="plantLife">${Object.entries(PLANT_LIFE_OPTIONS).map(([key, label]) => `<option value="${key}" ${key === (initial.plantLife ?? "palette") ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label data-host-star>Host star <select name="hostStar">${Object.entries(HOST_STAR_CLASSES).map(([key, label]) => `<option value="${key}" ${key === (initial.hostStar || "G") ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <p data-plant-help>Match host star colours forests and grasslands for the light of the star this world orbits: green under a Sun-like star, blue-teal under hotter F stars, olive to rust under K, dark purple to near-black under red dwarfs. Illustrative, after published speculation on alien photosynthesis. In a star system the host star is filled in from the system. Customize colors overrides it.</p>
    </div>
    <label><input name="customColors" type="checkbox" ${initial.customColors ? "checked" : ""}> Customize colors</label>
    <div data-gas-options>
      <label>Cloud colors <select name="gasColorCount">${[3, 4, 5, 6, 7, 8].map(count => `<option value="${count}" ${count === (initial.gasColors.length || 6) ? "selected" : ""}>${count} colors</option>`).join("")}</select></label>
      <div class="sta2e-planet-colors">${Array.from({ length: 8 }, (_, i) => `<label data-gas-color="${i}">Cloud color ${i + 1}<input type="color" name="gasColor-${i}" value="${initial.gasColors[i] ?? "#fff3df"}"></label>`).join("")}</div>
      <p>Colors blend in order through dark belts, middle clouds, and bright zones. Enable Customize colors to choose 3–8 colors.</p>
      <label data-hot-glow>Cloud glow <input name="hotGlow" type="range" min="0" max="100" value="${initial.hotGlow}"><output data-value-for="hotGlow"></output></label>
      <label>Gas cloud relief and shadows <input name="gasCloudRelief" type="range" min="0" max="100" value="${initial.gasCloudRelief}"><output data-value-for="gasCloudRelief"></output></label>
      <p>Raised cloud bands and storms catch the sunlight and shade lower decks. Adjust relief separately from cloud colors and hot-atmosphere glow; 0 restores the simpler lighting.</p>
      <p data-hot-help>Hot Jupiter adds a stylized fire / plasma appearance with glowing plumes and filaments. Try Ember, Plasma, or Stellar palettes. Glow at 0 uses reflected light only.</p>
      <p data-ice-help>Ice giants show atmospheric haze, subdued bands, and pale clouds. Hazy gives a calmer Uranus-inspired appearance; Stormy adds darker vortices and bright companion clouds. Try the Uranus, Neptune, or Cold teal palettes.</p>
    </div>
    <div class="sta2e-planet-colors">${Object.entries(PLANET_COLOR_LABELS).map(([key, label]) => `<label>${label}<input type="color" name="color-${key}" value="${initial.colors[key]}"></label>`).join("")}</div>
    <p data-solid-help>Water can be blue, green, purple, or any custom color. For volcanic worlds it also colors lava.</p>
    <div data-envelope-options>
      <label>Dense cloud relief and shadows <input name="envelopeRelief" type="range" min="0" max="100" value="${initial.envelopeRelief}"><output data-value-for="envelopeRelief"></output></label>
      <label>Cloud turbulence <input name="envelopeStorms" type="range" min="0" max="100" value="${initial.envelopeStorms}"><output data-value-for="envelopeStorms"></output></label>
      <p>Venus-like worlds have raised cream and ochre cloud fronts. Demon worlds favor dark crimson, tangled storm fronts and ominous cloud troughs. Try Demon crimson or Inferno for dark reds, or Copper / sulfur for warmer clouds. Relief 0 removes directional cloud shading; turbulence 0 calms the storm billows. The cloud envelope remains fully opaque.</p>
    </div>
    <div data-volcanic-detail>
      <label>Volcanic terrain detail <input name="volcanicDetail" type="range" min="0" max="100" value="${initial.volcanicDetail}"><output data-value-for="volcanicDetail"></output></label>
      <label>Lava glow <input name="lavaGlow" type="range" min="0" max="100" value="${initial.lavaGlow}"><output data-value-for="lavaGlow"></output></label>
      <p>Dark cooling rafts interrupt molten lava; brighter hot cores have soft warm shoulders and remain visible at night. Lava glow 0 disables thermal light. Clouds, water and ice can hide it.</p>
      <p>Reveal broken basalt highlands, broad mountains, ash mantles, sulfur deposits and cooling lava rafts. 0 uses the simpler surface material. Mountains and Mountain shadows control range relief.</p>
    </div>
    <div data-mineral-options>
      <label data-desert-detail>Desert surface detail <input name="desertDetail" type="range" min="0" max="100" value="${initial.desertDetail}"><output data-value-for="desertDetail"></output></label>
      <p data-desert-help>Blend sand seas, exposed bedrock, localized mesas, and pale salt flats. 0 restores the simpler desert material. Use Mountains and Mountain shadows to adjust the wider ranges and their lighting.</p>
      <label>Rock / mineral variation <input name="mineralVariation" type="range" min="0" max="100" value="${initial.mineralVariation}"><output data-value-for="mineralVariation"></output></label>
      <p>Mix exposed rock and pale or colored mineral deposits with the soil and dust colors. 0 keeps the base soil palette; higher values reveal stronger regional contrasts. Try Mars, Mesa, Mineral desert, Lunar, or Iron-rich. Enable Customize colors to edit Exposed rock and Mineral deposits. Colors preserve the terrain and landform positions.</p>
    </div>
  </div></details>
  <details data-star-options open><summary>Solar flares and glow</summary><div class="sta2e-planet-options">
    <label>Photosphere detail <input name="stellarDetail" type="range" min="0" max="100" value="${initial.stellarDetail}"><output data-value-for="stellarDetail"></output></label>
    <label>Solar flares <input name="stellarFlares" type="range" min="0" max="100" value="${initial.stellarFlares}"><output data-value-for="stellarFlares"></output></label>
    <label>Corona / glow <input name="stellarGlow" type="range" min="0" max="100" value="${initial.stellarGlow}"><output data-value-for="stellarGlow"></output></label>
    <label>Lens flare <input name="lensFlare" type="range" min="0" max="100" value="${initial.lensFlare}"><output data-value-for="lensFlare"></output></label>
    <p>Photosphere detail adds convection cells, dark lanes, bright active regions and layered starspots. White dwarfs keep a smoother surface; brown dwarfs keep their dim cloud bands. Solar flares have bright cores and soft plasma envelopes; the corona has a bright inner rim and uneven outer streamers. Lens flare adds restrained camera streaks. Each effect can be turned off at 0. These effects are baked into the artwork.</p>
  </div></details>
  <details><summary>Surface, water, and civilization</summary><div class="sta2e-planet-options">
    <label>Surface water <input name="water" type="range" min="0" max="100" value="${initial.water}"><output data-value-for="water"></output></label>
    <label>Ice coverage <input name="iceCoverage" type="range" min="0" max="100" value="${initial.iceCoverage}"><output data-value-for="iceCoverage"></output></label>
    <p>Ice coverage is the approximate fraction of the whole surface frozen, including sea ice. It grows from the poles and favors high terrain. 0 removes snow and ice from mixed biomes; 100 freezes the surface. For mixed ice and exposed terrain, use a terrestrial, ocean, desert, or rocky appearance; the Ice appearance remains entirely icy.</p>
    <label>Mountains <input name="mountains" type="range" min="0" max="100" value="${initial.mountains}"><output data-value-for="mountains"></output></label>
    <div data-biome-options>
      <label>Biome detail <input name="biomeDetail" type="range" min="0" max="100" value="${initial.biomeDetail}"><output data-value-for="biomeDetail"></output></label>
      <p>Blend forest cover, grasslands, desert formations, tundra, and alpine ridges across Class M and ocean worlds. Moisture, latitude, and elevation shape the transitions. Higher values strengthen texture and terrain shading while preserving coastlines and your palette. 0 uses the simpler surface colors. Mountain snow follows the ice coverage control.</p>
    </div>
    <div data-ocean-depth-options>
      <label>Ocean depth shading <input name="oceanShading" type="range" min="0" max="100" value="${initial.oceanShading}"><output data-value-for="oceanShading"></output></label>
      <p>Shallow shelves use lighter water colors; deeper basins and trenches use darker shades. Colors follow the seafloor and the selected ocean palette. 0 restores the simpler ocean shading.</p>
    </div>
    <label data-crater-control>Crater density <input name="craterDensity" type="range" min="0" max="100" value="${initial.craterDensity}"><output data-value-for="craterDensity"></output></label>
    <p data-crater-help>Desert, barren, and icy worlds can mix impact craters with any terrain texture. 0 removes craters; higher values add more to the same landscape. For a Mars-like Class-K world, try Desert, Badlands, the Mars palette, and 30–60 crater density with low cloud cover.</p>
    <label>River density <input name="rivers" type="range" min="0" max="100" value="${initial.rivers}"><output data-value-for="rivers"></output></label>
    <label>River basins <input name="riverBasins" type="range" min="0" max="100" value="${initial.riverBasins}"><output data-value-for="riverBasins"></output></label>
    <p>Tributaries join larger downhill channels. River basins add alluvial floodplains and small lakes in closed drainage depressions on Class M worlds. Both features need rivers and surface water.</p>
    <label>City lights <input name="cities" type="range" min="0" max="100" value="${initial.cities}"><output data-value-for="cities"></output></label>
    <div data-city-options>
      <label>Settlement layout <select name="cityStyle">${Object.entries(PLANET_CITY_STYLES).map(([key, label]) => `<option value="${key}" ${initial.cityStyle === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label>Settlement size <input name="citySize" type="range" min="0" max="100" value="${initial.citySize}"><output data-value-for="citySize"></output></label>
      <p>Automatic uses domed colonies on barren and ice worlds, and organic city clusters elsewhere. Linked circular cities have small central rings, radial avenues, large outer rings, and illuminated routes joining nearby cities. Planned grids, circular cities, and domes use discrete settlements; Size controls their visible footprint. Domes and circular layouts can occupy frozen terrain, including solid sea ice. Linked routes avoid open water. Lights fade in daylight and beneath clouds; settlements are exaggerated for visibility from orbit.</p>
    </div>
    <p>Water fills low basins on solid worlds; Class-K defaults to traces (3%). Rivers need water and follow downhill paths. City lights appear on land near the night side and are off at 0; this does not change the population record.</p>
  </div></details>
  <details data-geology-options open><summary>Canyons and landforms</summary><div class="sta2e-planet-options">
    <label>Crust plates <select name="crustPlates">${Object.entries(PLANET_CRUST_TYPES).map(([key, label]) => `<option value="${key}" ${key === initial.crustPlates ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <p data-crust-result></p>
    <p>Seeded choice determines whether a world has active plates. Active plates shape continental provinces, mountain belts, rifts, trenches, and seafloor ridges. Ancient plates retain gentler remnants; No crust plates uses the noise-based terrain. Changing this choice rebuilds landforms and river routes while preserving the requested water coverage. This is an illustrative geological model.</p>
    <div data-fissure-options>
      <label>Fissure density <input name="fissureDensity" type="range" min="0" max="100" value="${initial.fissureDensity}"><output data-value-for="fissureDensity"></output></label>
      <p>Add narrow cracks with dark interiors and subtle raised edges to desert, barren, and icy worlds. 0 removes fissures, including the cracks in Fractured ice; higher values add more to the same seeded pattern. These fine surface markings do not change elevation or river routes. Water, snow cover, and clouds can hide them.</p>
    </div>
    <label>Canyon strength <input name="canyons" type="range" min="0" max="100" value="${initial.canyons}"><output data-value-for="canyons"></output></label>
    <label>Impact basins <input name="impactBasins" type="range" min="0" max="100" value="${initial.impactBasins}"><output data-value-for="impactBasins"></output></label>
    <label>Shield volcanoes <input name="shieldVolcanoes" type="range" min="0" max="100" value="${initial.shieldVolcanoes}"><output data-value-for="shieldVolcanoes"></output></label>
    <div data-lava-bed-options>
      <label>Volcanic flats / ancient lava beds <input name="lavaBeds" type="range" min="0" max="100" value="${initial.lavaBeds}"><output data-value-for="lavaBeds"></output></label>
      <label data-giant-basin-control>Giant impact basin <input name="giantImpactBasin" type="range" min="0" max="100" value="${initial.giantImpactBasin}"><output data-value-for="giantImpactBasin"></output></label>
      <p>Volcanic flats add cooled basalt plains with lobed flow margins and winding rilles. On volcanic and primordial worlds, some channels remain molten. 0 disables a feature; increasing strength preserves its placement.</p>
      <p data-giant-basin-help>Giant impact basin creates broad smooth lowlands beside rougher highlands. For Mars-inspired terrain, try Single / stagnant crust or Ancient / inactive plates, Giant impact basin 70–90, Volcanic flats 40–65, and moderate crater density. The giant-impact origin of Mars's hemispheric contrast is a hypothesis; this is an illustrative terrain option.</p>
    </div>
    <div data-hot-geology>
      <label>Lava basins <input name="lavaBasins" type="range" min="0" max="100" value="${initial.lavaBasins}"><output data-value-for="lavaBasins"></output></label>
      <label>Supervolcano calderas <input name="superVolcanoes" type="range" min="0" max="100" value="${initial.superVolcanoes}"><output data-value-for="superVolcanoes"></output></label>
      <p>Lava basins form depressed molten pools bordered by solid rock. Supervolcanoes add wide collapsed calderas, broken raised rims and ash deposits. Shield volcanoes have molten summit vents; canyon floors carry lava below rocky walls. Cooling and developing primordial worlds have less molten terrain. 0 removes a feature; strength preserves its seeded location.</p>
    </div>
    <p>Add branching chasms, broad depressed basins with raised rims, and wide volcanic mountains with summit calderas. 0 disables a feature; higher values strengthen its relief without moving it. Landforms change elevations, water basins, and river routes. Water, ice, and clouds can hide them. Molten vents and canyon floors appear on volcanic and primordial worlds.</p>
    <p>For a Mars-like Class-K, try Badlands with the Mars palette, Canyon strength 65, Impact basins 45, Shield volcanoes 40, and Crater density 30. Use low water and cloud cover to expose the geology. Features are exaggerated for visibility from space.</p>
  </div></details>
  <details data-weather-options open><summary>Clouds and weather</summary><div class="sta2e-planet-options">
    <label>Cloud pattern <select name="cloudStyle">${Object.entries(PLANET_CLOUD_STYLES).map(([key, label]) => `<option value="${key}" ${key === initial.cloudStyle ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <label>Cloud cover <input name="clouds" type="range" min="0" max="100" value="${initial.clouds}"><output data-value-for="clouds"></output></label>
    <label>Cloud thickness <input name="cloudThickness" type="range" min="0" max="100" value="${initial.cloudThickness}"><output data-value-for="cloudThickness"></output></label>
    <label>Cloud relief and shadows <input name="cloudRelief" type="range" min="0" max="100" value="${initial.cloudRelief}"><output data-value-for="cloudRelief"></output></label>
    <label data-toxic-clouds>Sulfur / toxic cloud variation <input name="toxicClouds" type="range" min="0" max="100" value="${initial.toxicClouds}"><output data-value-for="toxicClouds"></output></label>
    <label>Storminess <input name="storminess" type="range" min="0" max="100" value="${initial.storminess}"><output data-value-for="storminess"></output></label>
    <label>Hurricane systems <input name="hurricanes" type="range" min="0" max="8" step="1" value="${initial.hurricanes}"><output data-value-for="hurricanes"></output></label>
    <p>Mix low cloud decks, thin high clouds, and bright storm towers with soft ground shadows. Thickness controls opacity; storminess adds convective clouds. Cover or thickness at 0 clears all clouds. Hurricanes have eyes and spiral bands and need unfrozen tropical water; a world may support fewer than requested. Weather is a static artistic snapshot, shared by both views.</p>
  </div></details>
  <details data-planet-lighting-options><summary>Sunlight and shadow</summary><div class="sta2e-planet-options">
    <div data-atmosphere-options>
      <label>Atmosphere glow <input name="atmosphereGlow" type="range" min="0" max="100" value="${initial.atmosphereGlow}"><output data-value-for="atmosphereGlow"></output></label>
      <label>Atmosphere glow color <input name="atmosphereColor" type="color" value="${initial.atmosphereColor}"></label>
      <p>A soft atmospheric glow along the sunlit edge. Adjust its strength and color independently of cloud cover. Barren worlds start with no glow.</p>
    </div>
    <label>Sun angle <input name="phaseAngle" type="range" min="0" max="180" value="${initial.phaseAngle}"><output data-value-for="phaseAngle"></output></label>
    <label>Night-side brightness <input name="nightBrightness" type="range" min="0" max="20" value="${initial.nightBrightness}"><output data-value-for="nightBrightness"></output></label>
    <label>Mountain shadows <input name="mountainShadows" type="range" min="0" max="100" value="${initial.mountainShadows}"><output data-value-for="mountainShadows"></output></label>
    <p>Sun angle controls the visible day/night split: 0° is fully lit, 90° is half lit, and higher angles form a crescent. The default 65° exposes a broader night side. Night-side brightness adds faint surface visibility; 0 gives an unlit surface. City lights and thermal glow remain visible in darkness. Lighting, clouds, and ring shadows share the same sun direction in both views.</p>
  </div></details>
  <details><summary>Rings, view, and export quality</summary><div class="sta2e-planet-options">
  <label><input name="rings" type="checkbox" ${initial.rings ? "checked" : ""}> Planetary rings</label>
  <label>Ring structure <select name="ringStyle">${Object.entries(RING_STYLES).map(([key, label]) => `<option value="${key}" ${initial.ringStyle === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>
  <label>Ring density <input name="ringDensity" type="range" min="0" max="100" value="${initial.ringDensity}"><output data-value-for="ringDensity"></output></label>
  <label>Ring color <input name="ringColor" type="color" value="${initial.ringColor}"></label>
  <label>Axial tilt (scene view) <input name="axialTilt" type="number" min="0" max="180" step="0.5" value="${initial.axialTilt}">°</label>
  <p>0° looks straight down the north pole; 90° looks along the equator; 180° looks down the south pole. The information portrait keeps its side view.</p>
  <label>Texture quality <select name="resolution">${PLANET_RESOLUTIONS.map(size => `<option value="${size}" ${initial.resolution === size ? "selected" : ""}>${size / 1024}K (${size} × ${size})${size === 2048 ? " — recommended" : ""}</option>`).join("")}</select></label>
  <p>Previews use reduced resolution. 4K takes longer and uses more texture memory; exported artwork includes the full surface detail.</p>
  </div></details>
  <p>Appearance controls change artwork; planet classification and survey details remain editable on the sheet.</p>`;
}

/** The recipe the controls under `root` describe, normalized for `body`. */
export function readPlanetRecipeForm(root, initial, body = {}) {
  return normalizePlanetRecipe({
    seed: root.querySelector('[name="seed"]').value,
    style: root.querySelector('[name="style"]').value,
    texture: root.querySelector('[name="texture"]').value,
    palette: root.querySelector('[name="palette"]').value,
    plantLife: root.querySelector('[name="plantLife"]').value,
    hostStar: root.querySelector('[name="hostStar"]').value,
    customColors: root.querySelector('[name="customColors"]').checked,
    mineralVariation: root.querySelector('[name="mineralVariation"]').value,
    gasColors: Array.from({ length: Number(root.querySelector('[name="gasColorCount"]').value) }, (_, i) => root.querySelector(`[name="gasColor-${i}"]`).value),
    hotGlow: root.querySelector('[name="hotGlow"]').value,
    gasCloudRelief: root.querySelector('[name="gasCloudRelief"]').value,
    envelopeRelief: root.querySelector('[name="envelopeRelief"]').value,
    envelopeStorms: root.querySelector('[name="envelopeStorms"]').value,
    colors: Object.fromEntries(Object.keys(PLANET_COLOR_LABELS).map(key => [key, root.querySelector(`[name="color-${key}"]`).value])),
    water: root.querySelector('[name="water"]').value,
    mountains: root.querySelector('[name="mountains"]').value,
    biomeDetail: root.querySelector('[name="biomeDetail"]').value,
    desertDetail: root.querySelector('[name="desertDetail"]').value,
    volcanicDetail: root.querySelector('[name="volcanicDetail"]').value,
    lavaGlow: root.querySelector('[name="lavaGlow"]').value,
    lavaBasins: root.querySelector('[name="lavaBasins"]').value,
    superVolcanoes: root.querySelector('[name="superVolcanoes"]').value,
    toxicClouds: root.querySelector('[name="toxicClouds"]').value,
    oceanShading: root.querySelector('[name="oceanShading"]').value,
    crustPlates: root.querySelector('[name="crustPlates"]').value,
    craterDensity: root.querySelector('[name="craterDensity"]').value,
    fissureDensity: root.querySelector('[name="fissureDensity"]').value,
    canyons: root.querySelector('[name="canyons"]').value,
    impactBasins: root.querySelector('[name="impactBasins"]').value,
    shieldVolcanoes: root.querySelector('[name="shieldVolcanoes"]').value,
    lavaBeds: root.querySelector('[name="lavaBeds"]').value,
    giantImpactBasin: root.querySelector('[name="giantImpactBasin"]').value,
    rivers: root.querySelector('[name="rivers"]').value,
    riverBasins: root.querySelector('[name="riverBasins"]').value,
    cities: root.querySelector('[name="cities"]').value,
    cityStyle: root.querySelector('[name="cityStyle"]').value,
    citySize: root.querySelector('[name="citySize"]').value,
    phaseAngle: root.querySelector('[name="phaseAngle"]').value,
    atmosphereGlow: root.querySelector('[name="atmosphereGlow"]').value,
    atmosphereColor: root.querySelector('[name="atmosphereColor"]').value,
    nightBrightness: root.querySelector('[name="nightBrightness"]').value,
    mountainShadows: root.querySelector('[name="mountainShadows"]').value,
    clouds: root.querySelector('[name="clouds"]').value,
    iceCoverage: root.querySelector('[name="iceCoverage"]').value,
    cloudStyle: root.querySelector('[name="cloudStyle"]').value,
    cloudThickness: root.querySelector('[name="cloudThickness"]').value,
    cloudRelief: root.querySelector('[name="cloudRelief"]').value,
    storminess: root.querySelector('[name="storminess"]').value,
    hurricanes: root.querySelector('[name="hurricanes"]').value,
    rings: root.querySelector('[name="rings"]').checked,
    ringStyle: root.querySelector('[name="ringStyle"]').value,
    ringDensity: root.querySelector('[name="ringDensity"]').value,
    ringColor: root.querySelector('[name="ringColor"]').value,
    axialTilt: root.querySelector('[name="axialTilt"]').value,
    resolution: root.querySelector('[name="resolution"]').value,
    stellarLuminosity: initial.stellarLuminosity,
    // Painted layers have no control; they ride along from the recipe.
    paint: initial.paint,
    stellarFlares: root.querySelector('[name="stellarFlares"]').value,
    stellarDetail: root.querySelector('[name="stellarDetail"]').value,
    stellarGlow: root.querySelector('[name="stellarGlow"]').value,
    lensFlare: root.querySelector('[name="lensFlare"]').value,
  }, body);
}

/**
 * Wires the controls under `root`: texture and palette choices per style,
 * style defaults, the controls each style hides or disables, and the value
 * readouts. `onChange(recipe)` runs after every change (and once at the end
 * of wiring); it is where a host redraws its previews.
 */
export function wirePlanetRecipeForm(root, { initial, body = {}, onChange = () => {}, randomSeed = randomPlanetSeed } = {}) {
  const populateChoices = recipe => {
    root.querySelector('[name="texture"]').innerHTML = Object.entries(PLANET_TEXTURES[recipe.style]).map(([key, label]) => `<option value="${key}" ${key === recipe.texture ? "selected" : ""}>${label}</option>`).join("");
    root.querySelector('[name="palette"]').innerHTML = `<option value="seeded" ${recipe.palette === "seeded" ? "selected" : ""}>Seeded variation</option>` + Object.entries(PLANET_PALETTES[recipe.style]).map(([key, value]) => `<option value="${key}" ${key === recipe.palette ? "selected" : ""}>${value.label}</option>`).join("");
  };
  const preview = () => {
    const recipe = readPlanetRecipeForm(root, initial, body);
    const gas = recipe.style === "gas", hot = gas && recipe.texture === "hot";
    const stellar = recipe.style === "star", asteroid = recipe.style === "asteroid", envelope = recipe.style === "greenhouse";
    const noSurface = gas || stellar || asteroid || envelope;
    root.querySelector('[data-envelope-options]').hidden = !envelope;
    for (const key of ["envelopeRelief", "envelopeStorms"]) {
      root.querySelector(`[name="${key}"]`).disabled = !envelope;
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}%`;
    }
    root.querySelector('[data-city-options]').hidden = noSurface;
    root.querySelector('[name="cityStyle"]').disabled = noSurface || !recipe.cities;
    const plannedCities = recipe.cityStyle === "auto" ? ["barren", "ice"].includes(recipe.style) : recipe.cityStyle !== "organic";
    root.querySelector('[name="citySize"]').disabled = noSurface || !recipe.cities || !plannedCities;
    root.querySelector('[data-value-for="citySize"]').textContent = `${recipe.citySize}`;
    root.querySelector('[data-planet-lighting-options]').hidden = stellar;
    root.querySelector('[data-atmosphere-options]').hidden = stellar || asteroid;
    root.querySelector('[name="atmosphereGlow"]').disabled = stellar || asteroid;
    root.querySelector('[name="atmosphereColor"]').disabled = stellar || asteroid;
    root.querySelector('[data-value-for="atmosphereGlow"]').textContent = `${recipe.atmosphereGlow}%`;
    for (const key of ["phaseAngle", "nightBrightness", "mountainShadows"]) {
      root.querySelector(`[name="${key}"]`).disabled = stellar || (key === "mountainShadows" && (!["terrestrial", "ocean", "desert", "volcanic", "primordial"].includes(recipe.style) || !recipe.mountains));
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}${key === "phaseAngle" ? "°" : "%"}`;
    }
    root.querySelector('[name="iceCoverage"]').disabled = noSurface || recipe.style === "ice";
    root.querySelector('[data-value-for="iceCoverage"]').textContent = `${recipe.iceCoverage}%`;
    const crateredSurface = ["desert", "barren", "ice"].includes(recipe.style);
    const biomeSurface = ["terrestrial", "ocean"].includes(recipe.style);
    root.querySelector('[data-biome-options]').hidden = !biomeSurface;
    root.querySelector('[name="biomeDetail"]').disabled = !biomeSurface;
    root.querySelector('[data-value-for="biomeDetail"]').textContent = `${recipe.biomeDetail}`;
    root.querySelector('[data-desert-detail]').hidden = recipe.style !== "desert";
    root.querySelector('[data-desert-help]').hidden = recipe.style !== "desert";
    root.querySelector('[name="desertDetail"]').disabled = recipe.style !== "desert";
    root.querySelector('[data-value-for="desertDetail"]').textContent = `${recipe.desertDetail}%`;
    root.querySelector('[data-crater-control]').hidden = !crateredSurface;
    root.querySelector('[data-crater-help]').hidden = !crateredSurface;
    root.querySelector('[name="craterDensity"]').disabled = !crateredSurface;
    root.querySelector('[data-value-for="craterDensity"]').textContent = `${recipe.craterDensity}`;
    root.querySelector('[data-fissure-options]').hidden = !crateredSurface;
    root.querySelector('[name="fissureDensity"]').disabled = !crateredSurface;
    root.querySelector('[data-value-for="fissureDensity"]').textContent = `${recipe.fissureDensity}`;
    root.querySelector('[data-geology-options]').hidden = noSurface;
    root.querySelector('[name="crustPlates"]').disabled = noSurface;
    const resolvedCrust = createPlanetTerrain(recipe).crust;
    root.querySelector('[data-crust-result]').textContent = noSurface ? "" : resolvedCrust ? `${PLANET_CRUST_TYPES[resolvedCrust.mode]}: ${resolvedCrust.plates.length} seeded provinces.` : "No crust plates: terrain forms without plate boundaries.";
    root.querySelector('[data-ocean-depth-options]').hidden = noSurface;
    root.querySelector('[name="oceanShading"]').disabled = noSurface || !recipe.water;
    root.querySelector('[data-value-for="oceanShading"]').textContent = `${recipe.oceanShading}`;
    const dryGeology = ["desert", "barren"].includes(recipe.style);
    const hotGeology = ["volcanic", "primordial"].includes(recipe.style);
    root.querySelector('[data-volcanic-detail]').hidden = !hotGeology;
    root.querySelector('[data-hot-geology]').hidden = !hotGeology;
    root.querySelector('[data-toxic-clouds]').hidden = !hotGeology;
    for (const key of ["volcanicDetail", "lavaGlow", "lavaBasins", "superVolcanoes", "toxicClouds"]) {
      root.querySelector(`[name="${key}"]`).disabled = !hotGeology || (key === "toxicClouds" && (!recipe.clouds || !recipe.cloudThickness));
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}%`;
    }
    root.querySelector('[data-lava-bed-options]').hidden = !dryGeology && !hotGeology;
    root.querySelector('[data-giant-basin-control]').hidden = !dryGeology;
    root.querySelector('[data-giant-basin-help]').hidden = !dryGeology;
    root.querySelector('[name="lavaBeds"]').disabled = !dryGeology && !hotGeology;
    root.querySelector('[data-value-for="lavaBeds"]').textContent = `${recipe.lavaBeds}`;
    root.querySelector('[name="giantImpactBasin"]').disabled = !dryGeology;
    root.querySelector('[data-value-for="giantImpactBasin"]').textContent = `${recipe.giantImpactBasin}`;
    for (const key of ["canyons", "impactBasins", "shieldVolcanoes"]) {
      root.querySelector(`[name="${key}"]`).disabled = noSurface;
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}`;
    }
    root.querySelector('[data-weather-options]').hidden = noSurface;
    root.querySelector('[name="cloudStyle"]').disabled = noSurface || !recipe.clouds;
    for (const key of ["cloudThickness", "cloudRelief", "storminess", "hurricanes"]) {
      root.querySelector(`[name="${key}"]`).disabled = noSurface || !recipe.clouds || (key !== "cloudThickness" && !recipe.cloudThickness)
        || (key === "hurricanes" && (!recipe.water || recipe.iceCoverage === 100));
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}${key === "hurricanes" ? "" : "%"}`;
    }
    root.querySelector('[data-star-options]').hidden = !stellar;
    for (const key of ["stellarDetail", "stellarFlares", "stellarGlow", "lensFlare"]) {
      root.querySelector(`[name="${key}"]`).disabled = !stellar;
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}%`;
    }
    const help = root.querySelector('[data-celestial-help]');
    help.hidden = !stellar && !asteroid;
    help.textContent = stellar ? "Stars have luminous surfaces and coronas; brown dwarfs have dim cloud decks. The spectral texture controls artwork; the sheet's spectral classification and luminosity remain unchanged. Brown-dwarf colors are illustrative."
      : "Asteroids and captured moonlets have irregular rocky silhouettes. For an asteroid belt, this rock is repeated with varied placement and size around its scene orbit.";
    root.querySelector('[data-gas-options]').hidden = !gas;
    root.querySelector('[data-solid-help]').hidden = gas || stellar || asteroid || envelope;
    const mineralSurface = ["desert", "barren"].includes(recipe.style);
    // Plant life follows the host star on living worlds, unless colours are customized.
    const living = ["terrestrial", "ocean"].includes(recipe.style);
    root.querySelector("[data-plant-options]").hidden = !living;
    root.querySelector('[name="plantLife"]').disabled = !living || recipe.customColors;
    root.querySelector("[data-host-star]").hidden = !living || recipe.plantLife !== "star";
    root.querySelector('[name="hostStar"]').disabled = !living || recipe.customColors || recipe.plantLife !== "star";
    root.querySelector('[data-mineral-options]').hidden = !mineralSurface;
    root.querySelector('[name="mineralVariation"]').disabled = !mineralSurface;
    root.querySelector('[data-value-for="mineralVariation"]').textContent = `${recipe.mineralVariation}`;
    root.querySelector('[data-hot-glow]').hidden = !hot;
    root.querySelector('[data-hot-help]').hidden = !hot;
    root.querySelector('[data-ice-help]').hidden = !gas || !isIceGiantTexture(recipe.texture);
    root.querySelector('[name="hotGlow"]').disabled = !hot;
    root.querySelector('[data-value-for="hotGlow"]').textContent = `${recipe.hotGlow}%`;
    root.querySelector('[name="gasCloudRelief"]').disabled = !gas;
    root.querySelector('[data-value-for="gasCloudRelief"]').textContent = `${recipe.gasCloudRelief}%`;
    const count = root.querySelector('[name="gasColorCount"]');
    count.disabled = !recipe.customColors || !gas;
    if (gas) count.value = recipe.gasColors.length;
    for (let i = 0; i < 8; i++) {
      const input = root.querySelector(`[name="gasColor-${i}"]`);
      input.disabled = !gas || !recipe.customColors || i >= recipe.gasColors.length;
      input.parentElement.hidden = !gas || i >= recipe.gasColors.length;
      if (gas && i < recipe.gasColors.length) input.value = recipe.gasColors[i];
    }
    for (const key of Object.keys(PLANET_COLOR_LABELS)) {
      const input = root.querySelector(`[name="color-${key}"]`);
      input.disabled = !recipe.customColors;
      input.value = recipe.colors[key];
      input.parentElement.hidden = ["rock", "mineral"].includes(key) ? !mineralSurface
        : gas ? key !== "cloud" : (stellar || asteroid || envelope) && !["surfaceLow", "surfaceHigh", "cloud"].includes(key);
    }
    for (const key of ["water", "mountains", "rivers", "riverBasins", "cities", "clouds"]) {
      root.querySelector(`[data-value-for="${key}"]`).textContent = `${recipe[key]}%`;
      root.querySelector(`[name="${key}"]`).disabled = gas || stellar || asteroid || envelope || (key === "rivers" && (!recipe.water || recipe.water === 100)) || (key === "riverBasins" && (!["terrestrial", "ocean"].includes(recipe.style) || !recipe.rivers || !recipe.water || recipe.water === 100));
    }
    root.querySelector('[data-value-for="ringDensity"]').textContent = `${recipe.ringDensity}%`;
    root.querySelector('[name="rings"]').disabled = stellar || asteroid;
    root.querySelector('[name="rings"]').checked = recipe.rings;
    for (const key of ["ringStyle", "ringDensity", "ringColor"]) root.querySelector(`[name="${key}"]`).disabled = !recipe.rings;
    onChange(recipe);
  };
  populateChoices(initial);
  root.querySelectorAll('input, select:not([name="style"]):not([name="texture"]):not([name="palette"]):not([name="resolution"])').forEach(input => input.addEventListener("change", preview));
  root.querySelector('[name="texture"]').addEventListener("change", event => {
    const style = root.querySelector('[name="style"]').value;
    if (style === "ice" && event.currentTarget.value === "fractured"
      && Number(root.querySelector('[name="fissureDensity"]').value) === 0) root.querySelector('[name="fissureDensity"]').value = 70;
    if (["barren", "ice"].includes(style) && ["cratered", "frozen"].includes(event.currentTarget.value)
      && Number(root.querySelector('[name="craterDensity"]').value) === 0) root.querySelector('[name="craterDensity"]').value = 50;
    if (style === "terrestrial" && event.currentTarget.value === "seasonal") root.querySelector('[name="iceCoverage"]').value = 48;
    if (style === "star") {
      const defaults = normalizePlanetRecipe({ style, texture: event.currentTarget.value });
      for (const key of ["stellarDetail", "stellarFlares", "stellarGlow"]) root.querySelector(`[name="${key}"]`).value = defaults[key];
    }
    if (style === "asteroid" && !root.querySelector('[name="customColors"]').checked) root.querySelector('[name="palette"]').value = { silicate: "stone", carbonaceous: "carbon", metallic: "metal", icy: "frost" }[event.currentTarget.value];
    if (["primordial", "greenhouse"].includes(style)) {
      const defaults = normalizePlanetRecipe({ style, texture: event.currentTarget.value });
      if (!root.querySelector('[name="customColors"]').checked) {
        root.querySelector('[name="palette"]').value = defaults.palette;
        root.querySelector('[name="atmosphereColor"]').value = defaults.atmosphereColor;
      }
      if (style === "primordial") root.querySelector('[name="water"]').value = defaults.water;
      if (style === "greenhouse") root.querySelector('[name="envelopeStorms"]').value = defaults.envelopeStorms;
    }
    if (isIceGiantTexture(event.currentTarget.value) && !root.querySelector('[name="customColors"]').checked) {
      const paletteInput = root.querySelector('[name="palette"]');
      if (paletteInput.value !== "seeded" && !PLANET_PALETTES.gas[paletteInput.value]?.ice) paletteInput.value = event.currentTarget.value === "ice-hazy" ? "uranus" : "neptune";
    }
    if (event.currentTarget.value === "hot" && !root.querySelector('[name="customColors"]').checked) {
      const paletteInput = root.querySelector('[name="palette"]');
      if (paletteInput.value !== "seeded" && !PLANET_PALETTES.gas[paletteInput.value]?.hot) paletteInput.value = "ember";
    }
    preview();
  });
  root.querySelector('[name="palette"]').addEventListener("change", () => {
    root.querySelector('[name="customColors"]').checked = false;
    const defaults = normalizePlanetRecipe({ style: root.querySelector('[name="style"]').value, palette: root.querySelector('[name="palette"]').value, seed: root.querySelector('[name="seed"]').value }, body);
    root.querySelector('[name="atmosphereColor"]').value = defaults.atmosphereColor;
    root.querySelector('[name="mineralVariation"]').value = defaults.mineralVariation;
    preview();
  });
  root.querySelector('[name="style"]').addEventListener("change", event => {
    const defaults = normalizePlanetRecipe({ style: event.currentTarget.value, seed: root.querySelector('[name="seed"]').value }, body);
    populateChoices(defaults);
    root.querySelector('[name="customColors"]').checked = false;
    for (const key of ["atmosphereGlow", "atmosphereColor"]) root.querySelector(`[name="${key}"]`).value = defaults[key];
    for (const key of ["stellarDetail", "stellarFlares", "stellarGlow", "lensFlare"]) root.querySelector(`[name="${key}"]`).value = defaults[key];
    for (const key of ["water", "mountains", "biomeDetail", "desertDetail", "volcanicDetail", "lavaGlow", "lavaBasins", "superVolcanoes", "toxicClouds", "oceanShading", "gasCloudRelief", "envelopeRelief", "envelopeStorms", "mountainShadows", "crustPlates", "mineralVariation", "craterDensity", "fissureDensity", "canyons", "impactBasins", "shieldVolcanoes", "lavaBeds", "giantImpactBasin", "rivers", "riverBasins", "cities", "cityStyle", "citySize", "clouds", "iceCoverage", "cloudStyle", "cloudThickness", "cloudRelief", "storminess", "hurricanes"]) root.querySelector(`[name="${key}"]`).value = defaults[key];
    preview();
  });
  root.querySelector("[data-new-seed]").addEventListener("click", () => {
    root.querySelector('[name="seed"]').value = randomSeed();
    preview();
  });
  // Puts a whole recipe into the controls (an imported one, or a body picked
  // in the studio). Every named control is set from the normalized recipe, so
  // nothing from the previous planet survives.
  const setRecipe = raw => {
    const recipe = normalizePlanetRecipe(raw, body);
    // The reader takes the fields with no control (stellar luminosity, paint) from here.
    initial = recipe;
    root.querySelector('[name="style"]').value = recipe.style;
    populateChoices(recipe);
    for (const input of root.querySelectorAll("[name]")) {
      const name = input.name;
      if (name === "gasColorCount") input.value = recipe.gasColors.length || 6;
      else if (name.startsWith("gasColor-")) input.value = recipe.gasColors[Number(name.slice(9))] ?? "#fff3df";
      else if (name.startsWith("color-")) input.value = recipe.colors[name.slice(6)];
      else if (input.type === "checkbox") input.checked = !!recipe[name];
      // Absent on palette recipes; the host star select keeps its value (the
      // host fills it from the system), plant life goes back to the palette.
      else if (name === "plantLife") input.value = recipe.plantLife ?? "palette";
      else if (name === "hostStar") { if (recipe.hostStar) input.value = recipe.hostStar; }
      else if (name in recipe) input.value = recipe[name];
    }
    preview();
    return recipe;
  };
  // Replaces fields that have no control (the studio's paint) without
  // touching the controls; the next read carries them.
  const setCarried = fields => { initial = { ...initial, ...fields }; preview(); };
  preview();
  return { refresh: preview, setRecipe, setCarried, read: () => readPlanetRecipeForm(root, initial, body) };
}
