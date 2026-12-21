/**
 * sta2e-toolkit | storm-shader.js
 *
 * The Storm Vortex shader: one QuadMesh per storm Region, over the Region's
 * bounds. Built the way water-shader.js and beam-shader.js are, for the same
 * reasons: the class is made lazily, every uniform is declared in
 * `defaultUniforms`, world alpha arrives only through `_preRender`, and the
 * output is premultiplied (emissive plasma and lightning add past alpha).
 *
 * The look, from the inside out:
 *
 *  - **Clouds are hashed value-noise fBm, not the shared noise texture.** That
 *    texture is built from `Math.random`, so each client's would differ; hashed
 *    noise draws the same storm on every screen.
 *  - **Spiral arms are a log spiral**: the sample angle is turned by
 *    `twist * ln(r)`, which stretches the noise into curving bands, and
 *    `cos(arms * θ)` along that angle lays the arms over it.
 *  - **Rigid rotation is a uniform (`uPhase`), worked out in JS** from the wall
 *    clock in double precision, so it never wraps visibly and every client
 *    agrees.
 *  - **Everything that differs with radius — shear (the inner storm turning
 *    faster), inflow (clouds drawn toward the eye), the turbulence warp and the
 *    plasma pulse — runs on the classic two-phase flow-map blend** (`uCycle`).
 *    Each phase advances for `uCycleT` seconds and resets while its weight is
 *    zero, so differential motion never winds the pattern up and no clock ever
 *    reaches a size where float32 runs out of precision.
 *  - Lightning is up to four flashes (`uFlashes`) lighting the clouds round a
 *    point; the bolts themselves are Graphics drawn by storm-vfx.js.
 *  - The Region's shape arrives as a feathered alpha mask (`uMask`), blurred
 *    across the edge and remapped so the feather lies INSIDE the Region.
 *
 * **Volume is faked on a height field, not raymarched.** The cloud's density is
 * read as its height, and `heightAt` re-evaluates it at nearby points: one step
 * toward the sun gives the slope (directional-derivative lighting: a face
 * falling away toward the sun is lit, one rising toward it is dark), two longer
 * steps give self-shadowing (a higher point toward the sun hides this one), and
 * one step of Cloud Height toward the sun gives the shadow cast on the map,
 * drawn as premultiplied black under the cloud. Three things keep it cheap and
 * steady:
 *  - `heightAt` reuses the PIXEL's turbulence warp rather than recomputing it.
 *    The warp is low-frequency, so it is near constant over a lighting step, and
 *    recomputing it is two fBm calls per sample;
 *  - it runs fewer octaves (`uOct - 2`): the light follows the big forms, and
 *    the fine detail on top is the main sample's;
 *  - every volume sample is skipped while Volume and Ground Shadow are 0, so a
 *    flat storm costs what it did before. Low quality drops the self-shadow.
 * Emissive plasma and lightning are added after the lighting and are never
 * shaded.
 */

export const MAX_FLASHES = 4;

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
uniform vec2  uCenter;     // world px of the eye
uniform float uRadius;     // world px of the storm's radius
uniform float uPhase;      // rigid rotation, radians, 0..2pi
uniform float uDir;        // +1 clockwise on screen, -1 counter-clockwise
uniform vec4  uShape;      // [arms, twist 0..1, arm strength 0..1, eye radius / storm radius]
uniform vec4  uMotion;     // [shear rad/s, inflow 1/s, turbulence 0..1, coverage 0..1]
uniform vec4  uCycle;      // [phase 0 0..1, phase 1 0..1, unused, unused]
uniform vec4  uOffsets;    // noise offsets for phase 0 (xy) and phase 1 (zw)
uniform float uCycleT;     // seconds per flow-map phase
uniform float uScale;      // noise features across the radius
uniform float uOct;        // fBm octaves, 3..6
uniform vec3  uCloud;
uniform vec3  uShadow;
uniform vec3  uEye;
uniform vec3  uPlasma;
uniform vec3  uFlashColor;
uniform vec4  uLook;       // [plasma 0..1, pulse rate, eyewall 0..1, opacity 0..1]
uniform float uFlashGlow;  // 0..1
uniform vec4  uFlashes[${MAX_FLASHES}]; // [x, y, radius px, intensity]
uniform vec4  uVolume;     // [relief 0..1, ground shadow 0..1, cloud height / radius, self-shadow 0|1]
uniform vec2  uSun;        // unit vector TOWARD the sun, screen space (y down)
uniform vec4  uCore;       // [glow 0..1, core radius / storm radius, flare 0..1, gravity 0..1]
uniform vec3  uCoreColor;
uniform vec4  uCoreTime;   // [pulse 0..1, ripple phase 0..1, gravity waves 0..1, unused]
uniform vec4  uCollapse;   // [storm scale 1..0.08, heat 0..1, fade 0..1, cloud fade 0..1] — see storm-collapse.js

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
  // Rotated and offset per octave, so octaves never line up on one lattice.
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

// Where a storm-space point samples the noise in one flow-map phase; the arms'
// own angle comes back in ths.
vec2 phasePoint(vec2 d, float s, vec2 off, out float ths) {
  float r = length(d);
  float th = atan(d.y, d.x);
  float tl = (s - 0.5) * uCycleT;                 // seconds from this phase's midpoint
  float shear = uMotion.x * 0.35 / (r + 0.18);    // the inner storm turns faster
  // A gravity well: orbits speed up steeply toward the core...
  shear += uCore.w * 0.28 / (r + 0.06);
  float ang = uDir * (uPhase + shear * tl);
  float tw = -uDir * uShape.y * 2.2 * log(max(r, 0.02));
  // ...and the infalling cloud is wound into tight streaks round it.
  tw += -uDir * uCore.w * 0.9 / (r + 0.1);
  ths = th - ang - tw;
  float zoom = exp(uMotion.y * tl * 0.08);         // inflow: content drifts toward the eye
  return vec2(cos(ths), sin(ths)) * r * zoom * uScale + off;
}

float armBand(float ths, float n) {
  return smoothstep(0.15, 0.95, 0.5 + 0.5 * cos(uShape.x * ths + (n - 0.5) * 3.0));
}

// Noise + arms → cloud density (the height field), with the eye and rim.
// ring comes back for the eyewall's colour.
float shapeDensity(float n, float arm, float r, out float ring, out float env) {
  float eye = uShape.w;
  float base = mix(n, n * (0.25 + arm), uShape.z);
  base += (1.0 - r) * 0.18;                        // the dense overcast round the eye
  // A gravity well piles infalling cloud up round the core, where the winding
  // draws it out into streaks: an accretion zone.
  base += uCore.w * 0.3 * (1.0 - smoothstep(0.05, 0.5, r));
  float cov = uMotion.w;
  float dens = smoothstep(0.62 - cov * 0.45, 0.82 - cov * 0.35, base);
  float outer = 1.0 - smoothstep(0.72, 1.0, r);
  float eyeClear = smoothstep(eye * 0.75, eye * 1.2 + 0.001, r);
  // x * x, never pow(x, 2.0): GLSL's pow is undefined for a negative base, and
  // inside the ring it gave NaN — a dark hole in the middle of the core.
  float rq = (r - eye * 1.35 - 0.02) / (eye * 0.55 + 0.04);
  ring = exp(-rq * rq) * uLook.z;
  env = outer * eyeClear;
  return clamp(dens * env + ring * env * 0.85, 0.0, 1.0);
}

// The deck's HEIGHT, for the light. Not the density: that is a hard threshold
// and sits at 1 across a whole cloud, which is flat and lights evenly. This is
// the same noise over a much wider ramp, so the cloud keeps its towers and
// troughs, and the eyewall stands as a tall rim round the eye.
float cloudHeight(float n, float arm, float r) {
  float ring, env;
  float dens = shapeDensity(n, arm, r, ring, env);
  float base = mix(n, n * (0.25 + arm), uShape.z) + (1.0 - r) * 0.18
             + uCore.w * 0.3 * (1.0 - smoothstep(0.05, 0.5, r));
  float h = smoothstep(0.25 - uMotion.w * 0.25, 1.0, base) * env + ring * env * 0.45;
  return min(dens, 1.0) * 0.35 + h * 0.65;
}

// One flow-map phase at the pixel: x = cloud noise, y = arm band, z = plasma
// veins. warp comes back for heightAt.
vec3 phaseSample(vec2 d, float s, vec2 off, out vec2 warp) {
  float tl = (s - 0.5) * uCycleT;
  float ths;
  vec2 p = phasePoint(d, s, off, ths);
  float w = fbm(p * 1.7 + vec2(tl * 0.07, -tl * 0.05));
  float w2 = vnoise(p * 2.3 + vec2(5.2, 1.3) - vec2(tl * 0.05, tl * 0.06));
  warp = (vec2(w, w2) - 0.5) * uMotion.z * 1.6;
  p += warp;
  float n = fbm(p);
  float arm = armBand(ths, n);
  float vein = pow(1.0 - abs(2.0 * w - 1.0), 14.0);
  vein *= 0.45 + 0.55 * vnoise(p * 0.6 + vec2(tl * uLook.y * 0.6, 0.0));
  return vec3(n, arm, vein);
}

// The height field at another storm-space point, for lighting and shadows:
// both phases, the pixel's warp, fewer octaves.
float heightAt(vec2 d, vec2 warp0, vec2 warp1, float w0) {
  float oct = max(2.0, uOct - 2.0);
  float t0, t1;
  vec2 p0 = phasePoint(d, uCycle.x, uOffsets.xy, t0) + warp0;
  vec2 p1 = phasePoint(d, uCycle.y, uOffsets.zw, t1) + warp1;
  float n0 = fbmN(p0, oct), n1 = fbmN(p1, oct);
  float n = n0 * w0 + n1 * (1.0 - w0);
  float arm = armBand(t0, n0) * w0 + armBand(t1, n1) * (1.0 - w0);
  return cloudHeight(n, arm, length(d));
}

void main() {
  vec2 world = uOrigin + vUv * uSize;
  float m = smoothstep(0.5, 1.0, texture2D(uMask, vUv).a);
  if (m <= 0.002) discard;
  // A collapse squeezes the whole storm toward the eye: dividing by its scale
  // shrinks everything, core included, and the reach test below discards the rest.
  vec2 d = (world - uCenter) / max(uRadius, 1.0) / max(uCollapse.x, 0.02);
  float r = length(d);
  // The ground shadow falls past the storm's rim, away from the sun.
  float reach = 1.02 + (uVolume.y > 0.001 ? uVolume.z : 0.0);
  if (r > reach) discard;

  float w0 = 1.0 - abs(2.0 * uCycle.x - 1.0);
  vec2 warp0, warp1;
  vec3 L = phaseSample(d, uCycle.x, uOffsets.xy, warp0) * w0
         + phaseSample(d, uCycle.y, uOffsets.zw, warp1) * (1.0 - w0);
  float n = L.x, arm = L.y, vein = L.z;

  float ring, env;
  float dens = r > 1.02 ? 0.0 : shapeDensity(n, arm, r, ring, env);
  if (r > 1.02) { ring = 0.0; env = 0.0; }

  // Thick tops lit, thin edges in shadow.
  float tops = smoothstep(0.35, 0.85, n + arm * 0.15);
  vec3 col = mix(uShadow, uCloud, 0.25 + 0.75 * tops);
  col = mix(col, uEye, clamp(ring * 0.6, 0.0, 1.0));
  col = mix(uShadow, col, 0.5 + 0.5 * dens);

  // ── Volume ──
  float ground = 0.0;
  // A bright core is a second light: near it the clouds are lit from the
  // middle, so the faces turned toward the core catch it.
  vec2 toCore = r > 0.0001 ? -d / r : uSun;
  float coreLit = clamp(uCore.x * (1.0 - smoothstep(0.0, 0.75, r)) * 1.3, 0.0, 1.0);
  vec2 sunL = normalize(mix(uSun, toCore, coreLit) + vec2(1e-5, 0.0));
  if (dens > 0.004 && uVolume.x > 0.001) {
    float h0 = heightAt(d, warp0, warp1, w0);
    float eps = 0.035;
    float h1 = heightAt(d + sunL * eps, warp0, warp1, w0);
    // Falling away toward the sun: lit. Rising toward it: dark.
    float slope = (h0 - h1) / eps;
    float lit = clamp(0.58 + slope * 0.17, 0.05, 1.4);
    // Creases between towers see less sky: a little ambient occlusion.
    lit *= 0.7 + 0.3 * smoothstep(0.1, 0.7, h0);
    float sh = 1.0;
    if (uVolume.w > 0.5) {
      // A point toward the sun higher than the light's path hides this one.
      float hA = heightAt(d + sunL * 0.09, warp0, warp1, w0);
      float hB = heightAt(d + sunL * 0.2, warp0, warp1, w0);
      float occ = max(hA - h0 - 0.06, hB - h0 - 0.16);
      sh = 1.0 - clamp(occ * 3.5, 0.0, 0.8);
    }
    float light = lit * sh;
    vec3 lightCol = mix(uShadow, uCloud, clamp(light, 0.0, 1.0));
    lightCol += uCloud * max(0.0, light - 1.0) * 0.6;       // sunlit crests
    col = mix(col, lightCol * mix(vec3(1.0), col / max(uCloud, vec3(0.05)), 0.35), uVolume.x);
  }
  if (uVolume.y > 0.001) {
    // The cloud between this point and the sun, Cloud Height above the map.
    ground = heightAt(d + uSun * uVolume.z, warp0, warp1, w0) * uVolume.y;
  }
  // Compressed cloud burns white-hot as it falls in.
  col = mix(col, mix(uCoreColor, vec3(1.0), 0.45), uCollapse.y * 0.55 * (0.4 + 0.6 * dens));

  float a = dens * uLook.w;

  // Lightning lights the cloud round each strike.
  float flash = 0.0;
  for (int i = 0; i < ${MAX_FLASHES}; i++) {
    vec4 f = uFlashes[i];
    if (f.w <= 0.0) continue;
    float q = length(world - f.xy) / max(f.z, 1.0);
    flash += f.w * exp(-q * q * 3.0);
  }
  flash *= uFlashGlow;
  vec3 pre = col * a;
  pre += uFlashColor * flash * (0.35 + 0.9 * tops) * a;
  float glowA = flash * 0.22 * env;
  pre += uFlashColor * glowA;
  a = max(a, glowA);

  // Plasma: emissive veins, brightest where the cloud is.
  float em = vein * uLook.x * env * (0.4 + 0.8 * dens);
  pre += uPlasma * em * 1.3;
  a = max(a, em * 0.7);

  // The suspense pause: the clouds are gone and only the core's ember is left.
  float keep = 1.0 - uCollapse.w;
  pre *= keep;
  a *= keep;
  ground *= keep;

  // ── The singularity ──
  if (uCore.x > 0.001 || uCoreTime.z > 0.001) {
    float th = atan(d.y, d.x);
    float cr = max(uCore.y, 0.005);
    float glow = uCore.x * (0.82 + 0.36 * uCoreTime.x);       // the pulse
    // A white-hot disc and a bloom falling off like a light source, not a blob.
    float disc = 1.0 - smoothstep(cr * 0.55, cr, r);
    float halo = (cr * cr * 1.6) / (r * r + cr * cr * 0.5);
    // The accretion ring, flickering as it turns. uPhase times a whole number
    // so its wrap at 2pi stays seamless.
    float ringR = cr * 1.6;
    float spin = th - uDir * uPhase * 3.0;
    float aq = (r - ringR) / (cr * 0.38);
    float acc = exp(-aq * aq)
              * (0.55 + 0.9 * vnoise(vec2(cos(spin), sin(spin)) * 3.0 + 7.0));
    // Lens flare: a long horizontal streak and a fainter vertical one.
    float rays = exp(-abs(d.y) / (cr * 0.22)) * exp(-abs(d.x) / (cr * 12.0))
               + 0.55 * exp(-abs(d.x) / (cr * 0.22)) * exp(-abs(d.y) / (cr * 6.0));
    rays *= uCore.z;
    // Gravity waves: faint rings sliding inward toward the core.
    float waves = uCoreTime.z * (1.0 - smoothstep(0.25, 1.0, r)) * smoothstep(cr * 1.3, cr * 3.5, r)
                * pow(0.5 + 0.5 * sin(6.2832 * (r * 9.0 + uCoreTime.y)), 6.0) * 0.3
                // broken along their length, so they read as ripples, not a target
                * (0.35 + 0.9 * vnoise(vec2(cos(th), sin(th)) * 2.5 + r * 3.0));
    float e = glow * (disc * 2.2 + halo * 0.9 + acc * 1.3 + rays) + waves;
    vec3 hot = mix(uCoreColor, vec3(1.0), clamp(disc + halo * 0.35, 0.0, 1.0));
    // The core also lights the cloud round it.
    float onCloud = glow * (cr * 3.0) / (r + cr * 1.5);
    pre += uCoreColor * onCloud * (0.3 + 0.7 * tops) * a * 0.9;
    pre += hot * e;
    a = max(a, clamp(e * 0.85, 0.0, 1.0));
  }

  // The cast shadow is premultiplied black UNDER everything above: it darkens
  // only what the cloud leaves uncovered.
  a = a + clamp(ground * 0.9, 0.0, 0.75) * uLook.w * (1.0 - a);

  float k = m * clamp(uAlpha, 0.0, 1.0) * (1.0 - uCollapse.z);
  pre *= k;
  a = clamp(a * k, 0.0, 1.0);
  if (a <= 0.002 && max(pre.r, max(pre.g, pre.b)) <= 0.002) discard;
  gl_FragColor = vec4(pre, a);
}
`;

/** The GLSL, for tests/storm-vortex-browser.html (a raw-WebGL preview). */
export const STORM_VERT = VERT;
export const STORM_FRAG = FRAG;

let _cls = null;

function _shaderClass() {
  if (_cls) return _cls;
  const Base = foundry?.canvas?.rendering?.shaders?.AbstractBaseShader;
  if (!Base) return null;
  class Sta2eStormShader extends Base {
    static _createVertexShader() { return VERT; }
    static _createFragmentShader() { return FRAG; }
    static defaultUniforms = {
      uMask: null,
      uAlpha: 1,
      uOrigin: [0, 0],
      uSize: [1, 1],
      uCenter: [0, 0],
      uRadius: 500,
      uPhase: 0,
      uDir: -1,
      uShape: [4, 0.55, 0.65, 0.12],
      uMotion: [0.3, 0.6, 0.4, 0.7],
      uCycle: [0, 0.5, 0, 0],
      uOffsets: [0, 0, 0, 0],
      uCycleT: 7,
      uScale: 4,
      uOct: 5,
      uCloud: [0.93, 0.95, 0.96],
      uShadow: [0.34, 0.4, 0.48],
      uEye: [1, 1, 1],
      uPlasma: [0.56, 0.75, 1],
      uFlashColor: [0.9, 0.94, 1],
      uLook: [0, 1, 0.55, 0.9],
      uFlashGlow: 0.6,
      uFlashes: new Float32Array(MAX_FLASHES * 4),
      uVolume: [0, 0, 0.08, 1],
      uSun: [-0.7071, -0.7071],
      uCore: [0, 0.06, 0, 0],
      uCoreColor: [0.92, 0.96, 1],
      uCoreTime: [0.5, 0, 0, 0],
      uCollapse: [1, 0, 0, 0],
    };
    _configure(_options) { this.uniforms.uFlashes = new Float32Array(MAX_FLASHES * 4); }
    _preRender(mesh, _renderer) { this.uniforms.uAlpha = mesh.worldAlpha; }
  }
  _cls = Sta2eStormShader;
  return _cls;
}

let _probed = null;
let _warned = false;

/** Can this client draw the storm shader? Probed once per canvas. */
export function stormShaderAvailable() {
  if (_probed !== null) return _probed;
  _probed = false;
  try {
    const r = canvas?.app?.renderer;
    if (!r?.gl || r.gl.isContextLost?.()) throw new Error("no-gl");
    if (!foundry?.canvas?.containers?.QuadMesh) throw new Error("no-quadmesh");
    if (!_shaderClass()) throw new Error("no-base-shader");
    _probed = true;
  } catch (err) {
    if (!_warned) {
      _warned = true;
      console.warn("STA2e Toolkit | Storm shader unavailable; drawing lightning only.", err?.message ?? err);
    }
  }
  return _probed;
}

export function resetStormShaderProbe() { _probed = null; }

/** A fresh QuadMesh carrying the storm shader, or null. */
export function createStormMesh() {
  if (!stormShaderAvailable()) return null;
  try {
    return new foundry.canvas.containers.QuadMesh(_shaderClass());
  } catch (err) {
    _probed = false;
    if (!_warned) {
      _warned = true;
      console.warn("STA2e Toolkit | Storm shader failed to build; drawing lightning only.", err);
    }
    return null;
  }
}
