/**
 * sta2e-toolkit | combat-hud-icons.js
 * Line icons for the console Combat HUD (24 x 24, stroked in currentColor).
 * Drawn for docs/combat-hud-mockups.html and copied from its sprite. A leaf
 * with no imports. The LCARS action ring draws the same set, so a task shows the
 * same icon on both surfaces: pick one through `taskIconId`, never a local map.
 */

const PATHS = {
  "assist": "<circle cx=\"9\" cy=\"12\" r=\"5.5\"/><circle cx=\"15\" cy=\"12\" r=\"5.5\"/><path d=\"M12 9.5v5M9.5 12h5\"/>",
  "direct": "<path d=\"M3 9l4-3v12l-4-3z\"/><path d=\"M7 7.5l5-2v13l-5-2\"/><path d=\"M15.5 9.5l5-2.5M15.5 12h6M15.5 14.5l5 2.5\"/>",
  "rally": "<path d=\"M6 21V3\"/><path d=\"M6 4h12l-3 4 3 4H6\"/><path d=\"M3 21h6\"/>",
  "trait": "<path d=\"M3 12.5L11.5 4H20v8.5L11.5 21z\"/><circle cx=\"15.5\" cy=\"8.5\" r=\"1.6\"/><path d=\"M8 13.5l2.5 2.5\"/>",
  "roll": "<path d=\"M12 2.5l8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z\"/><path d=\"M12 6.5l5 8.5H7z\"/><path d=\"M12 2.5v4M20.5 7.3L17 15M3.5 7.3L7 15M7 15l-3.5 1.7M17 15l3.5 1.7M7 15l5 6.5 5-6.5\"/>",
  "impulse": "<path d=\"M5 6l6 6-6 6M12 6l6 6-6 6\"/><path d=\"M2 12h1.5\"/>",
  "thrusters": "<rect x=\"9\" y=\"9\" width=\"6\" height=\"6\" rx=\"1\"/><path d=\"M12 6V2.5M10.3 4.2L12 2.5l1.7 1.7M12 18v3.5M10.3 19.8L12 21.5l1.7-1.7M6 12H2.5M4.2 10.3L2.5 12l1.7 1.7M18 12h3.5M19.8 10.3l1.7 1.7-1.7 1.7\"/>",
  "prepwarp": "<rect x=\"3\" y=\"8\" width=\"15\" height=\"8\" rx=\"4\"/><path d=\"M18 11h3v2h-3\"/><path d=\"M11.5 9.5l-2 3h3l-2 3\"/>",
  "warp": "<path d=\"M2 7h9M2 12h15M2 17h9\"/><path d=\"M13 7.5l8 4.5-8 4.5\"/>",
  "pattern": "<path d=\"M3 19l4-6 4 3 4-7\"/><path d=\"M12.5 8.5L15 9l.5-2.5\"/><circle cx=\"19\" cy=\"6\" r=\"3\"/><path d=\"M19 1.5v2M19 8.5v2M14.5 6h2M21.5 6h2\"/>",
  "evasive": "<path d=\"M4 20c0-6 8-4 8-9s-6-4-6-7\"/><path d=\"M12 11c0 5 8 3 8 9\"/><path d=\"M3.5 5.5L6 3.5l2.5 2\"/>",
  "maneuver": "<path d=\"M6 20V10a6 6 0 0 1 12 0v4\"/><path d=\"M14.5 11.5L18 15l3.5-3.5\"/>",
  "ram": "<path d=\"M2 12h11\"/><path d=\"M9 7.5l4.5 4.5L9 16.5\"/><path d=\"M17 3v18\"/><path d=\"M20 6l2-2M20.5 12h2.5M20 18l2 2\"/>",
  "damage": "<path d=\"M14.5 3.5a4.5 4.5 0 0 0-4.2 6.1L3.5 16.4a2 2 0 0 0 2.8 2.8l6.8-6.8a4.5 4.5 0 0 0 6.1-4.2l-2.7 2.7-2.6-.5-.5-2.6z\"/>",
  "transport": "<ellipse cx=\"12\" cy=\"20\" rx=\"7\" ry=\"1.8\"/><path d=\"M7 17V5M12 17V3M17 17V5\" stroke-dasharray=\"1.5 2.5\"/><path d=\"M12 7.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z\"/>",
  "regain": "<rect x=\"3\" y=\"7\" width=\"15\" height=\"10\" rx=\"1.5\"/><path d=\"M18 10.5h2.5v3H18\"/><path d=\"M10.5 9.5v5M8 12h5\"/>",
  "regen": "<path d=\"M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z\"/><path d=\"M15.5 10.5a3.5 3.5 0 1 1-1-2.5\"/><path d=\"M15 5.8v2.6h-2.6\"/>",
  "reroute": "<path d=\"M10 2.5L5 12h5l-2 9.5\"/><path d=\"M14 7h7M18 4l3 3-3 3\"/><path d=\"M14 16h5M17 13.5l2.5 2.5-2.5 2.5\"/>",
  "calweap": "<circle cx=\"10\" cy=\"12\" r=\"6.5\"/><circle cx=\"10\" cy=\"12\" r=\"1.5\"/><path d=\"M10 2.5v3M10 18.5v3M.5 12h3\"/><path d=\"M20 4v16\"/><path d=\"M18 9h4\"/>",
  "prepare": "<rect x=\"2.5\" y=\"7\" width=\"19\" height=\"10\" rx=\"5\"/><circle cx=\"16.5\" cy=\"12\" r=\"3\"/><path d=\"M6 12h4\"/>",
  "targeting": "<path d=\"M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><circle cx=\"12\" cy=\"12\" r=\".9\" fill=\"currentColor\"/>",
  "deffire": "<path d=\"M12 5l6 2.3v4.5c0 3.8-2.6 6.4-6 7.6-3.4-1.2-6-3.8-6-7.6V7.3z\"/><path d=\"M12 1v1.5M2.5 5l1.3.8M21.5 5l-1.3.8M1.5 13h1.8M20.7 13h1.8\"/>",
  "fire": "<path d=\"M12 2l2 6.5 6.5-2.5-4 5.5L22 15l-6.8.8L16 22l-4-5-4 5 .8-6.2L2 15l5.5-3.5-4-5.5L10 8.5z\"/>",
  "modulate": "<path d=\"M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z\"/><path d=\"M6.5 12c1.4-2.5 2.6-2.5 3.8 0s2.4 2.5 3.4 0 2.4-2.5 3.8 0\"/>",
  "tractor": "<circle cx=\"4\" cy=\"12\" r=\"2\"/><path d=\"M6 11l11-6M6 13l11 6\"/><circle cx=\"19\" cy=\"12\" r=\"3.5\"/><path d=\"M9 12h1.5M12.5 12h1.5\"/>",
  "phaser": "<path d=\"M2 18L20 5\"/><path d=\"M2 18L20 5\" stroke-width=\"4\" opacity=\".3\"/><circle cx=\"20.5\" cy=\"4.5\" r=\"2\"/><path d=\"M17 3.5l-1-1.5M22.5 7.5l1.5.5\"/>",
  "torpedo": "<circle cx=\"17\" cy=\"7\" r=\"3.5\"/><path d=\"M14.5 9.5L3 21M12.3 8.3L4 16.5M15.7 11.7L7.5 20\" opacity=\".6\"/><path d=\"M17 1.5v2M22.5 7h-2\"/>",
  "salvo": "<circle cx=\"18\" cy=\"6\" r=\"2.5\"/><circle cx=\"12\" cy=\"11\" r=\"2.5\"/><circle cx=\"18\" cy=\"15\" r=\"2.5\"/><path d=\"M10 13l-7 7M16 8l-5 5M16 17l-4 4\" opacity=\".6\"/>",
  "cloak": "<path d=\"M3 12c2.5-4 5.5-6 9-6s6.5 2 9 6c-2.5 4-5.5 6-9 6s-6.5-2-9-6z\" stroke-dasharray=\"2.5 2\"/><path d=\"M4 20L20 4\"/>",
  "calsens": "<path d=\"M4 13a8 8 0 0 0 9 7.5\"/><path d=\"M4.5 9.5l9 9\"/><path d=\"M9 14l6-6\"/><circle cx=\"16\" cy=\"7\" r=\"1.5\"/><path d=\"M20 3v8M18 6h4\"/>",
  "probe": "<path d=\"M9 15l6-6c2-2 4.5-2.5 6-3-.5 1.5-1 4-3 6l-6 6z\"/><circle cx=\"16.5\" cy=\"7.5\" r=\"1.2\"/><path d=\"M9 15l-3.5-1L9 10.5M12 18l1 3.5 3.5-3.5\"/><path d=\"M3 21l3-3M2.5 17.5L4.5 16M6.5 21.5L8 19.5\"/>",
  "reveal": "<path d=\"M2 12c2.5-4.5 6-7 10-7s7.5 2.5 10 7c-2.5 4.5-6 7-10 7s-7.5-2.5-10-7z\"/><circle cx=\"12\" cy=\"12\" r=\"3.2\"/>",
  "weakness": "<circle cx=\"10\" cy=\"10\" r=\"6.5\"/><path d=\"M15 15l6 6\"/><path d=\"M8 6.5l2 3-2 2 2.5 3\"/>",
  "sweep": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"4.5\" opacity=\".5\"/><path d=\"M12 12L18.4 5.6\"/><path d=\"M12 3a9 9 0 0 1 6.4 2.6L12 12z\" fill=\"currentColor\" opacity=\".25\" stroke=\"none\"/><circle cx=\"8\" cy=\"15\" r=\".9\" fill=\"currentColor\"/>",
  "override": "<path d=\"M4 8h14M14 4l4 4-4 4\"/><path d=\"M20 16H6M10 12l-4 4 4 4\"/>",
  "pass": "<path d=\"M5 5l9 7-9 7z\"/><path d=\"M18 5v14\"/>",
  "ready": "<path d=\"M6 3h12M6 21h12\"/><path d=\"M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9\"/>",
  "aim": "<circle cx=\"12\" cy=\"12\" r=\"7.5\"/><path d=\"M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6\"/>",
  "prone": "<circle cx=\"5\" cy=\"14\" r=\"2\"/><path d=\"M7.5 15.5h8l4 2M10 15.5l2-3h4\"/><path d=\"M2 20h20\"/>",
  "interact": "<path d=\"M9 11V4.5a1.5 1.5 0 0 1 3 0V10\"/><path d=\"M12 9.5a1.5 1.5 0 0 1 3 0V11M15 10.5a1.5 1.5 0 0 1 3 0V15c0 4-2.5 6.5-6 6.5-2.5 0-4-1.5-5.5-3.5L4 14.5a1.5 1.5 0 0 1 2.5-1.7L9 15\"/>",
  "attack": "<path d=\"M3 21l7-7\"/><path d=\"M8.5 15.5l-2-2 9-9 4-1-1 4z\"/><path d=\"M5 12l7 7\"/>",
  "firstaid": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"4\"/><path d=\"M12 7.5v9M7.5 12h9\"/>",
  "advantage": "<path d=\"M3 19l6-6 4 4 8-8\"/><path d=\"M15 9h6v6\"/>",
  "guard": "<path d=\"M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z\"/><path d=\"M12 7v10\"/>",
  "sprint": "<circle cx=\"15\" cy=\"4\" r=\"2\"/><path d=\"M7 21l3.5-6 3 2.5V22\"/><path d=\"M10.5 15l1.5-6.5 4 3 3.5.5M12 8.5L8 9.5l-2 3\"/><path d=\"M2 8h3M1 12h3\"/>",
  "stations": "<circle cx=\"12\" cy=\"12\" r=\"2.5\"/><circle cx=\"12\" cy=\"4\" r=\"1.6\"/><circle cx=\"19\" cy=\"8\" r=\"1.6\"/><circle cx=\"19\" cy=\"16\" r=\"1.6\"/><circle cx=\"12\" cy=\"20\" r=\"1.6\"/><circle cx=\"5\" cy=\"16\" r=\"1.6\"/><circle cx=\"5\" cy=\"8\" r=\"1.6\"/>",
  "weapons": "<circle cx=\"12\" cy=\"12\" r=\"8\"/><path d=\"M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5\"/><circle cx=\"12\" cy=\"12\" r=\"1\" fill=\"currentColor\"/>",
  "systems": "<rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"1.5\"/><rect x=\"9.5\" y=\"9.5\" width=\"5\" height=\"5\"/><path d=\"M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5\"/>",
  "status": "<path d=\"M2 12h4l2.5-6 4 12 3-9 2 3H22\"/>",
  "shield": "<path d=\"M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z\"/>",
  "power": "<path d=\"M13 2L5 13.5h6L10 22l8-11.5h-6z\"/>",
  // The action ring's own keys, drawn to match.
  "crew": "<circle cx=\"12\" cy=\"7\" r=\"4\"/><path d=\"M4 21.5v-1a8 8 0 0 1 16 0v1\"/><path d=\"M15.5 15.5l1 2-1 3.5-1-3.5z\"/>",
  "ship": "<ellipse cx=\"12\" cy=\"7\" rx=\"7\" ry=\"4.5\"/><path d=\"M12 11.5v3\"/><path d=\"M10 14.5h4l-.6 5h-2.8z\"/><path d=\"M10.5 16L6.5 18M13.5 16l4 2\"/><path d=\"M6.5 15v7M17.5 15v7\"/>",
  "station": "<path d=\"M8 2.5h8a1 1 0 0 1 1 1V11H7V3.5a1 1 0 0 1 1-1z\"/><path d=\"M4.5 11h15v3.5h-15z\"/><path d=\"M4.5 11V8.5M19.5 11V8.5\"/><path d=\"M12 14.5v4.5M7.5 21.5h9\"/>",
  "minor": "<circle cx=\"12\" cy=\"13.5\" r=\"7.5\"/><path d=\"M12 13.5V9.5M12 13.5l2.5 2\"/><path d=\"M9.5 2.5h5M12 2.5V6M18.2 7.3l1.6-1.6\"/>",
  "major": "<circle cx=\"12\" cy=\"12\" r=\"9.5\"/><path d=\"M13 5.5L8 13h4l-1 5.5 5-7.5h-4z\"/>",
  "comms": "<circle cx=\"12\" cy=\"10\" r=\"2\"/><path d=\"M12 12v9.5M8.5 21.5h7\"/><path d=\"M8.3 6.3a5.2 5.2 0 0 0 0 7.4M15.7 6.3a5.2 5.2 0 0 1 0 7.4M5.2 3.2a9.6 9.6 0 0 0 0 13.6M18.8 3.2a9.6 9.6 0 0 1 0 13.6\"/>",
  "hull": "<path d=\"M12 2.5L20.5 7v10L12 21.5 3.5 17V7z\"/><path d=\"M3.5 7L12 11.5 20.5 7M12 11.5v10\"/>",
};

/** Which icon each Combat HUD task wears, keyed by the action's `key`. */
const TASK_ICON = {
  "assist": "assist", "assist-command": "assist", "direct": "direct", "rally": "rally",
  "create-trait": "trait", "task-roll": "roll",
  "impulse": "impulse", "thrusters": "thrusters", "prepare-warp": "prepwarp", "warp": "warp",
  "attack-pattern": "pattern", "evasive-action": "evasive", "maneuver": "maneuver", "ram": "ram",
  "damage-control": "damage", "transport": "transport", "regain-power": "regain",
  "regen-shields": "regen", "reroute-power": "reroute",
  "calibrate-weapons": "calweap", "prepare": "prepare", "targeting-solution": "targeting",
  "defensive-fire": "deffire", "fire": "fire", "modulate-shields": "modulate",
  "tractor-beam": "tractor", "cloak": "cloak",
  "calibrate-sensors": "calsens", "launch-probe": "probe", "reveal": "reveal",
  "scan-for-weakness": "weakness", "sensor-sweep": "sweep",
  "override": "override", "pass": "pass", "ready": "ready",
  "ground-aim": "aim", "ground-prepare": "prepare", "ground-prone": "prone",
  "ground-interact": "interact", "ground-attack": "attack", "ground-assist": "assist",
  "ground-first-aid": "firstaid", "ground-create-advantage": "advantage",
  "ground-direct": "direct", "ground-guard": "guard", "ground-sprint": "sprint",
  "ground-task": "roll",
};

/** The icon id for a task key; the d20 for a task with no icon of its own. */
export function taskIconId(key) {
  return TASK_ICON[key] ?? "roll";
}

/** One icon as inline SVG markup, or "" for an unknown id. */
export function hudIcon(id, cls = "chx-i") {
  const body = PATHS[id];
  if (!body) return "";
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

export const HUD_ICON_IDS = Object.freeze(Object.keys(PATHS));
