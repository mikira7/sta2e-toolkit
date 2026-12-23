/**
 * sta2e-toolkit | anomaly-eye.js
 *
 * Where a Spatial Anomaly's eye is, whether a move goes through it, and where
 * ships come out. Pure maths in canvas px, a leaf with NO IMPORTS.
 *
 * `geo` is anomalyGeometry's {cx, cy, half}; `cfg` is readAnomalyConfig's result.
 */

/** The eye's half-length as a share of the anomaly's: along it, then across. */
const EYE = { wormhole: [0.35, 0.35], rift: [0.6, 1], distortion: [0.35, 0.35], blackHole: [0.25, 0.25] };
const COLS = 5;

/**
 * The eye as an ellipse. Never smaller than half a grid square, or a token that
 * snaps to the grid could stop on a small one and miss it.
 */
export function eyeOf(geo, cfg, grid = 100) {
  const [along, across] = EYE[cfg.form] ?? EYE.wormhole;
  const a = (Number(cfg.angle) || 0) * Math.PI / 180;
  const least = grid * 0.5;
  return {
    x: geo.cx, y: geo.cy, cos: Math.cos(a), sin: Math.sin(a),
    rx: Math.max(least, geo.half * along), ry: Math.max(least, geo.half * across * (cfg.aspect ?? 1)),
  };
}

/** A point in the eye's own frame, where the eye is the unit circle. */
const _local = (eye, p) => {
  const dx = p.x - eye.x, dy = p.y - eye.y;
  return { x: (dx * eye.cos + dy * eye.sin) / eye.rx, y: (dy * eye.cos - dx * eye.sin) / eye.ry };
};

export function inEye(eye, p) {
  const q = _local(eye, p);
  return q.x * q.x + q.y * q.y <= 1;
}

/** Does a path of centre points that starts outside the eye pass through it? */
export function pathEntersEye(eye, points) {
  if (points.length < 2 || inEye(eye, points[0])) return false;
  for (let i = 1; i < points.length; i++) {
    const a = _local(eye, points[i - 1]), b = _local(eye, points[i]);
    const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len)) : 0;
    const x = a.x + dx * t, y = a.y + dy * t;
    if (x * x + y * y <= 1) return true;
  }
  return false;
}

/** Unit vector the mouth faces: 0 is up the map, 90 right. */
const _faces = cfg => {
  const a = (Number(cfg.tiltToward) || 0) * Math.PI / 180;
  return { x: Math.sin(a), y: -Math.cos(a) };
};

/** Where a ship is swallowed: a tilted wormhole's core is drawn down its throat. */
export function throatPoint(geo, cfg) {
  if (cfg.form !== "wormhole" || !(cfg.tilt > 0)) return { x: geo.cx, y: geo.cy };
  const f = _faces(cfg);
  const d = Math.sin(cfg.tilt * Math.PI / 180) * 0.5 * (cfg.depth ?? 0) * geo.half;   // coreDepth() in the shader
  return { x: geo.cx - f.x * d, y: geo.cy - f.y * d };
}

/**
 * Which way ships come out, as a canvas bearing in radians: the way a leaning
 * mouth faces, else toward the middle of the map, so nobody is put off its edge.
 */
export function exitHeading(geo, cfg, rect) {
  if (cfg.tilt > 5) { const f = _faces(cfg); return Math.atan2(f.y, f.x); }
  const dx = rect.x + rect.width / 2 - geo.cx, dy = rect.y + rect.height / 2 - geo.cy;
  return Math.hypot(dx, dy) < geo.half * 0.25 ? Math.PI / 2 : Math.atan2(dy, dx);
}

/**
 * Centre points clear of the mouth, one per ship, in rows across the way out.
 * @param {number[]} sizes   Each ship's larger side, px.
 */
export function exitPoints(geo, heading, sizes, rect) {
  const big = Math.max(1, ...sizes), step = big * 1.5;
  const fx = Math.cos(heading), fy = Math.sin(heading);
  return sizes.map((size, i) => {
    const row = Math.floor(i / COLS), inRow = Math.min(COLS, sizes.length - row * COLS);
    const out = geo.half + big * 0.75 + row * step, side = (i % COLS - (inRow - 1) / 2) * step;
    const h = size / 2;
    const clamp = (v, lo, len) => Math.max(lo + h, Math.min(lo + Math.max(len - h, h), v));
    return {
      x: clamp(geo.cx + fx * out - fy * side, rect.x, rect.width),
      y: clamp(geo.cy + fy * out + fx * side, rect.y, rect.height),
    };
  });
}
