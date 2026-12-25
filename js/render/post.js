// Screen-space work: ambient occlusion and compose per view, then one bloom and film chain for the whole frame.
// The full-frame passes draw one quad per view and clamp every tap to that view's rectangle, so no light leaks over a split-screen seam.
import * as THREE from 'three';

const FULL_VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const QUAD_VERT = 'attribute vec4 aRect; attribute vec2 aLocal; attribute float aView; varying vec2 vUv, vLocal; flat varying vec4 vRect; flat varying int vView; void main() { vUv = uv; vLocal = aLocal; vRect = aRect; vView = int(aView + 0.5); gl_Position = vec4(position.xy, 0.0, 1.0); }';

const DEPTH = /* glsl */`
uniform sampler2D tDepth; uniform vec2 uNearFar, uMax, uPx; uniform vec4 uProj;   // uProj: tan half fov x, y ; uMax: used part of the target ; uPx: one depth texel in uv
float viewZ(vec2 uv) { float d = texture2D(tDepth, clamp(uv, uPx * 0.5, uMax - uPx * 0.5)).r; return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
vec3 viewPos(vec2 uv, float z) { return vec3((uv / uMax * 2.0 - 1.0) * uProj.xy * z, -z); }
`;

// Spiral-sampled obscurance at half resolution. Normals come from depth, taking the flatter neighbour on each axis so edges stay clean.
const AO_FRAG = /* glsl */`
varying vec2 vUv; uniform float uRadius; ${DEPTH}
void main() {
  // Work on exact depth texels: a half-res pixel centre falls between two of them, and rounding both ways shows up as dark bands.
  vec2 uv = (floor(gl_FragCoord.xy) * 2.0 + 0.5) * uPx; float z = viewZ(uv);
  if (z > 110.0) { gl_FragColor = vec4(1.0, min(z, 6.0e4), 0.0, 1.0); return; }
  vec3 P = viewPos(uv, z); vec2 dx = vec2(uPx.x, 0.0), dy = vec2(0.0, uPx.y);
  vec3 l = P - viewPos(uv - dx, viewZ(uv - dx)), r = viewPos(uv + dx, viewZ(uv + dx)) - P, d = P - viewPos(uv - dy, viewZ(uv - dy)), u = viewPos(uv + dy, viewZ(uv + dy)) - P;
  vec3 N = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
  vec2 reach = min(uRadius / (uProj.xy * z) * 0.5, vec2(0.13)) * uMax;             // world radius projected, capped so close walls stay cheap
  ivec2 c = ivec2(gl_FragCoord.xy) & 3; float spin = (float((c.x * 5 + c.y * 9 + ((c.x ^ c.y) << 2)) & 15) + 0.5) / 16.0;   // 4x4 pattern, removed exactly by the 4x4 blur
  float sum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float a = (float(i) + spin) / float(TAPS), th = float(i) * 2.399963 + spin * 6.2831853; vec2 q = uv + vec2(cos(th), sin(th)) * reach * a;
    if (q.x < 0.0 || q.y < 0.0 || q.x > uMax.x || q.y > uMax.y) continue;           // another player's picture, or nothing: no occluder there
    q = (floor(q / uPx) + 0.5) * uPx; vec3 v = viewPos(q, viewZ(q)) - P; float vv = dot(v, v), f = max(1.0 - vv / (uRadius * uRadius), 0.0);
    sum += max(dot(v, N) - 0.0012 * z - 0.012, 0.0) / (sqrt(vv) + 0.02) * f;
  }
  float ao = 1.0 - sum * 3.3 / float(TAPS); ao = max(ao, 0.0); ao *= mix(ao, 1.0, 0.4);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(45.0, 110.0, z)), z, 0.0, 1.0);
}`;
const BLUR_FRAG = /* glsl */`
uniform sampler2D tAo; uniform ivec2 uSize;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec2 m = texelFetch(tAo, c, 0).rg; float s = 0.0, w = 0.0;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 t = texelFetch(tAo, clamp(c + ivec2(x, y), ivec2(0), uSize - 1), 0).rg; float k = max(1.0 - abs(t.g - m.g) / (0.06 * m.g + 0.05), 0.0) + 1e-4; s += t.r * k; w += k; }
  gl_FragColor = vec4(s / w, m.g, 0.0, 1.0);
}`;

// Copies a finished view into the frame, darkening creases. Direct sun keeps most of its strength: occlusion is a sky-light effect.
const COMPOSE_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tColor; ${DEPTH}
#ifdef USE_AO
  uniform sampler2D tAo; uniform ivec2 uSize; uniform float uDebugAo;
#endif
void main() {
  vec2 uv = vUv * uMax; vec3 c = texture2D(tColor, uv).rgb;
  #ifdef USE_AO
    float z = viewZ(uv); vec2 g = vUv * vec2(uSize) - 0.5; ivec2 b = ivec2(floor(g)); vec2 f = fract(g); float s = 0.0, w = 0.0;
    for (int i = 0; i < 4; i++) { ivec2 o = ivec2(i & 1, i >> 1); vec2 t = texelFetch(tAo, clamp(b + o, ivec2(0), uSize - 1), 0).rg;
      float k = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 0.02; k *= max(1.0 - abs(t.g - z) / (0.05 * z + 0.05), 0.0) + 1e-3; s += t.r * k; w += k; }
    float ao = s / w, raw = ao, lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float keep = smoothstep(0.30, 1.10, lum) * 0.55; ao = mix(ao, 1.0, keep);
    c *= mix(vec3(ao), pow(vec3(ao), vec3(0.80, 0.94, 1.0)), 0.8);                 // light bounced between sand walls is warm
    if (uDebugAo > 0.5) c = vec3(raw * raw * 0.5);
  #endif
  gl_FragColor = vec4(c, 1.0);
}`;

const TAP = 'varying vec2 vUv; flat varying vec4 vRect; uniform sampler2D tSrc; uniform vec2 uTexel; vec3 tap(vec2 o) { return max(texture2D(tSrc, clamp(vUv + o * uTexel, vRect.xy + uTexel * 0.5, vRect.zw - uTexel * 0.5)).rgb, 0.0); }\n';
const DOWN_FRAG = TAP + /* glsl */`
float karis(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 hot(vec3 c) { float b = max(c.r, max(c.g, c.b)), s = clamp(b - THRESH + KNEE, 0.0, 2.0 * KNEE); s = s * s / (4.0 * KNEE); return c * max(s, b - THRESH) / max(b, 1e-4); }
void main() {
  vec3 a = tap(vec2(-2.0, -2.0)), b = tap(vec2(0.0, -2.0)), c = tap(vec2(2.0, -2.0)), d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0)), f = tap(vec2(2.0, 0.0)), g = tap(vec2(-2.0, 2.0)), h = tap(vec2(0.0, 2.0)), i = tap(vec2(2.0, 2.0));
  vec3 j = tap(vec2(-1.0, -1.0)), k = tap(vec2(1.0, -1.0)), l = tap(vec2(-1.0, 1.0)), m = tap(vec2(1.0, 1.0));
  #ifdef FIRST
    // Threshold each tap, then weigh blocks by brightness so a single hot pixel cannot flash the screen.
    a = hot(a); b = hot(b); c = hot(c); d = hot(d); e = hot(e); f = hot(f); g = hot(g); h = hot(h); i = hot(i); j = hot(j); k = hot(k); l = hot(l); m = hot(m);
    vec3 q0 = (j + k + l + m) * 0.25, q1 = (a + b + d + e) * 0.25, q2 = (b + c + e + f) * 0.25, q3 = (d + e + g + h) * 0.25, q4 = (e + f + h + i) * 0.25;
    float w0 = karis(q0) * 0.5, w1 = karis(q1) * 0.125, w2 = karis(q2) * 0.125, w3 = karis(q3) * 0.125, w4 = karis(q4) * 0.125;
    gl_FragColor = vec4((q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.0);
  #else
    gl_FragColor = vec4(e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125, 1.0);
  #endif
}`;
const UP_FRAG = TAP + /* glsl */`
uniform sampler2D tBase; uniform float uMix;
void main() {
  vec3 s = tap(vec2(0.0)) * 4.0 + (tap(vec2(-1.0, 0.0)) + tap(vec2(1.0, 0.0)) + tap(vec2(0.0, -1.0)) + tap(vec2(0.0, 1.0))) * 2.0 + tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb + s / 16.0 * uMix, 1.0);
}`;

const FILM_FRAG = /* glsl */`
varying vec2 vUv, vLocal; flat varying vec4 vRect; flat varying int vView;
uniform sampler2D tFrame, tBloom; uniform vec2 uTexel; uniform vec4 uBoost, uSpeed; uniform float uExposure, uTime, uBloom;
// One effect shader anywhere that takes a root of a negative number leaves a NaN, seen as a black dot. Borrow a neighbour's colour instead.
// The test is on the bits because shader compilers are allowed to optimise isnan() away.
bool bad(vec3 c) { uvec3 b = floatBitsToUint(c) & 0x7fffffffu; return max(b.x, max(b.y, b.z)) >= 0x7f800000u; }
vec3 pick(vec2 uv) { return texture2D(tFrame, clamp(uv, vRect.xy + uTexel * 0.5, vRect.zw - uTexel * 0.5)).rgb; }
vec3 frame(vec2 uv) { vec3 c = pick(uv); if (bad(c)) c = pick(uv + uTexel * vec2(2.0, 0.0)); if (bad(c)) c = pick(uv - uTexel * vec2(2.0, 3.0)); return bad(c) ? vec3(0.2) : max(c, 0.0); }
// Edge smoothing on squeezed brightness. MSAA averages raw light, so a dark roll cage against a hot sky still comes out jagged; this catches those, and everything at 'low'.
float sq(vec3 v) { float l = dot(v, vec3(0.30, 0.59, 0.11)) * uExposure; return l / (0.35 + l); }
vec3 smoothEdges(vec3 m) {
  float M = sq(m), a = sq(frame(vUv - uTexel)), b = sq(frame(vUv + vec2(uTexel.x, -uTexel.y))), c = sq(frame(vUv + vec2(-uTexel.x, uTexel.y))), d = sq(frame(vUv + uTexel));
  float lo = min(M, min(min(a, b), min(c, d))), hi = max(M, max(max(a, b), max(c, d))); if (hi - lo < max(0.035, hi * 0.13)) return m;
  vec2 dir = vec2(c + d - a - b, a + c - b - d); dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((a + b + c + d) * 0.03125, 0.0078)), -8.0, 8.0) * uTexel;
  vec3 s0 = frame(vUv - dir * 0.1667), s1 = frame(vUv + dir * 0.1667), s2 = frame(vUv - dir * 0.5), s3 = frame(vUv + dir * 0.5);
  float w0 = 1.0 / (0.35 + sq(s0) * 4.0), w1 = 1.0 / (0.35 + sq(s1) * 4.0), w2 = 1.0 / (0.35 + sq(s2) * 4.0), w3 = 1.0 / (0.35 + sq(s3) * 4.0);
  vec3 near = (s0 * w0 + s1 * w1) / (w0 + w1), wide = (s0 * w0 + s1 * w1 + s2 * w2 + s3 * w3) / (w0 + w1 + w2 + w3); float t = sq(wide);
  return t < lo || t > hi ? near : wide;
}
vec3 fit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c) {                                                  // ACES filmic: Stephen Hill's fit, same matrices as three.js
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * fit(c), 0.0, 1.0);
}
void main() {
  vec2 q = vLocal * 2.0 - 1.0; float r2 = dot(q, q) * 0.5, boost = uBoost[vView], speed = uSpeed[vView];
  vec3 c = frame(vUv);
  #ifdef RUSH
    float rush = (boost * 0.030 + max(speed - 0.75, 0.0) * 0.012) * smoothstep(0.22, 1.0, r2);     // only the rim smears; the road ahead stays sharp
    if (rush > 0.0004) { vec2 d = q * (vRect.zw - vRect.xy) * 0.5 * rush; vec3 s = c; for (int i = 1; i < 6; i++) s += frame(vUv - d * float(i) * 0.4); c = s / 6.0; }
  #endif
  c = smoothEdges(c);
  c += texture2D(tBloom, clamp(vUv, vRect.xy + uTexel, vRect.zw - uTexel)).rgb * uBloom;
  c *= uExposure * (1.0 - 0.36 * smoothstep(0.30, 1.05, r2)) * mix(vec3(1.0), vec3(1.10, 0.99, 0.90), boost * smoothstep(0.1, 0.9, r2));
  c = aces(c / 0.6);
  // Film grade: shade drifts to teal-grey, sunlit sand keeps its orange, and the toe is lifted a touch like aged stock.
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), dark = 1.0 - smoothstep(0.02, 0.34, l);
  c = mix(c, l * vec3(0.82, 1.02, 1.12), dark * 0.42); c = mix(vec3(l), c, 1.0 + 0.15 * (1.0 - dark)); c = mix(c, c * c * (3.0 - 2.0 * c), 0.10); c *= mix(vec3(1.0), vec3(1.035, 0.985, 0.955), 1.0 - dark);
  c = max(c, 0.0) + vec3(0.0010, 0.0014, 0.0018) * dark;
  vec3 o = mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
  uvec2 px = uvec2(gl_FragCoord.xy); uint n = px.x * 1597334677u ^ px.y * 3812015801u ^ uint(uTime * 24.0) * 2798796415u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13;   // new grain 24 times a second
  float g = float(n & 65535u) / 65535.0;
  gl_FragColor = vec4(o + (g - 0.5) * (0.015 - 0.008 * l), 1.0);
}`;

const pass = (fragmentShader, uniforms, vertexShader = FULL_VERT, defines = {}) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])), defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });

/** Internal to engine.js. */
export function createPost(renderer) {
  const camera = new THREE.Camera(), tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const makeQuads = () => { const g = new THREE.BufferGeometry(); for (const [n, s] of [['position', 3], ['uv', 2], ['aLocal', 2], ['aRect', 4], ['aView', 1]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(4 * 4 * s), s)); g.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 8, 9, 10, 10, 9, 11, 12, 13, 14, 14, 13, 15]); return g; };
  const inTarget = makeQuads(), onScreen = makeQuads(), mesh = new THREE.Mesh(tri); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  const depthU = () => ({ tDepth: null, uNearFar: new THREE.Vector2(), uMax: new THREE.Vector2(), uPx: new THREE.Vector2(), uProj: new THREE.Vector4() });
  const ao = pass(AO_FRAG, { ...depthU(), uRadius: 1.5 }, FULL_VERT, { TAPS: 8 }), blur = pass(BLUR_FRAG, { tAo: null, uSize: new THREE.Vector2() });
  const compose = pass(COMPOSE_FRAG, { ...depthU(), tColor: null, tAo: null, uSize: new THREE.Vector2(), uDebugAo: 0 });
  const TH = { THRESH: '2.1', KNEE: '0.7' }, first = pass(DOWN_FRAG, { tSrc: null, uTexel: new THREE.Vector2() }, QUAD_VERT, { FIRST: '', ...TH }), down = pass(DOWN_FRAG, { tSrc: null, uTexel: new THREE.Vector2() }, QUAD_VERT, TH);
  const up = pass(UP_FRAG, { tSrc: null, tBase: null, uTexel: new THREE.Vector2(), uMix: 0.85 }, QUAD_VERT);
  const film = pass(FILM_FRAG, { tFrame: null, tBloom: null, uTexel: new THREE.Vector2(), uBoost: new THREE.Vector4(), uSpeed: new THREE.Vector4(), uExposure: 0.84, uTime: 0, uBloom: 0.16 }, QUAD_VERT, { RUSH: '' });
  let aoA = null, aoB = null, chainD = [], chainU = [], levels = 5;

  const draw = (geometry, material, target) => { mesh.geometry = geometry; mesh.material = material; renderer.setRenderTarget(target); renderer.render(mesh, camera); };
  const setDepth = (m, v) => { const u = m.uniforms; u.tDepth.value = v.depth; u.uNearFar.value.set(v.near, v.far); u.uMax.value.set(v.w / v.rtW, v.h / v.rtH); u.uPx.value.set(1 / v.rtW, 1 / v.rtH); u.uProj.value.set(v.tanX, v.tanY, 0, 0); };
  const region = (rt, x, y, w, h) => { rt.viewport.set(x, y, w, h); rt.scissor.set(x, y, w, h); rt.scissorTest = true; };

  return {
    film,
    /** Starts compiling every pass on the driver's own threads. */
    prepare() { for (const m of [...(aoA ? [ao, blur] : []), compose, first, down, up, film]) { mesh.material = m; renderer.compile(mesh, camera); } },
    /** Buffers: `view` = largest view, `frame` = whole picture, both in pixels at full scale. format: texture type and filters of the picture. */
    allocate(viewW, viewH, frameW, frameH, o, format) {
      const opts = { ...format, depthBuffer: false };
      this.free(); levels = o.bloom;
      if (o.ao) { const s = { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }, w = Math.ceil(viewW / 2), h = Math.ceil(viewH / 2); aoA = new THREE.WebGLRenderTarget(w, h, s); aoB = new THREE.WebGLRenderTarget(w, h, s); ao.defines.TAPS = o.ao; ao.needsUpdate = true; }
      if (!!compose.defines.USE_AO !== !!o.ao) { if (o.ao) compose.defines.USE_AO = 1; else delete compose.defines.USE_AO; compose.needsUpdate = true; }
      if (('RUSH' in film.defines) !== o.rush) { if (o.rush) film.defines.RUSH = ''; else delete film.defines.RUSH; film.needsUpdate = true; }
      for (let i = 0, w = frameW, h = frameH; i < levels; i++) { w = Math.max(2, Math.ceil(w / 2)); h = Math.max(2, Math.ceil(h / 2)); chainD.push(new THREE.WebGLRenderTarget(w, h, opts)); if (i < levels - 1) chainU.push(new THREE.WebGLRenderTarget(w, h, opts)); }
    },
    free() { for (const t of [aoA, aoB, ...chainD, ...chainU]) t?.dispose(); aoA = aoB = null; chainD = []; chainU = []; },
    /** rects: [{ x, y, w, h }] in 0..1 of the picture, y from the bottom. used: share of the frame target in use after dynamic scaling. */
    layout(rects, usedX, usedY) {
      for (const [g, screen] of [[inTarget, false], [onScreen, true]]) {
        const p = g.attributes.position, t = g.attributes.uv, l = g.attributes.aLocal, r = g.attributes.aRect, n = g.attributes.aView;
        rects.forEach((q, i) => { for (let k = 0; k < 4; k++) { const a = k & 1, b = k >> 1, x = q.x + q.w * a, y = q.y + q.h * b, j = i * 4 + k; p.setXYZ(j, (screen ? x : x * usedX) * 2 - 1, (screen ? y : y * usedY) * 2 - 1, 0); t.setXY(j, x * usedX, y * usedY); l.setXY(j, a, b); r.setXYZW(j, q.x * usedX, q.y * usedY, (q.x + q.w) * usedX, (q.y + q.h) * usedY); n.setX(j, i); } });
        g.setDrawRange(0, rects.length * 6); for (const a of [p, t, l, r, n]) a.needsUpdate = true;
      }
    },
    /** v: { color, depth, near, far, w, h, rtW, rtH, tanX, tanY } ; writes into `frame` at x, y. */
    composeView(v, frame, x, y, w, h) {
      if (aoA) {
        const aw = Math.ceil(v.w / 2), ah = Math.ceil(v.h / 2); setDepth(ao, v); region(aoA, 0, 0, aw, ah); region(aoB, 0, 0, aw, ah);
        draw(tri, ao, aoA); blur.uniforms.tAo.value = aoA.texture; blur.uniforms.uSize.value.set(aw, ah); draw(tri, blur, aoB);
        compose.uniforms.tAo.value = aoB.texture; compose.uniforms.uSize.value.set(aw, ah);
      }
      setDepth(compose, v); compose.uniforms.tColor.value = v.color; region(frame, x, y, w, h); draw(tri, compose, frame);
    },
    finish(frame, time) {
      let src = frame;
      for (let i = 0; i < levels; i++) { const m = i ? down : first; m.uniforms.tSrc.value = src.texture; m.uniforms.uTexel.value.set(1 / src.width, 1 / src.height); draw(inTarget, m, chainD[i]); src = chainD[i]; }
      for (let i = levels - 2; i >= 0; i--) { up.uniforms.tSrc.value = src.texture; up.uniforms.tBase.value = chainD[i].texture; up.uniforms.uTexel.value.set(1 / src.width, 1 / src.height); draw(inTarget, up, chainU[i]); src = chainU[i]; }
      const f = film.uniforms; f.tFrame.value = frame.texture; f.tBloom.value = src.texture; f.uTexel.value.set(1 / frame.width, 1 / frame.height); f.uTime.value = time;
      draw(onScreen, film, null);
    },
    debugAo(on) { compose.uniforms.uDebugAo.value = on ? 1 : 0; },
    dispose() { this.free(); tri.dispose(); inTarget.dispose(); onScreen.dispose(); for (const m of [ao, blur, compose, first, down, up, film]) m.dispose(); },
  };
}
