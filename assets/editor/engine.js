// WebGL2 film engine.
//
// Pipeline, all on the GPU:
//   1. Glow pass: a small (GLOW_H px tall) highlight mask of the whole image,
//      blurred twice: tight and red for halation, wide and neutral for bloom.
//   2. Main pass, per output pixel:
//      linear light -> exposure, white balance, vignette -> + halation/bloom
//      -> stock crosstalk + saturation -> log exposure -> per-channel
//      characteristic curve -> black/white point, split tint -> grain.
//
// Grain and glow are defined relative to the full-resolution image, so the
// preview and a full-size export show the same look.

import { resolve } from './stocks.js';

const GLOW_H = 360;

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `
precision highp float;
precision highp int;
precision highp usampler2D;
#ifdef SRC16
uniform usampler2D uSrc;
vec3 fetchSrc(ivec2 p) { return vec3(texelFetch(uSrc, p, 0).rgb) / 65535.0; }
#else
uniform sampler2D uSrc;
vec3 srgbToLin(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
// A finished JPEG is display-referred. Expand its highlights back towards
// scene light so the film curve has something to roll off.
vec3 fetchSrc(ivec2 p) {
  vec3 c = srgbToLin(texelFetch(uSrc, p, 0).rgb);
  return c / (1.0 - 0.75 * min(c, vec3(0.995)));
}
#endif
uniform float uExposure;
uniform vec3 uWB;
vec3 develop(vec3 lin) { return lin * exp2(uExposure) * uWB; }
`;

const GLOW_FRAG = `#version 300 es
${COMMON}
// Glow starts gently below the threshold instead of switching on at it, so
// bright-but-not-blown areas (a white paw, a lit face) get a little too.
float softKnee(float x, float t) {
  float k = t * 0.5;
  float a = x - (t - k);
  if (a <= 0.0) return 0.0;
  return a < 2.0 * k ? a * a / (4.0 * k) : a - k;
}
uniform ivec2 uSrcSize;
uniform ivec2 uGlowSize;
uniform vec2 uThresh;   // halation, bloom thresholds (linear)
out vec4 outColor;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy);
  vec2 ratio = vec2(uSrcSize) / vec2(uGlowSize);
  ivec2 a = ivec2(floor(vec2(o) * ratio));
  ivec2 b = max(a + 1, ivec2(floor(vec2(o + 1) * ratio)));
  ivec2 step = max(ivec2(1), (b - a) / 4);
  float hal = 0.0, blm = 0.0, n = 0.0;
  for (int y = a.y; y < b.y; y += step.y) {
    for (int x = a.x; x < b.x; x += step.x) {
      vec3 c = develop(fetchSrc(min(ivec2(x, y), uSrcSize - 1)));
      float l = max(max(c.r, c.g), c.b);
      hal += softKnee(l, uThresh.x);
      blm += softKnee(dot(c, vec3(0.2126, 0.7152, 0.0722)), uThresh.y);
      n += 1.0;
    }
  }
  hal /= n; blm /= n;
  outColor = vec4(hal / (1.0 + hal), blm / (1.0 + blm), 0.0, 1.0);
}`;

const BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;      // texel step direction
uniform float uSigma;   // in texels
out vec4 outColor;
void main() {
  vec2 size = vec2(textureSize(uTex, 0));
  vec2 uv = gl_FragCoord.xy / size;
  float s = max(uSigma, 0.5);
  int r = int(min(ceil(s * 3.0), 48.0));
  vec4 acc = vec4(0.0); float wsum = 0.0;
  for (int i = -48; i <= 48; i++) {
    if (i < -r || i > r) continue;
    float w = exp(-float(i * i) / (2.0 * s * s));
    acc += texture(uTex, uv + uDir * float(i) / size) * w;
    wsum += w;
  }
  outColor = acc / wsum;
}`;

const MAIN_FRAG = `#version 300 es
${COMMON}
uniform ivec2 uTileSize;     // size of this render target
uniform ivec2 uTileOrigin;   // where it sits in the output image
uniform ivec2 uOutSize;      // whole output image
uniform float uFootprint;    // full-resolution pixels per output pixel
uniform float uRefH;         // full-resolution image height
uniform bool uFlipY;
uniform sampler2D uHal;
uniform sampler2D uBloom;
uniform float uHalAmt, uBloomAmt;
uniform float uVignette, uAspect;
uniform mat3 uMix;
uniform float uSat;
uniform vec2 uK;             // shadow, highlight slope per stop
uniform float uPivot;
uniform vec3 uChanPivot, uChanK;
uniform vec3 uLift, uWhite, uShadowTint, uHighTint;
uniform bool uBW;
uniform vec3 uBWWeights;
uniform vec3 uTone;
uniform float uGrainAmt, uGrainSize, uGrainColour, uGrainRough, uGrainShadows;
uniform uint uSeed;
out vec4 outColor;

uint pcg(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
float hash2(ivec2 c, uint seed) {
  return float(pcg(uint(c.x) ^ pcg(uint(c.y) + seed))) * (1.0 / 4294967295.0);
}
float vnoise(vec2 x, uint seed) {
  vec2 i = floor(x); vec2 f = x - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash2(c, seed), b = hash2(c + ivec2(1, 0), seed);
  float d = hash2(c + ivec2(0, 1), seed), e = hash2(c + ivec2(1, 1), seed);
  return (mix(mix(a, b, u.x), mix(d, e, u.x), u.y) - 0.5) * 2.0;
}
// Silver grain: clumps at the cell size with finer grains inside them.
float grain(vec2 p, float cell, uint seed) {
  float g1 = vnoise(p / cell, seed);
  float g2 = vnoise(p / (cell * 0.5) + 17.3, seed + 101u);
  float g3 = vnoise(p / (cell * 2.3) + 41.7, seed + 211u);
  // Clumping: fine grain is stronger where the coarse field is dense.
  float g = mix(g1, g2, 0.25 + uGrainRough * 0.35) * (0.75 + 0.5 * abs(g3));
  return g * 2.0;
}

float curve(float x, float kLo, float kHi, float pivot) {
  float t = x - pivot;
  float k = mix(kLo, kHi, smoothstep(-1.0, 1.0, t));
  return 1.0 / (1.0 + exp(-k * t * 2.0));
}

void main() {
  ivec2 local = ivec2(gl_FragCoord.xy);
  if (uFlipY) local.y = uTileSize.y - 1 - local.y;
  ivec2 gp = uTileOrigin + local;
  vec2 uv = (vec2(gp) + 0.5) / vec2(uOutSize);

  vec3 lin = develop(fetchSrc(local));

  // Vignette, in light.
  vec2 d = (uv - 0.5) * vec2(uAspect, 1.0);
  float r2 = dot(d, d) / dot(vec2(uAspect, 1.0) * 0.5, vec2(uAspect, 1.0) * 0.5);
  lin *= exp2(-uVignette * 1.6 * r2 * r2 - uVignette * 0.4 * r2);

  // Halation: light scattered back from the film base, picked up mostly by the red layer.
  float h = texture(uHal, uv).r;
  h = h / max(1.0 - h, 0.02);
  lin += vec3(1.0, 0.22, 0.04) * h * uHalAmt * 1.4;
  float bl = texture(uBloom, uv).g;
  bl = bl / max(1.0 - bl, 0.02);
  lin += vec3(1.0, 0.92, 0.85) * bl * uBloomAmt * 0.6;

  vec3 y;
  if (uBW) {
    float m = dot(max(lin, 0.0), uBWWeights);
    float e = log2(max(m, 1e-6) / 0.18);
    float v = curve(e, uK.x, uK.y, uPivot);
    y = vec3(v);
  } else {
    lin = max(uMix * lin, 0.0);
    float l = dot(lin, vec3(0.2126, 0.7152, 0.0722));
    lin = max(mix(vec3(l), lin, uSat), 0.0);
    vec3 e = log2(max(lin, vec3(1e-6)) / 0.18);
    y.r = curve(e.r, uK.x * uChanK.r, uK.y * uChanK.r, uPivot + uChanPivot.r);
    y.g = curve(e.g, uK.x * uChanK.g, uK.y * uChanK.g, uPivot + uChanPivot.g);
    y.b = curve(e.b, uK.x * uChanK.b, uK.y * uChanK.b, uPivot + uChanPivot.b);
  }

  float ly = dot(y, vec3(0.2126, 0.7152, 0.0722));
  y += uShadowTint * (1.0 - ly) * (1.0 - ly) * 1.6 + uHighTint * ly * ly * 1.6;
  if (uBW) y += uTone * ly * (1.0 - ly) * 2.0;
  y = uLift + (uWhite - uLift) * clamp(y, 0.0, 1.0);

  // Grain, sized in full-resolution pixels so it matches between preview and export.
  if (uGrainAmt > 0.0) {
    vec2 p = (vec2(gp) + 0.5) * uFootprint;
    float cell = uGrainSize * uRefH / 1500.0;
    float atten = min(1.0, cell / uFootprint);
    float mono = grain(p, cell, uSeed);
    // Dye clouds: colour grain is softer and larger than the silver grain, and only
    // shifts hue (zero mean across channels) so it doesn't read as pixel speckle.
    float dc = cell * 1.9;
    vec3 dye = vec3(vnoise(p / dc, uSeed + 7u), vnoise(p / dc + 3.1, uSeed + 13u), vnoise(p / dc + 7.7, uSeed + 29u));
    dye -= (dye.r + dye.g + dye.b) / 3.0;
    vec3 g = vec3(mono) * (1.0 - 0.35 * uGrainColour) + dye * uGrainColour * 1.3;
    float ly2 = clamp(dot(y, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    // Negative film: grain shows most in shadows and midtones and fades out in
    // the highlights. Slide film (uGrainShadows high) keeps more in deep shadows.
    float fadeHigh = 1.0 - smoothstep(0.5, 0.97, ly2);
    float lift = mix(0.35 + 0.65 * smoothstep(0.0, 0.18, ly2), 1.0, uGrainShadows);
    float w = fadeHigh * lift;
    // Grain modulates density: lighter areas move less in absolute terms.
    y += g * uGrainAmt * 0.05 * w * atten;
  }

  // Tiny dither against banding in smooth skies.
  y += (hash2(gp, 99u) - 0.5) / 255.0;
  outColor = vec4(clamp(y, 0.0, 1.0), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    throw new Error('Shader compile failed: ' + log);
  }
  return sh;
}

function program(gl, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    uniforms[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u: uniforms };
}

function wbMultipliers(temp, tint) {
  const r = Math.pow(2, temp * 0.45);
  const b = Math.pow(2, -temp * 0.45);
  const g = Math.pow(2, -tint * 0.3);
  const norm = 1 / (0.2126 * r + 0.7152 * g + 0.0722 * b);
  return [r * norm, g * norm, b * norm];
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export class FilmEngine {
  constructor(canvas) {
    this.canvas = canvas || document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, alpha: false,
    });
    if (!gl) throw new Error('This browser has no WebGL2, which the editor needs.');
    this.gl = gl;
    this.maxTex = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);
    this.programs = {};
    this.glowTargets = {};
    this.seed = 1;
  }

  _prog(kind, name) {
    const key = name + ':' + kind;
    if (!this.programs[key]) {
      const def = kind === 'linear16' ? '#define SRC16\n' : '';
      let src = name === 'glow' ? GLOW_FRAG : name === 'main' ? MAIN_FRAG : BLUR_FRAG;
      if (name !== 'blur') src = src.replace('precision highp float;', def + 'precision highp float;');
      this.programs[key] = program(this.gl, src);
    }
    return this.programs[key];
  }

  setSeed(name) { this.seed = (hashString(name || 'film') % 100000) + 1; }

  // Uploads an image (preview-sized) and returns a handle.
  // img: { kind: 'linear16', width, height, data: Uint16Array RGB } or
  //      { kind: 'srgb8', width, height, data: Uint8ClampedArray RGBA } or
  //      { kind: 'srgb8', width, height, source: canvas/ImageBitmap }
  // region (optional): { x, y, w, h } sub-rectangle of a larger linear16 buffer.
  upload(img, region) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const r = region || { x: 0, y: 0, w: img.width, h: img.height };
    if (img.kind === 'linear16') {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, img.width);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16UI, r.w, r.h, 0, gl.RGB_INTEGER, gl.UNSIGNED_SHORT, img.data);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    } else if (img.data) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, img.width);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y);
      const view = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, r.w, r.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, view);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    } else {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img.source);
    }
    return { tex, kind: img.kind, width: r.w, height: r.h };
  }

  release(handle) { if (handle?.tex) this.gl.deleteTexture(handle.tex); }

  _target(name, w, h, linear) {
    const gl = this.gl;
    let t = this.glowTargets[name];
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    t = { tex, fb, w, h };
    this.glowTargets[name] = t;
    return t;
  }

  _draw(fb, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Builds the halation and bloom textures from a (preview) source.
  computeGlow(src, r) {
    const gl = this.gl;
    const gh = Math.min(GLOW_H, src.height);
    const gw = Math.max(1, Math.round(gh * src.width / src.height));
    const mask = this._target('mask', gw, gh, true);
    const tmp = this._target('tmp', gw, gh, true);
    const hal = this._target('hal', gw, gh, true);
    const bloom = this._target('bloom', gw, gh, true);
    const need = r.halation.amount > 0 || r.bloom.amount > 0;
    if (!need) { this._glow = { hal, bloom, off: true }; return this._glow; }

    const g = this._prog(src.kind, 'glow');
    gl.useProgram(g.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(g.u.uSrc, 0);
    gl.uniform2i(g.u.uSrcSize, src.width, src.height);
    gl.uniform2i(g.u.uGlowSize, gw, gh);
    gl.uniform2f(g.u.uThresh, r.halation.threshold, r.bloom.threshold);
    gl.uniform1f(g.u.uExposure, r.exposure + (src.kind === 'linear16' ? this.baseline : 0));
    gl.uniform3fv(g.u.uWB, wbMultipliers(r.temp, r.tint));
    this._draw(mask.fb, gw, gh);

    const b = this._prog('x', 'blur');
    gl.useProgram(b.p);
    gl.uniform1i(b.u.uTex, 0);
    const pass = (from, to, dir, sigma) => {
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(b.u.uDir, dir[0], dir[1]);
      gl.uniform1f(b.u.uSigma, sigma);
      this._draw(to.fb, gw, gh);
    };
    const sh = r.halation.radius * gh;
    pass(mask, tmp, [1, 0], sh); pass(tmp, hal, [0, 1], sh);
    const sb = r.bloom.radius * gh;
    pass(mask, tmp, [1, 0], sb); pass(tmp, bloom, [0, 1], sb);
    this._glow = { hal, bloom, off: false };
    return this._glow;
  }

  // Main pass into the current framebuffer.
  // opts: { fb (null = canvas), tileW, tileH, origin [x,y], outW, outH, refH, flipY }
  _main(src, r, glow, opts) {
    const gl = this.gl;
    const m = this._prog(src.kind, 'main');
    gl.useProgram(m.p);
    const u = m.u;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(u.uSrc, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glow.hal.tex);
    gl.uniform1i(u.uHal, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glow.bloom.tex);
    gl.uniform1i(u.uBloom, 2);
    gl.activeTexture(gl.TEXTURE0);

    gl.uniform2i(u.uTileSize, opts.tileW, opts.tileH);
    gl.uniform2i(u.uTileOrigin, opts.origin[0], opts.origin[1]);
    gl.uniform2i(u.uOutSize, opts.outW, opts.outH);
    gl.uniform1f(u.uFootprint, opts.refH / opts.outH);
    gl.uniform1f(u.uRefH, opts.refH);
    gl.uniform1i(u.uFlipY, opts.flipY ? 1 : 0);
    gl.uniform1f(u.uExposure, r.exposure + (src.kind === 'linear16' ? this.baseline : 0));
    gl.uniform3fv(u.uWB, wbMultipliers(r.temp, r.tint));
    gl.uniform1f(u.uHalAmt, glow.off ? 0 : r.halation.amount);
    gl.uniform1f(u.uBloomAmt, glow.off ? 0 : r.bloom.amount);
    gl.uniform1f(u.uVignette, r.vignette);
    gl.uniform1f(u.uAspect, opts.outW / opts.outH);
    const mx = r.mix;
    // GLSL mat3 is column-major; our rows are output channels.
    gl.uniformMatrix3fv(u.uMix, false, [
      mx[0][0], mx[1][0], mx[2][0],
      mx[0][1], mx[1][1], mx[2][1],
      mx[0][2], mx[1][2], mx[2][2],
    ]);
    gl.uniform1f(u.uSat, r.sat);
    gl.uniform2f(u.uK, r.kLo, r.kHi);
    gl.uniform1f(u.uPivot, r.pivot);
    gl.uniform3f(u.uChanPivot, r.chan[0][0], r.chan[1][0], r.chan[2][0]);
    gl.uniform3f(u.uChanK, r.chan[0][1], r.chan[1][1], r.chan[2][1]);
    gl.uniform3fv(u.uLift, r.lift);
    gl.uniform3fv(u.uWhite, r.white);
    gl.uniform3fv(u.uShadowTint, r.shadow);
    gl.uniform3fv(u.uHighTint, r.highlight);
    gl.uniform1i(u.uBW, r.bw ? 1 : 0);
    gl.uniform3fv(u.uBWWeights, r.bw || [0.2126, 0.7152, 0.0722]);
    gl.uniform3fv(u.uTone, r.tone || [0, 0, 0]);
    gl.uniform1f(u.uGrainAmt, r.grain.amount);
    gl.uniform1f(u.uGrainSize, r.grain.size);
    gl.uniform1f(u.uGrainColour, r.grain.colour);
    gl.uniform1f(u.uGrainRough, r.grain.rough);
    gl.uniform1f(u.uGrainShadows, r.grain.shadows);
    gl.uniform1ui(u.uSeed, this.seed);
    this._draw(opts.fb || null, opts.tileW, opts.tileH);
  }

  // Renders a preview source onto this.canvas. refH = full-resolution height.
  render(src, params, refH) {
    const r = resolve(params);
    if (this.canvas.width !== src.width || this.canvas.height !== src.height) {
      this.canvas.width = src.width;
      this.canvas.height = src.height;
    }
    const glow = this.computeGlow(src, r);
    this._main(src, r, glow, {
      fb: null, tileW: src.width, tileH: src.height, origin: [0, 0],
      outW: src.width, outH: src.height, refH: refH || src.height, flipY: true,
    });
    return this.canvas;
  }

  // Renders a small source to an ImageData (for stock thumbnails).
  renderToImageData(src, params, refH) {
    const r = resolve(params);
    const glow = this.computeGlow(src, r);
    const t = this._target('out', src.width, src.height, false);
    this._main(src, r, glow, {
      fb: t.fb, tileW: src.width, tileH: src.height, origin: [0, 0],
      outW: src.width, outH: src.height, refH: refH || src.height, flipY: false,
    });
    const px = new Uint8ClampedArray(src.width * src.height * 4);
    this.gl.readPixels(0, 0, src.width, src.height, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
    return new ImageData(px, src.width, src.height);
  }

  // Full export in tiles. full: image object at export size (see upload()).
  // previewSrc: uploaded preview handle used for the glow. Calls put(imageData, x, y) per tile.
  async renderTiles(full, previewSrc, params, refH, put, onProgress) {
    const r = resolve(params);
    const glow = this.computeGlow(previewSrc, r);
    const T = Math.min(this.maxTex, 2048);
    const tilesX = Math.ceil(full.width / T), tilesY = Math.ceil(full.height / T);
    let done = 0;
    for (let ty = 0; ty < tilesY; ty++) {
      for (let tx = 0; tx < tilesX; tx++) {
        const x = tx * T, y = ty * T;
        const w = Math.min(T, full.width - x), h = Math.min(T, full.height - y);
        let src;
        if (full.kind === 'linear16' || full.data) {
          src = this.upload(full, { x, y, w, h });
        } else {
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(full.source, x, y, w, h, 0, 0, w, h);
          src = this.upload({ kind: 'srgb8', width: w, height: h, source: c });
        }
        const t = this._target('tile', w, h, false);
        this._main(src, r, glow, {
          fb: t.fb, tileW: w, tileH: h, origin: [x, y],
          outW: full.width, outH: full.height, refH, flipY: false,
        });
        const px = new Uint8ClampedArray(w * h * 4);
        this.gl.readPixels(0, 0, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
        this.release(src);
        put(new ImageData(px, w, h), x, y);
        done++;
        onProgress?.(done / (tilesX * tilesY));
        await new Promise((res) => setTimeout(res, 0));
      }
    }
  }
}

// Default brightening for RAW data developed without auto-brightness.
FilmEngine.prototype.baseline = 0.5;
