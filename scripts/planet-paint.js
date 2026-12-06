/**
 * sta2e-toolkit | planet-paint.js
 * Hand-painted layers on a procedural planet: terrain height, dryness, ice,
 * clouds and city lights. Painted in Planet Studio, stored in the recipe as
 * `paint`, and applied where the generator decides each of those things
 * (createPlanetTerrain, createPlanetSurfaceSampler, the ground material and
 * the biomes), so the CPU renderer, the GPU bake and every save agree.
 *
 * A layer is a W x H latitude/longitude grid of values in [-1, 1], kept as
 * signed bytes, run-length encoded and base64'd: a few strokes on a mostly
 * empty layer cost a few kilobytes. Only painted layers are stored, and a
 * recipe with nothing painted carries no `paint` key at all, so its JSON (and
 * every saved file name hashed from it) is unchanged.
 *
 *   recipe.paint = { v: 1, w: 512, h: 256, layers: { height: "<rle b64>", ... } }
 *
 * A leaf with no imports.
 */
export const PAINT_VERSION = 1;
export const PAINT_WIDTH = 512;
export const PAINT_HEIGHT = 256;

/** What each layer does at full strength (value 1). */
export const PAINT_LAYERS = {
  height: { label: "Terrain height", plus: "Raise", minus: "Lower", hint: "Raises land out of the sea or sinks it into new basins. Rivers re-route around it." },
  arid: { label: "Dry / lush", plus: "Drier", minus: "Lusher", hint: "Pushes vegetation toward desert or toward forest. Class M and ocean worlds only." },
  ice: { label: "Ice", plus: "Add ice", minus: "Melt", hint: "Adds snow and sea ice, or clears it." },
  clouds: { label: "Clouds", plus: "Add clouds", minus: "Clear", hint: "Adds or clears cloud. Needs cloud cover above 0." },
  cities: { label: "City lights", plus: "Add cities", minus: "Remove", hint: "City lights on land, seen on the night side." },
};
/** Elevation units a full-strength height stroke adds; sea level sits near 0.5. */
export const PAINT_HEIGHT_SCALE = .14;

const clamp = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));

// ---- encoding -------------------------------------------------------------
const toBase64 = bytes => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

/** Float values in [-1, 1] -> run-length encoded signed bytes, base64. */
export function encodePaintLayer(values) {
  const out = [];
  let i = 0;
  while (i < values.length) {
    const byte = Math.round(clamp(values[i]) * 127) + 128;
    let run = 1;
    while (run < 255 && i + run < values.length && Math.round(clamp(values[i + run]) * 127) + 128 === byte) run++;
    out.push(run, byte);
    i += run;
  }
  return toBase64(Uint8Array.from(out));
}

export function decodePaintLayer(text, size) {
  const values = new Float32Array(size);
  let bytes;
  try { bytes = fromBase64(String(text)); } catch { return values; }
  let o = 0;
  for (let i = 0; i + 1 < bytes.length && o < size; i += 2) {
    const value = (bytes[i + 1] - 128) / 127;
    const end = Math.min(size, o + bytes[i]);
    if (value) values.fill(value, o, end);
    o = end;
  }
  return values;
}

const normalizedCache = new Map();
/** A valid paint block, or null (nothing painted or nothing usable). Cached:
 * normalizePlanetRecipe runs it on every recipe it sees. */
export function normalizePaint(raw) {
  if (!raw || typeof raw !== "object") return null;
  const key = JSON.stringify(raw);
  if (normalizedCache.has(key)) return normalizedCache.get(key);
  const result = normalizePaintUncached(raw);
  if (normalizedCache.size >= 16) normalizedCache.delete(normalizedCache.keys().next().value);
  normalizedCache.set(key, result);
  return result;
}
function normalizePaintUncached(raw) {
  const w = Number(raw.w), h = Number(raw.h);
  if (w !== PAINT_WIDTH || h !== PAINT_HEIGHT) return null;
  const layers = {};
  for (const key of Object.keys(PAINT_LAYERS)) {
    const text = raw.layers?.[key];
    if (typeof text === "string" && /^[A-Za-z0-9+/=]+$/.test(text) && decodePaintLayer(text, w * h).some(v => v)) layers[key] = text;
  }
  return Object.keys(layers).length ? { v: PAINT_VERSION, w, h, layers } : null;
}

/** Paint block from working layers ({key: Float32Array}); null when all are empty. */
export function paintFromLayers(layers) {
  const out = {};
  for (const [key, values] of Object.entries(layers)) if (PAINT_LAYERS[key] && values?.some(v => Math.abs(v) >= .5 / 127)) out[key] = encodePaintLayer(values);
  return Object.keys(out).length ? { v: PAINT_VERSION, w: PAINT_WIDTH, h: PAINT_HEIGHT, layers: out } : null;
}

/** Working copies of every layer, for painting. */
export function paintLayers(paint) {
  const size = PAINT_WIDTH * PAINT_HEIGHT;
  return Object.fromEntries(Object.keys(PAINT_LAYERS).map(key => [key,
    paint?.layers?.[key] ? decodePaintLayer(paint.layers[key], size) : new Float32Array(size)]));
}

// ---- sampling -------------------------------------------------------------
/** Grid coordinates of a unit vector, the drainage grid's convention. */
const gridAt = (x, y, z, w, h) => [
  (Math.atan2(z, x) / (Math.PI * 2) + .5) * w - .5,
  (.5 - Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI) * h - .5,
];

const bilinear = (values, w, h, x, y, z) => {
  const [gx, gy] = gridAt(x, y, z, w, h);
  const x0 = Math.floor(gx), y0 = Math.floor(gy), tx = gx - x0, ty = gy - y0;
  const at = (cx, cy) => values[Math.max(0, Math.min(h - 1, cy)) * w + ((cx % w) + w) % w];
  return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
};

const samplerCache = new Map();
/**
 * { height, arid, ice, clouds, cities }: a function (x, y, z) -> [-1, 1] for
 * each painted layer, null for the rest. Decoded once per paint block.
 */
export function createPaintSampler(paint) {
  if (!paint) return null;
  const key = JSON.stringify(paint.layers);
  let sampler = samplerCache.get(key);
  if (sampler) return sampler;
  const size = paint.w * paint.h;
  sampler = { key };
  for (const name of Object.keys(PAINT_LAYERS)) {
    const values = paint.layers[name] ? decodePaintLayer(paint.layers[name], size) : null;
    sampler[name] = values ? (x, y, z) => bilinear(values, paint.w, paint.h, x, y, z) : null;
  }
  if (samplerCache.size >= 8) samplerCache.delete(samplerCache.keys().next().value);
  samplerCache.set(key, sampler);
  return sampler;
}

// ---- brushes --------------------------------------------------------------
/**
 * Adds a round dab to a working layer: centre a unit vector, `radius` in
 * radians of arc, `amount` signed (per dab), `softness` 0 (hard) .. 1 (all
 * falloff). Works in true angular distance, so it stays round at the poles.
 * Returns the rows it touched as [first, last].
 */
export function paintDab(values, center, radius, amount, softness = .6, { w = PAINT_WIDTH, h = PAINT_HEIGHT } = {}) {
  const [cx, cy, cz] = center;
  const lat0 = Math.asin(Math.max(-1, Math.min(1, cy)));
  const cosR = Math.cos(radius), inner = 1 - Math.max(.02, softness);
  const rowOf = lat => (.5 - lat / Math.PI) * h - .5;
  const first = Math.max(0, Math.floor(rowOf(Math.min(Math.PI / 2, lat0 + radius))));
  const last = Math.min(h - 1, Math.ceil(rowOf(Math.max(-Math.PI / 2, lat0 - radius))));
  for (let row = first; row <= last; row++) {
    const lat = (.5 - (row + .5) / h) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let col = 0; col < w; col++) {
      const lon = ((col + .5) / w - .5) * Math.PI * 2;
      const dot = Math.cos(lon) * cl * cx + sl * cy + Math.sin(lon) * cl * cz;
      if (dot <= cosR) continue;
      const d = Math.acos(Math.min(1, dot)) / radius;
      const t = d <= inner ? 1 : 1 - (d - inner) / (1 - inner);
      const falloff = t * t * (3 - 2 * t);
      const i = row * w + col;
      values[i] = clamp(values[i] + amount * falloff);
    }
  }
  return [first, last];
}
