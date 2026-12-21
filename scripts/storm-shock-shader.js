/**
 * sta2e-toolkit | storm-shock-shader.js
 *
 * The Storm Vortex detonation's shockwave, as one QuadMesh centred on the eye
 * and as wide as the shockwave's reach. Built like storm-shader.js (lazy class,
 * every uniform in `defaultUniforms`, world alpha through `_preRender`,
 * premultiplied output). storm-vfx.js falls back to two ring sprites on a
 * client that cannot draw it.
 *
 * The look, from the outside in:
 *
 *  - **A ragged leading edge.** The front's radius is pushed in and out by a
 *    slow angular noise, so it is never a perfect circle — what reads as a wave
 *    of matter rather than a drawn ring. It is sharp on the outside and bleeds
 *    on the inside.
 *  - **A colour fringe**: just outside the white-hot edge the front glows in the
 *    plasma colour, just inside in the core colour — the chromatic split of a
 *    film shockwave.
 *  - **A turbulent wake of radial filaments** trailing behind it, from noise that
 *    varies fast round the eye and slowly outward, so it streaks along the
 *    direction of travel. It thins and widens as the front slows.
 *  - **A rarefaction band**: premultiplied black just behind the wake, which
 *    darkens the map there and gives the bright front its contrast.
 *  - **An echo** in the plasma colour, thinner, a beat behind.
 *  - **Light rays** fanning from the eye for the first moments, fading as the
 *    flash does.
 *
 * Every input is a function of time since detonation (storm-collapse.js), and
 * the noise is hashed, so every client draws the same shockwave.
 */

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

uniform float uAlpha;
uniform vec2  uOrigin;   // world px of the quad's top-left
uniform vec2  uSize;     // world px of the quad
uniform vec2  uCenter;   // world px of the eye
uniform float uReach;    // world px the front runs to
uniform vec4  uFront;    // [front radius 0..1, echo radius 0..1, front strength, echo strength]
uniform vec4  uBlast;    // [seconds since detonation, flash 0..1, rays 0..1, seed 0..1]
uniform vec3  uFringe;   // outside the edge (plasma colour)
uniform vec3  uCoreCol;  // inside the edge and the wake (core colour)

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
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}

// A band round radius 0, sharper on the outside (x > 0) than the inside.
float band(float x, float wIn, float wOut) {
  float w = x > 0.0 ? wOut : wIn;
  float q = x / w;
  return exp(-q * q);
}

void main() {
  vec2 world = uOrigin + vUv * uSize;
  vec2 d = (world - uCenter) / max(uReach, 1.0);
  float r = length(d);
  if (r > 1.15) discard;
  vec2 dir = r > 1e-5 ? d / r : vec2(1.0, 0.0);
  float t = uBlast.x;
  vec2 sd = vec2(uBlast.w * 37.0, uBlast.w * 91.0);

  vec3 pre = vec3(0.0);
  float a = 0.0;
  float dark = 0.0;

  // ── The front ──
  float f = uFront.x;
  if (uFront.z > 0.001 && f > 0.0) {
    // Ragged: the radius wanders with a slow angular noise.
    float jag = (fbm(dir * 3.2 + sd + t * 0.35) - 0.5) * (0.025 + 0.05 * f);
    float x = r - f - jag;
    float wIn = 0.012 + 0.03 * f;
    float edge = band(x, wIn, 0.006 + 0.004 * f);
    // The colour fringe either side of the white edge.
    float outer = band(x - 0.012 - 0.01 * f, 0.008, 0.02 + 0.012 * f);
    float inner = band(x + 0.03 + 0.04 * f, 0.04 + 0.06 * f, 0.02);
    // The wake: radial filaments trailing behind the front.
    float behind = x < 0.0 ? exp(x / (0.05 + 0.22 * f)) : 0.0;
    float streak = fbm(dir * 11.0 + vec2(r * 2.2, -r * 1.6) + sd + vec2(0.0, -t * 0.6));
    float fil = smoothstep(0.42, 0.8, streak) * behind;
    // Rarefaction: a dark band behind the wake.
    float rare = x < 0.0 ? band(x + 0.11 + 0.18 * f, 0.07 + 0.1 * f, 0.05) : 0.0;

    float k = uFront.z;
    pre += vec3(1.0) * edge * 1.7 * k;
    pre += uFringe * outer * 1.1 * k;
    pre += uCoreCol * inner * 0.8 * k;
    pre += mix(uCoreCol, vec3(1.0), 0.35) * fil * 0.9 * k;
    a = max(a, clamp((edge * 1.2 + outer * 0.6 + inner * 0.45 + fil * 0.6) * k, 0.0, 1.0));
    dark = max(dark, rare * 0.35 * k);
  }

  // ── The echo ──
  float e = uFront.y;
  if (uFront.w > 0.001 && e > 0.0) {
    float jag = (fbm(dir * 4.1 + sd + 5.0 - t * 0.3) - 0.5) * 0.04 * e;
    float x = r - e - jag;
    float ring = band(x, 0.02 + 0.025 * e, 0.006);
    pre += uFringe * ring * 1.2 * uFront.w;
    a = max(a, clamp(ring * 0.7 * uFront.w, 0.0, 1.0));
  }

  // ── Light rays from the eye ──
  if (uBlast.z > 0.001) {
    float ray = fbm(dir * 22.0 + sd * 2.0);
    ray = pow(smoothstep(0.35, 0.9, ray), 2.0);
    float fall = exp(-r * 3.0);
    float rays = ray * fall * uBlast.z;
    float bloom = exp(-r * 14.0) * uBlast.y;
    pre += mix(uCoreCol, vec3(1.0), 0.6) * (rays * 1.3 + bloom * 1.5);
    a = max(a, clamp(rays * 0.8 + bloom, 0.0, 1.0));
  }

  // The dark band is premultiplied black under the light: it only darkens.
  a = a + dark * (1.0 - a);
  float k = clamp(uAlpha, 0.0, 1.0) * (1.0 - smoothstep(1.02, 1.15, r));
  pre *= k;
  a = clamp(a * k, 0.0, 1.0);
  if (a <= 0.002 && max(pre.r, max(pre.g, pre.b)) <= 0.002) discard;
  gl_FragColor = vec4(pre, a);
}
`;

/** The GLSL, for tests/storm-vortex-browser.html. */
export const SHOCK_VERT = VERT;
export const SHOCK_FRAG = FRAG;

let _cls = null;

function _shaderClass() {
  if (_cls) return _cls;
  const Base = foundry?.canvas?.rendering?.shaders?.AbstractBaseShader;
  if (!Base) return null;
  class Sta2eStormShockShader extends Base {
    static _createVertexShader() { return VERT; }
    static _createFragmentShader() { return FRAG; }
    static defaultUniforms = {
      uAlpha: 1,
      uOrigin: [0, 0],
      uSize: [1, 1],
      uCenter: [0, 0],
      uReach: 500,
      uFront: [0, 0, 0, 0],
      uBlast: [0, 0, 0, 0],
      uFringe: [0.5, 0.9, 1],
      uCoreCol: [0.75, 0.9, 1],
    };
    _preRender(mesh, _renderer) { this.uniforms.uAlpha = mesh.worldAlpha; }
  }
  _cls = Sta2eStormShockShader;
  return _cls;
}

/** A fresh QuadMesh carrying the shockwave shader, or null (draw the sprite rings instead). */
export function createShockMesh() {
  try {
    const r = canvas?.app?.renderer;
    if (!r?.gl || r.gl.isContextLost?.()) return null;
    const QuadMesh = foundry?.canvas?.containers?.QuadMesh;
    const cls = _shaderClass();
    if (!QuadMesh || !cls) return null;
    return new QuadMesh(cls);
  } catch (err) {
    console.warn("STA2e Toolkit | Storm shockwave shader unavailable; drawing rings.", err);
    return null;
  }
}
