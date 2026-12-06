/**
 * sta2e-toolkit | planet-gl.js
 * GPU renderer for baked planets (planet-bake.js). The fragment shader traces
 * the same orthographic sphere and ring plane as the CPU renderer's
 * planetPixelRows, and repeats its lighting term for term, so a globe drawn
 * here frames, splits into ring layers and crops exactly as the CPU one:
 * `view`, `lightDirection`, `ringLayer` and `viewport` mean the same thing.
 * The surface comes from cube maps instead of per-pixel noise, which is what
 * makes any view, any sun and live rotation (`yaw`) cheap.
 *
 * Raw WebGL (2 when available for seamless cube filtering, else 1), GLSL
 * ES 1.00 so one shader serves both. Low-sun shadows are traced over the
 * bake's shadow layer with each material's own march distances and
 * thresholds (SHADOW_KINDS), and cloud shadows are cast sideways from the deck. Rings come from a 4096-entry LUT of the
 * ring material's optical depth, its running integral (for the same
 * footprint prefilter as the CPU) and colour.
 */
import { normalizePlanetRecipe, renderPlanetPixelsAsync, planetSurfacePoint, createPlanetTerrain } from "./planet-generator.js";
import { createRingMaterial, RING_BODY_SCALE } from "./gas-giant-material.js";
import { planetLightDirection } from "./planet-lighting.js";
import { BAKE_LAYERS, bakePlanet, bakeKey, SHADOW_HEIGHT_SCALE, CLOUD_HEIGHT_SCALE } from "./planet-bake.js";

const LUT_N = 4096, LUT_MIN = .5, LUT_SPAN = .55;
/** Each material's own shadow march (planet-mountain-lighting.js,
 * gasCloudLighting, createGreenhouseClouds): reaches, the smoothstep width
 * (base + footprint x k), the incidence it stops at, and its fade-in. */
const SHADOW_KINDS = {
  mountain: { kind: 1, dist: [.009, .020, .040], eps: [.002, .12], incMax: .65, gate: .08 },
  gas: { kind: 2, dist: [.006, .018, 0], eps: [.0015, .12], incMax: .65, gate: .06 },
  greenhouse: { kind: 3, dist: [.012, .028, 0], eps: [.002, .10], incMax: .7, gate: .06 },
};
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const rgb = hex => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t));

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 uSize, uCenter;
uniform float uRadius, uRingUnit, uRingAspect, uBodyScale, uSin, uCos, uYaw;
uniform vec3 uLight, uBodyLight, uHalf;
uniform samplerCube uSurf, uRelief, uEmit, uCloud, uCloudRelief, uShadow;
uniform float uShadowKind, uShadowIncMax, uShadowGate, uCastGain;
uniform vec3 uShadowDist;
uniform vec2 uShadowEps;
uniform sampler2D uRingLut;
uniform vec2 uLutScale;   // tau max, integral max
uniform float uAmbient, uCloudy, uHabitable, uAtmosphere, uGlowStrength, uGas, uEnvelopeOrHot, uFrozen, uCraters;
uniform float uRings, uFrontOnly, uBackOnly, uRingIncidence, uTransFoot, uFresnel;
uniform vec3 uHazeColor, uGlowColor, uCityColor;

const float LUT_N = ${LUT_N}.0, LUT_MIN = ${LUT_MIN}, LUT_SPAN = ${LUT_SPAN};
const float SHADOW_SCALE = ${SHADOW_HEIGHT_SCALE}, CLOUD_SCALE = ${CLOUD_HEIGHT_SCALE};

float decode16(vec2 v) { return (v.x * 65280.0 + v.y * 255.0) / 65535.0; }
vec4 lut(float r, float row) { return texture2D(uRingLut, vec2(clamp((r - LUT_MIN) / LUT_SPAN, 0.0, 1.0) * (LUT_N - 1.0) / LUT_N + 0.5 / LUT_N, row)); }
float opticalDepth(float r, float fp) {
  if (r + fp < 0.61 || r - fp > 1.0) return 0.0;
  if (fp < LUT_SPAN / LUT_N) return decode16(lut(r, 0.25).rg) * uLutScale.x;
  float hi = decode16(lut(r + fp, 0.25).ba), lo = decode16(lut(r - fp, 0.25).ba);
  return max(0.0, (hi - lo) * uLutScale.y / (2.0 * fp));
}
vec3 ringColor(float r) { return lut(r, 0.75).rgb * 255.0; }
float ringPlanetShadow(vec3 p) {
  float d = dot(p, uLight);
  if (d >= 0.0) return 1.0;
  float dist = sqrt(max(0.0, dot(p, p) - d * d));
  return 0.10 + 0.90 * smoothstep(uBodyScale - 0.009, uBodyScale + 0.015, dist);
}
float ringTransmission(vec3 q) {
  float inc = -uSin * uLight.y + uCos * uLight.z;
  if (abs(inc) < 1e-5) return 1.0;
  float t = -(-uSin * q.y + uCos * q.z) / inc;
  if (t <= 0.0) return 1.0;
  float tau = opticalDepth(length(q + t * uLight), uTransFoot);
  return exp(-tau / max(0.05, abs(inc)));
}
float illumination(float lightDot, float viewZ) {
  float diffuse = max(1e-8, lightDot);
  float reflected = uCloudy > 0.5 ? sqrt(diffuse) * (0.65 + 0.35 * pow(max(viewZ, 1e-8), 0.25)) : pow(diffuse, 0.85);
  if (lightDot <= 0.0) reflected = 0.0;
  return uAmbient + (1.0 - uAmbient) * reflected;
}
float glowAt(float x, float y, float d) {
  float incidence = (uLight.x * x + uLight.y * y) / max(d, 0.001) + uLight.z * 0.15;
  float sunlight = pow(max(1e-8, incidence), 0.55);
  if (incidence <= 0.0) sunlight = 0.0;
  return uGlowStrength * (uAmbient + (1.0 - uAmbient) * sunlight);
}
vec3 yaw(vec3 s) {
  float c = cos(uYaw), n = sin(uYaw);
  return vec3(c * s.x + n * s.z, s.y, -n * s.x + c * s.z);
}
void frame(vec3 p, out vec3 e, out vec3 n) {
  float l = length(vec2(p.z, p.x));
  e = l > 1e-4 ? vec3(p.z / l, 0.0, -p.x / l) : vec3(1.0, 0.0, 0.0);
  n = cross(p, e);
}
vec3 step3(vec3 edge, vec3 v) { return step(edge, v); }
float signedUnit(float v) { return v * 2.0 - 1.0; }
float occluderHeight(vec3 q) { return decode16(textureCube(uShadow, q).rg) * SHADOW_SCALE; }
// One step of a material's shadow march: how far the sun ray at distance d
// sits below the occluder there (curvature lifts the ray, as on the CPU).
float occlusionAt(vec3 s, vec3 dir, float d, float h0, float rise, float eps) {
  if (d <= 0.0) return 0.0;
  float obstruction = occluderHeight(normalize(s + dir * d)) - h0 - d * rise - d * d * 0.5;
  return smoothstep(0.0, eps, obstruction);
}

void main() {
  vec2 pix = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  float x = (pix.x - uCenter.x) / uRadius, y = (pix.y - uCenter.y) / uRadius;
  float d2 = x * x + y * y;
  vec3 color = vec3(0.0);
  float alpha = 0.0;
  if (uFrontOnly > 0.5) {
    // The near ring arc alone; the globe and its halo live in the back layer.
  } else if (d2 <= 1.0) {
    float z = sqrt(1.0 - d2);
    vec3 s = yaw(vec3(x, -y * uSin + z * uCos, y * uCos + z * uSin));
    vec4 surf = textureCube(uSurf, s), rel = textureCube(uRelief, s), emi = textureCube(uEmit, s);
    vec4 cl = textureCube(uCloud, s), clr = textureCube(uCloudRelief, s);
    vec3 e, nn; frame(s, e, nn);
    float inc = dot(uBodyLight, s);
    vec3 lt = uBodyLight - inc * s;
    float a = dot(lt, e), b = dot(lt, nn);
    float lightDot = dot(uLight, vec3(x, y, z));
    float horizontal = sqrt(max(0.0, 1.0 - inc * inc));
    vec3 sunDir = horizontal > 0.01 ? lt / length(lt) : vec3(0.0);
    float footprint = 1.0 / (uRadius * max(0.15, z));
    vec4 sh = textureCube(uShadow, s);

    float relief = a * signedUnit(rel.r) + b * signedUnit(rel.g);
    if (uCloudy > 0.5) relief *= smoothstep(0.0, 0.06, inc);
    color = surf.rgb * 255.0 * clamp(1.0 + relief, 0.35, 1.65);

    float light = illumination(lightDot, z);
    float directLight = light;
    if (uCraters > 0.5 && lightDot > 0.0) {
      float nl = inc - (a * (rel.b * 4.0 - 2.0) + b * (rel.a * 4.0 - 2.0));
      directLight = uAmbient + (1.0 - uAmbient) * pow(max(1e-8, nl), 0.85) * step(0.0, nl);
    }
    if (uShadowKind > 0.5 && sh.b > 0.0 && inc > 0.0 && inc < uShadowIncMax && horizontal > 0.01) {
      float h0 = decode16(sh.rg) * SHADOW_SCALE, rise = inc / horizontal;
      float eps = uShadowEps.x + footprint * uShadowEps.y;
      vec3 dist = uShadowDist;
      if (uShadowKind < 1.5) {
        // Ridges: fixed reaches, skipping any shorter than the slope step.
        float step = max(0.002, min(0.012, footprint * 0.6));
        dist *= step3(vec3(step), dist);
      } else if (uShadowKind < 2.5) {
        // Gas cloud tops: reaches grow with the slope step.
        float step = max(0.0035, min(0.015, footprint * 0.8));
        dist = vec3(max(0.006, step), max(0.018, step * 2.0), 0.0);
      } else {
        float step = max(0.0025, min(0.014, footprint * 0.6));
        dist *= step3(vec3(step), dist);
      }
      float occ = max(occlusionAt(s, sunDir, dist.x, h0, rise, eps),
        max(occlusionAt(s, sunDir, dist.y, h0, rise, eps), occlusionAt(s, sunDir, dist.z, h0, rise, eps)));
      directLight = uAmbient + (directLight - uAmbient) * (1.0 - occ * sh.b * smoothstep(0.0, uShadowGate, inc));
    }
    float ringT = uRings > 0.5 ? ringTransmission(vec3(x, y, z) * uBodyScale) : 1.0;
    float cloudShadow = clr.b;
    if (uCastGain > 0.0 && inc > 0.0 && horizontal > 0.01) {
      // A low sun throws the deck's shadow sideways: the cloud sunward of
      // here, at the deck's height, replaces the cloud overhead.
      float reach = min(0.065, (0.006 + sh.a * CLOUD_SCALE) * horizontal / max(0.12, inc));
      float caster = textureCube(uCloud, normalize(s + sunDir * reach)).a;
      cloudShadow = clamp(cloudShadow + uCastGain * (caster * smoothstep(0.0, 0.06, inc) - cl.a), 0.0, 1.0);
    }
    float cloudT = 1.0 - cloudShadow * max(0.0, lightDot);
    color *= (uAmbient + (directLight - uAmbient) * cloudT) * (0.12 + 0.88 * ringT);
    if (uHabitable > 0.5 && surf.a > 0.0 && lightDot > 0.0) {
      float alignment = max(0.0, dot(vec3(x, y, z), uHalf));
      float glint = pow(alignment, 180.0) * uFresnel * 5.0 * sqrt(lightDot) * surf.a * ringT * (1.0 - cloudShadow);
      color += vec3(255.0, 241.0, 215.0) * glint;
    }
    color += (255.0 - color) * emi.rgb;
    if (uFrozen > 0.5) color *= 0.65;
    if (lightDot < 0.15) {
      float night = 1.0 - smoothstep(-0.10, 0.15, lightDot);
      color = min(vec3(255.0), color + uCityColor * emi.a * 4.0 * night);
    }
    if (cl.a > 0.0) {
      float cloudRelief = (a * signedUnit(clr.r) + b * signedUnit(clr.g)) * smoothstep(0.0, 0.02, inc);
      float shade = clr.a * 2.0 * (1.0 + cloudRelief);
      color = mix(color, cl.rgb * 255.0 * shade * light * (0.12 + 0.88 * ringT), cl.a);
    }
    float d = sqrt(d2);
    if (uAtmosphere > 0.5) {
      float air = uHabitable > 0.5 ? 0.025 + 0.38 * pow(1.0 - z, 3.0) : pow(1.0 - z, 3.0) * (uGas > 0.5 ? 0.18 : 0.4);
      color = mix(color, uHazeColor * light, air);
      if (uGlowStrength > 0.0) {
        float limb = exp(-pow((1.0 - d) / 0.035, 2.0));
        float glow = glowAt(x, y, d) * limb * 0.72;
        color += (255.0 - color) * uGlowColor / 255.0 * glow;
      }
    }
    alpha = clamp((1.0 - d) * uRadius, 0.0, 1.0);
    if (uGlowStrength > 0.0 && alpha < 1.0) {
      float under = glowAt(x, y, d) * 0.8;
      float combined = alpha + under * (1.0 - alpha);
      if (combined > 0.0) color = (color * alpha + uGlowColor * under * (1.0 - alpha)) / combined;
      alpha = combined;
    }
  } else if (uAtmosphere > 0.5 && d2 < (uGlowStrength > 0.0 ? 1.0609 : 1.045)) {
    float d = sqrt(d2);
    color = uEnvelopeOrHot > 0.5 ? uHazeColor : vec3(73.0, 145.0, 222.0);
    float limbLight = uAmbient + (1.0 - uAmbient) * max(0.0, (uLight.x * x + uLight.y * y) / d);
    alpha = max(0.0, (1.0 - (d2 - 1.0) / 0.045) * (uCloudy > 0.5 ? 0.08 : 0.28) * limbLight);
    if (uGlowStrength > 0.0) {
      float distance = d - 1.0;
      float glow = glowAt(x, y, d) * exp(-distance / 0.013) * clamp((0.030 - distance) / 0.030, 0.0, 1.0) * 0.8;
      float combined = alpha + glow * (1.0 - alpha);
      if (combined > 0.0) color = (color * alpha + uGlowColor * glow * (1.0 - alpha)) / combined;
      alpha = combined;
    }
  }
  if (uRings > 0.5) {
    float rx = (pix.x - uCenter.x) / uRingUnit;
    float screenY = (pix.y - uCenter.y) / uRingUnit;
    float ry = screenY / uRingAspect;
    float rr = length(vec2(rx, ry));
    float ringZ = ry * uSin * (uCos < 0.0 ? -1.0 : 1.0);
    float sphereZ = sqrt(max(0.0, uBodyScale * uBodyScale - rx * rx - screenY * screenY));
    bool layerOk = uFrontOnly > 0.5 ? ringZ > 0.0 : uBackOnly > 0.5 ? ringZ <= 0.0 : true;
    if (layerOk && rr > 0.60 && rr < 1.01 && (d2 > 1.0 || ringZ > sphereZ)) {
      float fp = 0.5 * length(vec2(rx / rr, ry / (rr * uRingAspect))) / uRingUnit;
      float tau = opticalDepth(rr, fp);
      if (tau > 0.0) {
        float ringAlpha = 1.0 - exp(-tau / max(0.10, abs(uCos)));
        float A = ringAlpha + alpha * (1.0 - ringAlpha);
        float illum = (0.30 + 0.70 * sqrt(abs(uRingIncidence))) * (uRingIncidence * uCos < 0.0 ? 0.52 : 1.0);
        vec3 ring = ringColor(rr) * illum * ringPlanetShadow(vec3(rx, screenY, ringZ));
        color = (ring * ringAlpha + color * alpha * (1.0 - ringAlpha)) / A;
        alpha = A;
      }
    }
  }
  gl_FragColor = vec4(clamp(color, 0.0, 255.0) / 255.0, alpha);
}`;

let probe = null;
/** Whether this client can run the GPU renderer at all. */
export function planetGlAvailable() {
  if (probe !== null) return probe;
  try {
    const canvas = globalThis.document?.createElement("canvas");
    probe = !!(canvas?.getContext("webgl2") || canvas?.getContext("webgl"));
  } catch { probe = false; }
  return probe;
}

/**
 * The view geometry and light the CPU renderer derives for a render. Mirrors
 * the head of planetPixelRows; the two must stay in step.
 */
export function planetViewParams(recipe, requestedSize, { view = "portrait", lightDirection = 0, ringLayer = "all", viewport = null, yaw = 0 } = {}) {
  const r = normalizePlanetRecipe(recipe);
  const size = clamp(Math.round(Number(requestedSize) || 512), 32, 4096);
  const width = viewport ? clamp(Math.round(Number(viewport.width) || size), 32, 4096) : size;
  const height = viewport ? clamp(Math.round(Number(viewport.height) || size), 32, 4096) : size;
  const inclination = (view === "ring" ? 0 : view === "scene" ? r.axialTilt : 70) * Math.PI / 180;
  const sin = Math.sin(inclination), cos = Math.cos(inclination);
  const bodyScale = r.rings ? RING_BODY_SCALE : 1;
  const ringUnit = viewport ? Math.max(1, Number(viewport.radius) || size * .48 * bodyScale) / bodyScale : size * .48;
  const ringAspect = Math.max(Math.abs(cos), 1 / ringUnit);
  const radius = viewport ? ringUnit * bodyScale : size * .48 * bodyScale;
  const centerX = viewport ? Number(viewport.cx) || 0 : size / 2;
  const centerY = viewport ? Number(viewport.cy) || 0 : size / 2;
  const transmissionFootprint = viewport ? .96 / ringUnit : 2 / size;
  const baseLight = planetLightDirection(r);
  const lightAngle = (Number(lightDirection) || 0) * Math.PI / 180;
  const sourceLight = { x: -baseLight.y * Math.sin(lightAngle), y: baseLight.y * Math.cos(lightAngle), z: baseLight.z };
  const body = planetSurfacePoint(sourceLight.x, sourceLight.y, sourceLight.z, inclination);
  // The shader yaws its sample point; the light the relief is resolved
  // against must turn with it so both stay in the baked frame.
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const bodyLight = { x: c * body.x + s * body.z, y: body.y, z: -s * body.x + c * body.z };
  const halfLength = Math.hypot(sourceLight.x, sourceLight.y, sourceLight.z + 1);
  const halfLight = halfLength > 1e-6 ? [sourceLight.x / halfLength, sourceLight.y / halfLength, (sourceLight.z + 1) / halfLength] : [0, 0, 0];
  const fresnel = .025 + .975 * (1 - Math.max(0, sourceLight.x * halfLight[0] + sourceLight.y * halfLight[1] + sourceLight.z * halfLight[2])) ** 5;
  return { r, width, height, sin, cos, bodyScale, ringUnit, ringAspect, radius, centerX, centerY, transmissionFootprint,
    sourceLight, bodyLight, halfLight, fresnel, incidence: -sin * sourceLight.y + cos * sourceLight.z,
    frontOnly: ringLayer === "front", backOnly: ringLayer === "back", yaw };
}

/** 4096 x 2 RGBA8: row 0 = depth (16-bit) + running integral (16-bit), row 1 = colour. */
function buildRingLut(r) {
  const material = createRingMaterial(r, createPlanetTerrain(r).noise);
  const depth = new Float64Array(LUT_N), integral = new Float64Array(LUT_N);
  const step = LUT_SPAN / (LUT_N - 1);
  for (let i = 0; i < LUT_N; i++) {
    depth[i] = material.opticalDepth(LUT_MIN + i * step, 0);
    if (i) integral[i] = integral[i - 1] + (depth[i - 1] + depth[i]) * step / 2;
  }
  const tauMax = Math.max(1e-6, ...depth), intMax = Math.max(1e-6, integral[LUT_N - 1]);
  const data = new Uint8Array(LUT_N * 2 * 4);
  const put16 = (o, v) => { const q = Math.round(clamp(v) * 65535); data[o] = q >> 8; data[o + 1] = q & 255; };
  for (let i = 0; i < LUT_N; i++) {
    put16(i * 4, depth[i] / tauMax);
    put16(i * 4 + 2, integral[i] / intMax);
    const colour = material.colorAt(LUT_MIN + i * step);
    const o = (LUT_N + i) * 4;
    data[o] = clamp(colour[0] / 255) * 255; data[o + 1] = clamp(colour[1] / 255) * 255; data[o + 2] = clamp(colour[2] / 255) * 255; data[o + 3] = 255;
  }
  return { data, tauMax, intMax };
}

export class PlanetGlRenderer {
  constructor(canvas = globalThis.document?.createElement("canvas")) {
    this.canvas = canvas;
    const options = { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false };
    this.gl = canvas.getContext("webgl2", options) || canvas.getContext("webgl", options);
    if (!this.gl) throw new Error("WebGL is unavailable.");
    const gl = this.gl;
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Planet shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Planet program: ${gl.getProgramInfoLog(program)}`);
    this.program = program;
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(program, i).name;
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.cubes = BAKE_LAYERS.map(() => gl.createTexture());
    this.lut = gl.createTexture();
    this.bakeKey = null;
    this.lutKey = null;
  }

  /** Uploads a bake (planet-bake.js) as five mipmapped cube maps. */
  upload(bake) {
    const gl = this.gl, N = bake.faceSize;
    BAKE_LAYERS.forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubes[unit]);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for (let face = 0; face < 6; face++)
        gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, bake.layers[name][face]);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    this.bake = bake;
    this.bakeKey = bake.key;
  }

  /**
   * Re-uploads only some tiles of the bake already uploaded (a partial re-bake
   * after painting), then rebuilds the mipmaps. Falls back to a full upload
   * when the bake is not the one on the GPU.
   */
  updateTiles(bake, tiles) {
    if (this.bake !== bake || !tiles?.length) return this.upload(bake);
    const gl = this.gl, N = bake.faceSize;
    BAKE_LAYERS.forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubes[unit]);
      for (const tile of tiles) {
        const cols = tile.colEnd - tile.colStart, rows = tile.rowEnd - tile.rowStart;
        const data = new Uint8Array(cols * rows * 4), source = bake.layers[name][tile.face];
        for (let row = 0; row < rows; row++)
          data.set(source.subarray(((tile.rowStart + row) * N + tile.colStart) * 4, ((tile.rowStart + row) * N + tile.colEnd) * 4), row * cols * 4);
        gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + tile.face, 0, tile.colStart, tile.rowStart, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, data);
      }
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    });
    this.bakeKey = bake.key;
  }

  _uploadLut(r) {
    const key = JSON.stringify(r);
    if (this.lutKey === key) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + BAKE_LAYERS.length);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    if (r.rings) {
      const { data, tauMax, intMax } = buildRingLut(r);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, LUT_N, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      this.lutScale = [tauMax, intMax];
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      this.lutScale = [0, 0];
    }
    // Linear filtering interpolates hi and lo bytes separately, which is
    // still linear in the 16-bit value they encode.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.lutKey = key;
  }

  _draw(p, width, height) {
    const gl = this.gl, u = this.uniforms, r = p.r;
    this._uploadLut(r);
    gl.useProgram(this.program);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const colors = Object.fromEntries(Object.entries(r.colors).map(([key, value]) => [key, rgb(value)]));
    const gas = r.style === "gas", envelope = r.style === "greenhouse";
    const habitable = ["terrestrial", "ocean"].includes(r.style), hot = ["volcanic", "primordial"].includes(r.style);
    const hazeColor = gas || envelope || hot ? mix(colors.surfaceHigh, colors.cloud, .45) : [53, 115, 193];
    const f = (name, ...v) => u[name] && gl[`uniform${v.length}f`](u[name], ...v);
    f("uSize", width, height);
    f("uCenter", p.centerX, p.centerY);
    f("uRadius", p.radius); f("uRingUnit", p.ringUnit); f("uRingAspect", p.ringAspect); f("uBodyScale", p.bodyScale);
    f("uSin", p.sin); f("uCos", p.cos); f("uYaw", p.yaw);
    f("uLight", p.sourceLight.x, p.sourceLight.y, p.sourceLight.z);
    f("uBodyLight", p.bodyLight.x, p.bodyLight.y, p.bodyLight.z);
    f("uHalf", ...p.halfLight);
    f("uLutScale", ...this.lutScale);
    f("uAmbient", r.nightBrightness / 100);
    f("uCloudy", gas || envelope ? 1 : 0);
    f("uHabitable", habitable ? 1 : 0);
    f("uAtmosphere", habitable || gas || envelope || r.clouds > 0 || r.atmosphereGlow > 0 ? 1 : 0);
    f("uGlowStrength", r.atmosphereGlow / 100);
    f("uGas", gas ? 1 : 0);
    f("uEnvelopeOrHot", gas || envelope || hot ? 1 : 0);
    f("uFrozen", r.texture === "frozen" ? 1 : 0);
    f("uCraters", this.bake?.meta.craters ? 1 : 0);
    const shadows = SHADOW_KINDS[this.bake?.meta.shadows] ?? null;
    f("uShadowKind", shadows ? shadows.kind : 0);
    if (shadows) {
      f("uShadowDist", ...shadows.dist); f("uShadowEps", ...shadows.eps);
      f("uShadowIncMax", shadows.incMax); f("uShadowGate", shadows.gate);
    }
    f("uCastGain", this.bake?.meta.castGain ?? 0);
    f("uRings", r.rings ? 1 : 0);
    f("uFrontOnly", p.frontOnly ? 1 : 0); f("uBackOnly", p.backOnly ? 1 : 0);
    f("uRingIncidence", p.incidence); f("uTransFoot", p.transmissionFootprint); f("uFresnel", p.fresnel);
    f("uHazeColor", ...hazeColor); f("uGlowColor", ...rgb(r.atmosphereColor)); f("uCityColor", ...colors.city);
    ["uSurf", "uRelief", "uEmit", "uCloud", "uCloudRelief", "uShadow", "uRingLut"].forEach((name, unit) => {
      if (u[name]) gl.uniform1i(u[name], unit);
      gl.activeTexture(gl.TEXTURE0 + unit);
      if (unit < BAKE_LAYERS.length) gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubes[unit]);
      else gl.bindTexture(gl.TEXTURE_2D, this.lut);
    });
    const location = gl.getAttribLocation(this.program, "aPos");
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Blanks this renderer's canvas. It keeps its last frame (preserveDrawingBuffer), so a host that stops drawing must clear it. */
  clear() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** Draws straight to this renderer's canvas (live previews). */
  draw(recipe, size, options = {}) {
    const p = planetViewParams(recipe, size, options);
    this.canvas.width = p.width; this.canvas.height = p.height;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this._draw(p, p.width, p.height);
  }

  /** Renders off-screen and reads back { width, height, pixels } in the CPU renderer's row order. */
  render(recipe, size, options = {}) {
    const gl = this.gl, p = planetViewParams(recipe, size, options);
    const { width, height } = p;
    const texture = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0 + BAKE_LAYERS.length + 1);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    try {
      this._draw(p, width, height);
      const raw = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      // GL rows run bottom-up.
      const pixels = new Uint8ClampedArray(width * height * 4), row = width * 4;
      for (let y = 0; y < height; y++) pixels.set(raw.subarray((height - 1 - y) * row, (height - y) * row), y * row);
      return { width, height, pixels };
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
    }
  }

  dispose() {
    const gl = this.gl;
    for (const t of this.cubes) gl.deleteTexture(t);
    gl.deleteTexture(this.lut);
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** Face size that matches the output's pixel density: a texel per pixel at the disc centre. */
export function faceSizeFor(size) {
  const needed = Math.PI / 2 * Math.max(32, Number(size) || 512) * .48;
  return [256, 512, 1024, 2048].find(n => n >= needed) ?? 2048;
}

export const GPU_MAX_FACE = 2048;
/**
 * The bake face a render needs, or null when the GPU should not draw it: stars
 * and asteroids (CPU materials only), and views so close that even a 2048 face
 * would be visibly softer than the CPU's per-pixel noise. A texel per output
 * pixel at the disc centre is pi/2 x the globe's radius in pixels; up to 1.6x
 * that is accepted, which admits a whole 4K globe (3088) but not a Low Orbit crop.
 */
export function planetGpuFaceSize(recipe, size, options = {}) {
  const r = normalizePlanetRecipe(recipe);
  if (["star", "asteroid"].includes(r.style)) return null;
  const needed = Math.PI / 2 * planetViewParams(r, size, options).radius;
  if (needed > GPU_MAX_FACE * 1.6) return null;
  return [256, 512, 1024, 2048].find(n => n >= needed) ?? GPU_MAX_FACE;
}

let shared = null;
const bakes = new Map();

/** Bakes (cached) and renders on the GPU; stars and asteroids stay on the CPU renderer. */
export async function renderPlanetPixelsGL(recipe, size = 512, options = {}) {
  const r = normalizePlanetRecipe(recipe);
  const faceSize = options.faceSize ?? planetGpuFaceSize(r, size, options);
  if (!faceSize || !planetGlAvailable()) return renderPlanetPixelsAsync(r, size, options);
  const key = bakeKey(r, faceSize);
  let bake = bakes.get(key);
  if (!bake) {
    bake = await bakePlanet(r, { faceSize, onProgress: value => options.onProgress?.(value * .95) });
    if (bakes.size >= 2) bakes.delete(bakes.keys().next().value);
    bakes.set(key, bake);
  }
  shared ??= new PlanetGlRenderer();
  if (shared.bakeKey !== key) shared.upload(bake);
  const result = shared.render(r, size, options);
  options.onProgress?.(1);
  return result;
}
