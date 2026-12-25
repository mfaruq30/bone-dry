// Sheet metal for the phone screen. One small WebGL shader draws every plate once per layout: paint, chips down to
// primer, rust and steel, dents, bolts, weld beads, sun from the top left and a cast shadow. The result is copied into
// ordinary 2D canvases, so nothing is redrawn while racing. Lettering and icons go in as an "ink" canvas: the shader
// treats them as a second coat of paint, so they chip and catch the light together with the metal.

export const MAT = { paint: 0, steel: 1, enamel: 2, iron: 3, rubber: 4 };
const MAX_POLY = 12, MAX_BOLTS = 16, MAX_WELDS = 4;

const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';

// Two passes: the first works out height, missing paint and distance to the edge for every pixel, the second lights it.
// Doing it in one shader would evaluate all the noise three times for the normals and takes seconds to compile.
const COMMON = `
precision highp float;
uniform vec2 uSize; uniform float uDpr, uSeed, uWear, uBevel, uDepth; uniform int uMat;
uniform vec2 uPoly[${MAX_POLY}]; uniform int uN; uniform vec4 uRing, uRub; uniform vec4 uBolt[${MAX_BOLTS}]; uniform int uBolts;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float shape(vec2 p){                                   // signed distance, negative inside
  if (uRing.w > 0.) { float r = length(p - uRing.xy); return uRing.z > 0. ? max(r - uRing.w, uRing.z - r) : r - uRing.w; }
  vec2 v0 = uPoly[0]; float d = dot(p - v0, p - v0), s = 1.; vec2 vj = v0;
  for (int i = 0; i < ${MAX_POLY}; i++) if (i == uN - 1) vj = uPoly[i];
  for (int i = 0; i < ${MAX_POLY}; i++) { if (i >= uN) break;
    vec2 vi = uPoly[i], e = vj - vi, w = p - vi, b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.); d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s = -s; vj = vi; }
  return s * sqrt(d);
}
vec2 here(){ return vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr; }
float rubbed(vec2 p){ vec2 q = (p - uRub.xy) / uRub.z; return uRub.w * exp(-dot(q, q)); }`;

const FORM = `${COMMON}
uniform float uDent, uInkOn; uniform sampler2D uInk; uniform vec4 uWeld[${MAX_WELDS}]; uniform int uWelds; uniform vec3 uRib;
float hexa(vec2 p, float r, float a){ float c = cos(a), s = sin(a); p = abs(mat2(c, -s, s, c) * p); return max(p.x * .866 + p.y * .5, p.y) - r; }
void main(){
  vec2 p = here(); float d = shape(p);
  if (d > 2.) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
  // paint goes first at the edges, around bolts and under the thumb, plus a few long scratches
  float near = 0., rise = 0.;
  for (int i = 0; i < ${MAX_BOLTS}; i++) { if (i >= uBolts) break; vec2 q = p - uBolt[i].xy; float r = uBolt[i].z, l = length(q);
    near = max(near, exp(-max(0., l - r * 1.5) / 4.)); if (l < r * 1.6) rise += smoothstep(r * 1.6, r * 1.45, l);
    if (uBolt[i].w > .5) rise += 3.2 * smoothstep(.8, -1.6, hexa(q, r * .92, uBolt[i].x)); else if (l < r) rise += sqrt(max(0., r*r - l*l)) * .8; }
  float line = noise(vec2(dot(p, vec2(.93, .37)) * .012 + uSeed, dot(p, vec2(-.37, .93)) * .8)) * noise(p * .06 + 9.);
  float v = fbm(p * .034 + uSeed) * .62 + fbm(p * .17 + uSeed * 3.1) * .5 + (exp(min(d, 0.) / (4. + 7. * uWear)) * .5 + near * .22) * uWear + rubbed(p) * .34 + smoothstep(.62, .8, line) * .5 * uWear;
  if (uInkOn > 0.) v -= texture2D(uInk, p / uSize).a * .13;      // two coats last longer, which also keeps lettering readable
  float lost = v - (1.0 - .3 * uWear), b = smoothstep(0., .035, lost);

  float t = clamp(-d / uBevel, 0., 1.), h = uDepth * (1. - (1. - t) * (1. - t)) + rise - (uMat == 1 || uMat == 4 ? 0. : b * .55) + uDent * (fbm(p * .013 + uSeed * 1.7) * 9. + noise(p * .035 + uSeed) * 1.6);
  if (uMat == 3) h += (fbm(p * .55) - .5) * .5; else if (uMat == 1) h += noise(vec2(p.x * .04, p.y * 1.7) + uSeed) * .16; else if (uMat == 0) h += noise(p * .9) * .10;
  if (uRib.x > 0.) h += uRib.z * smoothstep(-.35, .35, sin(dot(p, vec2(cos(uRib.y), sin(uRib.y))) * 6.2832 / uRib.x)) * smoothstep(3., 9., -d);
  for (int i = 0; i < ${MAX_WELDS}; i++) { if (i >= uWelds) break; vec2 a = uWeld[i].xy, e = uWeld[i].zw - a, w = p - a; float L = length(e), u = clamp(dot(w, e) / (L*L), 0., 1.);
    float r = 3.6 + noise(vec2(u * L * .25, uSeed)) * 1.2, q = length(w - e * u) / r; if (q < 1.) h += (1. - q*q) * 2.6 * (.72 + .28 * abs(sin(u * L * .55 + q * 1.5))); }
  float k = clamp((h + 16.) / 48., 0., .9999) * 255.;
  gl_FragColor = vec4(floor(k) / 255., fract(k), clamp(lost * 4. + .5, 0., 1.), 1.);
}`;

const LIGHT = `${COMMON}
uniform float uGrime, uShadow, uInkOn, uInkWear, uFade; uniform vec3 uBase, uLight; uniform sampler2D uInk; uniform highp sampler2D uForm; uniform vec2 uTexel;      // highp: heights are packed in two bytes and phones round lowp samples
float high(vec4 k){ return (k.r * 255. + k.g) / 255. * 48.; }
float gone(vec4 k){ return smoothstep(0., .035, (k.b - .5) / 4.); }
vec3 sky(vec3 n){ return mix(vec3(.25, .15, .085), mix(vec3(.34, .36, .37), vec3(1., .72, .45), smoothstep(.1, .9, dot(n, uLight))), smoothstep(-.5, .35, n.y * -1.)); }
void main(){
  vec2 p = here(); float d = shape(p), cover = clamp(.5 - d * uDpr, 0., 1.);
  float dark = uShadow > 0. ? uShadow * .62 * smoothstep(uShadow * 9., -uShadow * 4., shape(p - vec2(2.5, 4.5) * uShadow)) : 0.;
  if (cover <= 0.) { gl_FragColor = vec4(vec3(.05, .03, .02) * dark, dark); return; }
  vec2 uv = gl_FragCoord.xy * uTexel; vec4 f = texture2D(uForm, uv); float b = gone(f), h = high(f);
  float hx = high(texture2D(uForm, uv + vec2(uTexel.x, 0.))), hy = high(texture2D(uForm, uv - vec2(0., uTexel.y)));
  vec3 n = normalize(vec3(h - hx, h - hy, 1.15 / uDpr));

  float grit = fbm(p * .4 + 3.), blot = fbm(p * .022 + uSeed * 2.3), streak = fbm(vec2(p.x * .11, p.y * .012) + uSeed);
  vec3 steel = mix(vec3(.20, .19, .18), vec3(.46, .44, .41), noise(vec2(p.x * .05, p.y * 1.9) + uSeed) * .6 + grit * .4);
  vec3 rust = mix(vec3(.085, .028, .010), vec3(.36, .13, .038), fbm(p * .13 + uSeed * 5.));
  vec3 col = uBase; float gloss = .32, metal = 0.;
  if (uMat == 0) col *= (.80 + .34 * blot) * (.94 + .12 * grit);
  if (uMat == 1) { col = steel * uBase; gloss = .55; metal = 1.; float r = smoothstep(.52, .70, blot * .7 + grit * .32 + exp(d / 6.) * .14 * uWear); col = mix(col, rust, r * uWear); metal -= r; gloss -= .4 * r; }
  if (uMat == 2) { col *= .93 + .09 * blot; gloss = .95; }
  if (uMat == 3) { col *= .7 + .6 * grit; gloss = .22; metal = .35; col = mix(col, rust, smoothstep(.5, .75, blot) * .55 * uWear); }
  if (uMat == 4) { col *= .82 + .3 * grit; gloss = .16; }

  // second coat: lettering, stripes, icons
  if (uInkOn > 0.) { vec4 k = texture2D(uInk, p / uSize); float lost = smoothstep(.0, .09, fbm(p * .24 + uSeed * 7.) * .7 + fbm(p * .055 + uSeed) * .42 - (.92 - .36 * uInkWear));
    if (k.a > 0.) { float a = k.a * (1. - lost); col = mix(col, pow(k.rgb / max(k.a, .001), vec3(2.2)) * (.86 + .22 * grit), a); metal *= 1. - a; gloss = mix(gloss, .28, a); } }

  if (uMat != 1 && uMat != 4) {                          // where the paint is gone: primer rim, then rust, polished steel where it is rubbed
    float deep = gone(texture2D(uForm, uv + vec2(1.4, -1.6) * uDpr * uTexel)) * gone(texture2D(uForm, uv + vec2(-1.6, 1.2) * uDpr * uTexel));
    float shine = clamp(rubbed(p) * 1.3 + smoothstep(.55, .75, noise(p * .05 + uSeed * 4.)), 0., 1.);
    vec3 under = mix(rust, steel * 1.15, shine); col = mix(col, mix(uMat == 2 ? vec3(.02) : vec3(.27, .10, .06), under, deep), b); gloss = mix(gloss, .2 + .45 * shine, b); metal = mix(metal, shine, b * deep);
  }
  // rust weeping from the bolts and down the sheet, dirt in the corners, sun-bleached top
  float weep = smoothstep(.56, .8, streak) * .55, touch = 1.;
  for (int i = 0; i < ${MAX_BOLTS}; i++) { if (i >= uBolts) break; vec2 q = p - uBolt[i].xy; float r = uBolt[i].z;
    if (q.y > 0.) weep = max(weep, exp(-abs(q.x + (noise(vec2(q.y * .08, float(i))) - .5) * 5.) / (r * .55)) * exp(-q.y / (r * 7.)) * (.35 + .65 * hash(vec2(float(i), uSeed))));
    if (length(q) < r * 1.6) touch = -1. - float(i); else touch = min(touch, mix(.45, 1., smoothstep(r * 1.5, r * 2.3, length(q - vec2(1., 1.6))))); }
  col = mix(col, rust * .9, clamp(weep * uGrime * 1.1, 0., .8));
  col *= 1. - uGrime * .44 * smoothstep(.42, .75, fbm(p * .018 + uSeed * 4.7)); col = mix(col, vec3(.40, .26, .15), uGrime * .10 * blot);
  col = mix(col, col * 1.18 + .02, uFade * (1. - p.y / uSize.y));
  if (touch < 0.) { col = mix(steel * .8, rust, smoothstep(.35, .65, noise(p * .6 + touch * 7.))); metal = .7; gloss = .5; } else col *= touch;

  float dif = max(0., dot(n, uLight)); vec3 r = reflect(vec3(0., 0., -1.), n);
  float spec = pow(max(0., dot(normalize(uLight + vec3(0., 0., 1.)), n)), mix(8., 90., gloss)) * gloss;
  vec3 amb = mix(vec3(.17, .115, .08), vec3(.36, .39, .41), .5 - .5 * n.y);
  vec3 lit = col * (1. - metal * .55) * (amb + vec3(1.34, 1.10, .83) * dif) + sky(r) * mix(.035 * gloss, .62, metal) * mix(vec3(1.), col * 2.2, metal) + vec3(1., .86, .66) * spec * (.35 + .65 * metal);
  lit *= uDepth < 0. ? mix(.35, 1., smoothstep(0., uBevel * 2.6, -d)) * mix(.72, 1., smoothstep(0., 16., -shape(p + vec2(-3., -7.)))) : mix(.80, 1., smoothstep(0., 7., -d));
  vec3 c = pow(clamp(lit / (1. + lit * .18), 0., 1.), vec3(1. / 2.2));
  gl_FragColor = vec4(c * cover + vec3(.05, .03, .02) * dark * (1. - cover), max(cover, dark));
}`;

const hex = (c) => { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => (v / 255) ** 2.2); };
const DEFAULTS = { mat: MAT.paint, color: '#888888', bevel: 5, depth: 3, wear: 0.6, dent: 0.5, grime: 0.6, shadow: 1, inkWear: 0.5, fade: 0.5, seed: 1, bolts: [], welds: [], rib: null, rub: null, ring: null, ink: null, light: [-0.46, -0.62, 0.64] };

let canvas = null, gl = null, form = null, light = null, tex = null, heights = null, frame = null, size = [0, 0];

function boot() {
  const own = canvas = document.createElement('canvas'); gl = own.getContext('webgl', { premultipliedAlpha: true, antialias: false, alpha: true }); size = [0, 0];
  if (!gl) return false;
  own.addEventListener('webglcontextlost', () => { if (canvas === own) gl = null; });       // phones drop it in the background: start over next time
  const program = (frag) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    return { p, at: new Proxy({}, { get: (o, k) => (o[k] ??= gl.getUniformLocation(p, k)) }) };
  };
  form = program(FORM); light = program(LIGHT);
  for (const { p } of [form, light]) if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(p)); gl = null; return false; }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const texture = (filter) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  tex = texture(gl.LINEAR); heights = texture(gl.NEAREST); frame = gl.createFramebuffer();
  return true;
}

/** Corner-cut rectangle as a polygon. `cut` is one number or [topLeft, topRight, bottomRight, bottomLeft]. */
export function cutRect(x, y, w, h, cut = 10) {
  const [a, b, c, d] = Array.isArray(cut) ? cut : [cut, cut, cut, cut], out = [];
  const add = (...p) => { const q = out.at(-1); if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.01) out.push(p); };
  add(x + a, y); add(x + w - b, y); add(x + w, y + b); add(x + w, y + h - c); add(x + w - c, y + h); add(x + d, y + h); add(x, y + h - d); add(x, y + a);
  return Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) < 0.01 ? out.slice(0, -1) : out;
}

/** A 2D canvas for lettering, in the same CSS pixels as the plate. */
export function inkCanvas(w, h, dpr, draw) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
  const g = c.getContext('2d'); g.scale(dpr, dpr); draw(g, w, h); return c;
}

/** Draws one plate into `target` (w x h CSS px). `spec.poly` is a list of points or `spec.ring` = [cx, cy, inner, outer]. */
export function plate(target, w, h, dpr, spec) {
  const s = { ...DEFAULTS, ...spec }, W = Math.max(1, Math.round(w * dpr)), Hh = Math.max(1, Math.round(h * dpr));
  if (target.width !== W || target.height !== Hh) { target.width = W; target.height = Hh; }
  const g = target.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, Hh);
  if (!gl && !boot()) return flat(g, w, h, dpr, s);
  if (size[0] < W || size[1] < Hh) {
    size = [Math.max(size[0], W), Math.max(size[1], Hh)]; [canvas.width, canvas.height] = size;
    gl.bindTexture(gl.TEXTURE_2D, heights); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size[0], size[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, heights, 0);
  }
  const poly = new Float32Array(MAX_POLY * 2); (s.poly ?? []).forEach((p, i) => poly.set(p, i * 2));
  const bolts = new Float32Array(MAX_BOLTS * 4); s.bolts.slice(0, MAX_BOLTS).forEach((b, i) => bolts.set([b[0], b[1], b[2] ?? 4, b[3] ?? 1], i * 4));
  const welds = new Float32Array(MAX_WELDS * 4); s.welds.slice(0, MAX_WELDS).forEach((b, i) => welds.set(b, i * 4));
  const L = Math.hypot(...s.light), f1 = (at, o) => { for (const k in o) gl.uniform1f(at[k], o[k]); };
  gl.viewport(0, 0, W, Hh); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex);
  if (s.ink) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s.ink); }
  gl.activeTexture(gl.TEXTURE0);
  for (const { p, at } of [form, light]) {
    gl.useProgram(p); gl.uniform2f(at.uSize, W / dpr, Hh / dpr); f1(at, { uDpr: dpr, uSeed: s.seed, uWear: s.wear, uBevel: s.bevel, uDepth: s.depth });
    gl.uniform2fv(at['uPoly[0]'], poly); gl.uniform1i(at.uN, s.poly?.length ?? 0); gl.uniform4f(at.uRing, ...(s.ring ?? [0, 0, 0, 0])); gl.uniform4f(at.uRub, ...(s.rub ?? [0, 0, 1, 0]));
    gl.uniform4fv(at['uBolt[0]'], bolts); gl.uniform1i(at.uBolts, Math.min(MAX_BOLTS, s.bolts.length)); gl.uniform1i(at.uMat, s.mat); gl.uniform1i(at.uInk, 1); gl.uniform1f(at.uInkOn, s.ink ? 1 : 0);
    if (p === form.p) {
      f1(at, { uDent: s.dent }); gl.uniform4fv(at['uWeld[0]'], welds); gl.uniform1i(at.uWelds, Math.min(MAX_WELDS, s.welds.length)); gl.uniform3f(at.uRib, ...(s.rib ?? [0, 0, 0]));
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.bindTexture(gl.TEXTURE_2D, null);
    } else {
      f1(at, { uGrime: s.grime, uShadow: s.shadow, uInkWear: s.inkWear, uFade: s.fade });
      gl.uniform3f(at.uBase, ...hex(s.color)); gl.uniform3f(at.uLight, ...s.light.map((v) => v / L)); gl.uniform2f(at.uTexel, 1 / size[0], 1 / size[1]); gl.uniform1i(at.uForm, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindTexture(gl.TEXTURE_2D, heights);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  if (gl.isContextLost()) { gl = null; return flat(g, w, h, dpr, s); }
  g.drawImage(canvas, 0, canvas.height - Hh, W, Hh, 0, 0, W, Hh);
}

// No WebGL at all: plain painted shape, still readable.
function flat(g, w, h, dpr, s) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.beginPath();
  if (s.ring) { g.arc(s.ring[0], s.ring[1], s.ring[3], 0, 7); g.arc(s.ring[0], s.ring[1], Math.max(0.01, s.ring[2]), 7, 0, true); } else s.poly.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p));
  g.closePath(); g.fillStyle = s.color; g.fill('evenodd'); g.lineWidth = 2; g.strokeStyle = '#1a130c'; g.stroke(); if (s.ink) g.drawImage(s.ink, 0, 0, w, h);
}
