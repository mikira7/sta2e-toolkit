/**
 * sta2e-toolkit | anomaly-presets.js
 *
 * The Spatial Anomaly style registry. A LEAF with NO IMPORTS, so the behavior's
 * schema, its sheet and the tests can read it without pulling PIXI in.
 *
 * A **form** is the shape the shader draws; a **preset** is a tuned set of field
 * values. As with the storm and water presets, picking a preset in the sheet
 * writes its `defaults` into the behavior's own fields, and the renderer only
 * ever reads the fields.
 *
 * Units:
 *  - `size` is a percentage of the largest fit inside the Region;
 *  - `aspect` is the width as a percentage of the length: 100 is round;
 *  - `angle` turns the long axis, 0 lying left to right, clockwise;
 *  - `tilt` leans it away from facing straight up, toward the bearing
 *    `tiltToward` (0 up the map, 90 right). Neither is in a preset: they are how
 *    this one is seen, not what it is, so choosing a preset keeps them;
 *  - `detail` is how many cloud features span the radius;
 *  - times are in seconds;
 *  - every other number is a 0–100 (or 0–300) percentage of a tuned base.
 */

export const ANOMALY_FORMS = Object.freeze({
  wormhole: "Wormhole — a spiralling funnel",
  rift:     "Rift — a tear in space",
  distortion: "Distortion — a pulsing sphere of energy",
  blackHole: "Black hole — a shadow in a burning disc",
});

/** The number the shader knows each form by. */
export const ANOMALY_FORM_INDEX = Object.freeze({ wormhole: 0, rift: 1, distortion: 2, blackHole: 3 });

export const ANOMALY_SPIN_DIRECTIONS = Object.freeze({ ccw: "Counter-clockwise", cw: "Clockwise" });

export const ANOMALY_FIELD_RANGES = Object.freeze({
  opacity:      [0, 100],
  glow:         [0, 100],
  size:         [10, 150],
  aspect:       [5, 100],
  angle:        [0, 359],
  tilt:         [0, 75],
  tiltToward:   [0, 359],
  depth:        [0, 100],
  thickness:    [0, 100],
  edgeSoftness: [0, 6],
  detail:       [1, 12],
  spinSpeed:    [0, 300],
  twist:        [0, 100],
  twister:      [0, 100],
  eye:          [0, 100],
  jet:          [0, 100],
  instability:  [0, 100],
  inflow:       [0, 300],
  turbulence:   [0, 100],
  raggedness:   [0, 100],
  throat:       [0, 100],
  stars:        [0, 100],
  coreGlow:     [0, 100],
  coreSize:     [1, 40],
  flare:        [0, 100],
  pulse:        [0, 300],
  ripples:      [0, 100],
  arcs:         [0, 100],
  openTime:     [0.5, 15],
  closeTime:    [0.5, 15],
  stayOpen:     [0, 600],
  closedTrace:  [0, 100],
  approachRange:[0, 50],
  soundVolume:  [0, 100],
});

const P = (label, defaults) => Object.freeze({ label, defaults: Object.freeze(defaults) });

export const ANOMALY_PRESETS = Object.freeze({
  bajoran: P("Bajoran Wormhole", {
    form: "wormhole",
    rimColor: "#4a83f0", bodyColor: "#c9a27c", coreColor: "#ffeccb", arcColor: "#cfe4ff",
    opacity: 95, glow: 70, size: 100, aspect: 100, angle: 0, edgeSoftness: 0.5, detail: 4,
    spinSpeed: 70, spinDirection: "ccw", twist: 35, twister: 100, eye: 35, jet: 100, instability: 0, inflow: 120, turbulence: 60, raggedness: 75,
    throat: 45, stars: 0, coreGlow: 85, coreSize: 11, flare: 45, pulse: 40, ripples: 0, arcs: 10,
  }),
  unstable: P("Unstable Wormhole", {
    form: "wormhole",
    rimColor: "#27a8ae", bodyColor: "#c8705c", coreColor: "#fff0dc", arcColor: "#c8fff0",
    opacity: 95, glow: 70, size: 95, aspect: 90, angle: 20, edgeSoftness: 0.75, detail: 4,
    spinSpeed: 130, spinDirection: "cw", twist: 80, twister: 100, eye: 30, jet: 95, instability: 80, inflow: 180, turbulence: 90, raggedness: 95,
    throat: 60, stars: 0, coreGlow: 75, coreSize: 7, flare: 20, pulse: 160, ripples: 0, arcs: 65,
  }),
  transwarp: P("Transwarp Aperture", {
    form: "wormhole",
    rimColor: "#35d64a", bodyColor: "#0f7a3a", coreColor: "#d9ffd0", arcColor: "#b8ff9a",
    opacity: 90, glow: 75, size: 95, aspect: 100, angle: 0, edgeSoftness: 0.5, detail: 6,
    spinSpeed: 160, spinDirection: "ccw", twist: 95, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 260, turbulence: 25, raggedness: 25,
    throat: 80, stars: 0, coreGlow: 55, coreSize: 6, flare: 25, pulse: 60, ripples: 0, arcs: 25,
  }),
  subspaceRift: P("Subspace Rift", {
    form: "rift",
    rimColor: "#7a6bff", bodyColor: "#2a1470", coreColor: "#e8e0ff", arcColor: "#d6ccff",
    opacity: 95, glow: 65, size: 100, aspect: 38, angle: 0, edgeSoftness: 0.5, detail: 5,
    spinSpeed: 60, spinDirection: "ccw", twist: 0, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 100, turbulence: 60, raggedness: 75,
    throat: 75, stars: 45, coreGlow: 10, coreSize: 10, flare: 0, pulse: 70, ripples: 0, arcs: 50,
  }),
  temporalRift: P("Temporal Rift", {
    form: "rift",
    rimColor: "#ffc35a", bodyColor: "#b0602a", coreColor: "#fffbe8", arcColor: "#ffeab8",
    opacity: 90, glow: 85, size: 100, aspect: 45, angle: 90, edgeSoftness: 0.75, detail: 4,
    spinSpeed: 50, spinDirection: "cw", twist: 0, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 140, turbulence: 50, raggedness: 45,
    throat: 15, stars: 0, coreGlow: 80, coreSize: 16, flare: 0, pulse: 50, ripples: 0, arcs: 20,
  }),
  quantumFissure: P("Quantum Fissure", {
    form: "rift",
    rimColor: "#58d8ff", bodyColor: "#1b4f9c", coreColor: "#ffffff", arcColor: "#d8f6ff",
    opacity: 95, glow: 90, size: 80, aspect: 24, angle: 65, edgeSoftness: 0.25, detail: 7,
    spinSpeed: 120, spinDirection: "ccw", twist: 0, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 200, turbulence: 80, raggedness: 100,
    throat: 25, stars: 15, coreGlow: 90, coreSize: 9, flare: 0, pulse: 180, ripples: 0, arcs: 85,
  }),
  temporalAnomaly: P("Temporal Anomaly", {
    form: "distortion",
    rimColor: "#c58bff", bodyColor: "#ff8a4c", coreColor: "#fff0d8", arcColor: "#ffd8f4",
    opacity: 80, glow: 65, size: 100, aspect: 100, angle: 0, edgeSoftness: 1, detail: 4,
    spinSpeed: 30, spinDirection: "ccw", twist: 25, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 60, turbulence: 90, raggedness: 60,
    throat: 20, stars: 0, coreGlow: 45, coreSize: 12, flare: 15, pulse: 60, ripples: 40, arcs: 20,
  }),
  gravimetric: P("Gravimetric Distortion", {
    form: "distortion",
    rimColor: "#6fd6e8", bodyColor: "#1c4c8a", coreColor: "#dff8ff", arcColor: "#c0f4ff",
    opacity: 60, glow: 40, size: 100, aspect: 90, angle: 0, edgeSoftness: 1.5, detail: 3,
    spinSpeed: 40, spinDirection: "cw", twist: 60, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 80, turbulence: 60, raggedness: 30,
    throat: 60, stars: 0, coreGlow: 0, coreSize: 8, flare: 0, pulse: 40, ripples: 90, arcs: 5,
  }),
  blackHole: P("Black Hole", {
    form: "blackHole",
    rimColor: "#b8481c", bodyColor: "#ff9a3e", coreColor: "#fff0d4", arcColor: "#ffd9a0",
    opacity: 100, glow: 60, size: 100, aspect: 100, angle: 0, edgeSoftness: 0.5, detail: 6,
    spinSpeed: 90, spinDirection: "ccw", twist: 30, twister: 0, eye: 0, jet: 0, instability: 0, inflow: 100, turbulence: 45, raggedness: 60,
    throat: 0, stars: 30, coreGlow: 70, coreSize: 20, flare: 0, pulse: 30, ripples: 0, arcs: 0,
  }),
});

export const DEFAULT_ANOMALY_PRESET = "bajoran";

/** The keys a preset writes — every defaults block carries exactly these. */
export const ANOMALY_PRESET_FIELDS = Object.freeze(Object.keys(ANOMALY_PRESETS[DEFAULT_ANOMALY_PRESET].defaults));

/**
 * The tilt a preset looks best at, where that is not flat. Not one of its
 * defaults: the sheet only follows it while the tilt is one nobody chose.
 */
const PRESET_TILT = Object.freeze({ blackHole: 72 });

/** The tilt after going from one preset to another: kept, if the GM set it. */
export function tiltAfterPreset(tilt, from, to) {
  return Number(tilt) === (PRESET_TILT[from] ?? 0) ? PRESET_TILT[to] ?? 0 : Number(tilt);
}

export function isAnomalyPresetId(id) {
  return Object.prototype.hasOwnProperty.call(ANOMALY_PRESETS, id);
}

export function anomalyPresetChoices() {
  return Object.fromEntries(Object.entries(ANOMALY_PRESETS).map(([id, p]) => [id, p.label]));
}

export function anomalyPresetDefaults(id) {
  return { ...ANOMALY_PRESETS[isAnomalyPresetId(id) ? id : DEFAULT_ANOMALY_PRESET].defaults };
}
