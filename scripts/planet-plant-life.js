/**
 * sta2e-toolkit | planet-plant-life.js
 * Plant life coloured by the star a world orbits. Opt-in per recipe:
 * `plantLife: "star"` with `hostStar` (a spectral class letter) replaces the
 * palette's vegetation colour (`colors.surfaceLow`, which forests and
 * grasslands are shaded from) on Class M and ocean worlds. Customize colors
 * still wins. A recipe left on the palette carries neither key, so its JSON
 * (and every saved file name hashed from it) is unchanged.
 *
 * The colours follow published speculation on photosynthesis under other
 * stars (plants tuned to the light that reaches the ground): green under a
 * Sun-like star, blue-teal under hotter F stars, olive to rust under K, dark
 * purple to near-black under red dwarfs. Illustrative, not a prediction.
 *
 * A leaf with no imports.
 */
export const PLANT_LIFE_OPTIONS = { palette: "Palette colour", star: "Match host star" };

/** Classes a host star may be, brightest first, with labels. */
export const HOST_STAR_CLASSES = {
  O: "O — blue giant", B: "B — blue-white", A: "A — white", F: "F — yellow-white",
  G: "G — yellow (Sun-like)", K: "K — orange", M: "M — red dwarf", D: "White dwarf", L: "Brown dwarf",
};

/** Vegetation under each class; G keeps the palette's own green. */
export const PLANT_COLORS = {
  O: "#4b5d6e", B: "#4b5d6e", A: "#3f6672", F: "#2c5c66", G: null,
  K: "#6e4422", M: "#2b1b2f", D: "#3f5d68", L: "#1d1416",
};

const BRIGHTNESS = { O: 8, B: 7, A: 6, F: 5, G: 4, K: 3, M: 2, D: 1, L: 0 };

export function normalizeHostStar(value) {
  const key = String(value ?? "").trim().toUpperCase();
  return Object.hasOwn(HOST_STAR_CLASSES, key) ? key : "";
}

/** A star record's spectral type ("G", "White Dwarf", "T-Tauri", "L"…) as a class letter. */
export function hostStarFromSpectral(spectralType) {
  const text = String(spectralType ?? "").trim();
  if (/^white\s*dwarf/i.test(text)) return "D";
  if (/^t-?tauri/i.test(text)) return "K";      // a young, still-contracting Sun-like star
  if (/^[LTY]/i.test(text)) return "L";
  return normalizeHostStar(text.charAt(0));
}

const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const rgbToHex = rgb => `#${rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

/** The vegetation colour under `hostStar`, keeping a little of the palette's own. */
export function plantColor(hostStar, paletteHex) {
  const target = PLANT_COLORS[normalizeHostStar(hostStar)];
  if (!target || !/^#[0-9a-f]{6}$/i.test(paletteHex ?? "")) return paletteHex;
  const a = hexToRgb(paletteHex), b = hexToRgb(target);
  return rgbToHex(a.map((v, i) => v + (b[i] - v) * .85));
}

/**
 * The class of the star a world or moon orbits, from a star system's data:
 * its orbit parent node (a star, or a barycentre whose brightest star rules),
 * else the system's primary. "" when the system has no classed stars.
 */
export function hostStarClassFor(data, body) {
  const stars = data?.stars ?? [], nodes = data?.orbitalNodes ?? [];
  const starsUnder = (id, seen = new Set()) => {
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const node = nodes.find(n => n.id === id);
    if (!node) return [];
    if (node.type === "star") return stars.filter(s => s.id === node.starId);
    return nodes.filter(n => n.parentId === id).flatMap(n => starsUnder(n.id, seen));
  };
  const start = body?.orbitParentNodeId || nodes.find(n => n.type === "star")?.id;
  let candidates = starsUnder(start);
  if (!candidates.length) candidates = stars;
  let best = "";
  for (const star of candidates) {
    const cls = hostStarFromSpectral(star.spectralType || star.classification);
    if (cls && (!best || BRIGHTNESS[cls] > BRIGHTNESS[best])) best = cls;
  }
  return best;
}
