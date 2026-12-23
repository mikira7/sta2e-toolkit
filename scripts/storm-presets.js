/**
 * sta2e-toolkit | storm-presets.js
 *
 * The Storm Vortex style registry. A LEAF with NO IMPORTS, so the behavior's
 * schema, its sheet and the tests can read it without pulling PIXI in.
 *
 * As with the water presets, a preset is a starting point, not a mode: picking
 * one in the sheet writes its `defaults` into the behavior's own fields, and
 * the renderer only ever reads the fields.
 *
 * Units:
 *  - `cloudScale` is in GRID SQUARES, so a style looks the same on any grid;
 *  - `stormSize` is a percentage of the Region (100 = the storm's disc just
 *    fits the Region's shorter side);
 *  - `eyeSize` and `boltSize` are percentages of the storm's radius;
 *  - `lightning` is strikes per minute;
 *  - `cloudHeight` is in grid squares: how far the cast shadow falls from the cloud;
 *  - `lightAngle` is a compass bearing the light comes FROM — 0 the top of the map;
 *  - `coreSize` is a percentage of the storm's radius, like the eye;
 *  - every other number is a 0–100 (or 0–300) percentage of a tuned base.
 */

export const STORM_FIELD_RANGES = Object.freeze({
  opacity:      [0, 100],
  coverage:     [0, 100],
  cloudScale:   [0.25, 12],
  stormSize:    [25, 200],
  edgeSoftness: [0, 6],
  spinSpeed:    [0, 300],
  shear:        [0, 100],
  inflow:       [0, 300],
  arms:         [1, 8],
  twist:        [0, 100],
  armStrength:  [0, 100],
  eyeSize:      [0, 60],
  eyewall:      [0, 100],
  turbulence:   [0, 100],
  plasma:       [0, 100],
  plasmaPulse:  [0, 300],
  lightning:    [0, 120],
  boltSize:     [0, 100],
  flashGlow:    [0, 100],
  thunderVolume:[0, 100],
  collapseTime: [1, 20],
  collapsePause: [0, 5],
  debris:       [0, 200],
  collapseDamage: [0, 30],
  blastVolume:  [0, 100],
  volume:       [0, 100],
  groundShadow: [0, 100],
  cloudHeight:  [0, 6],
  lightAngle:   [0, 359],
  coreGlow:     [0, 100],
  coreSize:     [1, 30],
  coreFlare:    [0, 100],
  corePulse:    [0, 300],
  gravity:      [0, 100],
  gravityWaves: [0, 100],
});

export const STORM_SPIN_DIRECTIONS = Object.freeze({
  ccw: "Counter-clockwise",
  cw:  "Clockwise",
});

const P = (label, defaults) => Object.freeze({ label, defaults: Object.freeze(defaults) });

export const STORM_PRESETS = Object.freeze({
  hurricane: P("Hurricane", {
    cloudColor: "#eef2f5", shadowColor: "#56677a", eyeColor: "#ffffff",
    plasmaColor: "#8fbfff", lightningColor: "#e8f0ff",
    opacity: 90, coverage: 70, cloudScale: 2.5, stormSize: 100, edgeSoftness: 2,
    spinSpeed: 60, spinDirection: "ccw", shear: 60, inflow: 60,
    arms: 4, twist: 55, armStrength: 65, eyeSize: 12, eyewall: 55,
    turbulence: 40, plasma: 0, plasmaPulse: 100,
    lightning: 6, boltSize: 25, flashGlow: 60,
    volume: 70, groundShadow: 45, cloudHeight: 1.5, lightAngle: 315,
    coreColor: "#ffffff", coreGlow: 0, coreSize: 6, coreFlare: 0,
    corePulse: 60, gravity: 0, gravityWaves: 0,
  }),
  typhoon: P("Typhoon (night)", {
    cloudColor: "#9aa6b8", shadowColor: "#151c28", eyeColor: "#c9d6ea",
    plasmaColor: "#8fbfff", lightningColor: "#dfe8ff",
    opacity: 90, coverage: 80, cloudScale: 2.25, stormSize: 110, edgeSoftness: 2,
    spinSpeed: 85, spinDirection: "ccw", shear: 70, inflow: 80,
    arms: 5, twist: 65, armStrength: 55, eyeSize: 9, eyewall: 45,
    turbulence: 60, plasma: 0, plasmaPulse: 100,
    lightning: 24, boltSize: 30, flashGlow: 80,
    volume: 45, groundShadow: 15, cloudHeight: 1.5, lightAngle: 315,
    coreColor: "#ffffff", coreGlow: 0, coreSize: 6, coreFlare: 0,
    corePulse: 60, gravity: 0, gravityWaves: 0,
  }),
  plasmaStorm: P("Plasma Storm", {
    cloudColor: "#7d5fd8", shadowColor: "#1a1040", eyeColor: "#ffb347",
    plasmaColor: "#ff8a2a", lightningColor: "#c8f0ff",
    opacity: 85, coverage: 75, cloudScale: 3, stormSize: 100, edgeSoftness: 2.5,
    spinSpeed: 90, spinDirection: "ccw", shear: 70, inflow: 90,
    arms: 3, twist: 65, armStrength: 55, eyeSize: 10, eyewall: 85,
    turbulence: 70, plasma: 80, plasmaPulse: 140,
    lightning: 30, boltSize: 35, flashGlow: 85,
    volume: 55, groundShadow: 30, cloudHeight: 1.2, lightAngle: 315,
    coreColor: "#ffffff", coreGlow: 0, coreSize: 6, coreFlare: 0,
    corePulse: 60, gravity: 0, gravityWaves: 0,
  }),
  ionStorm: P("Ion Storm", {
    cloudColor: "#6fd3c8", shadowColor: "#0f2f36", eyeColor: "#d0fff6",
    plasmaColor: "#9dff6a", lightningColor: "#eaffe0",
    opacity: 80, coverage: 60, cloudScale: 2, stormSize: 100, edgeSoftness: 2,
    spinSpeed: 120, spinDirection: "cw", shear: 55, inflow: 70,
    arms: 5, twist: 40, armStrength: 50, eyeSize: 14, eyewall: 60,
    turbulence: 85, plasma: 45, plasmaPulse: 220,
    lightning: 45, boltSize: 30, flashGlow: 75,
    volume: 50, groundShadow: 25, cloudHeight: 1, lightAngle: 45,
    coreColor: "#ffffff", coreGlow: 0, coreSize: 6, coreFlare: 0,
    corePulse: 60, gravity: 0, gravityWaves: 0,
  }),
  dustStorm: P("Dust Storm", {
    cloudColor: "#d2ad73", shadowColor: "#5b3d1e", eyeColor: "#f1d9a8",
    plasmaColor: "#ffcc66", lightningColor: "#fff2cc",
    opacity: 80, coverage: 85, cloudScale: 1.5, stormSize: 100, edgeSoftness: 3,
    spinSpeed: 150, spinDirection: "ccw", shear: 40, inflow: 120,
    arms: 2, twist: 80, armStrength: 40, eyeSize: 4, eyewall: 20,
    turbulence: 90, plasma: 0, plasmaPulse: 100,
    lightning: 2, boltSize: 20, flashGlow: 40,
    volume: 60, groundShadow: 40, cloudHeight: 0.8, lightAngle: 300,
    coreColor: "#ffffff", coreGlow: 0, coreSize: 6, coreFlare: 0,
    corePulse: 60, gravity: 0, gravityWaves: 0,
  }),
  firestorm: P("Firestorm", {
    cloudColor: "#4a2c22", shadowColor: "#0e0806", eyeColor: "#ffcf5a",
    plasmaColor: "#ff4a10", lightningColor: "#ffd2a0",
    opacity: 90, coverage: 80, cloudScale: 2.25, stormSize: 100, edgeSoftness: 2,
    spinSpeed: 110, spinDirection: "cw", shear: 60, inflow: 100,
    arms: 3, twist: 60, armStrength: 50, eyeSize: 8, eyewall: 90,
    turbulence: 75, plasma: 70, plasmaPulse: 120,
    lightning: 10, boltSize: 25, flashGlow: 70,
    volume: 50, groundShadow: 35, cloudHeight: 1.2, lightAngle: 315,
    coreColor: "#ffb04a", coreGlow: 25, coreSize: 5, coreFlare: 0,
    corePulse: 60, gravity: 0, gravityWaves: 0,
  }),
  singularity: P("Subspace Singularity", {
    cloudColor: "#6f74ff", shadowColor: "#0b0826", eyeColor: "#c8d4ff",
    plasmaColor: "#7fe6ff", lightningColor: "#e6f4ff",
    opacity: 90, coverage: 70, cloudScale: 2.25, stormSize: 100, edgeSoftness: 2.5,
    spinSpeed: 100, spinDirection: "ccw", shear: 85, inflow: 160,
    arms: 4, twist: 80, armStrength: 60, eyeSize: 6, eyewall: 80,
    turbulence: 55, plasma: 35, plasmaPulse: 160,
    lightning: 18, boltSize: 25, flashGlow: 70,
    volume: 45, groundShadow: 15, cloudHeight: 1, lightAngle: 315,
    coreColor: "#bfe4ff", coreGlow: 100, coreSize: 6, coreFlare: 60,
    corePulse: 80, gravity: 80, gravityWaves: 40,
  }),
});

export const DEFAULT_STORM_PRESET = "hurricane";

/** The keys a preset writes — every defaults block carries exactly these. */
export const STORM_PRESET_FIELDS = Object.freeze(Object.keys(STORM_PRESETS.hurricane.defaults));

export function isStormPresetId(id) {
  return Object.prototype.hasOwnProperty.call(STORM_PRESETS, id);
}

export function stormPresetChoices() {
  const out = {};
  for (const [id, p] of Object.entries(STORM_PRESETS)) out[id] = p.label;
  return out;
}

export function stormPresetDefaults(id) {
  const p = STORM_PRESETS[isStormPresetId(id) ? id : DEFAULT_STORM_PRESET];
  return { ...p.defaults };
}
