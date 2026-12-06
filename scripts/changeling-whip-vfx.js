/**
 * Changeling tentacle whip — a polished bronze pseudopod that lashes out of the
 * attacker, cracks against the defender and flows back into the body.
 *
 * The tentacle is ONE strip mesh rebuilt each frame from a computed centreline,
 * shaded by a fragment shader as a liquid-metal cylinder: each vertex carries
 * the strip's world-space perpendicular (`aPerp`), so the shader can rebuild a
 * real surface normal and light it from one fixed world direction — the
 * highlight stays on the same side of the screen however the tentacle curls.
 * Clients without the shader get a layered Graphics fallback with the same
 * silhouette.
 *
 * Like the goo and melee modules: geometry inputs (points, side, seed) are
 * resolved once on the firing client and broadcast, each client animates for
 * itself, and the sound broadcasts itself through AudioHelper.
 */
import { nativeVfxContainer, playNativeVfxSound } from "./native-weapon-vfx.js";

export const CHANGELING_WHIP_VFX_ACTION = "changelingWhipVfx";

const active = new Set();
const SEGMENTS = 56;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const point = p => Number.isFinite(p?.x) && Number.isFinite(p?.y) ? { x: p.x, y: p.y } : null;
const smooth = t => t * t * (3 - 2 * t);
const outCubic = t => 1 - (1 - t) ** 3;
const inQuad = t => t * t;

const BRONZE = Object.freeze({
  dark: 0x3a1f0b, base: 0xb0702e, light: 0xe8b268, glint: 0xfff1cf, shadow: 0x0b0603,
});

function center(token) {
  if (point(token?.center)) return point(token.center);
  const d = token?.document ?? token, grid = globalThis.canvas?.grid?.size ?? 100;
  return point({ x: d?.x + (token?.w ?? (d?.width ?? 1) * grid) / 2,
    y: d?.y + (token?.h ?? (d?.height ?? 1) * grid) / 2 });
}
function radius(token) {
  const d = token?.document ?? token, grid = globalThis.canvas?.grid?.size ?? 100;
  return Math.max(token?.w ?? (d?.width ?? 1) * grid, token?.h ?? (d?.height ?? 1) * grid) / 2;
}

// ── Detection ───────────────────────────────────────────────────────────────

const WHIP_NAME = /tentacle|pseudopod|changeling|morphogenic|shape ?shift/;
const CHANGELING_TRAIT = /\b(changeling|founder|shape ?shifter)\b/i;

/** True when an actor reads as a changeling — species, traits text or a trait item. */
export function isChangelingActor(actor) {
  if (!actor) return false;
  const text = [actor.system?.species, actor.system?.traits, actor.name]
    .filter(v => typeof v === "string").join(" ");
  if (CHANGELING_TRAIT.test(text)) return true;
  return Array.from(actor.items ?? []).some(i => i.type === "trait" && CHANGELING_TRAIT.test(i.name ?? ""));
}

/**
 * Is this melee item a changeling's lash? Named for it ("Tentacle Lash",
 * "Changeling Pseudopod"…), or an unarmed strike / whip / lash made by a
 * changeling — a changeling does not punch, it reaches.
 */
export function isChangelingWhipWeapon(item) {
  if ((item?.system?.range ?? "") !== "melee") return false;
  const name = String(item.name ?? "").toLowerCase();
  if (WHIP_NAME.test(name)) return true;
  if (!/unarmed|punch|fist|whip|lash|strike/.test(name)) return false;
  return isChangelingActor(item.parent);
}

// ── Firing ──────────────────────────────────────────────────────────────────

export async function fireChangelingWhipVFX(config, isHit, token, targets) {
  if (config?.subtype !== "changeling" || config.useClassicMelee
    || !globalThis.PIXI || !globalThis.canvas?.ready) return false;
  const source = center(token);
  const list = Array.from(targets ?? []).filter(t => center(t)).slice(0, 16);
  if (!source || !list.length) return false;
  const grid = canvas.grid?.size ?? 100;
  const strikes = list.map((t, i) => {
    const at = center(t), r = radius(t);
    const bearing = Math.atan2(at.y - source.y, at.x - source.x);
    let end;
    if (isHit) {
      // Lash into the body, short of the centre.
      end = { x: at.x - Math.cos(bearing) * r * 0.3, y: at.y - Math.sin(bearing) * r * 0.3 };
    } else {
      // Crack through the air beside the target and past it.
      const side = i % 2 ? -1 : 1;
      end = { x: at.x - Math.sin(bearing) * (r + grid * 0.45) * side + Math.cos(bearing) * grid * 0.3,
              y: at.y + Math.cos(bearing) * (r + grid * 0.45) * side + Math.sin(bearing) * grid * 0.3 };
    }
    return { ...end, radius: r, side: Math.random() < 0.5 ? -1 : 1, seed: Math.random() * 100 };
  });
  const msg = { action: CHANGELING_WHIP_VFX_ACTION, sceneId: token?.document?.parent?.id ?? canvas.scene?.id,
    sourcePoint: source, sourceRadius: radius(token), strikes, grid, hit: !!isHit };
  const playback = playChangelingWhipVfxFromSocket(msg);
  if (!playback) return false;
  playNativeVfxSound(isHit ? config.sound : config.missSound ?? config.sound);
  try { game.socket?.emit?.("module.sta2e-toolkit", msg); }
  catch (err) { console.warn("STA2e Toolkit | Changeling whip broadcast failed:", err); }
  await playback;
  return true;
}

export function playChangelingWhipVfxFromSocket(msg = {}) {
  if (!globalThis.PIXI || !globalThis.canvas?.ready || !canvas.app?.ticker || msg.sceneId !== canvas.scene?.id) return false;
  const source = point(msg.sourcePoint);
  const strikes = Array.isArray(msg.strikes) ? msg.strikes.slice(0, 16).filter(p => point(p)) : [];
  if (!source || !strikes.length) return false;
  const grid = Number.isFinite(msg.grid) ? clamp(msg.grid, 10, 1000) : 100;
  const sourceRadius = Number.isFinite(msg.sourceRadius) ? clamp(msg.sourceRadius, grid * 0.2, grid * 6) : grid / 2;
  return Promise.all(strikes.map((s, i) => new Promise(r => setTimeout(r, i * 110))
    .then(() => drawWhip(source, sourceRadius, s, grid, msg.hit === true))));
}

// ── Shader ──────────────────────────────────────────────────────────────────

const VERT = `
attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
attribute vec2 aPerp;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
varying vec2 vUv;
varying vec2 vPerp;
void main() {
  vUv = aTextureCoord;
  vPerp = aPerp;
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
}`;

// Liquid metal: a cylinder normal across the strip, perturbed by ripples that
// flow along it, lit by a key light plus a fake environment band (what makes
// metal read as metal rather than as orange plastic).
const FRAG = `
varying vec2 vUv;
varying vec2 vPerp;
uniform float uAlpha;
uniform float uTime;
uniform float uSeed;
uniform float uLength;
uniform float uFlow;
uniform vec3 uDark;
uniform vec3 uBase;
uniform vec3 uLight;
uniform vec3 uGlint;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
}
void main() {
  float x = vUv.y * 2.0 - 1.0;
  float ax = abs(x);
  float px = vUv.x * uLength;
  // Flowing ripples: slow broad swells plus fine liquid wrinkles.
  float t = uTime;
  float swell = noise(vec2(px / 26.0 - t * 2.2 * uFlow, x * 1.6 + uSeed));
  float fine  = noise(vec2(px / 9.0 - t * 3.4 * uFlow, x * 3.5 + uSeed * 1.7));
  float wx = x + (swell - 0.5) * 0.32 + (fine - 0.5) * 0.12;
  wx = clamp(wx, -0.999, 0.999);
  float nz = sqrt(1.0 - wx * wx);
  vec2 perp = normalize(vPerp);
  vec3 n = normalize(vec3(perp * wx, nz));
  vec3 L = normalize(vec3(-0.45, -0.62, 0.65));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float diff = max(0.0, dot(n, L));
  float spec = pow(max(0.0, dot(n, H)), 70.0);
  float sheen = pow(max(0.0, dot(n, H)), 9.0);
  // Fake environment: a bright sky band and a dark ground band mirrored in the
  // surface, indexed by the reflected vector's screen-y.
  vec3 R = reflect(-V, n);
  float sky = smoothstep(-0.05, 0.45, -R.y);
  float ground = smoothstep(0.1, 0.7, R.y);
  vec3 col = mix(uDark, uBase, 0.25 + 0.75 * diff);
  col = mix(col, uLight, sky * 0.45);
  col *= 1.0 - ground * 0.45;
  col += uLight * sheen * 0.35 + uGlint * spec * 1.25;
  // Fresnel: edges darken toward the deep bronze, then a thin rim catches light.
  float fres = pow(ax, 3.0);
  col = mix(col, uDark * 0.8, fres * 0.55);
  col += uLight * smoothstep(0.86, 0.97, ax) * (1.0 - smoothstep(0.97, 1.0, ax)) * 0.35;
  // Tip is wetter and brighter; the root dissolves into the body.
  float root = smoothstep(0.0, 0.07, vUv.x);
  float a = (1.0 - smoothstep(0.9, 1.0, ax)) * root * clamp(uAlpha, 0.0, 1.0);
  gl_FragColor = vec4(col * a, a);
}`;

let ShaderClass, shaderFailed = false;
const rgb = c => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

function shaderClass() {
  const Base = globalThis.foundry?.canvas?.rendering?.shaders?.AbstractBaseShader;
  if (!Base) return null;
  return ShaderClass ??= class ChangelingWhipShader extends Base {
    static _createVertexShader() { return VERT; }
    static _createFragmentShader() { return FRAG; }
    // Every uniform must be declared: AbstractBaseShader.create merges with
    // insertKeys: false, so anything missing here never reaches the GPU.
    static defaultUniforms = {
      translationMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      uAlpha: 1, uTime: 0, uSeed: 0, uLength: 100, uFlow: 1,
      uDark: rgb(BRONZE.dark), uBase: rgb(BRONZE.base), uLight: rgb(BRONZE.light), uGlint: rgb(BRONZE.glint),
    };
  };
}

/** A strip mesh with the bronze shader, or null when the shader cannot run here. */
function createTentacleMesh(parent, seed) {
  const renderer = globalThis.canvas?.app?.renderer;
  if (shaderFailed || !renderer?.gl || renderer.gl.isContextLost() || !shaderClass()) return null;
  let mesh;
  try {
    const verts = (SEGMENTS + 1) * 2;
    const positions = new Float32Array(verts * 2), uvs = new Float32Array(verts * 2), perps = new Float32Array(verts * 2);
    const indices = new Uint16Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * 2;
      indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }
    const geometry = new PIXI.Geometry()
      .addAttribute("aVertexPosition", positions, 2)
      .addAttribute("aTextureCoord", uvs, 2)
      .addAttribute("aPerp", perps, 2)
      .addIndex(indices);
    mesh = new PIXI.Mesh(geometry, ShaderClass.create());
    mesh.blendMode = PIXI.BLEND_MODES.NORMAL;
    const u = mesh.shader.uniforms;
    u.uSeed = seed;
    // Mesh, unlike QuadMesh, never calls AbstractBaseShader._preRender.
    const render = mesh._render.bind(mesh);
    mesh._render = r => { u.uAlpha = mesh.worldAlpha; render(r); };
    renderer.shader.bind(mesh.shader);
    const program = mesh.shader.program.glPrograms[renderer.CONTEXT_UID]?.program;
    if (!program || !renderer.gl.getProgramParameter(program, renderer.gl.LINK_STATUS)) throw Error("Changeling whip GLSL did not link");
    parent.addChild(mesh);
    return {
      mesh,
      update(samples, length, time) {
        for (let i = 0; i <= SEGMENTS; i++) {
          const s = samples[i], k = i * 4;
          positions[k] = s.x + s.nx * s.w; positions[k + 1] = s.y + s.ny * s.w;
          positions[k + 2] = s.x - s.nx * s.w; positions[k + 3] = s.y - s.ny * s.w;
          uvs[k] = s.s; uvs[k + 1] = 0; uvs[k + 2] = s.s; uvs[k + 3] = 1;
          // vUv.y = 0 is the +perp edge, so the normal's across term must point
          // that way when x = -1: pass the NEGATED perpendicular.
          perps[k] = -s.nx; perps[k + 1] = -s.ny; perps[k + 2] = -s.nx; perps[k + 3] = -s.ny;
        }
        geometry.getBuffer("aVertexPosition").update();
        geometry.getBuffer("aTextureCoord").update();
        geometry.getBuffer("aPerp").update();
        u.uTime = time; u.uLength = Math.max(1, length);
      },
    };
  } catch (err) {
    shaderFailed = true;
    try { mesh?.destroy({ children: true }); } catch { /**/ }
    console.warn("STA2e Toolkit | Changeling whip shader unavailable; using drawn fallback.", err);
    return null;
  }
}

// ── Centreline ──────────────────────────────────────────────────────────────

/**
 * Sample the tentacle at time `ms`. Endpoints sit on the source→end line; the
 * body bows to one side on the way out while the tip swings in from the other,
 * which gives the whip its S-curve, and a travelling wave rides down it. Both
 * vanish as the tip lands so the crack happens exactly on the target.
 */
function sampleTentacle(base, end, grid, side, seed, reach, lash, ms, thickness, out) {
  const dx = end.x - base.x, dy = end.y - base.y, dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist, uy = dy / dist, px = -uy, py = ux;
  const L = dist * reach;
  const bow = side * Math.min(dist * 0.32, grid * 1.4) * lash;
  const flick = -side * Math.min(dist * 0.45, grid * 1.8) * lash;
  const waveAmp = grid * 0.16 * (0.25 + 0.75 * lash);
  const t = ms / 1000;
  for (let i = 0; i <= SEGMENTS; i++) {
    const s = i / SEGMENTS;
    const along = s * L;
    const env = Math.sin(Math.PI * s);
    const off = bow * env * (1 - s * 0.4)
      + flick * s * s * s
      + waveAmp * env * Math.sin(s * Math.PI * 3 - t * 16 + seed);
    const taper = (1 - 0.86 * s) ** 0.85;
    const pulse = 1 + 0.16 * Math.sin(s * 22 - t * 20 + seed) * (1 - s);
    const p = out[i] ??= { x: 0, y: 0, nx: 0, ny: 0, w: 0, s: 0 };
    p.x = base.x + ux * along + px * off;
    p.y = base.y + uy * along + py * off;
    p.w = Math.max(0.6, thickness * taper * pulse * (0.55 + 0.45 * Math.min(1, reach * 3)));
    p.s = s;
  }
  // Rounded tip: shrink the last few samples into a bead.
  for (let i = SEGMENTS - 3; i <= SEGMENTS; i++) out[i].w *= Math.sqrt(Math.max(0, (SEGMENTS - i + 0.4) / 3.4));
  let length = 0;
  for (let i = 0; i <= SEGMENTS; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(SEGMENTS, i + 1)];
    let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    out[i].nx = -ty; out[i].ny = tx;
    if (i) length += Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y);
  }
  return length;
}

// ── Fallback drawing ────────────────────────────────────────────────────────

function polygon(g, pts, color, alpha) {
  if (g.beginFill) g.beginFill(color, alpha).drawPolygon(pts).endFill();
  else g.poly(pts).fill({ color, alpha });
}
function ribbon(samples, widthMul, shift = 0) {
  const left = [], right = [];
  for (const s of samples) {
    const w = s.w * widthMul, o = s.w * shift;
    left.push(s.x + s.nx * (w + o), s.y + s.ny * (w + o));
    right.push(s.x - s.nx * (w - o), s.y - s.ny * (w - o));
  }
  const pts = [...left];
  for (let i = right.length - 2; i >= 0; i -= 2) pts.push(right[i], right[i + 1]);
  return pts;
}
function drawFallback(g, samples) {
  polygon(g, ribbon(samples, 1), BRONZE.dark, 0.95);
  polygon(g, ribbon(samples, 0.72, 0.12), BRONZE.base, 1);
  polygon(g, ribbon(samples, 0.34, 0.32), BRONZE.light, 0.9);
  polygon(g, ribbon(samples, 0.1, 0.42), BRONZE.glint, 0.85);
}

function drawShadow(g, samples, grid) {
  const off = grid * 0.06;
  const pts = ribbon(samples, 1.05).map((v, i) => v + (i % 2 ? off * 1.3 : off));
  polygon(g, pts, BRONZE.shadow, 0.28);
}

function addBlend() {
  return typeof PIXI?.BLEND_MODES?.ADD === "number" ? PIXI.BLEND_MODES.ADD : "add";
}

// ── Animation ───────────────────────────────────────────────────────────────

function drawWhip(source, sourceRadius, strike, grid, hit) {
  const end = point(strike);
  const root = nativeVfxContainer(Math.max(source.y, end.y), "above");
  if (!root) return Promise.resolve(false);
  const side = strike.side === -1 ? -1 : 1;
  const seed = Number.isFinite(strike.seed) ? strike.seed : 0;

  // The tentacle grows out of the attacker's body, not its centre.
  const bearing = Math.atan2(end.y - source.y, end.x - source.x);
  const emerge = sourceRadius * 0.45;
  const base = { x: source.x + Math.cos(bearing) * emerge, y: source.y + Math.sin(bearing) * emerge };
  const dist = Math.hypot(end.x - base.x, end.y - base.y);
  const thickness = clamp(grid * 0.12, 4, 60);

  const EXTEND = clamp(dist / grid * 70, 240, 520);
  const HOLD = hit ? 110 : 60;
  const RETRACT = clamp(dist / grid * 90, 340, 700);
  const total = EXTEND + HOLD + RETRACT;
  const impactAt = EXTEND;

  const shadow = new PIXI.Graphics();
  const pool = new PIXI.Graphics();   // the bronze welling out of the attacker
  root.addChild(shadow, pool);
  const shaded = createTentacleMesh(root, seed);
  const fallback = shaded ? null : root.addChild(new PIXI.Graphics());
  const fx = new PIXI.Graphics();     // impact glint, ring, droplets
  fx.blendMode = addBlend();
  const splash = new PIXI.Graphics(); // bronze droplets (normal blend)
  root.addChild(splash, fx);

  const droplets = hit ? Array.from({ length: 9 }, (_, i) => {
    const a = bearing + Math.PI + (i / 8 - 0.5) * 2.4 + Math.sin(seed + i) * 0.3;
    const sp = grid * (1.2 + ((i * 37 + seed * 13) % 10) / 10 * 1.4);
    return { a, sp, r: grid * (0.018 + (i % 3) * 0.008) };
  }) : [];

  const samples = [];
  let impact = null;   // where the tip cracked; the burst stays there as it retracts
  let elapsed = 0, previous = performance.now(), stopped = false, timer, resolve;
  const done = new Promise(r => { resolve = r; });
  const ticker = canvas.app.ticker, sceneId = canvas.scene.id;

  const dispose = () => {
    if (stopped) return;
    stopped = true; active.delete(dispose); ticker.remove(tick); clearTimeout(timer);
    try { if (!root.destroyed) root.destroy({ children: true }); } catch { /**/ }
    resolve(true);
  };

  const draw = () => {
    let reach, lash;
    if (elapsed < EXTEND) {
      const u = elapsed / EXTEND;
      reach = outCubic(u);
      lash = 1 - smooth(u);
    } else if (elapsed < EXTEND + HOLD) {
      reach = 1; lash = 0;
    } else {
      const u = (elapsed - EXTEND - HOLD) / RETRACT;
      reach = 1 - inQuad(u) * 0.97;
      // A lazy recoil curl on the way back, the opposite way round.
      lash = -0.35 * Math.sin(Math.PI * u);
    }
    // A miss overshoots: the tip snaps a little past where it was aimed.
    const target = hit ? end : {
      x: end.x + Math.cos(bearing) * grid * 0.25 * Math.max(0, 1 - Math.abs(elapsed - impactAt) / 200),
      y: end.y + Math.sin(bearing) * grid * 0.25 * Math.max(0, 1 - Math.abs(elapsed - impactAt) / 200) };
    const length = sampleTentacle(base, target, grid, side, seed, reach, lash, elapsed, thickness, samples);
    const fade = elapsed > total - 160 ? clamp((total - elapsed) / 160, 0, 1) : 1;
    root.alpha = fade;

    shadow.clear(); drawShadow(shadow, samples, grid);
    pool.clear();
    const poolR = thickness * (1.4 + 0.5 * Math.min(1, reach * 2)) * (0.7 + 0.3 * Math.sin(elapsed / 90));
    polygon(pool, circle(base.x, base.y, poolR * 1.15), BRONZE.dark, 0.7);
    polygon(pool, circle(base.x - poolR * 0.1, base.y - poolR * 0.12, poolR * 0.8), BRONZE.base, 0.75);
    polygon(pool, circle(base.x - poolR * 0.3, base.y - poolR * 0.35, poolR * 0.25), BRONZE.glint, 0.6);

    if (shaded) shaded.update(samples, length, elapsed / 1000);
    else { fallback.clear(); drawFallback(fallback, samples); }

    fx.clear(); splash.clear();
    const since = elapsed - impactAt;
    if (since >= 0 && since < 520) {
      const tip = impact ??= { x: samples[SEGMENTS].x, y: samples[SEGMENTS].y };
      const k = since / 520;
      // Crack: a star glint at the tip and a tight shock ring.
      const flash = Math.exp(-since / 70);
      const star = grid * (hit ? 0.55 : 0.35) * (0.6 + 0.4 * flash);
      polygon(fx, circle(tip.x, tip.y, grid * 0.16 * (0.5 + flash)), BRONZE.light, 0.55 * flash);
      polygon(fx, diamond(tip.x, tip.y, star, star * 0.09, 0), BRONZE.glint, 0.9 * flash);
      polygon(fx, diamond(tip.x, tip.y, star * 0.6, star * 0.07, Math.PI / 2), BRONZE.glint, 0.8 * flash);
      ring(fx, tip.x, tip.y, grid * (0.12 + 0.55 * outCubic(k)), Math.max(1, grid * 0.03 * (1 - k)), BRONZE.light, 0.6 * (1 - k));
      if (hit) {
        for (const d of droplets) {
          const tt = since / 1000;
          const x = tip.x + Math.cos(d.a) * d.sp * tt;
          const y = tip.y + Math.sin(d.a) * d.sp * tt + grid * 1.6 * tt * tt;
          const a = 1 - k;
          polygon(splash, circle(x, y, d.r * 1.25), BRONZE.dark, 0.8 * a);
          polygon(splash, circle(x - d.r * 0.2, y - d.r * 0.25, d.r * 0.8), BRONZE.base, 0.9 * a);
          polygon(splash, circle(x - d.r * 0.35, y - d.r * 0.4, d.r * 0.3), BRONZE.glint, 0.9 * a);
        }
      }
    }
  };

  const tick = () => {
    if (root.destroyed || !canvas.ready || canvas.scene?.id !== sceneId) return dispose();
    const now = performance.now(); elapsed += clamp(now - previous, 0, 50); previous = now;
    if (elapsed >= total) return dispose();
    try { draw(); } catch (err) { dispose(); console.warn("STA2e Toolkit | Changeling whip stopped:", err); }
  };
  active.add(dispose);
  try { draw(); ticker.add(tick); timer = setTimeout(dispose, total + 1000); }
  catch (err) { dispose(); console.warn("STA2e Toolkit | Changeling whip failed:", err); }
  return done;
}

function circle(x, y, r, n = 20) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  return pts;
}
function diamond(x, y, along, across, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x + c * along, y + s * along, x - s * across, y + c * across,
          x - c * along, y - s * along, x + s * across, y - c * across];
}
function ring(g, x, y, r, width, color, alpha) {
  if (typeof g.lineStyle === "function") {
    g.lineStyle(width * 2, color, alpha); g.drawCircle(x, y, r); g.lineStyle(0);
  } else {
    g.circle(x, y, r); g.stroke({ width: width * 2, color, alpha });
  }
}

globalThis.Hooks?.on("canvasTearDown", () => {
  for (const dispose of [...active]) dispose();
  // A new canvas is a new GL context; let the shader be probed again.
  shaderFailed = false;
});
