// WebGL2 film engine.
//
// Pipeline, all on the GPU:
//   1. Analysis pass over the whole (preview) image at GLOW_H px tall:
//      a highlight mask for halation and bloom, and log luminance for clarity.
//      Each is blurred to its own radius.
//   2. Main pass, per output pixel:
//      crop/straighten -> linear light -> sharpen, clarity -> exposure, white balance,
//      vignette, light leak, halation/bloom -> stock crosstalk + saturation
//      -> log exposure -> per-channel characteristic curve -> black/white point,
//      split tint -> grain.
//
// Grain, glow, clarity and leaks are defined relative to the full image, so the
// preview, the 1:1 zoom and a full-size export all show the same look.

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
#elif defined(SRC_FLOG) || defined(SRC_FLOG2)
uniform sampler2D uSrc;
// Fujifilm F-Log / F-Log2 (from Fujifilm's published curves) to scene-linear
// reflectance, where 18 % grey is 0.18. Then F-Gamut (Rec.2020 primaries) to Rec.709.
#ifdef SRC_FLOG
const float FA = 0.555556, FB = 0.009468, FC = 0.344676, FD = 0.790453, FE = 8.735631, FF = 0.092864, FCUT = 0.100537775223865;
#else
const float FA = 5.555556, FB = 0.064829, FC = 0.245281, FD = 0.384316, FE = 8.799461, FF = 0.092864, FCUT = 0.100686685370811;
#endif
float flogToLin(float v) {
  return v >= FCUT ? (pow(10.0, (v - FD) / FC) - FB) / FA : (v - FF) / FE;
}
const mat3 GAMUT2020TO709 = mat3(
  1.6605, -0.1246, -0.0182,
  -0.5876, 1.1329, -0.1006,
  -0.0728, -0.0083, 1.1187);
vec3 fetchSrc(ivec2 p) {
  vec3 c = texelFetch(uSrc, p, 0).rgb;
  vec3 l = vec3(flogToLin(c.r), flogToLin(c.g), flogToLin(c.b));
  return max(GAMUT2020TO709 * l, 0.0);
}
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
  float hal = 0.0, blm = 0.0, lg = 0.0, n = 0.0;
  for (int y = a.y; y < b.y; y += step.y) {
    for (int x = a.x; x < b.x; x += step.x) {
      vec3 raw = fetchSrc(min(ivec2(x, y), uSrcSize - 1));
      vec3 c = develop(raw);
      float l = max(max(c.r, c.g), c.b);
      hal += softKnee(l, uThresh.x);
      blm += softKnee(dot(c, vec3(0.2126, 0.7152, 0.0722)), uThresh.y);
      lg += log2(max(dot(raw, vec3(0.2126, 0.7152, 0.0722)), 1e-4));
      n += 1.0;
    }
  }
  hal /= n; blm /= n; lg /= n;
  // Log luminance of the undeveloped image, packed into 0..1 (range -14..+2 stops).
  outColor = vec4(hal / (1.0 + hal), blm / (1.0 + blm), clamp((lg + 14.0) / 16.0, 0.0, 1.0), 1.0);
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
uniform bool uFlipY;
// Geometry: output pixel -> source pixel (source = whole image at this scale).
uniform vec2 uSrcFull;       // size of the whole source image
uniform vec2 uSrcOrigin;     // where the uploaded texture starts in it
uniform vec2 uCropOrigin;    // crop corner, in source pixels before rotation
uniform vec2 uCenter;        // rotation centre
uniform vec4 uWeave;         // gate weave for this frame: offset x, y (source px), angle, zoom
uniform mat2 uRot;
uniform float uFootprint;    // full-resolution pixels per source pixel
uniform float uRefH;         // full-resolution image height
uniform sampler2D uHal;
uniform sampler2D uBloom;
uniform sampler2D uClar;
uniform float uHalAmt, uBloomAmt;
uniform float uHalThresh;     // halation threshold in this source's light scale
uniform float uSharpen, uClarity;
uniform float uSoften;        // lens + scan softness, 0..1
uniform float uDenoise;       // sensor noise clean-up before the grain, 0..1
uniform float uFalloff;       // projected-print edge falloff: softer, darker edges
uniform float uFringe;        // colour fringing: red/blue layers slightly out of register
uniform float uShadowGrain;   // extra grain and mottling in underexposed areas
uniform float uFloorEv;       // thin-negative floor: below this exposure, tones merge into flat base fog

// A negative records nothing below a certain exposure: those tones merge into
// the film's base + fog, a flat lifted dark rather than hidden detail.
// Smooth maximum of e and the floor, in stops.
float toeFloor(float e) {
  return uFloorEv + log2(1.0 + exp2((e - uFloorEv) * 1.6)) / 1.6;
}
uniform float uVignette, uAspect;
uniform float uLeak;
uniform vec2 uLeakA, uLeakB;  // leak centres in output uv
uniform vec2 uLeakR;          // their radii
uniform vec3 uLeakColor;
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
  float g = mix(g1, g2, 0.25 + uGrainRough * 0.35) * (0.75 + 0.5 * abs(g3));
  return g * 2.0;
}

float curve(float x, float kLo, float kHi, float pivot) {
  float t = x - pivot;
  float k = mix(kLo, kHi, smoothstep(-1.0, 1.0, t));
  return 1.0 / (1.0 + exp(-k * t * 2.0));
}

// Bilinear sample of the source at a source-pixel position.
vec3 sampleSrc(vec2 P) {
  vec2 l = P - uSrcOrigin - 0.5;
  ivec2 i = ivec2(floor(l));
  vec2 f = l - vec2(i);
  ivec2 mx = textureSize(uSrc, 0) - 1;
  vec3 a = fetchSrc(clamp(i, ivec2(0), mx));
  vec3 b = fetchSrc(clamp(i + ivec2(1, 0), ivec2(0), mx));
  vec3 c = fetchSrc(clamp(i + ivec2(0, 1), ivec2(0), mx));
  vec3 d = fetchSrc(clamp(i + ivec2(1, 1), ivec2(0), mx));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  ivec2 local = ivec2(gl_FragCoord.xy);
  if (uFlipY) local.y = uTileSize.y - 1 - local.y;
  ivec2 gp = uTileOrigin + local;
  vec2 uv = (vec2(gp) + 0.5) / vec2(uOutSize);

  // Crop and straighten.
  vec2 Q = uCropOrigin + vec2(gp) + 0.5;
  // Gate weave: the frame sits a little differently in the gate each time.
  if (uWeave.w != 1.0 || uWeave.x != 0.0 || uWeave.y != 0.0) {
    vec2 q = (Q - uCenter) * uWeave.w;
    float cw = cos(uWeave.z), sw = sin(uWeave.z);
    Q = uCenter + vec2(cw * q.x - sw * q.y, sw * q.x + cw * q.y) + uWeave.xy;
  }
  vec2 P = uCenter + uRot * (Q - uCenter);
  vec2 suv = P / uSrcFull;

  // Distance from the frame centre: 0 at the centre, 1 in the corners.
  vec2 dd0 = (uv - 0.5) * vec2(uAspect, 1.0);
  float rr = length(dd0) / length(vec2(uAspect, 1.0) * 0.5);

  vec3 raw = sampleSrc(P);

  // Colour fringing: the red and blue records sit a fraction of a pixel out of
  // register, a little more towards the edges.
  if (uFringe > 0.0) {
    vec2 radial = (P - uCenter) / max(length(P - uCenter), 1e-3) * rr;
    vec2 o = (radial + vec2(0.6, 0.35)) * uFringe * uRefH / 2200.0 / uFootprint;
    raw.r = sampleSrc(P + o).r;
    raw.b = sampleSrc(P - o).b;
  }

  // Sensor noise clean-up. A digital camera's colour speckle and fine luminance
  // noise read as "digital" under film grain, so they are smoothed first: colour
  // is averaged over a small disc, luminance only where neighbours are similar,
  // so edges stay put. The radius is in source pixels, where the noise lives.
  if (uDenoise > 0.0) {
    const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
    float rd = 1.2 + uDenoise * 1.6;
    float lc = dot(raw, LW);
    vec3 sumRGB = raw; float sumL = lc;
    float accL = lc, wL = 1.0;
    float tol = 0.06 * lc + 0.003;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982 + 0.3927;
      vec3 s = sampleSrc(P + uRot * vec2(cos(a), sin(a)) * rd);
      float ls = dot(s, LW);
      sumRGB += s; sumL += ls;
      float dl = (ls - lc) / tol;
      float w = exp(-dl * dl);
      accL += ls * w; wL += w;
    }
    vec3 chroma = sumRGB / max(sumL, 1e-6);
    float L = mix(lc, accL / wL, uDenoise * 0.7);
    raw = mix(raw, chroma * L, clamp(uDenoise * 1.25, 0.0, 1.0));
  }

  // Softness: consumer lenses and lab scans don't resolve the finest detail.
  // The radius is set in full-resolution pixels, so preview and export agree.
  // Projection softens the edges further.
  float soft = max(uSoften, uFalloff * smoothstep(0.45, 1.0, rr) * 0.9);
  if (soft > 0.0) {
    // A consumer lens and lab scan resolve roughly 1/1500 of the frame height.
    float rs = (0.4 + soft * 1.6) * uRefH / 1600.0 / uFootprint;
    if (rs > 0.25) {
      vec3 acc = raw * 0.2;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853982;
        acc += sampleSrc(P + uRot * vec2(cos(a), sin(a)) * rs) * 0.1;
      }
      raw = mix(raw, acc, clamp(soft * 1.2, 0.0, 1.0));
    }
  }

  // Sharpening (unsharp mask, in light).
  if (uSharpen > 0.0) {
    vec2 dx = uRot * vec2(1.0, 0.0), dy = uRot * vec2(0.0, 1.0);
    vec3 blur = 0.25 * (sampleSrc(P + dx) + sampleSrc(P - dx) + sampleSrc(P + dy) + sampleSrc(P - dy));
    raw = max(raw + (raw - blur) * uSharpen * 1.6, 0.0);
  }

  // Clarity: local contrast against a soft, large-radius base.
  if (uClarity != 0.0) {
    float l = dot(raw, vec3(0.2126, 0.7152, 0.0722));
    float e = log2(max(l, 1e-4));
    float base = texture(uClar, suv).b * 16.0 - 14.0;
    float detail = clamp(e - base, -3.0, 3.0);
    float mid = 1.0 - smoothstep(1.5, 3.0, abs(detail));
    raw *= exp2(detail * uClarity * 0.45 * mid);
  }

  vec3 lin = develop(raw);
  // Scene exposure in stops from mid grey, for exposure-dependent grain.
  float eScene = log2(max(dot(lin, vec3(0.2126, 0.7152, 0.0722)), 1e-5) / 0.18);

  // Vignette, in light (in the frame, so it follows the crop).
  vec2 d = (uv - 0.5) * vec2(uAspect, 1.0);
  float r2 = dot(d, d) / dot(vec2(uAspect, 1.0) * 0.5, vec2(uAspect, 1.0) * 0.5);
  lin *= exp2(-uVignette * 1.6 * r2 * r2 - uVignette * 0.4 * r2);
  // Projected print: the lamp's hot spot leaves the edges a little darker and warmer.
  if (uFalloff > 0.0) {
    float f = smoothstep(0.3, 1.05, rr);
    lin *= exp2(-uFalloff * 1.1 * f) * mix(vec3(1.0), vec3(1.03, 1.0, 0.94), f * uFalloff);
  }

  // Light leak: warm light fogging the film from one edge.
  if (uLeak > 0.0) {
    vec2 la = (uv - uLeakA) * vec2(uAspect, 1.0);
    vec2 lb = (uv - uLeakB) * vec2(uAspect, 1.0);
    float g = exp(-dot(la, la) / (uLeakR.x * uLeakR.x)) + 0.55 * exp(-dot(lb, lb) / (uLeakR.y * uLeakR.y));
    // Redder at the fringe, hotter and yellower in the core, like real fogging.
    vec3 core = mix(uLeakColor, vec3(1.0, 0.85, 0.55), smoothstep(0.6, 1.4, g));
    lin += core * g * uLeak * uLeak * 1.1;
  }

  // Halation: light that passed through the film, reflected off the base and came
  // back through the red-sensitive layer. It shows as a narrow red-orange rim just
  // outside bright edges, visible only where the surroundings are dark; the bright
  // area itself stays sharp and untouched.
  float selfL = max(max(lin.r, lin.g), lin.b);
  float dark = 1.0 - smoothstep(0.12 * uHalThresh, 0.9 * uHalThresh, selfL);
  float h = texture(uHal, suv).r;
  h = h / max(1.0 - h, 0.05);
  lin += vec3(1.0, 0.24, 0.05) * h * uHalAmt * 0.7 * dark;
  // Bloom: a faint, wide haze from the lens and the scan; also kept off the highlights.
  float bl = texture(uBloom, suv).g;
  bl = bl / max(1.0 - bl, 0.05);
  lin += vec3(1.0, 0.9, 0.8) * bl * uBloomAmt * 0.35 * mix(1.0, dark, 0.7);

  vec3 y;
  if (uBW) {
    float m = dot(max(lin, 0.0), uBWWeights);
    float e = toeFloor(log2(max(m, 1e-6) / 0.18));
    y = vec3(curve(e, uK.x, uK.y, uPivot));
  } else {
    lin = max(uMix * lin, 0.0);
    float l = dot(lin, vec3(0.2126, 0.7152, 0.0722));
    lin = max(mix(vec3(l), lin, uSat), 0.0);
    vec3 e = log2(max(lin, vec3(1e-6)) / 0.18);
    // All channels share one floor, so deep shadows go to a flat, slightly coloured grey.
    float eL = log2(max(dot(lin, vec3(0.2126, 0.7152, 0.0722)), 1e-6) / 0.18);
    float lifted = toeFloor(eL) - eL;
    e += lifted;
    y.r = curve(e.r, uK.x * uChanK.r, uK.y * uChanK.r, uPivot + uChanPivot.r);
    y.g = curve(e.g, uK.x * uChanK.g, uK.y * uChanK.g, uPivot + uChanPivot.g);
    y.b = curve(e.b, uK.x * uChanK.b, uK.y * uChanK.b, uPivot + uChanPivot.b);
  }

  float ly = dot(y, vec3(0.2126, 0.7152, 0.0722));
  y += uShadowTint * (1.0 - ly) * (1.0 - ly) * 1.6 + uHighTint * ly * ly * 1.6;
  if (uBW) y += uTone * ly * (1.0 - ly) * 2.0;
  y = uLift + (uWhite - uLift) * clamp(y, 0.0, 1.0);

  // Grain lives on the film, so it is laid out in output pixels.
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
    // In a scan the grain is plainest in the midtones; near-black areas of a
    // print carry less of it (thin-negative mottling is added separately below).
    float lift = mix(0.4 + 0.6 * smoothstep(0.02, 0.25, ly2), 1.0, uGrainShadows * 0.6);
    // Underexposed areas (thin negative) are grainier and mottled with colour.
    float under = smoothstep(-1.0, -4.5, eScene) * uShadowGrain;
    float boost = 1.0 + 2.2 * under;
    vec3 mot = vec3(vnoise(p / (cell * 14.0), uSeed + 41u), vnoise(p / (cell * 14.0) + 5.3, uSeed + 43u), vnoise(p / (cell * 14.0) + 9.1, uSeed + 47u));
    mot -= (mot.r + mot.g + mot.b) / 3.0;
    y += g * uGrainAmt * 0.05 * fadeHigh * lift * boost * atten;
    y += mot * under * uGrainAmt * 0.05 * min(1.0, cell * 14.0 / uFootprint);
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
    throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(sh));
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

// Crop rectangle (fractions of the image) and straighten angle (degrees).
export function cropOf(params) {
  const c = params.crop || {};
  return {
    x: c.x ?? 0, y: c.y ?? 0, w: c.w ?? 1, h: c.h ?? 1,
    angle: params.angle || 0,
  };
}

// Output size for a source of srcW x srcH with this crop.
export function outputSize(params, srcW, srcH) {
  const c = cropOf(params);
  return { w: Math.max(1, Math.round(c.w * srcW)), h: Math.max(1, Math.round(c.h * srcH)) };
}

// Geometry for a source of size S: maps output pixel -> source pixel.
function geometry(params, S) {
  const c = cropOf(params);
  const a = (c.angle * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  return {
    cropOrigin: [c.x * S[0], c.y * S[1]],
    center: [S[0] / 2, S[1] / 2],
    // column-major mat2: rotate by -angle (the image turns by +angle on screen)
    rot: [cos, -sin, sin, cos],
    map(qx, qy) {
      const dx = qx - S[0] / 2, dy = qy - S[1] / 2;
      return [S[0] / 2 + cos * dx + sin * dy, S[1] / 2 - sin * dx + cos * dy];
    },
  };
}

// Light leak placement from a position 0..1 around the frame.
function leakSpots(pos) {
  const t = ((pos % 1) + 1) % 1;
  const side = Math.floor(t * 4), f = (t * 4) % 1;
  const along = 0.15 + f * 0.7;
  const pts = [
    [along, -0.08], [1.08, along], [1 - along, 1.08], [-0.08, 1 - along],
  ];
  const a = pts[side];
  const b = side % 2 === 0 ? [a[0] + 0.18, a[1] + (side === 0 ? 0.05 : -0.05)] : [a[0] + (side === 1 ? -0.05 : 0.05), a[1] + 0.2];
  return { a, b };
}

const LEAK_COLOURS = {
  amber: [1.0, 0.42, 0.08],
  red: [1.0, 0.16, 0.06],
  magenta: [0.95, 0.18, 0.45],
  gold: [1.0, 0.7, 0.2],
};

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
    this.targets = {};
    this.seed = 1;
  }

  _prog(kind, name) {
    const key = name + ':' + kind;
    if (!this.programs[key]) {
      const def = kind === 'linear16' ? '#define SRC16\n'
        : kind === 'flog' ? '#define SRC_FLOG\n'
          : kind === 'flog2' ? '#define SRC_FLOG2\n' : '';
      let src = name === 'glow' ? GLOW_FRAG : name === 'main' ? MAIN_FRAG : BLUR_FRAG;
      if (name !== 'blur') src = src.replace('precision highp float;', def + 'precision highp float;');
      this.programs[key] = program(this.gl, src);
    }
    return this.programs[key];
  }

  setSeed(name) { this.seed = (hashString(name || 'film') % 100000) + 1; }

  // Uploads an image and returns a handle.
  // img: { kind: 'linear16', width, height, data: Uint16Array RGB } or
  //      { kind: 'srgb8', width, height, data: Uint8ClampedArray RGBA } or
  //      { kind: 'srgb8', width, height, source: canvas/ImageBitmap }
  // region (optional): { x, y, w, h } sub-rectangle of a larger buffer.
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
    if (img.kind === 'linear16' || img.data) {
      const sixteen = img.kind === 'linear16';
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, sixteen ? 2 : 4);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, img.width);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y);
      if (sixteen) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16UI, r.w, r.h, 0, gl.RGB_INTEGER, gl.UNSIGNED_SHORT, img.data);
      } else {
        const view = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, r.w, r.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, view);
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    } else if (region) {
      const c = document.createElement('canvas');
      c.width = r.w; c.height = r.h;
      c.getContext('2d').drawImage(img.source, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    } else {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img.source);
    }
    return { tex, kind: img.kind, width: r.w, height: r.h, origin: [r.x, r.y], full: [img.width, img.height] };
  }

  release(handle) { if (handle?.tex) this.gl.deleteTexture(handle.tex); }

  _target(name, w, h, linear) {
    const gl = this.gl;
    let t = this.targets[name];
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
    this.targets[name] = t;
    return t;
  }

  _draw(fb, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Builds the halation, bloom and clarity textures from a whole-image (preview) source.
  computeGlow(src, r) {
    const gl = this.gl;
    const gh = Math.min(GLOW_H, src.height);
    const gw = Math.max(1, Math.round(gh * src.width / src.height));
    const mask = this._target('mask', gw, gh, true);
    const tmp = this._target('tmp', gw, gh, true);
    const hal = this._target('hal', gw, gh, true);
    const bloom = this._target('bloom', gw, gh, true);
    const clar = this._target('clar', gw, gh, true);
    const need = r.halation.amount > 0 || r.bloom.amount > 0 || r.clarity !== 0;
    if (!need) return { hal, bloom, clar, off: true };

    const g = this._prog(src.kind, 'glow');
    gl.useProgram(g.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(g.u.uSrc, 0);
    gl.uniform2i(g.u.uSrcSize, src.width, src.height);
    gl.uniform2i(g.u.uGlowSize, gw, gh);
    // JPEG/video white expands to about 4.0 in light (see fetchSrc), so only
    // near-white areas should glow: raise the thresholds to match.
    const tk = src.kind === 'srgb8' ? 2.0 : 1;
    gl.uniform2f(g.u.uThresh, r.halation.threshold * tk, r.bloom.threshold * tk);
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
    const sc = 0.012 * gh;
    pass(mask, tmp, [1, 0], sc); pass(tmp, clar, [0, 1], sc);
    return { hal, bloom, clar, off: false };
  }

  // Main pass. src: uploaded handle (whole image or a region of it).
  // opts: { fb (null = canvas), tileW, tileH, origin [x,y], outW, outH, refH, flipY }
  _main(src, r, glow, params, opts) {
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
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, glow.clar.tex);
    gl.uniform1i(u.uClar, 3);
    gl.activeTexture(gl.TEXTURE0);

    const S = src.full;
    const geo = geometry(params, S);
    gl.uniform2i(u.uTileSize, opts.tileW, opts.tileH);
    gl.uniform2i(u.uTileOrigin, opts.origin[0], opts.origin[1]);
    gl.uniform2i(u.uOutSize, opts.outW, opts.outH);
    gl.uniform1i(u.uFlipY, opts.flipY ? 1 : 0);
    gl.uniform2f(u.uSrcFull, S[0], S[1]);
    gl.uniform2f(u.uSrcOrigin, src.origin[0], src.origin[1]);
    gl.uniform2fv(u.uCropOrigin, geo.cropOrigin);
    gl.uniform2fv(u.uCenter, geo.center);
    gl.uniformMatrix2fv(u.uRot, false, geo.rot);
    const wv = opts.weave || [0, 0, 0, 1];
    gl.uniform4f(u.uWeave, wv[0], wv[1], wv[2], wv[3]);
    gl.uniform1f(u.uFootprint, opts.refH / S[1]);
    gl.uniform1f(u.uRefH, opts.refH);
    gl.uniform1f(u.uExposure, r.exposure + (src.kind === 'linear16' ? this.baseline : 0));
    gl.uniform3fv(u.uWB, wbMultipliers(r.temp, r.tint));
    gl.uniform1f(u.uHalAmt, glow.off ? 0 : r.halation.amount);
    gl.uniform1f(u.uHalThresh, r.halation.threshold * (src.kind === 'srgb8' ? 2.0 : 1));
    gl.uniform1f(u.uBloomAmt, glow.off ? 0 : r.bloom.amount);
    gl.uniform1f(u.uSharpen, r.sharpen);
    gl.uniform1f(u.uSoften, r.soften);
    gl.uniform1f(u.uDenoise, r.denoise);
    gl.uniform1f(u.uFalloff, r.falloff);
    gl.uniform1f(u.uFringe, r.fringe);
    gl.uniform1f(u.uShadowGrain, r.shadowGrain);
    gl.uniform1f(u.uFloorEv, r.floorEv);
    gl.uniform1f(u.uClarity, glow.off ? 0 : r.clarity);
    gl.uniform1f(u.uVignette, r.vignette);
    gl.uniform1f(u.uAspect, opts.outW / opts.outH);
    const leak = leakSpots(r.leak.position);
    gl.uniform1f(u.uLeak, r.leak.amount);
    gl.uniform2fv(u.uLeakA, leak.a);
    gl.uniform2fv(u.uLeakB, leak.b);
    gl.uniform2f(u.uLeakR, 0.18 + r.leak.size * 0.35, 0.12 + r.leak.size * 0.25);
    gl.uniform3fv(u.uLeakColor, LEAK_COLOURS[r.leak.colour] || LEAK_COLOURS.amber);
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
    gl.uniform1ui(u.uSeed, opts.seed ?? this.seed);
    this._draw(opts.fb || null, opts.tileW, opts.tileH);
  }

  // Renders a whole-image (preview) source onto this.canvas.
  // extra: { weave: [dx, dy, angle, zoom] } for video frames.
  render(src, params, refH, extra = {}) {
    const r = resolve(params);
    const out = outputSize(params, src.width, src.height);
    if (this.canvas.width !== out.w || this.canvas.height !== out.h) {
      this.canvas.width = out.w;
      this.canvas.height = out.h;
    }
    const glow = this.computeGlow(src, r);
    this._main(src, r, glow, params, {
      fb: null, tileW: out.w, tileH: out.h, origin: [0, 0],
      outW: out.w, outH: out.h, refH: refH || src.height, flipY: true, weave: extra.weave,
    });
    return this.canvas;
  }

  // Renders a small whole-image source to an ImageData (stock thumbnails).
  renderToImageData(src, params, refH) {
    const r = resolve(params);
    const glow = this.computeGlow(src, r);
    const out = outputSize(params, src.width, src.height);
    const t = this._target('out', out.w, out.h, false);
    this._main(src, r, glow, params, {
      fb: t.fb, tileW: out.w, tileH: out.h, origin: [0, 0],
      outW: out.w, outH: out.h, refH: refH || src.height, flipY: false,
    });
    const px = new Uint8ClampedArray(out.w * out.h * 4);
    this.gl.readPixels(0, 0, out.w, out.h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
    return new ImageData(px, out.w, out.h);
  }

  // Renders one rectangle of the output image from a full (or scaled) image.
  // full: decoded image object; previewSrc: uploaded preview handle (for glow/clarity);
  // rect: { x, y, w, h } in output pixels. Returns ImageData.
  renderRegion(full, previewSrc, params, refH, rect, glow, seed) {
    const r = resolve(params);
    glow = glow || this.computeGlow(previewSrc, r);
    const S = [full.width, full.height];
    const out = outputSize(params, S[0], S[1]);
    const geo = geometry(params, S);
    // Source area this rectangle needs: map its corners, pad for sharpening/bilinear.
    const cropO = geo.cropOrigin;
    const corners = [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]]
      .map(([x, y]) => geo.map(cropO[0] + x, cropO[1] + y));
    const pad = 8;
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))) - pad);
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))) - pad);
    const x1 = Math.min(S[0], Math.ceil(Math.max(...corners.map((c) => c[0]))) + pad);
    const y1 = Math.min(S[1], Math.ceil(Math.max(...corners.map((c) => c[1]))) + pad);
    const region = { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
    const src = this.upload(full, region);
    const t = this._target('tile', rect.w, rect.h, false);
    this._main(src, r, glow, params, {
      fb: t.fb, tileW: rect.w, tileH: rect.h, origin: [rect.x, rect.y],
      outW: out.w, outH: out.h, refH, flipY: false, seed,
    });
    const px = new Uint8ClampedArray(rect.w * rect.h * 4);
    this.gl.readPixels(0, 0, rect.w, rect.h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
    this.release(src);
    return new ImageData(px, rect.w, rect.h);
  }

  // Full export in tiles. Calls put(imageData, x, y) per tile (output coordinates).
  async renderTiles(full, previewSrc, params, refH, put, onProgress) {
    const r = resolve(params);
    const glow = this.computeGlow(previewSrc, r);
    const out = outputSize(params, full.width, full.height);
    // Rotated tiles need a larger source area, so keep tiles well under the texture limit.
    const T = Math.min(Math.floor(this.maxTex / 1.5), 2048);
    const tilesX = Math.ceil(out.w / T), tilesY = Math.ceil(out.h / T);
    let done = 0;
    for (let ty = 0; ty < tilesY; ty++) {
      for (let tx = 0; tx < tilesX; tx++) {
        const x = tx * T, y = ty * T;
        const rect = { x, y, w: Math.min(T, out.w - x), h: Math.min(T, out.h - y) };
        put(this.renderRegion(full, previewSrc, params, refH, rect, glow), x, y);
        done++;
        onProgress?.(done / (tilesX * tilesY));
        await new Promise((res) => setTimeout(res, 0));
      }
    }
    return out;
  }
}

// Default brightening for RAW data developed without auto-brightness.
FilmEngine.prototype.baseline = 0.5;
