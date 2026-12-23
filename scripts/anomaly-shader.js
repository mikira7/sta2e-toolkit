/**
 * sta2e-toolkit | anomaly-shader.js
 *
 * The Spatial Anomaly shader: one QuadMesh per Region, drawing one of three
 * forms (anomaly-presets.js). Built the way storm-shader.js is and for the same
 * reasons: a lazily made class, every uniform declared in `defaultUniforms`,
 * world alpha only through `_preRender`, premultiplied output, hashed noise
 * rather than the shared `Math.random` texture, and the storm's two-phase
 * flow-map clock (`stormClock`) for everything that streams or churns.
 *
 *  - **Wormhole.** A funnel seen from above: noise wound into a log spiral with
 *    the radius compressed (`pow(r, 0.75)`), so features shrink toward the
 *    middle as they would down a tunnel, streaming inward. Folds are lit by
 *    their slope toward the core, the walls darken down the throat, a bright lip
 *    runs round the mouth and ragged petals of cloud trail past it.
 *  - **Rift.** A jagged tear along the long axis: a wandering centreline and an
 *    uneven half-width, white-hot at the edge, another space (dark, streaming,
 *    starred) inside, cracks and glow outside. It opens lengthwise first, then
 *    parts.
 *  - **Distortion.** A sphere of churning energy: the noise is read through a
 *    sphere's bulge, with a bright limb and rings of distortion spreading out.
 *
 * **Tilt.** With `uTilt` set the anomaly leans in three dimensions, seen by an
 * orthographic eye straight above the map. The wormhole becomes a real funnel
 * (`funnelZ`), marched along the view ray for its first two walls, so the near
 * lip hides the throat behind it and the tail shows past the mouth at a steep
 * angle; each wall is then painted by the same flat `wormhole()`, and a second
 * march lays a thick volumetric cloud on the funnel's outer side (`coat`), which
 * from the side hides the throat and lets the core glow through. A rift grows
 * walls down to the space behind it. A distortion is a sphere turned on its
 * axis, with its rings lying in the tilted plane. At tilt 0 every path is the
 * flat one, unchanged.
 *
 * Coordinates: `p` is the turned frame in half-lengths of the long axis; `e` is
 * `p` with the short axis stretched back to round, divided by the aperture, so
 * the mouth is always near radius 0.7 and the Region's fit is radius 1.
 *
 * Never write pow() of a value that can be negative: it is undefined in GLSL.
 */

import { MAX_ARCS } from "./anomaly-aperture.js";

const VERT = `
attribute vec2 aVertexPosition;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
varying vec2 vUv;
void main() {
  vUv = aVertexPosition;
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
}
`;

// GLSL ES 1.00. No backticks in here: this is a JS template literal.
const FRAG = `
precision highp float;
varying vec2 vUv;

uniform sampler2D uMask;
uniform float uAlpha;
uniform vec2  uOrigin;     // world px of the quad's top-left
uniform vec2  uSize;       // world px of the quad
uniform vec2  uCenter;     // world px of the middle
uniform vec4  uFrame;      // [half-length px, aspect, cos, sin]
uniform float uForm;       // 0 wormhole, 1 rift, 2 distortion, 3 black hole
uniform float uPhase;      // rigid rotation, radians, 0..2pi
uniform float uDir;        // +1 clockwise on screen, -1 counter-clockwise
uniform vec4  uCycle;      // [phase 0 0..1, phase 1 0..1, unused, unused]
uniform vec4  uOffsets;    // noise offsets for phase 0 (xy) and phase 1 (zw)
uniform float uCycleT;     // seconds per flow-map phase
uniform float uOct;        // fBm octaves
uniform vec3  uRim;
uniform vec3  uBody;
uniform vec3  uCoreCol;
uniform vec3  uArcCol;
uniform vec4  uLook;       // [opacity, glow, core glow, core radius]
uniform vec4  uMotion;     // [twist, inflow, turbulence, raggedness]
uniform vec4  uShape;      // [throat, stars, flare, features across the radius]
uniform vec4  uWave;       // [pulse 0..1, ripple phase 0..1, ripples 0..1, cloud thickness 0..1]
uniform vec4  uAperture;   // [scale 0..1.05, strength 0..1, flash 0..1, wind-up 0..1]
uniform vec4  uTilt;       // [direction the mouth faces xy, tilt in radians, depth 0..1]
uniform vec4  uVortex;     // [twister 0..1, eye radius, eye open 0..1, 1 = fine detail]
uniform vec4  uJet;        // [reach 0..1, strength 0..1, churn clock s, bearing rad]
uniform vec2  uChaos;      // [instability 0..1, flicker -0.5..1]
uniform vec4  uArcs[${MAX_ARCS}]; // [x, y, direction, strength]

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbmN(vec2 p, float oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    if (float(i) >= oct) break;
    s += a * vnoise(p);
    n += a;
    p = m * p + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return s / n;
}
float fbm(vec2 p) { return fbmN(p, uOct); }
float ridge(float n, float k) { return pow(max(0.0, 1.0 - abs(2.0 * n - 1.0)), k); }

// What a form hands back, premultiplied: rgb may exceed a (light adds).
vec4 over(vec4 base, vec3 light) { return vec4(base.rgb + light, base.a); }

// The core: a white-hot disc, a halo falling off like a light, and a flare.
// Returns light; the caller adds it.
vec3 coreLight(vec2 q, float strength, float cr, float flare) {
  float r = length(q);
  float disc = 1.0 - smoothstep(cr * 0.35, cr, r);
  float halo = (cr * cr * 1.3) / (r * r + cr * cr * 0.6);
  float rays = exp(-abs(q.y) / (cr * 0.16)) * exp(-abs(q.x) / (cr * 5.0))
             + 0.6 * exp(-abs(q.x) / (cr * 0.16)) * exp(-abs(q.y) / (cr * 3.4));
  float fade = 1.0 - smoothstep(0.6, 1.0, r);
  float l = strength * (disc * 1.5 + halo * 0.75 + rays * flare) * fade;
  return mix(uCoreCol, vec3(1.0), clamp(disc * 0.8 + halo * 0.2, 0.0, 1.0)) * l;
}

// ── Wormhole ──
// One flow phase: x cloud, y the same a step nearer the core, z filaments,
// w the petals' edge.
vec4 funnelPhase(vec2 e, float r, float s, vec2 off) {
  float tl = (s - 0.5) * uCycleT;
  float th = atan(e.y, e.x);
  float ang = uDir * (uPhase + tl * 0.10 / (r + 0.25));
  float tw = -uDir * (uMotion.x * 2.4 + uAperture.w * 2.5);
  float zoom = exp(uMotion.y * tl * 0.07) * uShape.w;
  float ths = th - ang - tw * log(max(r, 0.03));
  vec2 dir = vec2(cos(ths), sin(ths));
  vec2 q = dir * pow(r, 0.75) * zoom + off;
  float w = fbmN(q * 0.8 + 11.0, 3.0);
  vec2 warp = (vec2(w, vnoise(q * 1.9 + 4.7)) - 0.5) * uMotion.z * 2.6;
  float n = fbm(q + warp);
  // The same wall a little further down the funnel, for the slope.
  float r2 = r * 0.92;
  float ths2 = th - ang - tw * log(max(r2, 0.03));
  float n2 = fbmN(vec2(cos(ths2), sin(ths2)) * pow(r2, 0.75) * zoom + off + warp, max(2.0, uOct - 2.0));
  // Fine streaks drawn out along the spiral: noise stretched down the radius.
  float fil = ridge(vnoise(dir * uShape.w * 2.6 + off + warp * 1.6 + r * 0.8), 5.0);
  float edge = vnoise(dir * 2.1 + off) * 0.65 + vnoise(dir * 5.3 + off) * 0.35;
  return vec4(n, n2, fil, edge);
}
vec4 wormhole(vec2 e, float w0) {
  float r = length(e);
  if (r > 1.25) return vec4(0.0);
  vec4 F = funnelPhase(e, r, uCycle.x, uOffsets.xy) * w0
         + funnelPhase(e, r, uCycle.y, uOffsets.zw) * (1.0 - w0);
  float n = F.x;
  // Petals: the mouth's outline wanders with angle and frays with the cloud.
  float rag = uMotion.w;
  float R0 = 0.80 + (F.w - 0.5) * 0.75 * rag;
  float veil = 1.0 - smoothstep(R0 - 0.20 - 0.12 * rag, R0 + 0.10, r + (n - 0.5) * 0.55 * rag);
  veil *= 1.0 - smoothstep(0.90, 1.04, r);

  // Folds lit from the core: a face falling away toward it is bright.
  float light = clamp(0.62 + (n - F.y) * 3.4, 0.12, 1.7);
  float cr = uLook.w;
  // The throat: walls darken going down, before the core lights the bottom.
  float deep = 1.0 - smoothstep(cr, 0.60, r);
  float shade = 1.0 - uShape.x * 0.92 * deep;

  float t = smoothstep(0.24, 0.62, r + (n - 0.5) * 0.42);
  vec3 col = mix(uBody, uRim, t);
  col *= (0.24 + 1.25 * smoothstep(0.22, 0.80, n)) * light * shade;
  // Sunlit-looking crests near white, so the cloud is not one flat hue.
  col += mix(col, vec3(1.0), 0.35) * smoothstep(0.58, 0.85, n) * light * 0.55 * shade;
  // The core's light on the walls round it.
  float onWall = uLook.z * cr * 1.7 / (r + cr);
  col += uCoreCol * onWall * (0.25 + 0.75 * n) * light * 0.75;

  float dens = veil * mix(1.0, smoothstep(0.18, 0.62, n), smoothstep(0.45, 0.95, r));
  float a = clamp(dens, 0.0, 1.0) * uLook.x;
  vec3 pre = col * a;

  // The lip and the streaks running down past it.
  float lq = (r - 0.60 - (F.w - 0.5) * 0.22 * rag) / 0.085;
  float lip = exp(-lq * lq) * (0.3 + 1.1 * n);
  pre += mix(uRim, vec3(1.0), 0.45) * (lip * 0.55 + F.z * 0.55 * (0.3 + 0.7 * smoothstep(0.1, 0.5, r)) * shade) * uLook.y * veil;
  // A haze of light past the edge.
  float haze = exp(-max(0.0, r - R0) * 7.0) * (1.0 - smoothstep(0.75, 1.0, r)) * (1.0 - veil);
  pre += uRim * haze * uLook.y * 0.28;
  return vec4(pre, a);
}

// The tail thins away to nothing, both its outside and whatever shows through it.
float tailFade(float r) { return smoothstep(0.015, 0.17, r); }
// The funnel's height over its own plane at radius r: a raised lip, then a
// flare that narrows into a long tail.
float funnelZ(float r) {
  float k = 1.0 - pow(min(r / 0.80, 1.0), 0.6);
  float q = (r - 0.74) / 0.16;
  return uTilt.w * (0.05 * exp(-q * q) - 0.95 * pow(k, 1.5));
}
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}

// ── Twister ──
// The other way to paint a wormhole: dark cloud drawn out into near-circular
// rings, wound up at the middle into a corkscrew that opens on a glowing eye.
const float WIND = 4.6;                     // how tightly the rings coil

// The coil leans WITH the spin, the opposite way to wormhole()'s: turning, it
// then draws inward like water down a drain, and unwinding (uAperture.w) turns it
// the same way. Leaning the other way the rings poured outward and were pulled back.

// The middle sways, as a twister's foot does; the rim stays put.
// Unsteady, it whips about: whole multiples of the phase, so it stays seamless.
vec2 foot() {
  return 0.085 * vec2(cos(uPhase), sin(uPhase))
       + 0.055 * uChaos.x * (vec2(cos(uPhase * 5.0 + 1.0), sin(uPhase * 4.0)) + vec2(sin(uPhase * 11.0), cos(uPhase * 9.0)) * 0.5);
}
vec2 sway(vec2 e) {
  return e - foot() * (1.0 - smoothstep(0.05, 0.75, length(e)));
}
// How far round the cloud has wound by l = log(r): loosening toward the rim,
// where it is torn cloud rather than rings.
float coilOf(float l, float wind) {
  float o = max(l + 0.95, 0.0);
  return wind * l - 1.35 * o * o;
}
// One flow phase: x cloud, y the same a step inward, z broad patches, w ribs.
vec4 ringPhase(vec2 e, float r, float s, vec2 off) {
  float tl = (s - 0.5) * uCycleT;
  float th = atan(e.y, e.x);
  float wind = WIND + uAperture.w * 2.0;
  float l = log(max(r, 0.02));
  // The middle turns much faster than the rim.
  float a = th - uDir * (uPhase + tl * 0.30 / (r + 0.22)) - uDir * coilOf(l, wind);
  float in_ = uMotion.y * tl * 0.06;
  float k = uShape.w * 0.46;
  // How fast it changes along l is what ends a streak: about a sixth of a turn.
  vec3 q = vec3(vec2(cos(a), sin(a)) * k, l * 4.2 + in_) + vec3(off, off.x);
  float w = vnoise3(q * 0.9 + 3.7) - 0.5;
  q += w * uMotion.z * vec3(1.3, 1.3, 1.6);
  // Finer cloud is smeared further round, like something moving.
  const vec3 F2 = vec3(2.3, 2.3, 1.5), F3 = vec3(5.4, 5.4, 2.6);
  float n = vnoise3(q) * 0.48 + vnoise3(q * F2 + 5.1) * 0.30;
  n += uOct > 4.0 ? vnoise3(q * F3 + 9.3) * 0.22 : 0.11;
  vec3 q2 = q + vec3(vec2(-sin(a), cos(a)) * k * -uDir * wind, 4.2) * -0.060;
  float n2 = vnoise3(q2) * 0.48 + vnoise3(q2 * F2 + 5.1) * 0.30 + 0.11;
  float rib = 0.5 + 0.5 * sin(3.0 * a + w * 5.0);
  // Broad patches of thick and thin cloud, hardly wound at all.
  float b = th - uDir * uPhase - uDir * 1.3 * l;
  float patch_ = vnoise3(vec3(vec2(cos(b), sin(b)) * 1.7, l * 1.6) + off.y) * 0.65
               + vnoise3(vec3(vec2(cos(b), sin(b)) * 4.6, l * 4.0) + off.x) * 0.35;
  return vec4(n, n2, patch_, rib);
}
vec4 twister(vec2 e0, float w0) {
  float r0 = length(e0);
  if (r0 > 1.25) return vec4(0.0);
  vec2 e = sway(e0);
  float r = length(e);
  float open = uVortex.z, big = uVortex.y;
  // The eye pushes the corkscrew outward as it opens, rather than erasing it.
  float re = big * open;
  float rs = max(r - re * 0.42 * (1.0 - smoothstep(re, re + 0.50, r)), 0.015);
  vec4 F = ringPhase(e, rs, uCycle.x, uOffsets.xy) * w0
         + ringPhase(e, rs, uCycle.y, uOffsets.zw) * (1.0 - w0);
  // Cross-fading two phases flattens the noise; stretch it back.
  float n = clamp((F.x - 0.5) * 1.35 + 0.45 + (F.z - 0.5) * 1.05, 0.0, 1.0);
  float coil = 1.0 - smoothstep(0.14, 0.46, rs);           // 1 in the corkscrew
  n = mix(n, clamp(F.w * 0.72 + n * 0.42 - 0.05, 0.0, 1.0), coil * 0.85);

  float rag = uMotion.w;
  float R0 = 0.88 - 0.16 * rag;
  float veil = 1.0 - smoothstep(R0 - 0.22, R0 + 0.14, r0 + (0.5 - F.z) * 0.75 * rag);
  veil *= 1.0 - smoothstep(0.88, 1.03, r0);

  // Each fold is lit from outside and shades the one within; one side of the
  // funnel catches more light than the other, which is what makes it a tube.
  vec2 dir = e / max(r, 0.001);
  float side = 0.5 + 0.5 * dot(dir, vec2(0.62, -0.78));
  float light = clamp(0.70 + (F.x - F.y) * 4.2, 0.18, 1.8) * mix(0.72, 1.30, side);
  vec3 deep = uRim * vec3(0.16, 0.13, 0.17);
  vec3 col = mix(deep, uRim * vec3(0.62, 0.62, 0.70), smoothstep(0.28, 0.86, n));
  col = mix(col, mix(uRim, vec3(1.0), 0.38), smoothstep(0.70, 1.0, n) * (0.25 + 0.65 * max(coil, side * 0.6)));
  // Violet drifts through the darker cloud.
  col *= mix(vec3(1.0), vec3(1.65, 0.82, 0.92), smoothstep(0.42, 0.25, F.z) * (1.0 - coil));
  col *= light * (1.0 + 0.55 * coil * F.w);
  // Down the middle it is dark until the eye lights it.
  col *= 1.0 - uShape.x * 0.75 * (1.0 - smoothstep(0.0, 0.16, rs)) * (1.0 - open);

  float dens = veil * mix(1.0, smoothstep(0.20, 0.58, n * 0.6 + F.z * 0.5), smoothstep(0.55, 0.95, r0));
  float a = clamp(dens, 0.0, 1.0) * uLook.x;
  vec3 pre = col * a * 1.25;
  // Thin bright threads along the rings.
  pre += mix(uRim, vec3(1.0), 0.4) * ridge(F.x, 9.0) * uLook.y * 0.13 * veil * (0.35 + 0.65 * side);

  // Dust caught up in it: specks on a polar lattice, turning with the cloud.
  if (uVortex.w > 0.5 && r > 0.08) {
    float th = atan(e.y, e.x) - uDir * (uPhase * 3.0);
    vec2 g = vec2(fract(th / 6.28318) * 420.0, log(r) * 78.0);
    vec2 c = floor(g);
    float h = hash12(c + 5.0);
    vec2 at = 0.22 + 0.56 * vec2(hash12(c + 31.0), hash12(c + 57.0));
    vec2 f = (g - c - at) * vec2(0.6, 1.0);
    pre += vec3(0.80, 0.86, 1.0) * step(0.80, h) * (1.0 - smoothstep(0.03, 0.22, length(f)))
         * fract(h * 37.0) * 0.8 * smoothstep(0.35, 0.65, F.z) * veil * smoothstep(0.10, 0.30, r) * (1.0 - smoothstep(0.55, 0.85, r)) * uLook.x;
  }

  // The eye. Its edge is the corkscrew's own ribs drawing back, a blade at a time.
  if (re > 0.002) {
    float slack = 1.0 - open;
    float ea = atan(e.y, e.x) - uDir * uPhase * 2.0 - uDir * (1.2 + 0.8 * slack) * log(max(r, 0.02));
    // Haze of its own: the cloud's noise all meets at the middle and shows as wedges.
    vec2 hz = e * 1.7 / max(big, 0.05);
    float mist = vnoise(hz + uOffsets.xy) * w0 + vnoise(hz + uOffsets.zw) * (1.0 - w0);
    // A blade lags behind the opening; none reaches past it, or it would shoot out
    // and be drawn back as it turned.
    float edge = re * (1.0 - (0.10 + 0.45 * slack) * (0.5 + 0.5 * sin(ea)) + (0.24 + 0.75 * uChaos.x) * (mist - 0.5));
    float in_ = 1.0 - smoothstep(edge * 0.55, edge * 1.22 + 0.02, r);
    // Soft tan light, with a brighter place low on one side and faint loops in it.
    vec2 spot = e - vec2(0.20, 0.42) * re;
    float glow = exp(-dot(spot, spot) / (big * big * 0.045 + 0.0004));
    float beam = exp(-dot(spot, spot) / (big * big * 0.55 + 0.0004));
    float x = r / max(re, 0.01);
    vec3 eye = mix(uBody * 0.78, uBody * vec3(0.36, 0.35, 0.40), smoothstep(0.45, 1.15, x));
    eye *= 0.72 + 0.45 * mist;
    eye = mix(eye, uCoreCol * 1.02, clamp(beam * 0.46, 0.0, 1.0));
    eye += uCoreCol * glow * uLook.z * (0.45 + 0.25 * uWave.x);
    float lp = length(e - vec2(0.10, -0.12) * re) / max(re, 0.01) + (mist - 0.5) * 0.45;
    eye += uCoreCol * (exp(-abs(lp - 0.62) / 0.07) * 0.07 + exp(-abs(lp - 0.90) / 0.08) * 0.06);
    pre = mix(pre, eye * uLook.x, in_);
    a = mix(a, uLook.x, in_);
    // Its light on the folds round it.
    float spill = (1.0 - in_) * exp(-max(r - re, 0.0) / (0.05 + 0.10 * open)) * open;
    pre += mix(uBody, uCoreCol, 0.4) * spill * (0.12 + 0.55 * n) * uLook.z * 0.75 * veil;
  }
  // A haze of light past the edge.
  float haze = exp(-max(0.0, r0 - R0) * 7.0) * (1.0 - smoothstep(0.75, 1.0, r0)) * (1.0 - veil);
  pre += uRim * haze * uLook.y * 0.14;
  return vec4(pre, a);
}
// The painted funnel, whichever way it is painted.
vec4 paint(vec2 e, float w0) {
  // Unsteady space bends the whole funnel out of round, never the same way twice.
  if (uChaos.x > 0.001) {
    float t = uJet.z * 0.10472;                             // a turn a minute, so ten whole ones in the clock
    vec2 at = 4.5 * vec2(cos(t), sin(t));
    vec2 q = e * 1.45 + at, q2 = e * 3.3 - at * 1.9;
    vec2 k = vec2(vnoise(q + 3.0), vnoise(q + 17.0)) - 0.5 + 0.22 * (vec2(vnoise(q2 + 7.0), vnoise(q2 + 29.0)) - 0.5);
    e += k * 0.36 * uChaos.x * smoothstep(0.0, 0.45, length(e));
  }
  if (uVortex.x <= 0.001) return wormhole(e, w0);
  vec4 t = twister(e, w0);
  return uVortex.x >= 0.999 ? t : mix(wormhole(e, w0), t, uVortex.x);
}

// How far down the axis the core sits.
float coreDepth() { return uTilt.w * 0.50; }


// The cloud the funnel is made of: a thick coat on its outer side. x density,
// y the noise there, z how far outside the coat this is. The coat turns rigidly with the spin; its billows are drawn
// out along the same spiral as the painted wall.
vec3 coat(vec2 xy, float h, bool fine) {
  float r = length(xy);
  // Distance off the wall, < 0 outside: from how far it is straight up (b) and
  // straight across (a). The wall is far too steep down the tail to use its slope.
  float b = funnelZ(r) - h;
  float k = clamp(-h / max(0.95 * uTilt.w, 0.01), 0.0, 1.0);
  float a = r - 0.80 * pow(1.0 - pow(k, 0.6667), 1.6667);
  float s = -b;
  if (a * b > 0.0 && k > 0.0) s = -b * abs(a) / sqrt(a * a + b * b);
  float T = uWave.w * (0.30 - 0.12 * smoothstep(0.55, 1.0, r)) * (1.0 - 0.60 * k * k);
  float away = max(s, -T - s);
  if (away > 0.0) return vec3(0.0, 0.0, away);
  float ang = atan(xy.y, xy.x) - uDir * uPhase + uDir * (1.0 - 2.0 * uVortex.x) * (uMotion.x * 2.4 + uAperture.w * 2.5) * log(max(r, 0.08));
  // Many features round it and few along the spiral: long torn strands.
  vec3 q = vec3(vec2(cos(ang), sin(ang)) * (0.42 + 0.55 * r), h * 1.2 + r * 0.45) * uShape.w * 2.5 + 7.0;
  q.xy += (vnoise3(q * 0.8 + 2.7) - 0.5) * uMotion.z * 1.5;
  float n = vnoise3(q) * 0.50 + vnoise3(q * 2.1 + 5.3) * 0.30;
  n += fine ? vnoise3(q * 4.6 + 9.1) * 0.20 : 0.10;
  n = smoothstep(0.24, 0.76, n);
  float shell = smoothstep(-T, -T * 0.25, s);
  float d = smoothstep(0.0, 0.30, shell * 1.25 - (1.0 - n) * (0.80 + 0.35 * uMotion.z));
  d *= 1.0 - smoothstep(0.66, 1.0, r + (n - 0.5) * 0.5 * uMotion.w);     // frays at the rim
  d *= smoothstep(-0.98, -0.62, h / max(uTilt.w, 0.01) + (n - 0.5) * 0.4);   // and down the tail
  return vec3(d, n, 0.0);
}

// The funnel leaning. A point at height h on the view ray lies over plane
// position e - g * h. occ is how much of the core the nearer wall hides.
vec4 wormholeTilted(vec2 e, vec2 g, float w0, out float occ) {
  occ = 0.0;
  // Only the stretch of the ray inside the funnel's own cylinder.
  float A = dot(g, g), B = dot(e, g), C = dot(e, e) - 1.12;
  float D = B * B - A * C;
  if (D <= 0.0) return vec4(0.0);
  D = sqrt(D);
  float hi = min((B + D) / A, uTilt.w * 0.06 + 0.002), lo = max((B - D) / A, -uTilt.w * 1.0 - 0.05);
  if (hi <= lo) return vec4(0.0);
  float dh = (hi - lo) / 44.0;
  float h = hi, f = h - funnelZ(length(e - g * h));
  float h1 = 9.0, h2 = 9.0, s1 = 1.0, s2 = 1.0;
  for (int i = 0; i < 44; i++) {
    float hn = h - dh;
    float fn = hn - funnelZ(length(e - g * hn));
    if (f * fn < 0.0) {
      float a = h, b = hn, fa = f;
      for (int j = 0; j < 6; j++) {
        float m = 0.5 * (a + b), fm = m - funnelZ(length(e - g * m));
        if (fa * fm < 0.0) b = m; else { a = m; fa = fm; }
      }
      if (h1 > 8.0) { h1 = 0.5 * (a + b); s1 = f; }
      else { h2 = 0.5 * (a + b); s2 = f; break; }
    }
    h = hn; f = fn;
  }
  // How much the coat replaces the bare outside wall. It grows with the lean, as
  // face on it is out of sight behind the painted cloud.
  float body = smoothstep(0.10, 0.60, uTilt.z) * smoothstep(0.0, 0.25, uWave.w);
  // A bare wall seen from outside the funnel (s < 0) is in its own shade.
  vec4 a1 = vec4(0.0), a2 = vec4(0.0);
  float seen = 1.0;
  if (h1 < 8.0) {
    a1 = paint(e - g * h1, w0);
    if (s1 < 0.0) { seen = tailFade(length(e - g * h1)) * (1.0 - body); a1 *= vec4(vec3(0.62), 1.0) * seen; }
    if (h2 < 8.0 && a1.a < 0.98 && seen > 0.0) {
      a2 = paint(e - g * h2, w0) * seen;
      if (s2 < 0.0) a2 *= vec4(vec3(0.62), 1.0) * tailFade(length(e - g * h2)) * (1.0 - body);
    }
  }
  if (body <= 0.0) {
    occ = a1.a * smoothstep(0.0, 0.15, h1 + coreDepth());
    return a1 + a2 * (1.0 - a1.a);
  }

  // Front to back down the ray: the coat, with each painted wall let in at its
  // own height.
  // Short steps inside the coat, long ones over the empty throat and beyond.
  bool low = uOct < 4.0;
  float dl = low ? 0.040 : 0.020;
  float perH = 1.0 / sqrt(1.0 + A);
  float along = hi - dl * perH * hash12(gl_FragCoord.xy);
  vec2 ahead = g / sqrt(A);
  float grain = hash12(gl_FragCoord.xy + 17.0);
  vec4 o = vec4(0.0);
  float w1 = 1.0, w2 = 1.0;
  for (int i = 0; i < 88; i++) {
    if ((low && i > 40) || along < lo || o.a > 0.985) break;
    if (w1 > 0.5 && along < h1) { if (h1 < 8.0) o += a1 * (1.0 - o.a); w1 = 0.0; }
    if (w2 > 0.5 && along < h2) { if (h2 < 8.0) o += a2 * (1.0 - o.a); w2 = 0.0; }
    vec2 xy = e - g * along;
    vec3 d = coat(xy, along, true);
    if (d.x > 0.003) {
      float r = length(xy);
      // Lit from the eye's side, and from the core within.
      float up = low ? 0.45 : coat(xy - ahead * 0.045, along + 0.045, false).x;
      float light = (0.20 + 1.35 * d.y * d.y) * (1.12 - 0.58 * up);
      // The rim's colour above, the inner colour down the tail and wherever the
      // core shines through. Blended, never added: added, blue and gold go white.
      float cd = length(vec3(xy, along + coreDepth()));
      float shine = clamp(uLook.z * 0.030 / (cd * cd + 0.030) - 0.08, 0.0, 1.0);
      // A twister keeps its own colour outside; its eye only warms the tail.
      float warm = 1.0 - 0.75 * uVortex.x;
      shine *= warm;
      vec3 col = mix(uRim * mix(1.0, 0.72, uVortex.x), uBody, warm * smoothstep(0.38, 0.95, -along / max(uTilt.w, 0.01) + (d.y - 0.5) * 0.45));
      col = mix(col, uBody * 0.95 + uCoreCol * 0.45, shine * 0.85);
      col = mix(col, vec3(1.0), 0.40 * smoothstep(0.65, 1.0, d.y)) * light;
      col *= 1.0 + shine * 0.7;
      float k = (1.0 - exp(-d.x * dl * 26.0)) * body * uLook.x;
      o += vec4(col * k, k) * (1.0 - o.a);
    }
    // Only what lies on the near side, above the core, hides it.
    occ = max(occ, o.a * smoothstep(0.0, 0.05, along + coreDepth()) * (1.0 - smoothstep(-0.10, 0.02, dot(xy, ahead))));
    grain = fract(grain + 0.618);
    along -= max(dl * (0.75 + 0.5 * grain), min(d.z * 0.4, 0.2)) * perH;
  }
  // Whatever the march stopped short of.
  if (w1 > 0.5 && h1 < 8.0) o += a1 * (1.0 - o.a);
  if (w2 > 0.5 && h2 < 8.0) o += a2 * (1.0 - o.a);
  return o;
}

// ── Jet ──
// The plume thrown out of the throat as the mouth opens, then drawn back in. It
// climbs the funnel's axis toward the eye above, bending over a little so that
// it reads as a plume even seen from straight on.
// Many steps with a little jitter: few steps show as slices, and few with full
// jitter as sand, since the strands turn fast along it.
// p: round screen space at this aperture. base: where the throat's foot is.
// up: how the axis lies on the screen.
vec4 jetPlume(vec2 p, vec2 base, vec2 up, float occ) {
  float reach = uJet.x;
  vec2 bend = 0.794 * vec2(cos(uJet.w), sin(uJet.w)) * (1.0 - 0.75 * length(up));
  float count = uOct < 4.0 ? 30.0 : 64.0;
  vec4 o = vec4(0.0);
  float dith = 0.5 + 0.85 * (hash12(gl_FragCoord.xy + 3.0) - 0.5);
  // From the tip, nearest the viewer, down to the throat.
  for (int i = 0; i < 64; i++) {
    if (o.a > 0.97 || float(i) >= count) break;
    float f = 1.0 - (float(i) + dith) / count;               // 1 the tip, 0 the foot
    float h = f * reach;
    float th = 6.0 * h - uDir * (uPhase * 3.0 + uJet.z * 1.6);
    vec2 c = base + up * h * 0.88 + bend * h * h + vec2(cos(th), sin(th)) * 0.035 * smoothstep(0.0, 0.4, h);
    // Narrow at the foot, swelling to a rolling head.
    float w = 0.055 + 0.13 * h + 0.09 * smoothstep(0.40, 0.85, f) * reach;
    vec2 d = (p - c) / w;
    float r = length(d);
    if (r > 1.45) continue;
    // Strands wound round it like a rope: many across, few along.
    float a = atan(d.y, d.x) - uDir * (h * 5.0 + r * 1.6 + uJet.z * 2.2);
    vec3 q = vec3(vec2(cos(a), sin(a)) * (0.5 + r) * 1.5, h * 2.2 - uJet.z * 0.9);
    float n = vnoise3(q * 1.3) * 0.58 + vnoise3(q * vec3(2.9, 2.9, 1.8) + 4.0) * 0.42;
    n = clamp((n - 0.5) * 1.6 + 0.5, 0.0, 1.0);
    float dens = smoothstep(0.0, 0.55, 1.0 - r + (n - 0.55) * 1.0) * smoothstep(1.0, 0.86, f);
    if (dens <= 0.002) continue;
    float light = clamp(0.62 + 0.55 * n + 0.45 * dot(d, vec2(0.62, -0.78)), 0.25, 1.7);
    vec3 col = mix(uRim * vec3(0.16, 0.18, 0.28), uRim, smoothstep(0.15, 0.62, n));
    col = mix(col, mix(uRim, vec3(1.0), 0.60) * 1.2, smoothstep(0.62, 0.95, n)) * light;
    // Lit from the throat it came out of.
    col = mix(col, uCoreCol * (0.5 + 0.8 * n), 0.65 * exp(-h * 9.0));
    float k = 1.0 - exp(-dens * 13.0 / count);
    k *= 1.0 - 0.95 * occ * (1.0 - smoothstep(0.0, 0.35, h));
    o += vec4(col * k, k) * (1.0 - o.a);
  }
  return o * uJet.y * smoothstep(0.0, 0.10, reach) * uLook.x;
}

// ── Rift ──
vec2 riftLine(float x, float s, vec2 off) {
  float tl = (s - 0.5) * uCycleT;
  vec2 o = off + vec2(0.0, tl * 0.09 * (0.3 + uMotion.z));
  float rag = uMotion.w;
  float c = (vnoise(vec2(x * 1.7, 3.0) + o * 0.13) - 0.5) * 0.75
          + (vnoise(vec2(x * 6.0, 9.0) + o * 0.4) - 0.5) * 0.42 * rag
          + (vnoise(vec2(x * 19.0, 17.0) + o) - 0.5) * 0.16 * rag;
  float w = mix(0.8, 0.30 + 1.0 * vnoise(vec2(x * 4.2, 31.0) + o * 0.5), rag);
  return vec2(c, w);
}
// [signed distance to the tear, offset from its middle, half-width]
vec3 riftEdge(vec2 p, float len, float part, float w0) {
  float ax = abs(p.x / len);
  vec2 L = riftLine(p.x, uCycle.x, uOffsets.xy) * w0 + riftLine(p.x, uCycle.y, uOffsets.zw) * (1.0 - w0);
  float taper = pow(max(0.0, 1.0 - ax * ax), 0.75);
  float hw = 0.40 * taper * part * L.y;
  float yy = p.y / uFrame.y - L.x * (0.35 + 0.65 * taper) * 0.7;
  return vec3(abs(yy) - hw, yy, hw);
}
// sh: how far the tear's floor is shifted from its mouth, in p.
vec4 rift(vec2 p, vec2 sh, float w0) {
  float asp = uFrame.y;
  float open = clamp(uAperture.x, 0.0, 1.1);
  // Lengthwise first, then it parts.
  float len = 0.94 * smoothstep(0.0, 0.6, open);
  float part = smoothstep(0.22, 1.0, open) + max(0.0, open - 1.0);
  if (len < 0.01) return vec4(0.0);
  float x = p.x / len, y = p.y / asp;
  float ax = abs(x);
  float tip = 1.0 - smoothstep(0.86, 1.0, ax);
  // The glow and cracks fade out on an ellipse, never on the tear's own box.
  float side = 1.0 - smoothstep(0.30, 1.0, length(vec2(ax * ax * 0.95, y)));
  // Two offsets of the same line, cross-faded; the offsets only shift slowly.
  float taper = pow(max(0.0, 1.0 - ax * ax), 0.75);
  vec3 E = riftEdge(p, len, part, w0);
  float d = E.x, yy = E.y, hw = E.z;                        // d < 0 inside

  // The cloud both sides, streaming along the tear and in toward it.
  float k = uShape.w;
  float t0 = (uCycle.x - 0.5) * uCycleT, t1 = (uCycle.y - 0.5) * uCycleT;
  vec2 q = vec2(p.x, yy * asp) * k * 1.5;
  vec2 fl = vec2(uDir * (0.12 + uMotion.y * 0.10), 0.0);
  vec2 q0 = q * vec2(0.8, 1.7) + fl * t0 + uOffsets.xy, q1 = q * vec2(0.8, 1.7) + fl * t1 + uOffsets.zw;
  float wa = fbmN(q0 * 0.7, 3.0) * w0 + fbmN(q1 * 0.7, 3.0) * (1.0 - w0);
  vec2 warp = (vec2(wa, 1.0 - wa) - 0.5) * uMotion.z * 2.2;
  float n = fbm(q0 + warp) * w0 + fbm(q1 + warp) * (1.0 - w0);

  // Inside: another space, darker toward its middle.
  float inside = 1.0 - smoothstep(-0.02, 0.012, d);
  // Tilted, look down past the mouth: the sight line meets a wall part of the
  // way (wt), or reaches the space beyond, shifted.
  float wt = 1.0, wall = 0.0;
  vec3 F = E;
  vec2 deep = p;
  if (inside > 0.0 && dot(sh, sh) > 0.00001) {
    for (int i = 1; i <= 7; i++) {
      float t = float(i) / 7.0;
      vec3 G = riftEdge(p + sh * t, len, part, w0);
      if (G.x > 0.0) { wt = t - G.x / max(G.x - F.x, 0.0001) / 7.0; wall = 1.0; break; }
      F = G;
    }
    deep = p + sh;
  }
  float depth = clamp(-F.x / max(F.z, 0.001), 0.0, 1.0);
  vec3 other = mix(uBody, uRim, smoothstep(0.45, 0.8, n) * 0.55) * (0.25 + 1.6 * smoothstep(0.3, 0.75, n));
  other *= 1.0 - uShape.x * 0.88 * smoothstep(0.0, 0.7, depth);
  other += uCoreCol * uLook.z * exp(-(F.y * F.y) / (uLook.w * uLook.w * 0.9 + 0.0005)) * taper * (0.55 + 0.7 * n) * 1.2;
  if (uShape.y > 0.0) {
    vec2 g = deep * uFrame.x / max(5.0, uFrame.x * 0.022);
    vec2 cell = floor(g);
    float h = hash12(cell + 71.0);
    vec2 at = 0.25 + 0.5 * vec2(hash12(cell + 7.0), hash12(cell + 23.0));
    float st = step(1.0 - uShape.y * 0.35, h) * (1.0 - smoothstep(0.05, 0.28, length(fract(g) - at)));
    other += vec3(1.0) * st * (0.35 + 0.65 * hash12(cell + 41.0)) * smoothstep(0.05, 0.35, depth);
  }
  if (wall > 0.5) {
    // Torn cloud, lit by the edge above and sinking into the dark.
    vec3 w = mix(mix(uRim, vec3(1.0), 0.35), uBody * 0.7, smoothstep(0.0, 0.75, wt));
    w *= (0.22 + 1.25 * smoothstep(0.25, 0.75, n)) * mix(1.15, 0.45, wt);
    other = mix(w, other, smoothstep(0.75, 1.0, wt));
  }
  float a = inside * tip * uLook.x;
  vec3 pre = other * a;

  // The torn edge, white hot, and the glow it throws.
  float ad = abs(d);
  float line = exp(-ad / 0.022) * (0.6 + 0.9 * n);
  float hot = exp(-ad / 0.075);
  float reach = 0.10 + 0.34 * uLook.y;
  float glow = exp(-max(d, 0.0) / reach) * (0.25 + 1.0 * smoothstep(0.25, 0.75, n));
  float beat = tip * (0.25 + 0.75 * part) * (0.8 + 0.3 * uWave.x);
  float live = beat * side;
  pre += mix(uRim, vec3(1.0), 0.75) * line * beat * 1.25;
  pre += mix(uRim, uCoreCol, 0.25) * hot * beat * 0.55 * (0.4 + 0.6 * uLook.y);
  float gl = glow * live * uLook.y * (1.0 - inside);
  pre += uRim * gl * 0.75;
  a = max(a, clamp(gl * 0.35 + line * beat * 0.6, 0.0, 1.0));
  // Cracks running out into ordinary space.
  float crack = ridge(n, 22.0) * exp(-max(d, 0.0) / 0.30) * (1.0 - inside) * uMotion.w * live;
  pre += mix(uRim, vec3(1.0), 0.5) * crack * 0.8;
  return vec4(pre, a);
}

// ── Distortion ──
// b: the way the sphere's pole leans, in its own frame.
vec4 distortion(vec2 e, vec2 b, float w0) {
  float r = length(e);
  if (r > 1.02) return vec4(0.0);
  float ball = 0.70 * (0.98 + 0.04 * uWave.x);
  float th = atan(e.y, e.x);
  float t0 = (uCycle.x - 0.5) * uCycleT, t1 = (uCycle.y - 0.5) * uCycleT;
  // Read the noise through a sphere's bulge.
  float z = sqrt(max(0.0, 1.0 - min(r / 0.86, 1.0) * min(r / 0.86, 1.0)));
  // Distance from the pole, as the flat reading measures it.
  float rp = r, span = r / (0.55 + 0.6 * z);
  if (uTilt.z > 0.001) {
    // This point of the sphere, in the frame of its own leaning axis.
    float ct = cos(uTilt.z), st = sin(uTilt.z);
    vec2 s = e / max(r, 0.0001) * sqrt(max(0.0, 1.0 - z * z));
    float along = dot(s, b);
    float zb = along * st + z * ct;
    vec2 xb = s + b * (along * ct - z * st - along);
    float sn = length(xb);
    th = atan(xb.y, xb.x);
    rp = zb > 0.0 ? 0.86 * sn : 0.86;
    // Past the equator, carry on at the same rate instead of running away.
    span = 0.86 * (zb > 0.0 ? sn / (0.55 + 0.6 * zb) : 1.818 + 1.98 * asin(clamp(-zb, 0.0, 1.0)));
  }
  float sw = th - uDir * uPhase + uDir * (uMotion.x * 2.0 + uAperture.w * 2.0) * (1.0 - rp);
  vec2 q = vec2(cos(sw), sin(sw)) * span * uShape.w * 1.5;
  float z0 = exp(uMotion.y * t0 * 0.05), z1 = exp(uMotion.y * t1 * 0.05);
  vec2 q0 = q * z0 + uOffsets.xy, q1 = q * z1 + uOffsets.zw;
  float wa = fbmN(q0 * 0.7 + t0 * 0.05, 3.0) * w0 + fbmN(q1 * 0.7 + t1 * 0.05, 3.0) * (1.0 - w0);
  float wb = vnoise(q0 * 1.3 + 8.0 - t0 * 0.07) * w0 + vnoise(q1 * 1.3 + 8.0 - t1 * 0.07) * (1.0 - w0);
  vec2 warp = (vec2(wa, wb) - 0.5) * uMotion.z * 3.6;
  float n = fbm(q0 + warp) * w0 + fbm(q1 + warp) * (1.0 - w0);
  float n2 = fbmN(q0 + warp + (e / max(r, 0.05)) * 0.22, 3.0) * w0 + fbmN(q1 + warp + (e / max(r, 0.05)) * 0.22, 3.0) * (1.0 - w0);
  float lit = clamp(0.7 + (n - n2) * 3.0, 0.2, 1.6);

  float R = ball + (wa - 0.5) * 0.42 * uMotion.w;
  float in_ = 1.0 - smoothstep(R - 0.06 - 0.10 * uMotion.w, R + 0.02, r);
  vec3 col = mix(uBody, uRim, smoothstep(0.32, 0.68, wa + (r - 0.35) * 0.45));
  col *= (0.15 + 1.5 * smoothstep(0.25, 0.8, n)) * lit;
  col *= 1.0 - uShape.x * 0.85 * (1.0 - smoothstep(0.05, 0.55, r));
  float a = in_ * (0.30 + 0.70 * smoothstep(0.25, 0.65, n)) * uLook.x;
  vec3 pre = col * a;
  // Veins of energy through it, and the limb catching the light.
  pre += mix(uRim, vec3(1.0), 0.5) * ridge(wa, 12.0) * in_ * uLook.y * 0.55;
  float lq = (r - R + 0.05) / 0.055;
  pre += mix(uRim, vec3(1.0), 0.35) * exp(-lq * lq) * uLook.y * (0.25 + 0.75 * n) * 0.8;
  float haze = exp(-max(0.0, r - R) * 9.0) * (1.0 - in_) * (1.0 - smoothstep(0.8, 1.0, r));
  pre += uRim * haze * uLook.y * 0.35;
  return vec4(pre, a);
}

// ── Black hole ──
// Lengths here are in Schwarzschild radii: the horizon is at 1, light can circle
// at 1.5, and the shadow is 2.6 across its radius.
// The disc where a sight line meets it. at: the point; n: the disc's axis;
// rd: the way the light was travelling, looked at backwards.
vec4 disc(vec3 at, vec3 n, vec3 rd, float rin, float rout, float w0) {
  float r = length(at);
  if (r < rin * 0.92 || r > rout) return vec4(0.0);
  vec3 u = normalize(cross(n, vec3(0.0, 1.0, 0.0))), v = cross(n, u);
  float th = atan(dot(at, v), dot(at, u));
  float l = log(r / rin);
  // Inner gas laps the outer many times over; the two phases hide the winding up.
  float w = 1.5 / pow(r / rin, 1.5);
  vec2 cl = uDir * (uPhase + (uCycle.xy - 0.5) * uCycleT * w);
  float wind = uDir * (2.0 + 6.0 * uMotion.x) * l;
  float n1 = 0.0;
  for (int i = 0; i < 2; i++) {
    float a = th - (i == 0 ? cl.x : cl.y) + wind;
    vec2 off = i == 0 ? uOffsets.xy : uOffsets.zw;
    float in_ = uMotion.y * ((i == 0 ? uCycle.x : uCycle.y) - 0.5) * uCycleT * 0.10;
    vec3 q = vec3(vec2(cos(a), sin(a)) * uShape.w * 0.45, l * uShape.w * 1.5 + in_) + vec3(off, off.y);
    q += (vnoise3(q * 0.8 + 5.0) - 0.5) * uMotion.z * 1.4;
    float k = vnoise3(q) * 0.45 + vnoise3(q * vec3(2.1, 2.1, 2.6)) * 0.33;
    k += uOct > 4.0 ? vnoise3(q * vec3(4.2, 4.2, 7.0)) * 0.22 : 0.11;
    n1 += k * (i == 0 ? w0 : 1.0 - w0);
  }
  n1 = clamp((n1 - 0.5) * (1.3 + uMotion.z) + 0.5, 0.0, 1.0);
  float x = clamp((r - rin) / (rout - rin), 0.0, 1.0);
  // White hot at the inner edge, cooling outward.
  float heat = pow(1.0 - x, 2.2);
  vec3 col = mix(uRim, uBody, smoothstep(0.05, 0.42, heat + (n1 - 0.5) * 0.25));
  col = mix(col, uCoreCol, smoothstep(0.50, 1.05, heat + (n1 - 0.5) * 0.35));
  col *= (0.10 + 1.25 * n1 * n1 + 0.25 * n1) * (0.32 + 1.55 * heat * (0.35 + uLook.z)) * (0.9 + 0.2 * uWave.x);
  // The side turning toward the eye is brighter, and the other dimmer.
  vec3 vel = uDir * cross(n, at / r) * sqrt(0.5 / max(r - 1.0, 0.6));
  float dop = 1.0 / max(1.0 + dot(vel, rd), 0.25);
  col *= min(dop * dop * sqrt(dop), 4.0);
  float edge = smoothstep(rin * 0.92, rin * 1.06, r) * (1.0 - smoothstep(0.55 - 0.25 * uMotion.w, 1.0, x + (0.5 - n1) * 0.55 * uMotion.w));
  float a = edge * mix(0.96, smoothstep(0.10, 0.55, n1), smoothstep(0.0, 0.7, x));
  return vec4(col * a, a);
}
// The sight line is followed as light really bends, so the far side of a leaning
// disc shows over and under the shadow, and the ring of trapped light appears by
// itself. The map behind cannot be bent, so stars of its own are drawn there.
vec4 blackHole(vec2 es, vec2 lean, float w0) {
  float shadow = max(uLook.w, 0.08), rs = shadow / 2.598;
  float rin = 2.7, rout = max(0.97 / rs, rin * 1.6), far = rout * 1.04;
  vec2 b = es / rs;
  float bb = dot(b, b);
  if (bb > far * far) return vec4(0.0);
  vec3 n = vec3(lean * sin(uTilt.z), cos(uTilt.z));
  vec3 x = vec3(b, sqrt(far * far - bb)), d = vec3(0.0, 0.0, -1.0);
  float h2 = bb, side = dot(x, n), seen = 0.0;
  bool fell = false;
  vec4 o = vec4(0.0);
  for (int i = 0; i < 110; i++) {
    float r = length(x);
    if (r < 1.0) { fell = true; break; }
    if ((r > far && dot(x, d) > 0.0) || o.a > 0.99) break;
    float dt = 0.10 * r;
    d += -1.5 * h2 * x / (r * r * r * r * r) * dt;
    vec3 y = x + d * dt;
    float s = dot(y, n);
    if (s * side < 0.0) {
      vec4 c = disc(mix(x, y, side / (side - s)), n, normalize(d), rin, rout, w0);
      // Each further lap round the hole is squeezed thinner than a pixel.
      o += c * (1.0 - o.a) * (seen < 1.5 ? 1.0 : 0.25);
      seen += 1.0;
    }
    x = y; side = s;
  }
  float rad = sqrt(bb) * rs;                                // on the screen, 0..1
  // Trapped light: a thin ring just outside the shadow, drawn from its known
  // radius so that its edge is smooth at any size.
  float px = 1.2 / max(uFrame.x * uAperture.x * rs, 0.5);
  float gap = sqrt(bb) - 2.598;
  float ring = smoothstep(-px, px, gap) * exp(-max(gap - px, 0.0) / max(0.055, px));
  vec3 light = mix(uBody, uCoreCol, 0.6) * ring * (0.4 + 1.3 * uLook.z);
  if (fell) return vec4(1.0 - exp(-1.5 * (o.rgb + light * (1.0 - o.a))), 1.0) * uLook.x;
  // Space round it, dark and bent.
  float fade = 1.0 - smoothstep(0.45, 1.0, rad);
  float veil = clamp(exp(-(rad - shadow) / (shadow * 1.1)) * 0.85, 0.0, 1.0) * fade;
  if (uShape.y > 0.0) {
    veil = max(veil, 0.9 * fade * smoothstep(0.0, 0.25, uShape.y));
    vec3 e = normalize(d);
    vec2 from = (x.xy + e.xy / max(abs(e.z), 0.2) * far) * rs;
    vec2 g = from * 30.0, cell = floor(g);
    vec2 at = 0.25 + 0.5 * vec2(hash12(cell + 7.0), hash12(cell + 23.0));
    // One straight behind the hole is drawn out into a ring, which reads as a scratch.
    float st = smoothstep(0.10, 0.35, length(from)) * step(1.0 - uShape.y * 0.45, hash12(cell + 71.0)) * (1.0 - smoothstep(0.03, 0.16, length(fract(g) - at)));
    light += vec3(0.85, 0.92, 1.0) * st * hash12(cell + 41.0) * fade * (1.0 - o.a);
  }
  // The disc's glow on whatever hangs there.
  light += uBody * uLook.y * 0.16 * exp(-abs(rad - shadow * 1.3) / 0.16) * fade;
  o.rgb += light * (1.0 - o.a * 0.75);
  o.a += veil * (1.0 - o.a);
  return vec4(1.0 - exp(-1.5 * o.rgb), o.a) * uLook.x;
}

void main() {
  float m = smoothstep(0.5, 1.0, texture2D(uMask, vUv).a);
  if (m <= 0.002) discard;
  vec2 v = (uOrigin + vUv * uSize - uCenter) / max(uFrame.x, 1.0);
  mat2 turn = mat2(uFrame.z, -uFrame.w, uFrame.w, uFrame.z);
  vec2 ps = turn * v;                                       // as it lies on the screen
  // ... and on the anomaly's own plane, which the tilt foreshortens.
  bool tilted = uTilt.z > 0.001;
  float tanT = tilted ? tan(uTilt.z) : 0.0;
  vec2 lean = turn * uTilt.xy;
  vec2 p = tilted ? turn * (v + uTilt.xy * dot(v, uTilt.xy) * (1.0 / cos(uTilt.z) - 1.0)) : ps;
  float scale = max(uAperture.x, 0.02);
  vec2 full = vec2(ps.x, ps.y / uFrame.y);                  // round, at full size, facing the eye
  vec2 e = vec2(p.x, p.y / uFrame.y) / scale;               // on the plane, at this aperture
  vec2 es = full / scale;
  // A tilted funnel's core sits down its throat, so off the middle on screen.
  vec2 sunk = tilted && uForm < 0.5 ? vec2(lean.x, lean.y / uFrame.y) * sin(uTilt.z) * coreDepth() : vec2(0.0);
  float occ = 0.0;
  float w0 = 1.0 - abs(2.0 * uCycle.x - 1.0);
  bool isRift = uForm > 0.5 && uForm < 1.5, isHole = uForm > 2.5;

  vec4 o;
  if (isRift) o = rift(p, lean * min(tanT, 1.6) * uTilt.w * uFrame.y * 0.55, w0);
  else if (isHole) o = blackHole(es, lean, w0);
  else if (uForm > 1.5) o = distortion(es, lean, w0);
  else if (tilted && uTilt.w > 0.01) o = wormholeTilted(e, vec2(lean.x, lean.y / uFrame.y) * tanT, w0, occ);
  else o = paint(e, w0);

  // Rings of distortion spreading out (round forms): light on one side of each
  // crest and shade on the other, so they read as bent space.
  if (!isRift && uWave.z > 0.001) {
    float r = length(e);
    float ph = 6.2832 * (r * 5.0 - uWave.y) + (vnoise(e * 2.2 + 5.0) - 0.5) * 2.4;
    float band = smoothstep(0.08, 0.35, r) * (1.0 - smoothstep(0.7, 1.0, r)) * uWave.z;
    // Round a tilted sphere the rings pass behind on the side leaning away.
    if (isHole) band *= 1.0 - o.a;
    else if (tilted && uForm > 1.5) band *= mix(1.6, 1.0 - o.a, smoothstep(-0.05, 0.05, dot(ps, lean)) * (1.0 - smoothstep(0.62, 0.74, length(es))));
    float s = sin(ph);
    o.rgb += uRim * pow(max(0.0, s), 5.0) * band * 0.45;
    float dark = pow(max(0.0, -s), 3.0) * band * 0.40;
    o.rgb *= 1.0 - dark;
    o.a = o.a + dark * (1.0 - o.a);
  }

  // The core. A rift's is the light along its middle, drawn with its inside.
  if (!isRift && !isHole && uLook.z > 0.001) {
    float bare = uForm < 0.5 ? 1.0 - uVortex.x : 1.0;       // a twister's light is in its eye
    vec3 l = coreLight(es + sunk, bare * uLook.z * (0.85 + 0.3 * uWave.x) * (1.0 - 0.94 * occ), uLook.w, uShape.z);
    o.rgb += l;
    o.a = max(o.a, clamp(max(l.r, max(l.g, l.b)) * 0.8, 0.0, 1.0));
  }
  if (uForm < 0.5 && uJet.x * uJet.y > 0.002) {
    vec2 at = foot() * vec2(1.0, uFrame.y) * uVortex.x;
    if (tilted) at -= lean * dot(at, lean) * (1.0 - cos(uTilt.z));
    vec4 j = jetPlume(es, vec2(at.x, at.y / uFrame.y) - sunk, vec2(lean.x, lean.y / uFrame.y) * (tilted ? sin(uTilt.z) : 0.0), occ);
    o = j + o * (1.0 - j.a);
  }
  o.rgb *= 1.0 + 0.9 * uChaos.y;
  o *= uAperture.y;

  // Arcs of energy.
  for (int i = 0; i < ${MAX_ARCS}; i++) {
    vec4 A = uArcs[i];
    if (A.w <= 0.003) continue;
    vec2 q = (uForm > 1.5 ? ps : p) - A.xy * scale;
    float ca = cos(A.z), sa = sin(A.z);
    vec2 u = vec2(q.x * ca + q.y * sa, -q.x * sa + q.y * ca);
    float reach = (isRift ? max(uFrame.y, 0.25) * 0.85 : 0.52) * scale;
    float f = u.x / reach;
    if (f < 0.0 || f > 1.0) continue;
    float sd = A.x * 57.0 + A.z * 13.0;
    float bend = (vnoise(vec2(f * 5.0 + sd, sd)) - 0.5) * 0.36 + (vnoise(vec2(f * 17.0 - sd, sd + 4.0)) - 0.5) * 0.13;
    float dist = abs(u.y - bend * reach * smoothstep(0.0, 0.2, f)) * uFrame.x;
    float px = max(1.2, uFrame.x * 0.0045);
    float body = (1.0 - f) * smoothstep(0.0, 0.03, f) * A.w * uAperture.y;
    float core = exp(-dist / px) , gl = exp(-dist / (px * 5.0));
    o.rgb += (vec3(1.0) * core + uArcCol * gl * 0.5) * body * 1.4;
    o.a = max(o.a, core * body * 0.8);
  }

  // The burst of light: opening, closing on itself, or a ship going through.
  float fl = uAperture.z;
  if (fl > 0.001) {
    full += sunk * scale;
    if (uForm < 0.5 && uVortex.x > 0.0) {                  // on the twister's swaying foot
      vec2 c = foot() * vec2(1.0, uFrame.y);
      if (tilted) c -= lean * dot(c, lean) * (1.0 - cos(uTilt.z));
      full -= vec2(c.x, c.y / uFrame.y) * scale * uVortex.x;
    }
    float r = length(full);
    float edge = 1.0 - smoothstep(0.0, 1.0, r);
    float size = 0.05 + 0.16 * fl;
    float burst = (size * size) / (r * r + size * size * 0.35);
    float star = exp(-abs(full.y) / (0.006 + 0.018 * fl)) * exp(-abs(full.x) / (0.10 + 0.45 * fl))
               + 0.7 * exp(-abs(full.x) / (0.006 + 0.018 * fl)) * exp(-abs(full.y) / (0.08 + 0.30 * fl));
    vec3 l = mix(uCoreCol, vec3(1.0), 0.55) * (burst * 0.85 + star) * fl * edge * 1.5;
    l += uRim * exp(-r * 3.2) * fl * edge * 0.7;
    // None of it gets out of a black hole's shadow, once there is one.
    if (isHole) l *= mix(1.0, smoothstep(0.92, 1.25, length(es) / max(uLook.w, 0.08)), smoothstep(0.10, 0.45, uAperture.x));
    o.rgb += l;
    o.a = max(o.a, clamp(max(l.r, max(l.g, l.b)) * 0.75, 0.0, 1.0));
  }

  float k = m * clamp(uAlpha, 0.0, 1.0);
  vec3 pre = o.rgb * k;
  float a = clamp(o.a * k, 0.0, 1.0);
  if (a <= 0.002 && max(pre.r, max(pre.g, pre.b)) <= 0.002) discard;
  gl_FragColor = vec4(pre, a);
}
`;

/** The GLSL, for tests/spatial-anomaly-browser.html (a raw-WebGL preview). */
export const ANOMALY_VERT = VERT;
export const ANOMALY_FRAG = FRAG;

/**
 * The uniforms that follow from the config and the moment, shared by the
 * renderer and the preview page so the two cannot drift.
 * @param {object} cfg   readAnomalyConfig's shape (fractions, not percentages)
 */
export function anomalyLookUniforms(cfg, { low = false } = {}) {
  return {
    uForm: cfg.formIndex,
    uDir: cfg.dir,
    uOct: low ? 3 : 5,
    uRim: cfg.rim, uBody: cfg.body, uCoreCol: cfg.core, uArcCol: cfg.arc,
    uLook: [cfg.opacity, cfg.glow, cfg.coreGlow, cfg.coreSize],
    uMotion: [cfg.twist, cfg.inflow, cfg.turbulence, cfg.raggedness],
    uShape: [cfg.throat, cfg.stars, cfg.flare, cfg.detail],
    uTilt: tiltUniform(cfg),
  };
}

/** The twister, its eye's radius, and how far that eye has opened (apertureState's `eye`). */
export function vortexUniform(cfg, eyeOpen, { low = false } = {}) {
  return [cfg.twister ?? 0, (cfg.eye ?? 0) * 0.9, eyeOpen, low ? 0 : 1];
}

/** The plume of the opening: its reach (apertureState's `jet`), strength and churn. */
export function jetUniform(cfg, reach, nowMs, bearing = 0) {
  return [reach, cfg.jet ?? 0, (nowMs % 600000) / 1000, bearing];
}

/** The tilt alone, so the panel can preview a drag without a document write. */
export function tiltUniform({ tilt = 0, tiltToward = 0, depth = 0 }) {
  const b = tiltToward * Math.PI / 180;
  return [Math.sin(b), -Math.cos(b), tilt * Math.PI / 180, depth];
}

let _cls = null;

function _shaderClass() {
  if (_cls) return _cls;
  const Base = foundry?.canvas?.rendering?.shaders?.AbstractBaseShader;
  if (!Base) return null;
  class Sta2eAnomalyShader extends Base {
    static _createVertexShader() { return VERT; }
    static _createFragmentShader() { return FRAG; }
    static defaultUniforms = {
      uMask: null,
      uAlpha: 1,
      uOrigin: [0, 0],
      uSize: [1, 1],
      uCenter: [0, 0],
      uFrame: [500, 1, 1, 0],
      uForm: 0,
      uPhase: 0,
      uDir: -1,
      uCycle: [0, 0.5, 0, 0],
      uOffsets: [0, 0, 0, 0],
      uCycleT: 7,
      uOct: 5,
      uRim: [0.25, 0.49, 1],
      uBody: [0.91, 0.65, 0.32],
      uCoreCol: [1, 0.95, 0.79],
      uArcCol: [0.81, 0.89, 1],
      uLook: [0.95, 0.7, 0.85, 0.11],
      uMotion: [0.6, 1.2, 0.45, 0.65],
      uShape: [0.45, 0, 0.45, 4],
      uWave: [0.5, 0, 0, 0],
      uAperture: [1, 1, 0, 0],
      uTilt: [0, -1, 0, 0],
      uVortex: [0, 0, 1, 1],
      uJet: [0, 0, 0, 0],
      uChaos: [0, 0],
      uArcs: new Float32Array(MAX_ARCS * 4),
    };
    _configure(_options) { this.uniforms.uArcs = new Float32Array(MAX_ARCS * 4); }
    _preRender(mesh, _renderer) { this.uniforms.uAlpha = mesh.worldAlpha; }
  }
  _cls = Sta2eAnomalyShader;
  return _cls;
}

let _probed = null;
let _warned = false;

function _warn(text, err) {
  if (_warned) return;
  _warned = true;
  console.warn(`STA2e Toolkit | ${text}; drawing a plain glow.`, err?.message ?? err);
}

/** Can this client draw the shader? Probed once per canvas. */
export function anomalyShaderAvailable() {
  if (_probed !== null) return _probed;
  _probed = false;
  try {
    const r = canvas?.app?.renderer;
    if (!r?.gl || r.gl.isContextLost?.()) throw new Error("no-gl");
    if (!foundry?.canvas?.containers?.QuadMesh) throw new Error("no-quadmesh");
    if (!_shaderClass()) throw new Error("no-base-shader");
    _probed = true;
  } catch (err) { _warn("Spatial Anomaly shader unavailable", err); }
  return _probed;
}

export function resetAnomalyShaderProbe() { _probed = null; }

/** A fresh QuadMesh carrying the anomaly shader, or null. */
export function createAnomalyMesh() {
  if (!anomalyShaderAvailable()) return null;
  try {
    return new foundry.canvas.containers.QuadMesh(_shaderClass());
  } catch (err) {
    _probed = false;
    _warn("Spatial Anomaly shader failed to build", err);
    return null;
  }
}
