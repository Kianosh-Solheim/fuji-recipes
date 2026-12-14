// Suggested look: reads the photo (brightness, contrast, light colour,
// saturation, point lights) and picks a film stock and finishing for a camera era.

import { defaultParams, stockDefaults, STOCK_BY_ID } from './stocks.js';

export const ERAS = [
  { id: '1970s', label: '1970s' },
  { id: '1990s', label: '80s–90s' },
  { id: '2000s', label: '2000s' },
  { id: 'today', label: 'Today' },
];

// Per era: which stock suits which kind of scene, and how the camera, lab and
// print of the time finish the picture.
const ERA = {
  '1970s': {
    name: '1970s',
    stocks: {
      night: 'eastman1970', tungsten: 'eastman1970', contrast: 'eastman1970', flat: 'eastman1970',
      daylight: 'kodachrome64', colourful: 'kodachrome64', mono: 'trix400',
    },
    // Moving pictures: what a feature of the time was shot and printed on.
    movie: { night: 'feature70', tungsten: 'feature70', contrast: 'feature70', flat: 'feature70', daylight: 'feature70', colourful: 'feature70', mono: 'trix400' },
    finish: { fade: 0.22, vignette: 0.45, soften: 0.75, mud: 0.7, dust: 0.25, frame: 'print', dateStamp: false, clarity: -0.1 },
    grain: 1.15, shift: { temp: 0.1, tint: 0.08 },   // dye fading leaves old prints warm and magenta
    tungstenWarm: 0.3,                               // daylight film under lamps: orange, as it was
    what: 'faded print, soft lens, white border',
  },
  '1990s': {
    name: '80s–90s',
    stocks: {
      night: 'superia400', tungsten: 'gold200', contrast: 'gold200', flat: 'colorplus200',
      daylight: 'gold200', colourful: 'superia400', mono: 'hp5',
    },
    movie: { night: 'vision500t', tungsten: 'vision500t', contrast: 'print35', flat: 'print35', daylight: 'print35', colourful: 'print35', mono: 'hp5' },
    finish: { fade: 0.06, vignette: 0.32, soften: 0.6, mud: 0.6, dust: 0.15, frame: 'none', dateStamp: true },
    grain: 1.05, shift: { temp: 0.04, tint: 0 },
    tungstenWarm: 0.25,
    what: 'point-and-shoot lens, date stamp',
  },
  '2000s': {
    name: '2000s',
    stocks: {
      night: 'disposable', tungsten: 'disposable', contrast: 'superia400', flat: 'superia400',
      daylight: 'disposable', colourful: 'superia400', mono: 'trix400',
    },
    movie: { night: 'vision500t', tungsten: 'vision500t', contrast: 'print35', flat: 'bleach', daylight: 'print35', colourful: 'print35', mono: 'trix400' },
    finish: { fade: 0.03, vignette: 0.38, soften: 0.5, mud: 0.65, dust: 0.1, frame: 'none', dateStamp: false, sharpen: 0.25 },
    grain: 1.0, shift: { temp: -0.03, tint: -0.03 },  // minilab scans ran a little cool and green
    tungstenWarm: 0.2,
    what: 'disposable-camera lens, minilab scan',
  },
  today: {
    name: 'Today',
    stocks: {
      night: 'cinestill800t', tungsten: 'vision500t', contrast: 'portra400', flat: 'ektar100',
      daylight: 'portra400', colourful: 'ektar100', mono: 'hp5',
    },
    movie: { night: 'cinestill800t', tungsten: 'vision500t', contrast: 'vision500t', flat: 'vision500t', daylight: 'vision500t', colourful: 'vision500t', mono: 'hp5' },
    finish: { fade: 0, vignette: 0.12, soften: 0.4, mud: 0.5, dust: 0.12, frame: 'scan', dateStamp: false },
    grain: 1.0, shift: { temp: 0, tint: 0 },
    tungstenWarm: 0.05,
    what: 'clean lab scan, full-frame border',
  },
};

const SCENE_TEXT = {
  night: 'Night scene with bright lights',
  tungsten: 'Indoor lamp light',
  contrast: 'High-contrast light',
  flat: 'Soft, flat light',
  daylight: 'Daylight',
  colourful: 'Colourful daylight',
  mono: 'Nearly colourless scene',
};

// Linear-light pixels of a small decoded image, as [r, g, b] triples.
function linearPixels(img, baseline) {
  const out = [];
  if (img.kind === 'linear16' && img.data) {
    const k = Math.pow(2, baseline) / 65535;
    for (let i = 0; i < img.data.length; i += 3) out.push([img.data[i] * k, img.data[i + 1] * k, img.data[i + 2] * k]);
    return out;
  }
  let rgba;
  if (img.data) rgba = img.data;
  else {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img.source, 0, 0, img.width, img.height);
    rgba = ctx.getImageData(0, 0, img.width, img.height).data;
  }
  const lin = (v) => {
    const c = v / 255;
    const l = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    return l / (1 - 0.75 * Math.min(l, 0.995));   // same highlight expansion as the engine
  };
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = lin(i);
  for (let i = 0; i < rgba.length; i += 4) out.push([lut[rgba[i]], lut[rgba[i + 1]], lut[rgba[i + 2]]]);
  return out;
}

export function analyse(img, baseline) {
  const px = linearPixels(img, baseline);
  const ev = [];
  let warm = 0, warmN = 0, sat = 0, green = 0;
  let lights = 0;
  for (const [r, g, b] of px) {
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const e = Math.log2(Math.max(l, 1e-5) / 0.18);
    ev.push(e);
    if (e > -2.5 && e < 1.5) {                    // midtones carry the colour of the light
      warm += Math.log2((r + 1e-4) / (b + 1e-4));
      green += Math.log2((g + 1e-4) / (Math.sqrt(r * b) + 1e-4));
      warmN++;
    }
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 0.02) sat += (mx - mn) / mx;
    if (l > 1.6) lights++;
  }
  ev.sort((a, b) => a - b);
  const q = (f) => ev[Math.min(ev.length - 1, Math.floor(f * ev.length))];
  const n = px.length;
  return {
    mean: ev.reduce((a, b) => a + b, 0) / n,
    p5: q(0.05), p50: q(0.5), p95: q(0.95),
    contrast: q(0.95) - q(0.05),
    warmth: warmN ? warm / warmN : 0,
    greenness: warmN ? green / warmN : 0,
    saturation: sat / n,
    lights: lights / n,
  };
}

function classify(s) {
  if (s.saturation < 0.07) return 'mono';
  if (s.p50 < -3.2 || (s.p50 < -2.2 && s.lights > 0.003)) return 'night';
  if (s.p50 < -1.0 && s.warmth > 0.45) return 'tungsten';
  if (s.contrast > 7.5) return 'contrast';
  if (s.contrast < 4.2) return 'flat';
  if (s.saturation > 0.32) return 'colourful';
  return 'daylight';
}

// Returns { params, reason } for an era. `keep` holds per-photo settings to carry over
// (crop, angle, aspect, variation), `baseExposure` the RAW auto-exposure if any.
export function suggest(img, eraId, { baseline = 0, baseExposure = 0, keep = {}, seed = 1, video = false } = {}) {
  const era = ERA[eraId] || ERA.today;
  const s = analyse(img, baseline);
  const scene = classify(s);
  const stock = (video ? era.movie : era.stocks)[scene];
  const st = STOCK_BY_ID[stock];
  const p = { ...defaultParams(stock), ...keep, stock, era: eraId };
  const d = stockDefaults(stock);

  Object.assign(p, era.finish);
  // Film for moving pictures: no print border, stamp or dust specks (dirt is a
  // separate switch), and a projected print is never as soft as a cheap lens.
  if (video) Object.assign(p, { frame: 'none', dateStamp: false, dust: 0, soften: Math.min(p.soften ?? 0.4, 0.45) });
  p.grain = +(d.grain * era.grain).toFixed(3);
  p.touched = ['grain'];

  // Exposure: negatives like a little extra light in daylight; night stays dark.
  let ev = baseExposure;
  if (scene === 'daylight' || scene === 'colourful' || scene === 'flat') ev += 0.3;
  if (s.p50 < -2 && scene !== 'night') ev += Math.min(0.6, (-2 - s.p50) * 0.3);
  p.exposure = Math.round(Math.max(-2, Math.min(2, ev)) * 20) / 20;

  // Colour: an era's print or scan cast, and daylight film's orange under lamps.
  p.temp = era.shift.temp;
  p.tint = era.shift.tint;
  const tungstenStock = /T$/.test(st.name);
  if (scene === 'tungsten' && !tungstenStock) p.temp += era.tungstenWarm;
  // Lab scans were balanced by eye, so each frame lands slightly differently:
  // take out part of the scene's own cast, plus a small per-photo drift.
  if (scene !== 'tungsten') p.temp -= Math.max(-0.12, Math.min(0.12, s.warmth * 0.15));
  const drift = (k) => ((Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1 - 0.5;
  p.temp += drift(1) * 0.07;
  p.tint += drift(2) * 0.06;
  // Undo an obvious green cast (fluorescent light) a little.
  if (s.greenness > 0.25) p.tint += Math.min(0.25, (s.greenness - 0.25) * 0.6);

  // Contrasty scenes: deeper, grainier shadows; soft halation only where there are real lights.
  if (scene === 'night') p.shadowGrain = 1.4;
  if (scene === 'night') p.halation = Math.max(p.halation, 0.5);
  // Exposed for a bright window, the darks on the negative are thin: they go flat
  // and muddy and grainy, not detailed. Highlights stay as they are.
  if (scene === 'contrast') { p.mud = 0.85; p.shadowGrain = 1.7; }
  if (scene === 'night') p.mud = 0.7;
  if (scene === 'flat') p.contrast = 0.1;

  // The 70s and 90s didn't have a date stamp on every camera; night flash shots in
  // the 90s usually did. Keep what the era says.
  const reason = video
    ? `${SCENE_TEXT[scene]} · ${era.name} film: ${st.name}.`
    : `${SCENE_TEXT[scene]} · ${era.name}: ${st.name}, ${era.what}.`;
  return { params: p, reason, scene, stats: s };
}
